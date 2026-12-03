// Gestion Compta, lot GC-3d : application des actes à un contrat existant (docs/compta-conception.md, C-50 à C-56). Module PUR (aucun
// accès base, aucune horloge) : montants en centimes entiers signés, dates en texte AAAA-MM-JJ. Règles communes :
//  - une échéance qui a reçu le moindre encaissement n'est JAMAIS touchée ;
//  - l'échéancier n'évolue que par AJOUT : une réduction abandonne une échéance intacte et en crée une autre qui la remplace ;
//  - un acte incohérent n'écrit rien (motif rendu à l'appelant, qui en fait une anomalie) ; aucun montant n'est corrigé ni deviné.
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import {
  construireEcheancier,
  repartirCpt,
  texteDepuisCentimes,
  type EcheanceCalculee,
  type EtatBaseEcheance,
  type FractionnementCpt,
} from "./cptEcheancier";
import type { TypeActeProduction } from "./cptProduction";

const ZERO = BigInt(0);
const absolu = (x: bigint) => (x < ZERO ? -x : x);
const somme = <T>(liste: readonly T[], f: (e: T) => bigint) => liste.reduce((s, e) => s + f(e), ZERO);

export const LIBELLE_TYPE_ACTE_CPT: Record<TypeActeProduction, string> = {
  AFFAIRE_NOUVELLE: "Affaire nouvelle",
  RENOUVELLEMENT: "Renouvellement",
  TRANCHE: "Tranche",
  AVENANT_INCORPORATION: "Avenant d'incorporation",
  RETRAIT: "Retrait",
  RISTOURNE: "Ristourne",
  ANNULATION: "Annulation",
};

/** Actes qui ouvrent une période (la convention de rémunération est celle de leur date d'effet, C-31). */
export const ouvrePeriodeCpt = (type: TypeActeProduction): boolean => type === "AFFAIRE_NOUVELLE" || type === "RENOUVELLEMENT";

/**
 * Un retrait ou une annulation ne s'applique pas avant sa date d'effet (C-58, décision de l'utilisateur) : tant que la date est
 * future, il attend. Les autres actes n'abandonnent rien et s'appliquent à l'import.
 */
export const acteDiffereCpt = (type: TypeActeProduction, dateEffet: string, aujourdhui: string): boolean =>
  (type === "RETRAIT" || type === "ANNULATION") && dateEffet > aujourdhui;

export interface ActeExistantCpt {
  id: string;
  type: TypeActeProduction;
  date: string;
  /** Fin de la période portée par la ligne du bordereau ; nul pour un acte antérieur au lot GC-3d. */
  dateFin: string | null;
  primeTtc: bigint;
}

export interface EcheanceActeCpt {
  id: string;
  rang: number;
  /** Date d'effet de la période de renouvellement ; nul = première période (date d'effet du contrat). */
  periodeEffet: string | null;
  periodeDebut: string;
  periodeFin: string;
  datePrevue: string;
  etat: EtatBaseEcheance;
  primeTtc: bigint;
  primeHt: bigint;
  accessoires: bigint;
  taxe: bigint;
  montantRegle: bigint;
  /** Un rattachement proposé ou confirmé (pas encore validé) la vise. */
  enAttente: boolean;
  /** Numéros des chèques dont un rattachement en attente vise l'échéance. */
  cheques?: readonly string[];
}

export interface ContratActesCpt {
  statut: string;
  fractionnement: FractionnementCpt;
  dateEffet: string;
  dateEcheance: string;
  actes: readonly ActeExistantCpt[];
  echeances: readonly EcheanceActeCpt[];
}

