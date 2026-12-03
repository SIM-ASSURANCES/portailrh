// Gestion Compta, GC-10 10c : tableaux de bord. PUR : période demandée, cartes visibles selon les droits, regroupements des montants
// déjà calculés par les modules. Montants en centimes (bigint). Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { NATURES_REMUNERATION_CPT, type NatureRemunerationCpt } from "./cptReferentiels";

const ZERO = BigInt(0);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export interface PeriodePilotageCpt {
  /** Bornes incluses, `AAAA-MM-JJ`. */
  du: string;
  au: string;
}

const jourValide = (v: unknown): v is string => typeof v === "string" && JOUR.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().startsWith(v);

/** Période demandée ; par défaut depuis le 1er janvier jusqu'à aujourd'hui. Une borne illisible prend sa valeur par défaut, des bornes inversées sont remises dans l'ordre. */
export function lirePeriodePilotageCpt(recherche: { du?: unknown; au?: unknown }, aujourdhui: string): PeriodePilotageCpt {
  const au = jourValide(recherche.au) ? recherche.au : aujourdhui;
  const du = jourValide(recherche.du) ? recherche.du : `${au.slice(0, 4)}-01-01`;
  return du <= au ? { du, au } : { du: au, au: du };
}

export const NB_MOIS_MAX_PILOTAGE_CPT = 24;

/** Les mois (`AAAA-MM-01`) touchés par la période, les plus récents si elle en couvre plus de 24. */
export function moisDeLaPeriodeCpt(p: PeriodePilotageCpt): string[] {
  const mois: string[] = [];
  let a = Number(p.au.slice(0, 4));
  let m = Number(p.au.slice(5, 7));
  while (mois.length < NB_MOIS_MAX_PILOTAGE_CPT) {
    const courant = `${a}-${String(m).padStart(2, "0")}-01`;
    if (courant < `${p.du.slice(0, 7)}-01`) break;
    mois.unshift(courant);
    m -= 1;
    if (m === 0) {
      m = 12;
      a -= 1;
    }
  }
  return mois;
}

export type CodeCarteCpt = "CANAL" | "RATTACHEMENT" | "PARTENAIRE" | "CREANCES" | "TAXE" | "REMUNERATION" | "ECART" | "COMMERCIAL" | "PRODUCTION" | "ANOMALIES" | "CLOTURE";

const CARTES: readonly CodeCarteCpt[] = ["CANAL", "RATTACHEMENT", "PARTENAIRE", "CREANCES", "TAXE", "REMUNERATION", "ECART", "COMMERCIAL", "PRODUCTION", "ANOMALIES", "CLOTURE"];

/** Les cartes qu'un compte peut voir : aucune sans la consultation ; la rémunération seulement avec sa lecture réservée (C-36). */
export function cartesVisiblesCpt(droits: { consulter: boolean; remuneration: boolean }): CodeCarteCpt[] {
  if (!droits.consulter) return [];
  return CARTES.filter((c) => c !== "REMUNERATION" || droits.remuneration);
}

export interface MontantsCompteCpt {
  canal: string;
  nb: number;
  recu: bigint;
  pasUnePrime: bigint;
  reste: bigint;
}

export interface CanalPilotageCpt extends MontantsCompteCpt {
  /** Rattaché et validé = reçu − « pas une prime » − reste à rattacher (invariant du moteur de rattachement). */
  rattache: bigint;
}

/** Regroupe les comptes par canal (type de compte), du plus gros encaissé au plus petit. */
export function parCanalCpt(comptes: readonly MontantsCompteCpt[]): CanalPilotageCpt[] {
  const canaux = new Map<string, CanalPilotageCpt>();
  for (const c of comptes) {
    const t = canaux.get(c.canal) ?? { canal: c.canal, nb: 0, recu: ZERO, pasUnePrime: ZERO, reste: ZERO, rattache: ZERO };
    t.nb += c.nb;
    t.recu += c.recu;
    t.pasUnePrime += c.pasUnePrime;
    t.reste += c.reste;
    t.rattache += c.recu - c.pasUnePrime - c.reste;
    canaux.set(c.canal, t);
  }
  return [...canaux.values()].sort((a, b) => (a.recu === b.recu ? a.canal.localeCompare(b.canal) : a.recu > b.recu ? -1 : 1));
}

