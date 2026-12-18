// Gestion Compta, lot GC-4f : chèques et espèces — règles PURES (docs/compta-conception.md, registre C-60 à C-66).
//
//  - un chèque ou un reçu de caisse crée tout de suite un encaissement sur un compte de CAISSE : il suit le circuit de rattachement ;
//  - la remise en banque (chèques) et le dépôt (espèces) écrivent un DÉBIT sur ce compte de caisse ; le crédit du relevé de la banque
//    vient l'apparier par la reconnaissance des virements internes de GC-4c (aucun second mécanisme) : l'argent est compté une fois ;
//  - un chèque impayé n'est jamais défait automatiquement s'il porte un rattachement.
// Les mêmes fonctions servent au serveur (refus) et à l'écran (raison d'un bouton grisé).
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { ecartJours, reconnaitreLignesReleve, type ContrepartieVirement } from "./cptReconnaissance";
import { lireMontant } from "./montant";

export type GenreCaisseCpt = "CHEQUE" | "ESPECES";
export type TypeRemiseCpt = "CHEQUES" | "ESPECES";

/** `CptEncaissement.typeSource` des écritures saisies par ce lot. */
export const TYPE_SOURCE_CAISSE_CPT: Record<GenreCaisseCpt, string> = { CHEQUE: "CHEQUE", ESPECES: "ESPECES" };
export const TYPE_SOURCE_REMISE_CPT = "REMISE_BANQUE";

export const TYPES_COMPTE_DE_REMISE_CPT = ["BANQUE", "MICROFINANCE"] as const;
export const MOTIF_IMPAYE_MIN_CPT = 10;
export const MOTIF_IMPAYE_MAX_CPT = 300;
export const PIECES_PAR_REMISE_MAX_CPT = 100;
/** Fenêtre de la reconnaissance automatique : celle des virements internes (GC-4c), non modifiée. */
export const FENETRE_REMISE_JOURS_CPT = 3;

const PREFIXE: Record<GenreCaisseCpt, string> = { CHEQUE: "CHQ-", ESPECES: "ESP-" };
const LIBELLE_NUMERO: Record<GenreCaisseCpt, string> = { CHEQUE: "numéro de chèque", ESPECES: "numéro de reçu" };
const ZERO = BigInt(0);

const reduire = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
export const dateFrCpt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Numéro comparable : sans espaces, en majuscules ; `null` s'il n'est pas utilisable. Les zéros de tête sont gardés. */
export function normaliserNumeroCaisseCpt(valeur: unknown): string | null {
  const n = typeof valeur === "string" ? valeur.replace(/\s+/g, "").toUpperCase() : "";
  return /^[A-Z0-9][A-Z0-9./_-]{0,39}$/.test(n) ? n : null;
}

/** Référence de la ligne d'encaissement : avec le compte, elle porte l'identité RG-04. */
export function referenceCaisseCpt(genre: GenreCaisseCpt, numeroNormalise: string): string {
  return `${PREFIXE[genre]}${numeroNormalise}`;
}

export function messageDoublonCaisseCpt(genre: GenreCaisseCpt, numero: string, compte: string, existant: { reference: string; date: string }): string {
  const quoi = genre === "CHEQUE" ? `Le chèque n° ${numero}` : `Le reçu de caisse n° ${numero}`;
  return `${quoi} est déjà enregistré sur le compte « ${compte} » (${existant.reference}, du ${dateFrCpt(existant.date)}) : il n'est pas saisi une seconde fois.`;
}