/** Ce que porte la ligne du bordereau. `dateFin` = date d'échéance de la ligne. Montants signés, nuls = colonne vide. */
export interface SaisieActeCpt {
  type: TypeActeProduction;
  date: string;
  dateFin: string;
  primeTtc: bigint;
  primeHt: bigint | null;
  accessoires: bigint | null;
  taxe: bigint | null;
  fractionnement: FractionnementCpt | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Périodes
// ---------------------------------------------------------------------------------------------------------------------

export interface PeriodeContratCpt {
  /** Acte qui ouvre la période ; nul si le contrat n'a aucun acte d'ouverture enregistré. */
  acteId: string | null;
  debut: string;
  fin: string;
  /** Valeur de `periodeEffet` des échéances de cette période (nul = première période). */
  cle: string | null;
}

export function periodesDuContratCpt(contrat: Pick<ContratActesCpt, "dateEffet" | "dateEcheance" | "actes">): PeriodeContratCpt[] {
  const ouvertures = contrat.actes.filter((a) => ouvrePeriodeCpt(a.type)).sort((a, b) => a.date.localeCompare(b.date));
  const premiere = ouvertures.find((a) => a.date === contrat.dateEffet);
  const periodes: PeriodeContratCpt[] = [{ acteId: premiere?.id ?? null, debut: contrat.dateEffet, fin: contrat.dateEcheance, cle: null }];
  for (const a of ouvertures) {
    if (a.date > contrat.dateEffet) periodes.push({ acteId: a.id, debut: a.date, fin: a.dateFin ?? a.date, cle: a.date });
  }
  return periodes;
}

const periodeContenant = (periodes: readonly PeriodeContratCpt[], date: string) => periodes.find((p) => p.debut <= date && date <= p.fin) ?? null;

// ---------------------------------------------------------------------------------------------------------------------
// Plan d'un acte
// ---------------------------------------------------------------------------------------------------------------------

export interface NouvelleEcheanceCpt extends EcheanceCalculee {
  periodeEffet: string | null;
  /** Échéance intacte que celle-ci remplace (réduction par retrait). */
  remplaceEcheanceId: string | null;
}

export type TypeSignalementActeCpt = "ACTE_ECHEANCIER_A_VERIFIER" | "ECHEANCIER_NON_GENERE" | "RISTOURNE_A_RENDRE" | "ACTE_MONTANT_ANNULATION" | "PAIEMENT_DECLARE_SUR_ACTE" | "ACTE_PERIODE_CLOTUREE";

export interface SignalementActeCpt {
  type: TypeSignalementActeCpt;
  message: string;
}

export interface PlanActeCpt {
  acte: { primeTtc: bigint; primeHt: bigint; accessoires: bigint; taxe: bigint; acteOrigineId: string | null };
  /** Échéances intactes abandonnées à la date de l'acte. */
  abandons: string[];
  creations: NouvelleEcheanceCpt[];
  /** Nouveau statut du contrat, ou nul s'il ne change pas. */
  statutContrat: "RESILIE" | "EN_COURS" | null;
  signalements: SignalementActeCpt[];
}

export type ResultatPlanActeCpt = { ok: true; plan: PlanActeCpt } | { ok: false; message: string };

const refus = (message: string): ResultatPlanActeCpt => ({ ok: false, message });
const montant = (c: bigint) => texteDepuisCentimes(c);

/** Montants complets de l'acte (hors taxe déduit s'il est absent), ou le motif d'incohérence. */
function montantsActe(s: SaisieActeCpt): { primeTtc: bigint; primeHt: bigint; accessoires: bigint; taxe: bigint } | string {
  const accessoires = s.accessoires ?? ZERO;
  const taxe = s.taxe ?? ZERO;
  const primeHt = s.primeHt ?? s.primeTtc - accessoires - taxe;
  const tous = [s.primeTtc, primeHt, accessoires, taxe];
  const libelle = LIBELLE_TYPE_ACTE_CPT[s.type];
  if (s.type === "RETRAIT" || s.type === "RISTOURNE" || s.type === "ANNULATION") {
    if (tous.some((m) => m > ZERO)) return `« ${libelle} » : les montants doivent être négatifs ou nuls dans le bordereau ; aucun signe n'est inversé par l'application.`;
    if (s.type !== "ANNULATION" && s.primeTtc === ZERO) return `« ${libelle} » sans montant : la prime TTC doit être négative.`;
  } else if (tous.some((m) => m < ZERO)) {
    return `« ${libelle} » : les montants ne peuvent pas être négatifs.`;
  }
  return { primeTtc: s.primeTtc, primeHt, accessoires, taxe };
}

const prochainRang = (echeances: readonly EcheanceActeCpt[]) => echeances.reduce((m, e) => (e.rang > m ? e.rang : m), 0) + 1;

/** Échéancier d'une prime ajoutée (renouvellement ou avenant), ou le motif pour lequel il ne peut pas être généré. */
function echeancierAjoute(
  contrat: ContratActesCpt,
  s: SaisieActeCpt,
  m: { primeTtc: bigint; accessoires: bigint; taxe: bigint },
  fractionnement: FractionnementCpt,
  periodeEffet: string | null
): { creations: NouvelleEcheanceCpt[]; signalements: SignalementActeCpt[] } {
  if (m.primeTtc === ZERO) return { creations: [], signalements: [] };
  const r = construireEcheancier({
    fractionnement,
    dateEffet: s.date,
    dateEcheance: s.dateFin,
    primeTtc: montant(m.primeTtc),
    accessoires: montant(m.accessoires),
    taxe: montant(m.taxe),
  });
  if (!r.ok) return { creations: [], signalements: [{ type: "ECHEANCIER_NON_GENERE", message: `Échéancier non généré : ${r.erreur}` }] };
  const base = prochainRang(contrat.echeances);
  return {
    creations: r.echeances.map((e, i) => ({ ...e, rang: base + i, periodeEffet, remplaceEcheanceId: null })),
    signalements: [],
  };
}

/** Échéances encore intactes et non dues à la date : ni encaissement, ni date prévue atteinte (une échéance du jour est due, C-5). */
const intacteNonDue = (e: EcheanceActeCpt, date: string) => e.etat === "OUVERTE" && e.montantRegle === ZERO && e.datePrevue > date;
/** Non dues à la date mais déjà (au moins en partie) payées : jamais touchées, toujours signalées. */
const payeeNonDue = (e: EcheanceActeCpt, date: string) => e.etat !== "ANNULEE" && e.montantRegle > ZERO && e.datePrevue > date;

/** Ni le rattachement ni le chèque ne changent : on le dit, avec ce qui n'est plus possible (C-57). */
const signalerEnAttente = (echeances: readonly EcheanceActeCpt[]): SignalementActeCpt[] => {
  const visees = echeances.filter((e) => e.enAttente);
  if (visees.length === 0) return [];
  const cheques = [...new Set(visees.flatMap((e) => e.cheques ?? []))];
  const texteCheques =
    cheques.length === 0
      ? ""
      : ` Chèque n° ${cheques.join(", ")} concerné : il ne change pas (ni statut ni remise), et sa somme reste à rattacher une fois ce rattachement rejeté.`;
  return [
    {
      type: "ACTE_ECHEANCIER_A_VERIFIER",
      message: `Un rattachement en attente vise l'échéance n° ${visees.map((e) => e.rang).join(", ")} abandonnée par cet acte : il reste en attente et ne peut plus être confirmé ni validé, rejetez-le.${texteCheques}`,
    },
  ];
};

/** Réduction d'un retrait : les échéances intactes non dues de la période sont abandonnées et remplacées par des montants réduits. */
function planRetrait(
  contrat: ContratActesCpt,
  s: SaisieActeCpt,
  periode: PeriodeContratCpt,
  m: { primeTtc: bigint; primeHt: bigint; accessoires: bigint; taxe: bigint }
): Pick<PlanActeCpt, "abandons" | "creations" | "signalements"> {
  const reductibles = contrat.echeances
    .filter((e) => e.periodeEffet === periode.cle && intacteNonDue(e, s.date))
    .sort((a, b) => a.datePrevue.localeCompare(b.datePrevue) || a.rang - b.rang);
  const signalements: SignalementActeCpt[] = [];
  const payees = contrat.echeances.filter((e) => e.periodeEffet === periode.cle && payeeNonDue(e, s.date));
  if (payees.length > 0) {
    signalements.push({
      type: "ACTE_ECHEANCIER_A_VERIFIER",
      message: `Échéance n° ${payees.map((e) => e.rang).join(", ")} non due mais déjà payée, au moins en partie : elle n'est pas modifiée.`,
    });
  }
  const reduction = absolu(m.primeTtc);
  const intact = somme(reductibles, (e) => e.primeTtc);
  if (reduction >= intact) {
    if (reduction > intact) {
      signalements.push({
        type: "ACTE_ECHEANCIER_A_VERIFIER",
        message: `Retrait de ${montant(reduction)} FCFA supérieur aux échéances intactes non dues (${montant(intact)} FCFA) : ${montant(reduction - intact)} FCFA ne sont imputés sur aucune échéance ; les échéances déjà dues ou payées restent inchangées.`,
      });
    }
    return { abandons: reductibles.map((e) => e.id), creations: [], signalements: [...signalements, ...signalerEnAttente(reductibles)] };
  }
  const resteTtc = intact - reduction;
  const resteAccessoires = somme(reductibles, (e) => e.accessoires) - absolu(m.accessoires);
  const resteTaxe = somme(reductibles, (e) => e.taxe) - absolu(m.taxe);
  const poids = reductibles.map((e) => e.primeTtc);
  const partsTtc = repartirCpt(resteTtc, poids);
  const partsAccessoires = resteAccessoires < ZERO ? null : repartirCpt(resteAccessoires, partsTtc);
  const partsTaxe = resteTaxe < ZERO ? null : repartirCpt(resteTaxe, partsTtc);
  if (!partsAccessoires || !partsTaxe || partsTtc.some((ttc, i) => ttc - partsAccessoires[i] - partsTaxe[i] < ZERO)) {
    signalements.push({
      type: "ACTE_ECHEANCIER_A_VERIFIER",
      message: "La répartition du retrait entre hors taxe, accessoires et taxe ne tient pas dans les échéances intactes non dues : l'échéancier n'est pas modifié.",
    });
    return { abandons: [], creations: [], signalements };
  }
  const base = prochainRang(contrat.echeances);
  const creations: NouvelleEcheanceCpt[] = [];
  reductibles.forEach((e, i) => {
    if (partsTtc[i] === ZERO) return;
    creations.push({
      rang: base + creations.length,
      periodeDebut: e.periodeDebut,
      periodeFin: e.periodeFin,
      datePrevue: e.datePrevue,
      primeTtc: montant(partsTtc[i]),
      primeHt: montant(partsTtc[i] - partsAccessoires[i] - partsTaxe[i]),
      accessoires: montant(partsAccessoires[i]),
      taxe: montant(partsTaxe[i]),
      montantDu: montant(partsTtc[i]),
      periodeEffet: e.periodeEffet,
      remplaceEcheanceId: e.id,
    });
  });
  return { abandons: reductibles.map((e) => e.id), creations, signalements: [...signalements, ...signalerEnAttente(reductibles)] };
}

/** Résiliation : toutes les échéances intactes non dues à la date de l'acte sont abandonnées ; les échéances dues restent dues. */
function planAnnulation(contrat: ContratActesCpt, s: SaisieActeCpt, reduction: bigint): Pick<PlanActeCpt, "abandons" | "creations" | "signalements"> {
  const abandonnees = contrat.echeances.filter((e) => intacteNonDue(e, s.date));
  const signalements: SignalementActeCpt[] = [];
  const payees = contrat.echeances.filter((e) => payeeNonDue(e, s.date));
  if (payees.length > 0) {
    signalements.push({
      type: "ACTE_ECHEANCIER_A_VERIFIER",
      message: `Échéance n° ${payees.map((e) => e.rang).join(", ")} non due à l'annulation mais déjà payée, au moins en partie : elle n'est pas modifiée ; le sort de la somme payée et du reste reste à décider, aucun montant à rendre n'est calculé.`,
    });
  }
  const total = somme(abandonnees, (e) => e.primeTtc);
  if (reduction > ZERO && reduction !== total) {
    signalements.push({
      type: "ACTE_MONTANT_ANNULATION",
      message: `Le bordereau annonce ${montant(reduction)} FCFA annulés ; les échéances abandonnées totalisent ${montant(total)} FCFA. Le montant du bordereau n'est pas imposé à l'échéancier.`,
    });
  }
  return { abandons: abandonnees.map((e) => e.id), creations: [], signalements: [...signalements, ...signalerEnAttente(abandonnees)] };
}

/**
 * Retrait ou annulation à effet dans un mois clôturé (GC-10 10b) : appliqué au premier jour de la période ouverte (`dateOuverte`). Les
 * échéances dues avant ce jour restent dues. L'acte doit être cohérent à sa date d'effet D'ORIGINE ; s'il ne l'est plus à la date
 * d'application, il n'est pas appliqué (jamais de date devinée).
 */
export function planifierActeEnPeriodeOuverteCpt(contrat: ContratActesCpt, s: SaisieActeCpt, dateOuverte: string): ResultatPlanActeCpt & { saisie: SaisieActeCpt } {
  const concerne = (s.type === "RETRAIT" || s.type === "ANNULATION") && s.date < dateOuverte;
  const origine = planifierActeCpt(contrat, s);
  if (!concerne || !origine.ok) return { ...origine, saisie: s };
  const saisie = { ...s, date: dateOuverte };
  const fr = (d: string) => d.split("-").reverse().join("/");
  const prefixe = `Effet au ${fr(s.date)}, dans un mois clôturé : l'acte ne peut s'appliquer qu'à partir du ${fr(dateOuverte)}`;
  if (s.dateFin < dateOuverte) return { ok: false, message: `${prefixe}, après la fin qu'il indique (${fr(s.dateFin)}). Il n'est pas appliqué.`, saisie };
  const r = planifierActeCpt(contrat, saisie);
  if (!r.ok) return { ok: false, message: `${prefixe}. ${r.message}`, saisie };
  const signalement: SignalementActeCpt = { type: "ACTE_PERIODE_CLOTUREE", message: `${prefixe} : il est appliqué à cette date, la date d'effet d'origine est conservée et les échéances dues avant restent dues.` };
  return { ok: true, plan: { ...r.plan, signalements: [signalement, ...r.plan.signalements] }, saisie };
}

/**
 * Ce qu'un acte change au contrat, ou pourquoi il n'est pas appliqué. L'identité d'un acte (même type, même date d'effet sur la
 * même police) est vérifiée par l'appelant : un acte déjà enregistré n'arrive jamais ici.
 */
export function planifierActeCpt(contrat: ContratActesCpt, s: SaisieActeCpt): ResultatPlanActeCpt {
  const libelle = LIBELLE_TYPE_ACTE_CPT[s.type];
  if (s.type === "AFFAIRE_NOUVELLE") {
    return refus("Affaire nouvelle sur une police déjà enregistrée : aucun contrat n'est recréé ni modifié (précisez le type d'opération dans le bordereau).");
  }
  const resilie = contrat.statut === "RESILIE" || contrat.statut === "ANNULE";
  if (resilie && s.type !== "RISTOURNE") return refus(`« ${libelle} » sur un contrat déjà annulé ou résilié.`);
  const m = montantsActe(s);
  if (typeof m === "string") return refus(m);

  const periodes = periodesDuContratCpt(contrat);
  const derniere = periodes[periodes.length - 1];

  if (s.type === "RENOUVELLEMENT") {
    if (s.date <= derniere.fin) {
      return refus(`Renouvellement au ${s.date} alors que la période en cours va jusqu'au ${derniere.fin} : une nouvelle période ne peut pas la chevaucher.`);
    }
    const fractionnement = s.fractionnement ?? contrat.fractionnement;
    const e = echeancierAjoute(contrat, s, m, fractionnement, s.date);
    return {
      ok: true,
      plan: {
        acte: { ...m, acteOrigineId: derniere.acteId },
        abandons: [],
        creations: e.creations,
        statutContrat: contrat.statut === "ECHU" ? "EN_COURS" : null,
        signalements: e.signalements,
      },
    };
  }

  if (s.type === "RISTOURNE") {
    if (s.date < periodes[0].debut) return refus(`Ristourne datée du ${s.date}, avant la date d'effet du contrat.`);
    // Rattachée au dernier retrait ou à la dernière annulation connus à cette date, sinon à la période.
    const reduction = contrat.actes
      .filter((a) => (a.type === "RETRAIT" || a.type === "ANNULATION") && a.date <= s.date)
      .sort((a, b) => a.date.localeCompare(b.date))
      .pop();
    const periode = periodes.filter((p) => p.debut <= s.date).pop() as PeriodeContratCpt;
    return {
      ok: true,
      plan: {
        acte: { ...m, acteOrigineId: reduction?.id ?? periode.acteId },
        abandons: [],
        creations: [],
        statutContrat: null,
        signalements: [
          {
            type: "RISTOURNE_A_RENDRE",
            message: `Ristourne : ${montant(absolu(m.primeTtc))} FCFA à rendre au client. Aucun mouvement d'argent n'est enregistré et l'échéancier n'est pas modifié (une baisse de prime se déclare par un retrait).`,
          },
        ],
      },
    };
  }

  const periode = periodeContenant(periodes, s.date);
  if (!periode) return refus(`« ${libelle} » daté du ${s.date}, hors de toute période connue du contrat.`);
  const acte = { ...m, acteOrigineId: periode.acteId };

  if (s.type === "ANNULATION") {
    return { ok: true, plan: { acte, ...planAnnulation(contrat, s, absolu(m.primeTtc)), statutContrat: "RESILIE" } };
  }
  if (s.type === "RETRAIT") {
    return { ok: true, plan: { acte, ...planRetrait(contrat, s, periode, m), statutContrat: null } };
  }
  // TRANCHE et AVENANT_INCORPORATION : prime AJOUTÉE à la période en cours.
  if (s.dateFin > periode.fin) return refus(`« ${libelle} » allant jusqu'au ${s.dateFin}, au-delà de la fin de la période (${periode.fin}).`);
  const fractionnement: FractionnementCpt = s.type === "TRANCHE" ? "COMPTANT" : s.fractionnement ?? "COMPTANT";
  const e = echeancierAjoute(contrat, s, m, fractionnement, periode.cle);
  return { ok: true, plan: { acte, abandons: [], creations: e.creations, statutContrat: null, signalements: e.signalements } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Vue des périodes d'un contrat (écrans, 3d-d)
// ---------------------------------------------------------------------------------------------------------------------

export type EtatPeriodeCpt = "A_VENIR" | "EN_COURS" | "TERMINEE" | "RESILIEE";

export const LIBELLE_ETAT_PERIODE_CPT: Record<EtatPeriodeCpt, string> = {
  A_VENIR: "À venir",
  EN_COURS: "En cours",
  TERMINEE: "Terminée",
  RESILIEE: "Résiliée",
};

export interface EcheancePeriodeCpt {
  periodeEffet: string | null;
  etat: EtatBaseEcheance;
  montantDu: bigint;
  montantRegle: bigint;
}

export interface VuePeriodeCpt<A> {
  debut: string;
  fin: string;
  etat: EtatPeriodeCpt;
  actes: A[];
  /** Σ des échéances non abandonnées de la période. */
  du: bigint;
  regle: bigint;
  /** Σ des échéances abandonnées de la période (remplacées comprises). */
  abandonne: bigint;
}

export interface VueContratActesCpt<A> {
  periodes: VuePeriodeCpt<A>[];
  /** Σ des ristournes : montant à rendre au client tel que le déclare le bordereau (aucun mouvement d'argent n'est suivi). */
  aRendre: bigint;
}

/** Un acte appartient à la dernière période commencée à sa date (la première pour une date antérieure). */
export function vuePeriodesContratCpt<A extends ActeExistantCpt>(
  contrat: { statut: string; dateEffet: string; dateEcheance: string; abandonneLe: string | null; actes: readonly A[]; echeances: readonly EcheancePeriodeCpt[] },
  aujourdhui: string
): VueContratActesCpt<A> {
  const periodes = periodesDuContratCpt(contrat);
  const indexDe = (date: string) => periodes.reduce((trouve, p, i) => (p.debut <= date ? i : trouve), 0);
  const resilie = contrat.statut === "RESILIE" || contrat.statut === "ANNULE";
  const vues = periodes.map((p, i): VuePeriodeCpt<A> => {
    const siennes = contrat.echeances.filter((e) => e.periodeEffet === p.cle);
    const actives = siennes.filter((e) => e.etat !== "ANNULEE");
    let etat: EtatPeriodeCpt = p.debut > aujourdhui ? "A_VENIR" : p.fin < aujourdhui ? "TERMINEE" : "EN_COURS";
    if (resilie && (contrat.abandonneLe === null || p.fin >= contrat.abandonneLe)) etat = "RESILIEE";
    return {
      debut: p.debut,
      fin: p.fin,
      etat,
      actes: contrat.actes
        .filter((a) => (ouvrePeriodeCpt(a.type) ? a.id === p.acteId || (p.cle === null && indexDe(a.date) === i) : indexDe(a.date) === i))
        .sort((a, b) => a.date.localeCompare(b.date)),
      du: somme(actives, (e) => e.montantDu),
      regle: somme(actives, (e) => e.montantRegle),
      abandonne: somme(siennes.filter((e) => e.etat === "ANNULEE"), (e) => e.montantDu),
    };
  });
  return { periodes: vues, aRendre: somme(contrat.actes.filter((a) => a.type === "RISTOURNE"), (a) => absolu(a.primeTtc)) };
}
