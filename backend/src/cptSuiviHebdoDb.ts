import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { chargerParametresCpt, seuilsRelance } from "./cptParametres";
import {
  ageEnJoursCpt,
  dateLimiteAgeCpt,
  declarationAProuverCpt,
  debutAnneeCpt,
  ecartTechniqueReelCpt,
  FILTRES_SUIVI_VIDES_CPT,
  TAILLE_PAGE_SUIVI_CPT,
  type EcartTechniqueReelCpt,
  type FiltresSuiviCpt,
  type SeuilsPaliersCpt,
} from "./cptSuiviHebdo";

/**
 * Accès base du contrôle hebdomadaire (lot GC-6) : LECTURE SEULE. Les deux listes de travail, leurs compteurs (indicateurs de
 * l'écran, lot GC-6c) et la sélection des lignes à relancer (GC-6b) passent TOUS par les deux filtres `where` ci-dessous : un
 * compteur et sa liste ne peuvent donc jamais diverger. Règles et âge : `cptSuiviHebdo.ts`.
 */
export type SuiviHebdoDbCpt = Pick<PrismaClient, "cptEncaissement" | "cptContrat" | "cptCompte" | "cptPartenaire" | "cptRattachement" | "cptParametre">;

const jourEnDate = (jour: string) => new Date(`${jour}T00:00:00Z`);

/**
 * Encaissements sans contrat : un crédit dont une part reste à rattacher. `A_RATTACHER` est le statut du rapprochement (GC-5) : il ne
 * passe à `SOLDE` qu'à la VALIDATION d'un rattachement (RG-01), donc une proposition seulement faite ou confirmée laisse la ligne ici.
 * `ageMinJours` : au moins ce nombre de jours depuis la date de valeur.
 */
export function encaissementsSansContratWhere(filtres: FiltresSuiviCpt, maintenant: Date, ageMinJours?: number): Prisma.CptEncaissementWhereInput {
  const fin = [filtres.au, ageMinJours !== undefined ? dateLimiteAgeCpt(maintenant, ageMinJours) : null].filter((j): j is string => j !== null).sort()[0];
  return {
    typeFlux: "ENCAISSEMENT",
    statut: "A_RATTACHER",
    resteARattacher: { gt: 0 },
    ...(filtres.compteId ? { compteId: filtres.compteId } : {}),
    ...(filtres.du || fin ? { dateValeur: { ...(filtres.du ? { gte: jourEnDate(filtres.du) } : {}), ...(fin ? { lte: jourEnDate(fin) } : {}) } } : {}),
  };
}

const RATTACHEMENT_VIVANT: Prisma.CptRattachementWhereInput = { statut: { in: ["PROPOSE", "CONFIRME", "VALIDE"] } };

/**
 * Contrats déclarés payés sans encaissement : la production dit « payé » (`declarePaye`) et aucune échéance du contrat n'a de
 * rattachement proposé, confirmé ou validé (un rattachement REJETÉ ne compte pas). Un contrat annulé est écarté : il n'a jamais été
 * en vigueur. La date d'âge est la date de paiement déclarée, à défaut la date de création du contrat (import) ; pour le paiement
 * déclaré sur la ligne d'un acte, sa propre date quand elle est enregistrée (C-82).
 */
