// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Clôture mensuelle (GC-10 10b, RG-08). PUR : quel mois se clôture, contrôles, mois d'écriture, prime acquise / non acquise.
 * Les contrôles ne calculent rien : ils reçoivent les compteurs des fonctions de chaque module (`cptClotureDb.ts`).
 */

export const PERMISSION_CLOTURE_CPT = "cpt.cloturer_periode";
/** Erreur levée par la base quand une écriture est datée dans un mois clôturé. */
export const CODE_PERIODE_CLOTUREE_CPT = "CPT_PERIODE_CLOTUREE";

// ---------------------------------------------------------------------------------------------------------------------
// Flux tardifs : une ligne de relevé d'un mois clôturé est enregistrée à la date du jour ; la reconnaissance garde la date d'origine.
// ---------------------------------------------------------------------------------------------------------------------

/** La date qui sert à reconnaître une ligne (virements, remises, rapprochement, doubles comptages, taux de taxe). */
export const dateReconnaissanceCpt = (l: { dateValeur: Date; dateOrigine: Date | null }): Date => l.dateOrigine ?? l.dateValeur;

/** Filtre Prisma « la date de reconnaissance est dans la fenêtre ». À placer dans un `AND`. */
export function dansLaFenetreReconnaissanceCpt(bornes: { gte?: Date; lte?: Date }) {
  return { OR: [{ dateOrigine: null, dateValeur: bornes }, { dateOrigine: bornes }] };
}

/**
 * Date à laquelle un fait daté d'un bordereau s'écrit quand son mois est couvert par la dernière clôture : le premier jour de la période
 * ouverte. Sinon la date elle-même. `dernierClos` = dernier mois clôturé (`AAAA-MM-01`).
 */
export function dateHorsPeriodeCloseCpt(date: string, dernierClos: string | null): string {
  if (!dernierClos) return date;
  const ouverture = moisSuivantClotureCpt(dernierClos);
  return date < ouverture ? ouverture : date;
}

/** Mention de la date d'origine à côté de la date d'une ligne arrivée après clôture (texte déjà mis en forme). */
export const mentionDateOrigineCpt = (dateAffichee: string, origineAffichee: string | null) => (origineAffichee ? `${dateAffichee} (origine ${origineAffichee})` : dateAffichee);

/** Message d'une ligne de relevé enregistrée après la clôture de son mois. */
export const messageLigneTardiveCpt = (dateOrigine: string, enregistreeLe: string) =>
  `Le mois ${libelleMoisClotureCpt(moisDeCpt(dateOrigine))} est clôturé : la ligne est enregistrée à la date du ${enregistreeLe.split("-").reverse().join("/")}, date d'origine ${dateOrigine.split("-").reverse().join("/")} conservée.`;

const MOIS = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export const moisDeCpt = (jour: string) => `${jour.slice(0, 7)}-01`;

export function moisSuivantClotureCpt(mois: string): string {
  const a = Number(mois.slice(0, 4));
  const m = Number(mois.slice(5, 7));
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
}