export function totalCanauxCpt(canaux: readonly CanalPilotageCpt[]): Omit<CanalPilotageCpt, "canal"> {
  return canaux.reduce(
    (t, c) => ({ nb: t.nb + c.nb, recu: t.recu + c.recu, pasUnePrime: t.pasUnePrime + c.pasUnePrime, reste: t.reste + c.reste, rattache: t.rattache + c.rattache }),
    { nb: 0, recu: ZERO, pasUnePrime: ZERO, reste: ZERO, rattache: ZERO },
  );
}

export const LIBELLE_VENTE_DIRECTE_CPT = "Vente directe";

export interface PartenairePilotageCpt {
  partenaireId: string | null;
  nom: string;
  montant: bigint;
}

/** Encaissé prouvé par partenaire apporteur, la vente directe (sans apporteur) à part, du plus gros au plus petit. */
export function parPartenaireCpt(lignes: readonly { partenaireId: string | null; nom: string | null; montant: bigint }[]): PartenairePilotageCpt[] {
  return lignes
    .map((l) => ({ partenaireId: l.partenaireId, nom: l.partenaireId ? (l.nom ?? "—") : LIBELLE_VENTE_DIRECTE_CPT, montant: l.montant }))
    .sort((a, b) => (a.montant === b.montant ? a.nom.localeCompare(b.nom) : a.montant > b.montant ? -1 : 1));
}

export interface TaxeMoisPilotageCpt {
  mois: string;
  /** Somme des lignes de taxe imputées au mois. */
  imputee: bigint;
  /** Dont verrouillée par une déclaration. */
  declaree: bigint;
  /** Montant à payer porté par la déclaration du mois, et montant de la quittance ; `null` sans déclaration ou sans paiement. */
  aPayer: bigint | null;
  payee: bigint | null;
}

export function taxeParMoisCpt(
  mois: readonly string[],
  lignes: readonly { mois: string; declaree: boolean; montant: bigint }[],
  declarations: readonly { mois: string; aPayer: bigint; payee: bigint | null }[],
): TaxeMoisPilotageCpt[] {
  return mois.map((m) => {
    const duMois = lignes.filter((l) => l.mois === m);
    const d = declarations.find((x) => x.mois === m);
    return {
      mois: m,
      imputee: duMois.reduce((s, l) => s + l.montant, ZERO),
      declaree: duMois.filter((l) => l.declaree).reduce((s, l) => s + l.montant, ZERO),
      aPayer: d ? d.aPayer : null,
      payee: d ? d.payee : null,
    };
  });
}

export interface RemunerationPilotageCpt {
  nature: NatureRemunerationCpt;
  netAVerser: bigint;
  resteDu: bigint;
  avance: bigint;
}

/** Somme des soldes de chaque partenaire, nature par nature : jamais de compensation entre natures ni entre partenaires. */
export function totalRemunerationCpt(partenaires: readonly Record<NatureRemunerationCpt, { montantReglable: bigint; resteDu: bigint; avanceNette: bigint }>[]): RemunerationPilotageCpt[] {
  return NATURES_REMUNERATION_CPT.map((nature) =>
    partenaires.reduce<RemunerationPilotageCpt>(
      (t, p) => ({ nature, netAVerser: t.netAVerser + p[nature].montantReglable, resteDu: t.resteDu + p[nature].resteDu, avance: t.avance + p[nature].avanceNette }),
      { nature, netAVerser: ZERO, resteDu: ZERO, avance: ZERO },
    ),
  );
}

/** Longueur d'une barre en pour cent du plus grand montant ; une valeur non nulle reste visible (1 au moins). */
export function largeurBarreCpt(valeur: bigint, maximum: bigint): number {
  if (maximum <= ZERO || valeur <= ZERO) return 0;
  return Math.max(1, Math.min(100, Number((valeur * BigInt(1000)) / maximum) / 10));
}