export function contratsSansEncaissementWhere(filtres: FiltresSuiviCpt, maintenant: Date, ageMinJours?: number): Prisma.CptContratWhereInput {
  const fin = [filtres.au, ageMinJours !== undefined ? dateLimiteAgeCpt(maintenant, ageMinJours) : null].filter((j): j is string => j !== null).sort()[0];
  // La période porte sur la date d'âge : celle du contrat, et pour un acte la sienne (à défaut celle du contrat).
  const conditions: Prisma.CptContratWhereInput[] = [];
  const conditionsActe: Prisma.CptEcheanceWhereInput[] = [];
  if (filtres.du) {
    const duContrat: Prisma.CptContratWhereInput = { OR: [{ datePaiementDeclaree: { gte: jourEnDate(filtres.du) } }, { datePaiementDeclaree: null, creeAt: { gte: jourEnDate(filtres.du) } }] };
    conditions.push(duContrat);
    conditionsActe.push({ OR: [{ acte: { datePaiementDeclaree: { gte: jourEnDate(filtres.du) } } }, { acte: { datePaiementDeclaree: null }, contrat: duContrat }] });
  }
  if (fin) {
    const apresFin = new Date(jourEnDate(fin).getTime() + 86_400_000);
    const auContrat: Prisma.CptContratWhereInput = { OR: [{ datePaiementDeclaree: { lte: jourEnDate(fin) } }, { datePaiementDeclaree: null, creeAt: { lt: apresFin } }] };
    conditions.push(auContrat);
    conditionsActe.push({ OR: [{ acte: { datePaiementDeclaree: { lte: jourEnDate(fin) } } }, { acte: { datePaiementDeclaree: null }, contrat: auContrat }] });
  }
  return {
    statut: { not: "ANNULE" },
    ...(filtres.partenaireId ? { partenaireApporteurId: filtres.partenaireId } : {}),
    ...(filtres.branche ? { produit: { branche: filtres.branche } } : {}),
    OR: [
      // Contrat déclaré payé à sa création, sans aucun rattachement.
      { declarePaye: true, echeances: { none: { rattachements: { some: RATTACHEMENT_VIVANT } } }, AND: conditions },
      // Prime ajoutée par un acte dont la ligne la déclarait payée, sans rattachement sur cette échéance (GC-3d).
      { echeances: { some: { etat: { not: "ANNULEE" }, acte: { declarePaye: true }, rattachements: { none: RATTACHEMENT_VIVANT }, AND: conditionsActe } } },
    ],
  };
}

/** Ce qu'il faut lire d'un contrat de la liste pour son âge et sa référence (`declarationAProuverCpt`). */
export const SELECTION_DECLARATIONS_CONTRAT_CPT = {
  declarePaye: true,
  datePaiementDeclaree: true,
  referencePaiementDeclaree: true,
  creeAt: true,
  echeances: {
    select: {
      etat: true,
      acte: { select: { declarePaye: true, datePaiementDeclaree: true, referencePaiementDeclaree: true } },
      rattachements: { where: RATTACHEMENT_VIVANT, select: { id: true }, take: 1 },
    },
  },
} satisfies Prisma.CptContratSelect;

export function declarationDuContratLuCpt(c: Prisma.CptContratGetPayload<{ select: typeof SELECTION_DECLARATIONS_CONTRAT_CPT }>) {
  return declarationAProuverCpt({
    datePaiementDeclaree: c.datePaiementDeclaree,
    referencePaiementDeclaree: c.referencePaiementDeclaree,
    creeAt: c.creeAt,
    declarationContrat: c.declarePaye && c.echeances.every((e) => e.rattachements.length === 0),
    actes: c.echeances.flatMap((e) => (e.etat !== "ANNULEE" && e.acte?.declarePaye && e.rattachements.length === 0 ? [e.acte] : [])),
  });
}

export interface LigneEncaissementSansContratCpt {
  id: string;
  reference: string;
  compteLibelle: string;
  dateValeur: Date;
  age: number;
  payeur: string | null;
  telephone: string | null;
  referenceClient: string | null;
  montant: string;
  resteARattacher: string;
  /** Une proposition de rattachement attend déjà une confirmation ou une validation. */
  propositionEnCours: boolean;
}

export interface LigneContratSansEncaissementCpt {
  id: string;
  numPolice: string;
  clientId: string;
  clientNom: string;
  partenaireNom: string | null;
  produitLibelle: string;
  branche: string;
  referencePaiementDeclaree: string | null;
  datePaiement: Date;
  /** `true` quand la date d'âge est la date d'import du contrat (aucune date de paiement déclarée). */
  dateParDefaut: boolean;
  age: number;
  primeTtc: string;
}