/** Une date `AAAA-MM-JJ` réelle. */
export function dateValideCpt(valeur: unknown): valeur is string {
  if (typeof valeur !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return false;
  const d = new Date(`${valeur}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valeur && valeur >= "2000-01-01";
}

export interface ContexteDateCpt {
  /** `AAAA-MM-JJ`. */
  aujourdhui: string;
  /** Mois clôturés, `AAAA-MM`. */
  moisClotures: ReadonlySet<string>;
}

/** Date d'une opération de caisse : réelle, pas dans le futur, dans un mois ouvert (RG-08), jamais avant `pasAvant`. */
export function refusDateOperationCpt(date: unknown, contexte: ContexteDateCpt, pasAvant?: { date: string; message: string }): string | null {
  if (!dateValideCpt(date)) return "La date est obligatoire.";
  if (date > contexte.aujourdhui) return "La date ne peut pas être dans le futur.";
  // Les mois se clôturent dans l'ordre : tout mois antérieur à un mois clôturé est fermé lui aussi.
  if ([...contexte.moisClotures].some((m) => date.slice(0, 7) <= m)) return `Le mois ${date.slice(5, 7)}/${date.slice(0, 4)} est clôturé : aucune écriture ne peut y être ajoutée.`;
  if (pasAvant && date < pasAvant.date) return pasAvant.message;
  return null;
}

export interface SaisieCaisseCpt {
  date: unknown;
  numero: unknown;
  /** Tireur (chèque) ou payeur (espèces). */
  personne: unknown;
  /** Texte saisi ou nombre : toujours réanalysé ici (FCFA, sans décimales). */
  montant: unknown;
  /** Référence saisie par le payeur (numéro de police si connu), facultative. */
  referenceClient?: unknown;
}

export interface ValeursSaisieCaisseCpt {
  date: string;
  numero: string;
  personne: string;
  /** Centimes. */
  montant: bigint;
  referenceClient: string | null;
}

export type ChampSaisieCaisseCpt = keyof ValeursSaisieCaisseCpt;

export function controlerSaisieCaisseCpt(
  genre: GenreCaisseCpt,
  saisie: SaisieCaisseCpt,
  contexte: ContexteDateCpt,
): { ok: true; valeurs: ValeursSaisieCaisseCpt } | { ok: false; message: string; erreurs: Partial<Record<ChampSaisieCaisseCpt, string>> } {
  const erreurs: Partial<Record<ChampSaisieCaisseCpt, string>> = {};
  const refusDate = refusDateOperationCpt(saisie.date, contexte);
  if (refusDate) erreurs.date = refusDate;
  const numero = normaliserNumeroCaisseCpt(saisie.numero);
  if (!numero) erreurs.numero = `Le ${LIBELLE_NUMERO[genre]} est obligatoire (40 caractères au plus : lettres, chiffres, « . / _ - »).`;
  const personne = reduire(saisie.personne);
  if (personne.length < 2 || personne.length > 120) erreurs.personne = `Le ${genre === "CHEQUE" ? "tireur" : "payeur"} est obligatoire (2 à 120 caractères).`;
  const lu = lireMontant(saisie.montant, { devise: "XOF" });
  if (!lu.ok) erreurs.montant = lu.message;
  else if (lu.centimes <= 0) erreurs.montant = "Le montant doit être positif.";
  const referenceClient = reduire(saisie.referenceClient);
  if (referenceClient.length > 100) erreurs.referenceClient = "La référence ne dépasse pas 100 caractères.";
  const premiere = Object.values(erreurs)[0];
  if (premiere || !lu.ok || !numero) return { ok: false, message: premiere ?? "Saisie invalide.", erreurs };
  return { ok: true, valeurs: { date: saisie.date as string, numero, personne, montant: BigInt(lu.centimes), referenceClient: referenceClient || null } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Bordereau de remise (chèques) ou de dépôt (espèces)
// ---------------------------------------------------------------------------------------------------------------------

export interface PieceARemettreCpt {
  /** « Chèque n° 123 » ou « Reçu n° 45 », pour les messages. */
  libelle: string;
  compteId: string;
  genre: GenreCaisseCpt;
  /** `AAAA-MM-JJ` : réception du chèque ou du reçu. */
  date: string;
  /** Statut du chèque ; nul pour des espèces. */
  statutCheque: "RECU" | "REMIS_EN_BANQUE" | "IMPAYE" | null;
  dejaSurBordereau: boolean;
}

export function refusRemiseCpt(
  p: { type: TypeRemiseCpt; compteCaisseId: string; date: unknown },
  pieces: readonly PieceARemettreCpt[],
  contexte: ContexteDateCpt,
): string | null {
  if (pieces.length === 0) return p.type === "CHEQUES" ? "Cochez au moins un chèque." : "Cochez au moins un reçu d'espèces.";
  if (pieces.length > PIECES_PAR_REMISE_MAX_CPT) return `Au plus ${PIECES_PAR_REMISE_MAX_CPT} pièces par bordereau.`;
  const genre: GenreCaisseCpt = p.type === "CHEQUES" ? "CHEQUE" : "ESPECES";
  for (const piece of pieces) {
    if (piece.compteId !== p.compteCaisseId) return `${piece.libelle} n'est pas sur le compte de caisse du bordereau.`;
    if (piece.genre !== genre) return "Un bordereau ne mélange pas les chèques et les espèces.";
    if (piece.dejaSurBordereau || (piece.statutCheque !== null && piece.statutCheque !== "RECU")) return `${piece.libelle} figure déjà sur un bordereau.`;
  }
  const derniere = pieces.reduce((a, b) => (a.date >= b.date ? a : b));
  return refusDateOperationCpt(p.date, contexte, {
    date: derniere.date,
    message: `La remise ne peut pas précéder la réception : ${derniere.libelle} est du ${dateFrCpt(derniere.date)}.`,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Chèque impayé
// ---------------------------------------------------------------------------------------------------------------------

export interface SituationChequeCpt {
  statut: "RECU" | "REMIS_EN_BANQUE" | "IMPAYE";
  rattachementsValides: number;
  /** Propositions du moteur ou confirmations pas encore validées ni rejetées. */
  rattachementsEnCours: number;
  /** Une avance de taxe a été calculée sur cet encaissement (ajout seul : elle ne se retire pas). */
  avanceDeTaxe: boolean;
}

export const MESSAGE_IMPAYE_RATTACHE_CPT =
  "Ce chèque est rattaché à une échéance par un rattachement validé : faites d'abord annuler ce rattachement par une personne qui en a le droit " +
  "(la Direction, écran Rattachements), jamais celle qui l'a validé ou confirmé. Une fois tous ses rattachements validés annulés, marquez le chèque " +
  "impayé ici. Ne saisissez aucune écriture de compensation.";

/** Raison qui interdit de marquer un chèque impayé, ou `null`. Sert au serveur ET au bouton grisé de l'écran. */
export function refusImpayeCpt(s: SituationChequeCpt): string | null {
  if (s.statut === "IMPAYE") return "Ce chèque est déjà impayé.";
  if (s.statut === "RECU") return "Ce chèque n'a pas encore été remis en banque : la banque ne peut pas l'avoir rejeté.";
  if (s.rattachementsValides > 0) return MESSAGE_IMPAYE_RATTACHE_CPT;
  if (s.rattachementsEnCours > 0) {
    return "Un rattachement de ce chèque attend encore une décision : le Responsable Finances le rejette d'abord (écran Rattachements).";
  }
  if (s.avanceDeTaxe) return "Une avance de taxe a été calculée sur cet encaissement et ne se retire pas : l'application ne marque pas ce chèque impayé (question Q36).";
  return null;
}

export function controlerImpayeCpt(
  situation: SituationChequeCpt,
  p: { date: unknown; motif: unknown; dateRemise: string | null },
  contexte: ContexteDateCpt,
): { ok: true; date: string; motif: string } | { ok: false; message: string } {
  const refus = refusImpayeCpt(situation);
  if (refus) return { ok: false, message: refus };
  const motif = reduire(p.motif);
  if (motif.length < MOTIF_IMPAYE_MIN_CPT || motif.length > MOTIF_IMPAYE_MAX_CPT) {
    return { ok: false, message: `Le motif est obligatoire (${MOTIF_IMPAYE_MIN_CPT} à ${MOTIF_IMPAYE_MAX_CPT} caractères).` };
  }
  const refusDate = refusDateOperationCpt(
    p.date,
    contexte,
    p.dateRemise ? { date: p.dateRemise, message: `L'impayé ne peut pas précéder la remise du ${dateFrCpt(p.dateRemise)}.` } : undefined,
  );
  if (refusDate) return { ok: false, message: refusDate };
  return { ok: true, date: p.date as string, motif };
}

export function motifNeutralisationCpt(numero: string, date: string, motif: string): string {
  return `Chèque n° ${numero} impayé le ${dateFrCpt(date)} : ${motif}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validation d'un rattachement par chèque : le relevé fait foi (RG-01, C-60 ; réponse provisoire à Q39)
// ---------------------------------------------------------------------------------------------------------------------

export const MESSAGE_CHEQUE_NON_REMIS_CPT =
  "Ce chèque n'est pas encore sur un bordereau de remise : il se valide une fois la remise retrouvée sur un relevé bancaire importé (la confirmation, elle, reste possible).";
export const MESSAGE_CHEQUE_NON_RETROUVE_CPT =
  "La remise de ce chèque n'est pas encore retrouvée sur un relevé bancaire importé : importez le relevé ou rapprochez la remise depuis « Encaissements », puis validez.";

export const MESSAGE_ESPECES_NON_DEPOSEES_CPT =
  "Ces espèces ne sont pas encore sur un bordereau de dépôt : elles se valident une fois le dépôt retrouvé sur un relevé bancaire importé (la confirmation, elle, reste possible).";
export const MESSAGE_ESPECES_NON_RETROUVEES_CPT =
  "Le dépôt de ces espèces n'est pas encore retrouvé sur un relevé bancaire importé : importez le relevé ou rapprochez le dépôt depuis « Encaissements », puis validez.";

/** Raison qui interdit de VALIDER un rattachement d'un encaissement par chèque, ou `null`. */
export function refusValidationChequeCpt(cheque: { surBordereau: boolean; remiseRetrouvee: boolean }): string | null {
  if (cheque.remiseRetrouvee) return null;
  return cheque.surBordereau ? MESSAGE_CHEQUE_NON_RETROUVE_CPT : MESSAGE_CHEQUE_NON_REMIS_CPT;
}

/** La même règle pour un reçu d'espèces (C-98, réponse provisoire à Q38) : le relevé fait foi. */
export function refusValidationEspecesCpt(recu: { surBordereau: boolean; remiseRetrouvee: boolean }): string | null {
  if (recu.remiseRetrouvee) return null;
  return recu.surBordereau ? MESSAGE_ESPECES_NON_RETROUVEES_CPT : MESSAGE_ESPECES_NON_DEPOSEES_CPT;
}

// ---------------------------------------------------------------------------------------------------------------------
// Remise ↔ ligne du relevé de la banque
// ---------------------------------------------------------------------------------------------------------------------

export type EtatRemiseCpt = "RETROUVEE" | "EN_ATTENTE" | "NON_RETROUVEE";

/** Non retrouvée = aucune ligne de relevé appariée, `delaiJours` jours ou plus après la remise (seuil inclus). */
export function etatRemiseCpt(remise: { date: string; retrouvee: boolean }, aujourdhui: string, delaiJours: number): { etat: EtatRemiseCpt; age: number } {
  const age = remise.date >= aujourdhui ? 0 : ecartJours(remise.date, aujourdhui);
  if (remise.retrouvee) return { etat: "RETROUVEE", age };
  return { etat: age >= delaiJours ? "NON_RETROUVEE" : "EN_ATTENTE", age };
}

export interface RemiseAApparierCpt {
  reference: string;
  date: string;
  /** Centimes. */
  total: bigint;
  compteCaisseId: string;
}

/**
 * Ordre inverse (le relevé de la banque est importé AVANT la saisie de la remise) : le débit de caisse est confronté aux crédits encore
 * libres de la banque avec la règle de GC-4c (`reconnaitreLignesReleve` : même montant, 3 jours, une seule contrepartie la plus
 * proche). Une autre remise en attente du même montant qui pourrait réclamer la même ligne rend l'appariement ambigu.
 */
export function apparierRemiseCpt(
  remise: RemiseAApparierCpt,
  creditsLibres: readonly Omit<ContrepartieVirement, "sens">[],
  autresRemisesEnAttente: readonly { date: string; total: bigint }[],
): { contrepartieId: string | null; ambigu: boolean } {
  const [r] = reconnaitreLignesReleve(
    [
      {
        numeroLigne: 1,
        reference: remise.reference,
        dateValeur: remise.date,
        montant: -remise.total,
        frais: null,
        net: null,
        typeSource: null,
        payeur: null,
        telephone: null,
        referenceClient: null,
        libelle: null,
        sessionPaiement: null,
      },
    ],
    {
      compteId: remise.compteCaisseId,
      referencesExistantes: new Set<string>(),
      contreparties: creditsLibres.map((c) => ({ ...c, sens: "ENTREE" as const })),
      fenetreJoursVirement: FENETRE_REMISE_JOURS_CPT,
    },
  );
  if (r.raison !== "VIREMENT_APPARIE" || !r.contrepartieId) return { contrepartieId: null, ambigu: r.signalements.some((s) => s.code === "VIREMENT_AMBIGU") };
  const choisie = creditsLibres.find((c) => c.id === r.contrepartieId)!;
  const disputee = autresRemisesEnAttente.some((a) => a.total === choisie.montant && ecartJours(a.date, choisie.dateValeur) <= FENETRE_REMISE_JOURS_CPT);
  return disputee ? { contrepartieId: null, ambigu: true } : { contrepartieId: choisie.id, ambigu: false };
}

export interface ChequeNonRetrouveCpt {
  /** `AAAA-MM-JJ`. */
  dateReception: string;
  /** Centimes. */
  montant: bigint;
  /** Bordereau saisi, s'il y en a un. */
  remise: { compteBanqueId: string; date: string; total: bigint } | null;
}

/**
 * Cette ligne de relevé peut-elle être le crédit en banque d'un chèque dont la remise n'est pas encore retrouvée ? Crédit d'un compte
 * de banque ou de microfinance ; avec un bordereau : la banque de la remise, au plus tôt 3 jours avant sa date, pour le total du
 * bordereau ou le montant du chèque ; sans bordereau saisi : le montant du chèque, à partir de sa réception.
 */
export function estLigneBancaireDuChequeCpt(
  ligne: { compteId: string; compteType: string; typeFlux: string; dateValeur: string; montant: bigint },
  cheque: ChequeNonRetrouveCpt,
): boolean {
  if (ligne.typeFlux !== "ENCAISSEMENT" || !(TYPES_COMPTE_DE_REMISE_CPT as readonly string[]).includes(ligne.compteType)) return false;
  const r = cheque.remise;
  if (!r) return ligne.montant === cheque.montant && ligne.dateValeur >= cheque.dateReception;
  if (ligne.compteId !== r.compteBanqueId) return false;
  if (ligne.dateValeur < r.date && ecartJours(ligne.dateValeur, r.date) > FENETRE_REMISE_JOURS_CPT) return false;
  return ligne.montant === r.total || ligne.montant === cheque.montant;
}

export function messageLigneCouverteCpt(numero: string, surBordereau: boolean, genre: GenreCaisseCpt = "CHEQUE"): string {
  const cheque = genre === "CHEQUE";
  const quoi = cheque ? `du chèque n° ${numero}` : `du dépôt des espèces, reçu n° ${numero}`;
  const geste = surBordereau
    ? "rapprochez la remise depuis « Encaissements »"
    : cheque
      ? "saisissez la remise du chèque depuis « Encaissements »"
      : "saisissez le dépôt des espèces depuis « Encaissements »";
  const sienne = cheque ? "le rattachement du chèque" : "le rattachement des espèces";
  return `Cette ligne de banque peut être le crédit ${quoi}, déjà rattaché à cette échéance : la prime serait comptée deux fois. Si c'est le même argent, rejetez ce rattachement et ${geste} ; sinon rejetez d'abord ${sienne}.`;
}

export interface LigneBanqueCandidateCpt {
  compteId: string;
  typeFlux: string;
  statut: string;
  dateValeur: string;
  /** Centimes. */
  montant: bigint;
  resteARattacher: bigint;
  montantPasUnePrime: bigint;
  /** Rattachements proposés, confirmés ou validés. */
  rattachementsVivants: number;
  avanceDeTaxe: boolean;
}

/** Rapprochement À LA MAIN d'une remise avec une ligne de relevé : raison du refus, ou `null`. Le montant doit être exact. */
export function refusRapprochementRemiseCpt(
  remise: { compteBanqueId: string; total: bigint; date: string; retrouvee: boolean },
  ligne: LigneBanqueCandidateCpt,
): string | null {
  if (remise.retrouvee) return "Cette remise est déjà retrouvée sur un relevé.";
  if (ligne.compteId !== remise.compteBanqueId) return "Cette ligne n'est pas sur le compte de banque de la remise.";
  if (ligne.montant !== remise.total) return "Le montant de la ligne est différent du total de la remise.";
  if (ligne.typeFlux !== "ENCAISSEMENT") return "Cette ligne n'est pas un crédit en attente.";
  if (ecartJours(ligne.dateValeur, remise.date) > FENETRE_REMISE_JOURS_CPT && ligne.dateValeur < remise.date) {
    return `La banque ne peut pas avoir crédité la remise plus de ${FENETRE_REMISE_JOURS_CPT} jours avant sa date.`;
  }
  if (ligne.rattachementsVivants > 0) {
    return "Cette ligne porte un rattachement : si elle est la remise, la prime serait comptée deux fois. Le rattachement proposé ou confirmé se rejette d'abord ; un rattachement validé s'annule d'abord (la Direction, écran Rattachements).";
  }
  if (ligne.statut !== "A_RATTACHER" || ligne.resteARattacher !== ligne.montant || ligne.montantPasUnePrime !== ZERO) {
    return "Cette ligne a déjà été classée en tout ou partie.";
  }
  if (ligne.avanceDeTaxe) return "Une avance de taxe a été calculée sur cette ligne : elle ne peut plus devenir un virement interne (question Q36).";
  return null;
}
