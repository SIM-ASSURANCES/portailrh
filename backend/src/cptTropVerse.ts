import { texteDepuisCentimes } from "./cptEcheancier";
import { planifierReglementCpt, type PartAffecteeCpt } from "./cptReglementPartenaire";
import type { LigneRemunerationCalculeeCpt } from "./cptRemuneration";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Trop-versé (Q26, règle C-42). PUR. Un règlement réellement versé à tort s'annule en « versement fait » : SIM a alors une créance
 * sur le partenaire, du montant du règlement. Elle se récupère par un remboursement bancaire (part « pas une prime » d'un
 * encaissement importé) ou par réimputation sur le net payable du moment. Aucune retenue automatique sur les paiements futurs.
 * Ce qui reste à récupérer est toujours CALCULÉ, jamais saisi ni stocké.
 */

const ZERO = BigInt(0);
const max0 = (x: bigint) => (x > ZERO ? x : ZERO);
const fcfa = (c: bigint) => `${Number(texteDepuisCentimes(c)).toLocaleString("fr-FR")} FCFA`;

export const TYPES_RECUPERATION_CPT = ["REMBOURSEMENT", "REIMPUTATION"] as const;
export type TypeRecuperationCpt = (typeof TYPES_RECUPERATION_CPT)[number];
export const LIBELLE_RECUPERATION_CPT: Record<TypeRecuperationCpt, string> = {
  REMBOURSEMENT: "Remboursement par la banque",
  REIMPUTATION: "Réimputation sur ce qui lui est dû",
};

/** Créance à créer par une annulation : seulement pour un règlement dont le versement a bien été fait, du montant du règlement. */
export function creanceTropVerseCpt(entree: { type: "REGLEMENT" | "COMPENSATION"; versementEffectue: boolean; montant: bigint }): bigint | null {
  return entree.type === "REGLEMENT" && entree.versementEffectue ? entree.montant : null;
}

export function resteARecupererCpt(montant: bigint, recuperations: readonly { montant: bigint }[]): bigint {
  return max0(montant - recuperations.reduce((s, r) => s + r.montant, ZERO));
}

/** Un remboursement ne dépasse ni le reste à récupérer, ni la part « pas une prime » de l'encaissement qu'il lie. */
export function refusRemboursementCpt(entree: { montant: bigint; reste: bigint; partDisponible: bigint }): string | null {
  if (entree.montant <= ZERO) return "Le montant doit être supérieur à zéro.";
  if (entree.reste === ZERO) return "Cette créance est déjà entièrement récupérée.";
  if (entree.montant > entree.reste) {
    return `Le montant dépasse ce qu'il reste à récupérer sur cette créance (${fcfa(entree.reste)}) : classez le surplus à part.`;
  }
  if (entree.montant > entree.partDisponible) return `Le montant dépasse la part « pas une prime » de l'encaissement (${fcfa(entree.partDisponible)}).`;
  return null;
}

export type PlanReimputationCpt = { ok: true; parts: PartAffecteeCpt[] } | { ok: false; message: string };

/**
 * Réimputation : un règlement sans argent qui circule. Même règle que C-33, sur les lignes d'UNE nature du partenaire : les montants
 * payables AUJOURD'HUI les plus anciens, jamais un montant futur ni en avance ; et jamais au-delà du reste à récupérer.
 */
export function planifierReimputationCpt(lignes: readonly LigneRemunerationCalculeeCpt[], montant: bigint, reste: bigint): PlanReimputationCpt {
  if (montant <= ZERO) return { ok: false, message: "Le montant doit être supérieur à zéro." };
  if (reste === ZERO) return { ok: false, message: "Cette créance est déjà entièrement récupérée." };
  if (montant > reste) return { ok: false, message: `Le montant dépasse ce qu'il reste à récupérer sur cette créance (${fcfa(reste)}).` };
  const plan = planifierReglementCpt(lignes, montant, { modeDerogation: null });
  if (plan.ok) return { ok: true, parts: plan.parts };
  if (montant > plan.capacite.payable) {
    return {
      ok: false,
      message: `Le montant dépasse le net payable aujourd'hui dans cette nature (${fcfa(plan.capacite.payable)}) : on ne réimpute jamais sur un montant futur ni en avance.`,
    };
  }
  return { ok: false, message: plan.message };
}