export async function listerEncaissementsSansContratCpt(
  db: SuiviHebdoDbCpt,
  filtres: FiltresSuiviCpt,
  maintenant: Date,
  page: number
): Promise<{ total: number; lignes: LigneEncaissementSansContratCpt[] }> {
  const where = encaissementsSansContratWhere(filtres, maintenant);
  const [total, lignes] = await Promise.all([
    db.cptEncaissement.count({ where }),
    db.cptEncaissement.findMany({
      where,
      orderBy: [{ dateValeur: "asc" }, { reference: "asc" }],
      skip: (page - 1) * TAILLE_PAGE_SUIVI_CPT,
      take: TAILLE_PAGE_SUIVI_CPT,
      select: {
        id: true,
        reference: true,
        dateValeur: true,
        payeur: true,
        telephone: true,
        referenceClient: true,
        montant: true,
        resteARattacher: true,
        compte: { select: { libelle: true } },
        rattachements: { where: { statut: { in: ["PROPOSE", "CONFIRME"] } }, select: { id: true }, take: 1 },
      },
    }),
  ]);
  return {
    total,
    lignes: lignes.map((e) => ({
      id: e.id,
      reference: e.reference,
      compteLibelle: e.compte.libelle,
      dateValeur: e.dateValeur,
      age: ageEnJoursCpt(e.dateValeur, maintenant),
      payeur: e.payeur,
      telephone: e.telephone,
      referenceClient: e.referenceClient,
      montant: e.montant.toString(),
      resteARattacher: e.resteARattacher.toString(),
      propositionEnCours: e.rattachements.length > 0,
    })),
  };
}

export async function listerContratsSansEncaissementCpt(
  db: SuiviHebdoDbCpt,
  filtres: FiltresSuiviCpt,
  maintenant: Date,
  page: number
): Promise<{ total: number; lignes: LigneContratSansEncaissementCpt[] }> {
  const where = contratsSansEncaissementWhere(filtres, maintenant);
  const [total, contrats] = await Promise.all([
    db.cptContrat.count({ where }),
    db.cptContrat.findMany({
      where,
      // Plus anciens d'abord selon la date de paiement déclarée ; les contrats sans date déclarée (âge calculé depuis leur import) viennent
      // ensuite, par date d'import : Prisma ne sait pas trier sur « date déclarée, à défaut date d'import ».
      orderBy: [{ datePaiementDeclaree: { sort: "asc", nulls: "last" } }, { creeAt: "asc" }, { numPolice: "asc" }],
      skip: (page - 1) * TAILLE_PAGE_SUIVI_CPT,
      take: TAILLE_PAGE_SUIVI_CPT,
      select: {
        ...SELECTION_DECLARATIONS_CONTRAT_CPT,
        id: true,
        numPolice: true,
        primeTtc: true,
        client: { select: { id: true, nom: true } },
        partenaireApporteur: { select: { nom: true } },
        produit: { select: { libelle: true, branche: true } },
      },
    }),
  ]);
  return {
    total,
    lignes: contrats.map((c) => {
      const declaration = declarationDuContratLuCpt(c);
      return {
        id: c.id,
        numPolice: c.numPolice,
        clientId: c.client.id,
        clientNom: c.client.nom,
        partenaireNom: c.partenaireApporteur?.nom ?? null,
        produitLibelle: c.produit.libelle,
        branche: c.produit.branche,
        referencePaiementDeclaree: declaration.reference,
        datePaiement: declaration.date,
        dateParDefaut: declaration.dateParDefaut,
        age: ageEnJoursCpt(declaration.date, maintenant),
        primeTtc: c.primeTtc.toString(),
      };
    }),
  };
}

/** Compteurs des indicateurs : MÊMES filtres que les listes, avec un âge minimum. */
export async function compterEncaissementsSansContratCpt(db: SuiviHebdoDbCpt, filtres: FiltresSuiviCpt, maintenant: Date, ageMinJours?: number): Promise<number> {
  return db.cptEncaissement.count({ where: encaissementsSansContratWhere(filtres, maintenant, ageMinJours) });
}

export async function compterContratsSansEncaissementCpt(db: SuiviHebdoDbCpt, filtres: FiltresSuiviCpt, maintenant: Date, ageMinJours?: number): Promise<number> {
  return db.cptContrat.count({ where: contratsSansEncaissementWhere(filtres, maintenant, ageMinJours) });
}

export interface OptionsFiltresSuiviCpt {
  comptes: { id: string; libelle: string }[];
  partenaires: { id: string; nom: string }[];
}

export async function chargerOptionsFiltresSuiviCpt(db: SuiviHebdoDbCpt): Promise<OptionsFiltresSuiviCpt> {
  const [comptes, partenaires] = await Promise.all([
    db.cptCompte.findMany({ orderBy: { libelle: "asc" }, select: { id: true, libelle: true } }),
    db.cptPartenaire.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
  ]);
  return { comptes, partenaires };
}

