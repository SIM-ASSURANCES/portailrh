import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { debiteurDuContratCpt, declarationEcheanceCpt, syntheseContratCreanceCpt, type SyntheseContratCreanceCpt } from "./cptCreances";
import { enCentimesEcheancier } from "./cptEcheancier";
import type { BaseConventionCpt, FaitGenerateurCpt, ModeReglementCpt, NatureRemunerationCpt } from "./cptReferentiels";
import { etatHonorairesCpt, type EtatHonorairesCpt } from "./cptHonoraires";
import {
  beneficiaireConventionCpt,
  contratALaDateCpt,
  lignesContratCpt,
  payeDecideEnUneFoisCpt,
  soldesParNatureCpt,
  trierLignesRemunerationCpt,
  type ConflitConventionCpt,
  type ContratRemunerationCpt,
  type ConventionRemunerationCpt,
  type DecisionModeCpt,
  type LigneEnregistreeCpt,
  type LigneRemunerationCalculeeCpt,
  type SoldeNatureCpt,
} from "./cptRemuneration";
import { regleApresDateCpt, type ValidationDateeCpt } from "./cptAnnulationRattachement";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Chargement de la rémunération d'un partenaire (lot GC-9c) : LECTURE SEULE. Les lignes viennent du moteur `cptRemuneration.ts`
 * (conventions par `conventionEnVigueurCpt`), l'encaissé de `montantRegle` (rattachements VALIDÉS, RG-01), le reste dû et
 * l'ancienneté du client de `cptCreances.ts`. Calcul en mémoire sur les contrats concernés par les conventions du partenaire
 * (même limite que l'état des créances, C-20).
 */
export type RemunerationDbCpt = Pick<
  PrismaClient,
  "cptPartenaire" | "cptConvention" | "cptContrat" | "cptLigneRemuneration" | "cptDecisionModeRemuneration" | "cptRattachement" | "cptPeriode"
>;

const ZERO = BigInt(0);
/** Decimal SIGNÉ → centimes : une reprise de compensation est négative, elle ne doit jamais être lue comme zéro. */
export function centimesSignesRemunerationCpt(d: { toFixed(n: number): string } | null | undefined): bigint {
  if (!d) return ZERO;
  const t = d.toFixed(2);
  const negatif = t.startsWith("-");
  const c = enCentimesEcheancier(negatif ? t.slice(1) : t);
  if (c === null) throw new Error(`Montant illisible en base : ${t}.`);
  return negatif ? -c : c;
}
const jour = (d: Date) => d.toISOString().slice(0, 10);

export const SELECT_CONTRAT_REMUNERATION_CPT = {
  id: true,
  creeAt: true,
  numPolice: true,
  statut: true,
  abandonneLe: true,
  declarePaye: true,
  dateEffet: true,
  partenaireApporteurId: true,
  produit: { select: { code: true } },
  client: { select: { id: true, nom: true } },
  partenaireApporteur: { select: { id: true, nom: true, estClient: true } },
  echeances: {
    select: {
      id: true,
      creeAt: true,
      rang: true,
      datePrevue: true,
      etat: true,
      abandonneeLe: true,
      periodeEffet: true,
      acteId: true,
      acte: { select: { type: true, date: true, declarePaye: true } },
      remplaceEcheanceId: true,
      primeHt: true,
      accessoires: true,
      primeTtc: true,
      montantDu: true,
      montantRegle: true,
    },
  },
} satisfies Prisma.CptContratSelect;

type ContratLu = Prisma.CptContratGetPayload<{ select: typeof SELECT_CONTRAT_REMUNERATION_CPT }>;

/** Contrat sous la forme que lit le moteur. Avec `aLaDate` : tel qu'il était ce jour-là (`regleApres` : encaissé validé depuis). */
export function versContratRemunerationCpt(
  c: ContratLu,
  aLaDate: string | null = null,
  regleApres: ReadonlyMap<string, bigint> = new Map(),
  aGarder: ReadonlySet<string> = new Set(),
): ContratRemunerationCpt {
  const contrat = {
    id: c.id,
    numPolice: c.numPolice,
    statut: c.statut as string,
    abandonneLe: c.abandonneLe ? jour(c.abandonneLe) : null,
    produitCode: c.produit.code,
    apporteurId: c.partenaireApporteurId,
    dateEffet: jour(c.dateEffet),
    echeances: c.echeances.map((e) => ({
      abandonneeLe: e.abandonneeLe ? jour(e.abandonneeLe) : null,
      periodeEffet: e.periodeEffet ? jour(e.periodeEffet) : null,
      acteId: e.acteId,
      acteLe: e.acte ? jour(e.acte.date) : null,
      remplaceEcheanceId: e.remplaceEcheanceId,
      regleApres: regleApres.get(e.id) ?? ZERO,
      id: e.id,
      rang: e.rang,
      datePrevue: jour(e.datePrevue),
      etat: e.etat,
      primeHt: centimesSignesRemunerationCpt(e.primeHt),
      accessoires: centimesSignesRemunerationCpt(e.accessoires),
      primeTtc: centimesSignesRemunerationCpt(e.primeTtc),
      montantDu: centimesSignesRemunerationCpt(e.montantDu),
      montantRegle: centimesSignesRemunerationCpt(e.montantRegle),
    })),
  };
  return aLaDate ? contratALaDateCpt(contrat, aLaDate, aGarder) : contrat;
}

function syntheseDe(c: ContratLu, aujourdhui: string): SyntheseContratCreanceCpt {
  return syntheseContratCreanceCpt(
    {
      statut: c.statut,
      declarePaye: c.declarePaye,
      echeances: c.echeances.map((e) => ({
        rang: e.rang,
        etat: e.etat,
        datePrevue: jour(e.datePrevue),
        montantDu: e.montantDu.toString(),
        montantRegle: e.montantRegle.toString(),
        ...declarationEcheanceCpt(e),
      })),
    },
    aujourdhui,
  );
}

/** Conventions de tout partenaire dont au moins une convention désigne ce bénéficiaire (la sélection doit voir toutes les siennes). */
async function conventionsDuBeneficiaire(db: RemunerationDbCpt, partenaireId: string, conventionsFigees: readonly string[]): Promise<ConventionRemunerationCpt[]> {
  const pointent = await db.cptConvention.findMany({
    where: { OR: [{ beneficiaireId: partenaireId }, { beneficiaireId: null, partenaireId }, { id: { in: [...conventionsFigees] } }] },
    select: { partenaireId: true },
  });
  const partenaires = [...new Set(pointent.map((c) => c.partenaireId))];
  return chargerConventionsRemunerationCpt(db, partenaires);
}

/** Conventions (de ces partenaires, ou toutes) sous la forme que lit le moteur. */
export async function chargerConventionsRemunerationCpt(db: Pick<RemunerationDbCpt, "cptConvention">, partenaireIds?: readonly string[]): Promise<ConventionRemunerationCpt[]> {
  const lues = await db.cptConvention.findMany({ where: partenaireIds ? { partenaireId: { in: [...partenaireIds] } } : {}, include: { produit: { select: { code: true } } } });
  return lues.map((c) => ({
    id: c.id,
    partenaireId: c.partenaireId,
    produitCode: c.produitCode,
    nature: c.nature as NatureRemunerationCpt,
    apporteurId: c.apporteurId,
    beneficiaireId: c.beneficiaireId,
    taux: c.taux.toFixed(6),
    base: c.base as BaseConventionCpt,
    faitGenerateur: c.faitGenerateur as FaitGenerateurCpt,
    modeReglement: c.modeReglement as ModeReglementCpt,
    dateEffet: jour(c.dateEffet),
    dateFin: c.dateFin ? jour(c.dateFin) : null,
  }));
}

/** Filtre des contrats qu'une convention désignant ce bénéficiaire peut concerner (le moteur tranche ensuite). */
function filtreContratsConcernes(conventions: readonly ConventionRemunerationCpt[], partenaireId: string): Prisma.CptContratWhereInput[] {
  const filtres = new Map<string, Prisma.CptContratWhereInput>();
  for (const c of conventions) {
    if (beneficiaireConventionCpt(c) !== partenaireId) continue;
    const apporteur = c.apporteurId ?? (c.nature === "HONORAIRES" ? null : c.partenaireId);
    const where: Prisma.CptContratWhereInput = {
      ...(c.produitCode ? { produit: { code: c.produitCode } } : {}),
      ...(apporteur ? { partenaireApporteurId: apporteur } : {}),
    };
    filtres.set(`${c.produitCode ?? "*"}|${apporteur ?? "*"}`, where);
  }
  return [...filtres.values()];
}

/** Premier instant APRÈS le jour demandé (les horodatages de saisie sont comparés à lui). */
const lendemain = (au: string) => new Date(new Date(`${au}T00:00:00.000Z`).getTime() + 86_400_000);

/**
 * Lignes figées et leur payé. Avec `aLaDate` (C-43), seules les opérations DATÉES au plus tard ce jour-là comptent : un règlement par
 * sa date, une compensation par son jour de saisie, une réimputation par sa date ; une annulation postérieure n'a pas encore eu lieu.
 */
export async function chargerLignesEnregistreesCpt(db: RemunerationDbCpt, partenaireId: string, aLaDate: string | null = null): Promise<LigneEnregistreeCpt[]> {
  const jourLimite = aLaDate ? new Date(`${aLaDate}T00:00:00.000Z`) : null;
  // Opération active : jamais annulée, ou annulée après la date demandée.
  const active = jourLimite ? { OR: [{ annulation: null }, { annulation: { is: { date: { gt: jourLimite } } } }] } : { annulation: null };
  const lignes = await db.cptLigneRemuneration.findMany({
    where: { partenaireBeneficiaireId: partenaireId },
    select: {
      id: true,
      contratId: true,
      echeanceId: true,
      nature: true,
      conventionId: true,
      du: true,
      // Une opération annulée (C-38) ne compte plus nulle part : ses affectations restent en base mais ne sont pas lues.
      affectationsReglement: {
        where: { reglement: { ...active, ...(jourLimite ? { date: { lte: jourLimite } } : {}) } },
        select: { montant: true, reglement: { select: { modeDerogation: true, creeAt: true } } },
      },
      affectationsCompensation: { where: { compensation: { ...active, ...(aLaDate ? { creeAt: { lt: lendemain(aLaDate) } } : {}) } }, select: { montant: true } },
      // Réimputations de trop-versé (C-42) : un règlement sans argent qui circule, il compte dans le payé.
      affectationsReimputation: {
        where: jourLimite ? { recuperation: { date: { lte: jourLimite } } } : {},
        select: { montant: true, recuperation: { select: { creeAt: true } } },
      },
    },
  });
  return lignes.map((l) => {
    const reglements = l.affectationsReglement.map((a) => ({
      montant: centimesSignesRemunerationCpt(a.montant),
      derogation: a.reglement.modeDerogation as ModeReglementCpt | null,
      creeAt: a.reglement.creeAt.toISOString(),
    }));
    const reimputations = l.affectationsReimputation.map((a) => ({ montant: centimesSignesRemunerationCpt(a.montant), derogation: null, creeAt: a.recuperation.creeAt.toISOString() }));
    const versements = [...reglements, ...reimputations];
    let paye = versements.reduce((s, a) => s + a.montant, ZERO);
    for (const a of l.affectationsCompensation) paye += centimesSignesRemunerationCpt(a.montant);
    const payeEnUneFois = payeDecideEnUneFoisCpt(versements);
    return {
      id: l.id,
      contratId: l.contratId,
      echeanceId: l.echeanceId,
      beneficiaireId: partenaireId,
      nature: l.nature as NatureRemunerationCpt,
      conventionId: l.conventionId,
      du: centimesSignesRemunerationCpt(l.du),
      paye,
      // Une reprise (compensation) ne laisse pas « en une fois » ce qui n'est plus payé.
      payeEnUneFois: payeEnUneFois < paye ? payeEnUneFois : paye,
    };
  });
}

export interface ContratRemunereInfoCpt {
  numPolice: string;
  clientNom: string;
  synthese: SyntheseContratCreanceCpt;
}

/** Quatrième solde : ce que le partenaire DOIT quand il paie pour ses clients (C-20), jamais compensé avec sa rémunération. */
export interface CreancePartenaireCpt {
  estClient: boolean;
  resteDu: bigint;
  resteEchu: bigint;
  resteEnRetard: bigint;
  depuisLe: string | null;
  joursAnciennete: number | null;
  nbContrats: number;
}

export interface RemunerationPartenaireCpt {
  partenaire: { id: string; nom: string; estClient: boolean; estGestionnaire: boolean };
  lignes: LigneRemunerationCalculeeCpt[];
  conflits: ConflitConventionCpt[];
  soldes: Record<NatureRemunerationCpt, SoldeNatureCpt>;
  creance: CreancePartenaireCpt;
  honoraires: EtatHonorairesCpt;
  contrats: Map<string, ContratRemunereInfoCpt>;
}

async function chargerCreancePartenaire(db: RemunerationDbCpt, partenaire: { id: string; estClient: boolean }, aujourdhui: string): Promise<CreancePartenaireCpt> {
  const vide: CreancePartenaireCpt = { estClient: partenaire.estClient, resteDu: ZERO, resteEchu: ZERO, resteEnRetard: ZERO, depuisLe: null, joursAnciennete: null, nbContrats: 0 };
  if (!partenaire.estClient) return vide;
  const contrats = await db.cptContrat.findMany({ where: { partenaireApporteurId: partenaire.id, statut: { not: "ANNULE" } }, select: SELECT_CONTRAT_REMUNERATION_CPT });
  return contrats.reduce((total, c) => {
    if (debiteurDuContratCpt({ client: c.client, apporteur: c.partenaireApporteur }).type !== "PARTENAIRE") return total;
    const s = syntheseDe(c, aujourdhui);
    if (s.resteDu === ZERO) return total;
    const plusAncien = s.depuisLe !== null && (total.depuisLe === null || s.depuisLe < total.depuisLe);
    return {
      ...total,
      resteDu: total.resteDu + s.resteDu,
      resteEchu: total.resteEchu + s.resteEchu,
      resteEnRetard: total.resteEnRetard + s.resteEnRetard,
      depuisLe: plusAncien ? s.depuisLe : total.depuisLe,
      joursAnciennete: plusAncien ? s.joursAnciennete : total.joursAnciennete,
      nbContrats: total.nbContrats + 1,
    };
  }, vide);
}

/** Partenaires concernés par la rémunération : désignés par une convention, déjà réglés, ou payant pour leurs clients. */
export async function listerPartenairesRemuneresCpt(db: RemunerationDbCpt): Promise<{ id: string; nom: string }[]> {
  return db.cptPartenaire.findMany({
    where: {
      OR: [
        { conventions: { some: { beneficiaireId: null } } },
        { conventionsBeneficiaire: { some: {} } },
        { lignesRemuneration: { some: {} } },
        { estClient: true },
      ],
    },
    select: { id: true, nom: true },
    orderBy: { nom: "asc" },
  });
}

/**
 * Écart de l'encaissé de chaque échéance entre aujourd'hui et le jour demandé (`regleApresDateCpt`) : validations postérieures à retirer,
 * annulations postérieures (C-83) à remettre, pour que le relevé d'une période passée ne change pas.
 */
async function chargerRegleApres(db: Pick<PrismaClient, "cptRattachement">, echeanceIds: readonly string[], au: string): Promise<Map<string, bigint>> {
  if (echeanceIds.length === 0) return new Map();
  const lus = await db.cptRattachement.findMany({
    where: { echeanceId: { in: [...echeanceIds] }, statut: "VALIDE", OR: [{ valideAt: { gte: lendemain(au) } }, { annulation: { date: { gt: new Date(`${au}T00:00:00.000Z`) } } }] },
    select: { echeanceId: true, montant: true, valideAt: true, annulation: { select: { date: true } } },
  });
  const parEcheance = new Map<string, ValidationDateeCpt[]>();
  for (const r of lus) {
    const liste = parEcheance.get(r.echeanceId) ?? [];
    liste.push({ montant: centimesSignesRemunerationCpt(r.montant), valideLe: r.valideAt!.toISOString().slice(0, 10), annuleLe: r.annulation ? r.annulation.date.toISOString().slice(0, 10) : null });
    parEcheance.set(r.echeanceId, liste);
  }
  return new Map([...parEcheance].map(([id, liste]) => [id, regleApresDateCpt(liste, au)]));
}

/** Instant de la clôture du mois de ce jour, `null` s'il n'est pas clôturé. */
async function instantClotureCpt(db: Pick<PrismaClient, "cptPeriode">, jourDemande: string): Promise<Date | null> {
  // La première clôture qui a fermé ce mois (la sienne, ou celle d'un mois postérieur).
  const periode = await db.cptPeriode.findFirst({ where: { mois: { gte: new Date(`${jourDemande.slice(0, 7)}-01T00:00:00.000Z`) }, statut: "CLOTUREE" }, orderBy: { mois: "asc" }, select: { clotureeAt: true } });
  return periode?.clotureeAt ?? null;
}

/**
 * `null` si le partenaire n'existe pas. `aLaDate` (jour passé, C-43) : la rémunération TELLE QU'ELLE ÉTAIT ce jour-là (primes
 * abandonnées, encaissé, opérations et décisions de mode datés au plus tard ce jour). Sans elle : la situation d'aujourd'hui.
 */
export async function chargerRemunerationPartenaireCpt(
  db: RemunerationDbCpt,
  partenaireId: string,
  aujourdhui: string,
  aLaDate: string | null = null,
): Promise<RemunerationPartenaireCpt | null> {
  const partenaire = await db.cptPartenaire.findUnique({ where: { id: partenaireId }, select: { id: true, nom: true, estClient: true, estGestionnaire: true } });
  if (!partenaire) return null;
  const enregistrees = await chargerLignesEnregistreesCpt(db, partenaireId, aLaDate);
  // GC-10 10b : le relevé d'une période CLÔTURÉE ignore ce qui a été saisi après la clôture (contrats, échéances, conventions) ; ce qui
  // a déjà donné lieu à un versement reste.
  const saisieAvant = aLaDate ? await instantClotureCpt(db, aLaDate) : null;
  const figees = new Set(enregistrees.map((l) => l.conventionId));
  const tardives = saisieAvant ? new Set((await db.cptConvention.findMany({ where: { creeAt: { gt: saisieAvant } }, select: { id: true } })).map((c) => c.id)) : new Set<string>();
  const [toutesConventions, decisionsLues, creance] = await Promise.all([
    conventionsDuBeneficiaire(db, partenaireId, enregistrees.map((l) => l.conventionId)),
    db.cptDecisionModeRemuneration.findMany({ where: { partenaireId, ...(aLaDate ? { creeAt: { lt: lendemain(aLaDate) } } : {}) }, select: { contratId: true, partenaireId: true, nature: true, mode: true, creeAt: true } }),
    chargerCreancePartenaire(db, partenaire, aujourdhui),
  ]);
  const conventions = toutesConventions.filter((c) => !tardives.has(c.id) || figees.has(c.id));
  const decisions: DecisionModeCpt[] = decisionsLues.map((d) => ({
    contratId: d.contratId,
    beneficiaireId: d.partenaireId,
    nature: d.nature as NatureRemunerationCpt,
    mode: d.mode as ModeReglementCpt,
    decideAt: d.creeAt.toISOString(),
  }));

  const filtres: Prisma.CptContratWhereInput[] = filtreContratsConcernes(conventions, partenaireId);
  const figes = [...new Set(enregistrees.map((l) => l.contratId))];
  if (figes.length > 0) filtres.push({ id: { in: figes } });
  const lus = filtres.length > 0 ? await db.cptContrat.findMany({ where: { OR: filtres }, select: SELECT_CONTRAT_REMUNERATION_CPT }) : [];
  const versees = new Set(enregistrees.filter((l) => l.paye !== ZERO).map((l) => l.echeanceId));
  const contratsLus = !saisieAvant
    ? lus
    : lus
        .map((c) => ({ ...c, echeances: c.echeances.filter((e) => e.creeAt <= saisieAvant || versees.has(e.id)) }))
        .filter((c) => c.creeAt <= saisieAvant || c.echeances.some((e) => versees.has(e.id)));

  const regleApres = aLaDate ? await chargerRegleApres(db, contratsLus.flatMap((c) => c.echeances.map((e) => e.id)), aLaDate) : new Map<string, bigint>();
  // Échéances déjà touchées par un versement à la date demandée : jamais retirées du relevé de cette date.
  const aGarder = versees;
  const lignes: LigneRemunerationCalculeeCpt[] = [];
  const conflits: ConflitConventionCpt[] = [];
  const contrats = new Map<string, ContratRemunereInfoCpt>();
  for (const c of contratsLus) {
    const r = lignesContratCpt({ contrat: versContratRemunerationCpt(c, aLaDate, regleApres, aGarder), conventions, enregistrees, decisions });
    const siennes = r.lignes.filter((l) => l.beneficiaireId === partenaireId);
    conflits.push(...r.conflits.filter((x) => x.beneficiaireId === partenaireId));
    if (siennes.length === 0) continue;
    lignes.push(...siennes);
    contrats.set(c.id, { numPolice: c.numPolice, clientNom: c.client.nom, synthese: syntheseDe(c, aujourdhui) });
  }
  const triees = trierLignesRemunerationCpt(lignes);
  return {
    partenaire,
    lignes: triees,
    conflits: conflits.sort((a, b) => a.numPolice.localeCompare(b.numPolice)),
    soldes: soldesParNatureCpt(triees),
    creance,
    honoraires: etatHonorairesCpt(triees, contrats),
    contrats,
  };
}