export function dernierJourDuMoisCpt(mois: string): string {
  return new Date(new Date(`${moisSuivantClotureCpt(mois)}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** Les mois se clôturent dans l'ordre : tout jour d'un mois antérieur ou égal au dernier mois clôturé est dans une période fermée. */
export const estMoisClosCpt = (date: string, dernierClos: string | null) => dernierClos !== null && moisDeCpt(date) <= dernierClos;

export const libelleMoisClotureCpt = (mois: string) => `${mois.slice(5, 7)}/${mois.slice(0, 4)}`;

/** Un mois se clôture une fois terminé, dans l'ordre : aucun mois antérieur portant des écritures ne reste ouvert. */
export function refusMoisACloturerCpt(p: { mois: string; aujourdhui: string; dejaCloture: boolean; moisAnterieurOuvert: string | null }): string | null {
  if (!MOIS.test(p.mois)) return "Mois invalide.";
  if (p.dejaCloture) return `Le mois ${libelleMoisClotureCpt(p.mois)} est déjà clôturé : une clôture ne se rouvre pas.`;
  if (p.mois >= moisDeCpt(p.aujourdhui)) return `Le mois ${libelleMoisClotureCpt(p.mois)} n'est pas terminé : il se clôture à partir du mois suivant.`;
  if (p.moisAnterieurOuvert) return `Clôturez d'abord le mois ${libelleMoisClotureCpt(p.moisAnterieurOuvert)} : les mois se clôturent dans l'ordre.`;
  return null;
}

export type CodeTacheClotureCpt =
  | "RATTACHEMENTS_EN_ATTENTE"
  | "ENCAISSEMENTS_SANS_STATUT_FINAL"
  | "TAXE_NON_DECLAREE"
  | "TAUX_MANQUANT"
  | "TAXE_A_REGULARISER"
  | "DOUBLES_COMPTAGES"
  | "REMISES_NON_RETROUVEES"
  | "ANOMALIES_IMPORT"
  | "REFERENCES_PARTAGEES"
  | "CONTRATS_SANS_ENCAISSEMENT";

export interface TacheClotureCpt {
  code: CodeTacheClotureCpt;
  libelle: string;
  /** Nombre d'éléments qui restent à traiter (0 = fait). */
  reste: number;
  bloquante: boolean;
  etat: "FAITE" | "A_FAIRE";
  /** Où aller voir ce qui bloque. */
  href: string;
}

const TACHES: { code: CodeTacheClotureCpt; libelle: string; bloquante: boolean; href: (mois: string) => string }[] = [
  { code: "RATTACHEMENTS_EN_ATTENTE", libelle: "Rattachements proposés ou confirmés sur des encaissements du mois", bloquante: true, href: () => "/compta/rattachements" },
  { code: "ENCAISSEMENTS_SANS_STATUT_FINAL", libelle: "Encaissements du mois sans statut final (reste à rattacher)", bloquante: true, href: (m) => `/compta/anomalies?type=ENCAISSEMENT_SANS_CONTRAT&du=${m}&au=${dernierJourDuMoisCpt(m)}` },
  { code: "TAXE_NON_DECLAREE", libelle: "Taxe du mois à déclarer", bloquante: true, href: (m) => `/compta/tca?mois=${m.slice(0, 7)}` },
  { code: "TAUX_MANQUANT", libelle: "Rattachements du mois sans taux de taxe", bloquante: true, href: () => "/compta/tca" },
  { code: "TAXE_A_REGULARISER", libelle: "Taxe à régulariser du mois non traitée", bloquante: true, href: (m) => `/compta/tca?mois=${m.slice(0, 7)}#taxe-a-regulariser` },
  { code: "DOUBLES_COMPTAGES", libelle: "Doubles comptages possibles du mois non traités", bloquante: true, href: (m) => `/compta/anomalies?du=${m}&au=${dernierJourDuMoisCpt(m)}` },
  { code: "REMISES_NON_RETROUVEES", libelle: "Remises du mois non retrouvées et non traitées", bloquante: true, href: (m) => `/compta/anomalies?type=REMISE_NON_RETROUVEE&du=${m}&au=${dernierJourDuMoisCpt(m)}` },
  { code: "ANOMALIES_IMPORT", libelle: "Anomalies d'import du mois à traiter", bloquante: false, href: (m) => `/compta/anomalies?du=${m}&au=${dernierJourDuMoisCpt(m)}` },
  { code: "REFERENCES_PARTAGEES", libelle: "Références de paiement partagées détectées dans le mois", bloquante: false, href: (m) => `/compta/anomalies?type=REFERENCE_MULTIPLE&du=${m}&au=${dernierJourDuMoisCpt(m)}` },
  { code: "CONTRATS_SANS_ENCAISSEMENT", libelle: "Contrats déclarés payés dans le mois sans encaissement", bloquante: false, href: (m) => `/compta/anomalies?type=CONTRAT_PAYE_SANS_ENCAISSEMENT&du=${m}&au=${dernierJourDuMoisCpt(m)}` },
];

export const CODES_TACHES_CLOTURE_CPT = TACHES.map((t) => t.code);
export const TACHES_BLOQUANTES_CPT = TACHES.filter((t) => t.bloquante).map((t) => t.code);

/** La liste des tâches du mois avec leur état, dans l'ordre fixe. */
export function tachesClotureCpt(mois: string, restes: Record<CodeTacheClotureCpt, number>): TacheClotureCpt[] {
  return TACHES.map((t) => ({ code: t.code, libelle: t.libelle, reste: restes[t.code], bloquante: t.bloquante, etat: restes[t.code] > 0 ? "A_FAIRE" : "FAITE", href: t.href(mois) }));
}

/** Pourquoi la clôture est impossible (même phrase à l'écran et au serveur), ou `null`. */
export function refusClotureCpt(refusMois: string | null, taches: readonly TacheClotureCpt[]): string | null {
  if (refusMois) return refusMois;
  const bloquantes = taches.filter((t) => t.bloquante && t.etat === "A_FAIRE");
  if (bloquantes.length === 0) return null;
  return `Clôture impossible, contrôle(s) bloquant(s) ouvert(s) : ${bloquantes.map((t) => `${t.libelle.toLowerCase()} (${t.reste})`).join(" ; ")}.`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Prime acquise / non acquise (C-6) : prorata temporis au jour. PHOTO INFORMATIVE, méthode provisoire (Q8).
// ---------------------------------------------------------------------------------------------------------------------

export const MENTION_METHODE_PRIME_CPT = "Méthode provisoire (Q8) : prorata des jours courus. Information seulement : aucun paiement, aucune taxe ni rémunération n'en dépend.";

export interface PeriodePrimeCpt {
  /** Premier et dernier jour couverts, inclus. */
  debut: string;
  fin: string;
  /** Prime nette hors taxe de la période, en centimes ; négative pour un retrait. */
  prime: bigint;
}

const joursInclus = (debut: string, fin: string) => Math.floor((Date.parse(`${fin}T00:00:00.000Z`) - Date.parse(`${debut}T00:00:00.000Z`)) / 86_400_000) + 1;
const arrondi = (n: bigint, d: bigint) => {
  const signe = n < BigInt(0) ? BigInt(-1) : BigInt(1);
  const a = n * signe;
  return (signe * (a * BigInt(2) + d)) / (d * BigInt(2));
};

/**
 * Prime acquise et non acquise d'un contrat à la date d'arrêté (dernier jour du mois clôturé). Pour chaque période : acquise = prime ×
 * jours courus (arrêté compris) ÷ durée ; non acquise = le reste (acquise + non acquise = prime, au centime). Une période qui n'a pas
 * commencé est entièrement non acquise. Contrat résilié à `abandonneLe` : plus rien ne court ni ne reste à reporter après cette date
 * (la part courue à la résiliation est acquise, le reste disparaît).
 */
export function primeAcquiseCpt(periodes: readonly PeriodePrimeCpt[], arrete: string, abandonneLe: string | null = null): { acquise: bigint; nonAcquise: bigint } {
  const resilie = abandonneLe !== null && abandonneLe <= arrete;
  let acquise = BigInt(0);
  let nonAcquise = BigInt(0);
  for (const p of periodes) {
    if (p.fin < p.debut) continue;
    const duree = joursInclus(p.debut, p.fin);
    // Jour de résiliation : la couverture a couru jusqu'à la veille.
    const borne = resilie ? new Date(Date.parse(`${abandonneLe}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10) : arrete;
    const courus = borne < p.debut ? 0 : Math.min(joursInclus(p.debut, borne), duree);
    const part = arrondi(p.prime * BigInt(courus), BigInt(duree));
    acquise += part;
    if (!resilie) nonAcquise += p.prime - part;
  }
  return { acquise, nonAcquise };
}