// ---------- Indicateurs de la semaine (lot GC-6c) ----------

export interface IndicateursHebdoCpt {
  seuils: SeuilsPaliersCpt;
  /** Compteurs globaux (sans filtre) : MÊMES requêtes que les deux listes de travail. */
  encaissementsSansContrat: number;
  encaissementsDepuisRelance: number;
  encaissementsDepuisAlerte: number;
  contratsSansEncaissement: number;
  contratsDepuisRelance: number;
  contratsDepuisAlerte: number;
  ecartTechniqueReel: EcartTechniqueReelCpt;
}

/**
 * Écart technique / réel depuis le début de l'année (registre C-19, PROVISOIRE : la définition exacte n'est écrite nulle part dans
 * le plan). Lecture prudente : TECHNIQUE = prime TTC des contrats que la production déclare payés depuis le 1er janvier (date de
 * paiement déclarée, à défaut date d'import), contrats annulés exclus ; RÉEL = montants des rattachements VALIDÉS (RG-01) sur ces
 * mêmes contrats. Seuls les contrats payés EN UNE FOIS (`COMPTANT`) sont comptés : pour un contrat fractionné, « déclaré payé » ne
 * dit pas quelle part de la prime annuelle est payée, et comparer la prime entière à la première échéance créerait un écart faux.
 */
export async function calculerEcartTechniqueReelCpt(db: SuiviHebdoDbCpt, maintenant: Date): Promise<EcartTechniqueReelCpt> {
  const depuis = debutAnneeCpt(maintenant);
  const debut = jourEnDate(depuis);
  const where: Prisma.CptContratWhereInput = {
    declarePaye: true,
    statut: { not: "ANNULE" },
    fractionnement: "COMPTANT",
    OR: [{ datePaiementDeclaree: { gte: debut } }, { datePaiementDeclaree: null, creeAt: { gte: debut } }],
  };
  const [technique, reel] = await Promise.all([
    db.cptContrat.aggregate({ where, _sum: { primeTtc: true }, _count: true }),
    db.cptRattachement.aggregate({ where: { statut: "VALIDE", echeance: { contrat: where } }, _sum: { montant: true } }),
  ]);
  return ecartTechniqueReelCpt({
    depuis,
    nbContrats: technique._count,
    technique: technique._sum.primeTtc?.toString() ?? null,
    reel: reel._sum.montant?.toString() ?? null,
  });
}

/**
 * Indicateurs affichés en tête du contrôle hebdomadaire. Les compteurs passent par `encaissementsSansContratWhere` et
 * `contratsSansEncaissementWhere`, les filtres des listes : aucun second calcul. « Taxe payée d'avance non encore imputée » n'est pas
 * ici : sa donnée (lignes de taxe) arrive au lot GC-8, l'écran l'annonce sans la calculer.
 */
export async function chargerIndicateursHebdoCpt(db: SuiviHebdoDbCpt, maintenant: Date): Promise<IndicateursHebdoCpt> {
  const seuils = seuilsRelance(await chargerParametresCpt(db));
  const f = FILTRES_SUIVI_VIDES_CPT;
  const [encTotal, encRelance, encAlerte, conTotal, conRelance, conAlerte, ecartTechniqueReel] = await Promise.all([
    compterEncaissementsSansContratCpt(db, f, maintenant),
    compterEncaissementsSansContratCpt(db, f, maintenant, seuils.relanceJours),
    compterEncaissementsSansContratCpt(db, f, maintenant, seuils.alerteJours),
    compterContratsSansEncaissementCpt(db, f, maintenant),
    compterContratsSansEncaissementCpt(db, f, maintenant, seuils.relanceJours),
    compterContratsSansEncaissementCpt(db, f, maintenant, seuils.alerteJours),
    calculerEcartTechniqueReelCpt(db, maintenant),
  ]);
  return {
    seuils,
    encaissementsSansContrat: encTotal,
    encaissementsDepuisRelance: encRelance,
    encaissementsDepuisAlerte: encAlerte,
    contratsSansEncaissement: conTotal,
    contratsDepuisRelance: conRelance,
    contratsDepuisAlerte: conAlerte,
    ecartTechniqueReel,
  };
}
