// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Vue d'ensemble des anomalies (GC-10 10a). PUR : types, clés de fait, filtres, pagination à travers les types et règles de traitement.
 * Chaque anomalie vient de la fonction de son module (`cptDetectionDb.ts`) ; rien n'est recalculé ici.
 *
 * Deux sortes :
 *  - détections calculées à l'affichage : « ouverte » tant qu'aucun traitement ne porte la CLÉ DU FAIT. Un fait différent (autre
 *    montant restant, autre police sur la même référence, autre ligne) a une autre clé et revient ; le même fait ne revient jamais ;
 *  - anomalies déjà enregistrées (import, alertes d'écart avec les conventions) : leur état et leur traitement existants.
 */

import { texteDepuisCentimes } from "./cptEcheancier";

export const TYPES_DETECTION_CPT = [
  "DOUBLE_COMPTAGE_COMPTES",
  "PIECE_CAISSE_LIGNE_DOUBLE",
  "REMISE_LIGNE_DOUTEUSE",
  "REMISE_NON_RETROUVEE",
  "REFERENCE_MULTIPLE",
  "TAXE_A_REGULARISER",
  "TAUX_MANQUANT",
  "CONTRAT_PAYE_SANS_ENCAISSEMENT",
  "ENCAISSEMENT_SANS_CONTRAT",
] as const;
export type TypeDetectionCpt = (typeof TYPES_DETECTION_CPT)[number];

export const TYPE_ECART_ANOMALIE_CPT = "ECART_REMUNERATION";
/** Préfixe des types venant de la table `CptAnomalie` (un type par code d'anomalie). */
export const PREFIXE_TYPE_IMPORT_CPT = "IMPORT:";

export const LIBELLE_DETECTION_CPT: Record<TypeDetectionCpt, string> = {
  DOUBLE_COMPTAGE_COMPTES: "Double comptage possible entre comptes",
  PIECE_CAISSE_LIGNE_DOUBLE: "Chèque ou espèces : ligne de banque possiblement comptée deux fois",
  REMISE_LIGNE_DOUTEUSE: "Remise appariée : une autre ligne de banque de même montant",
  REMISE_NON_RETROUVEE: "Remise non retrouvée sur un relevé",
  REFERENCE_MULTIPLE: "Référence de paiement utilisée par plusieurs contrats",
  TAXE_A_REGULARISER: "Taxe à régulariser",
  TAUX_MANQUANT: "Taux de taxe manquant",
  CONTRAT_PAYE_SANS_ENCAISSEMENT: "Contrat déclaré payé sans encaissement",
  ENCAISSEMENT_SANS_CONTRAT: "Encaissement sans contrat",
};

export const MOTIF_ANOMALIE_MIN_CPT = 10;
export const MOTIF_ANOMALIE_MAX_CPT = 500;
export const PERMISSION_TRAITER_ANOMALIE_CPT = "cpt.traiter_anomalie";
export const TAILLE_PAGE_ANOMALIES_CPT = 50;

export const MESSAGE_ANOMALIE_DISPARUE_CPT = "Ce fait n'est plus détecté (les données ont changé) : actualisez la page.";
export const MESSAGE_FAIT_DEJA_TRAITE_CPT = "Cette anomalie a déjà été traitée.";

export function lireMotifAnomalieCpt(texte: unknown): { ok: true; motif: string } | { ok: false; message: string } {
  const motif = typeof texte === "string" ? texte.replace(/\s+/g, " ").trim() : "";
  if (motif.length < MOTIF_ANOMALIE_MIN_CPT) return { ok: false, message: `Le motif est obligatoire (${MOTIF_ANOMALIE_MIN_CPT} caractères au moins).` };
  if (motif.length > MOTIF_ANOMALIE_MAX_CPT) return { ok: false, message: `Le motif est trop long (${MOTIF_ANOMALIE_MAX_CPT} caractères au plus).` };
  return { ok: true, motif };
}

export interface LienAnomalieCpt {
  libelle: string;
  href: string;
}

export interface AnomalieDetecteeCpt {
  type: string;
  /** Clé du fait (détections) ou identifiant de la ligne enregistrée (import, écart). */
  cle: string;
  libelle: string;
  detail: string;
  /** Jour du fait, AAAA-MM-JJ. */
  date: string;
  compteId: string | null;
  partenaireIds: string[];
  /** Montant en jeu, texte à deux décimales, quand il y en a un. */
  montant: string | null;
  liens: LienAnomalieCpt[];
  traitement: { motif: string; par: string; le: string } | null;
}

export type EtatAnomalieCpt = "OUVERTE" | "TRAITEE";

export interface FiltresAnomaliesCpt {
  type: string | null;
  etat: EtatAnomalieCpt;
  du: string | null;
  au: string | null;
  compteId: string | null;
  partenaireId: string | null;
  page: number;
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export function lireFiltresAnomaliesCpt(p: Record<string, string | string[] | undefined>): FiltresAnomaliesCpt {
  const lire = (cle: string) => {
    const v = p[cle];
    const t = (Array.isArray(v) ? v[0] : v)?.trim();
    return t ? t : null;
  };
  const jourDe = (cle: string) => {
    const t = lire(cle);
    return t && JOUR.test(t) ? t : null;
  };
  const page = Number(lire("page") ?? "1");
  return {
    type: lire("type"),
    etat: lire("etat") === "TRAITEE" ? "TRAITEE" : "OUVERTE",
    du: jourDe("du"),
    au: jourDe("au"),
    compteId: lire("compte"),
    partenaireId: lire("partenaire"),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Chaîne de requête des filtres (sans la page), pour les liens et l'export. */
export function requeteAnomaliesCpt(f: FiltresAnomaliesCpt, surcharge: Record<string, string | null> = {}): string {
  const valeurs: Record<string, string | null> = { type: f.type, etat: f.etat === "TRAITEE" ? "TRAITEE" : null, du: f.du, au: f.au, compte: f.compteId, partenaire: f.partenaireId, ...surcharge };
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(valeurs)) if (v) q.set(k, v);
  const texte = q.toString();
  return texte ? `?${texte}` : "";
}

/** Un fait passe les filtres. Un filtre de compte (ou de partenaire) écarte les faits qui n'en ont pas. */
export function anomalieDansFiltresCpt(a: Pick<AnomalieDetecteeCpt, "date" | "compteId" | "partenaireIds">, f: Pick<FiltresAnomaliesCpt, "du" | "au" | "compteId" | "partenaireId">): boolean {
  if (f.du && a.date < f.du) return false;
  if (f.au && a.date > f.au) return false;
  if (f.compteId && a.compteId !== f.compteId) return false;
  if (f.partenaireId && !a.partenaireIds.includes(f.partenaireId)) return false;
  return true;
}

/** Les faits encore ouverts : ceux dont la clé n'a aucun traitement. */
export function faitsOuvertsCpt<T extends { cle: string }>(faits: readonly T[], clesTraitees: ReadonlySet<string>): T[] {
  return faits.filter((f) => !clesTraitees.has(f.cle));
}

/**
 * Pagination à travers les types, mis bout à bout dans l'ordre donné : pour chaque type, la tranche à lire (`saut`, `prendre`) pour la
 * page demandée. La base ne lit que ces tranches.
 */
export function tranchesParTypeCpt(comptes: readonly { type: string; total: number }[], page: number, taille = TAILLE_PAGE_ANOMALIES_CPT): { type: string; saut: number; prendre: number }[] {
  let debut = (page - 1) * taille;
  let reste = taille;
  const tranches: { type: string; saut: number; prendre: number }[] = [];
  for (const c of comptes) {
    if (reste === 0) break;
    if (debut >= c.total) {
      debut -= c.total;
      continue;
    }
    const prendre = Math.min(reste, c.total - debut);
    tranches.push({ type: c.type, saut: debut, prendre });
    reste -= prendre;
    debut = 0;
  }
  return tranches;
}

// ---------------------------------------------------------------------------------------------------------------------
// Clés de fait : ce qui, changé, fait un AUTRE fait.
// ---------------------------------------------------------------------------------------------------------------------

export const cleFaitCpt = {
  encaissementSansContrat: (id: string, reste: bigint) => `enc:${id}:${texteDepuisCentimes(reste)}`,
  contratSansEncaissement: (id: string, date: string, reference: string | null) => `ct:${id}:${date}:${reference ?? ""}`,
  referenceMultiple: (reference: string, polices: readonly string[]) => `ref:${reference}:${[...polices].sort().join(",")}`,
  doubleComptage: (a: string, b: string) => `dbl:${[a, b].sort().join(":")}`,
  remiseDouteuse: (remiseId: string, ligneId: string) => `rem:${remiseId}:${ligneId}`,
  pieceCaisse: (pieceId: string, ligneId: string) => `pc:${pieceId}:${ligneId}`,
  remiseNonRetrouvee: (remiseId: string) => `rnr:${remiseId}`,
  taxeARegulariser: (rattachementId: string) => `tax:${rattachementId}`,
  tauxManquant: (rattachementId: string) => `taux:${rattachementId}`,
};

/** Nombre de jours après la remise ou la réception pendant lesquels une ligne de banque de même montant est jugée suspecte. */
export const FENETRE_DOUBLE_COMPTAGE_MIN_JOURS_CPT = 30;
