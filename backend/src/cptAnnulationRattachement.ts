// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Annulation d'un rattachement VALIDÉ (GC-CORR, registre C-83). PUR. Ajout seul : le rattachement n'est jamais modifié ni supprimé,
 * une ligne d'annulation (une seule par rattachement) le neutralise. Un rattachement annulé ne compte plus nulle part.
 */

export const MOTIF_ANNULATION_RATTACHEMENT_MIN_CPT = 10;
export const MOTIF_ANNULATION_RATTACHEMENT_MAX_CPT = 500;
export const PERMISSION_ANNULATION_RATTACHEMENT_CPT = "cpt.annuler_rattachement";

export const MESSAGE_DEJA_ANNULE_CPT = "Ce rattachement est déjà annulé.";
export const MESSAGE_ANNULATION_NON_VALIDE_CPT = "Seul un rattachement validé s'annule : une proposition se rejette.";
export const MESSAGE_ANNULATION_VALIDEUR_CPT = "Vous avez validé ce rattachement : une autre personne doit l'annuler.";
export const MESSAGE_ANNULATION_CONFIRMEUR_CPT = "Vous avez confirmé ce rattachement : une autre personne doit l'annuler.";
/** Le couple (encaissement, échéance) reste pris par le rattachement annulé : la garde d'unicité en base n'est pas levée (C-83). */
export const MESSAGE_COUPLE_ANNULE_CPT =
  "Un rattachement annulé existe déjà entre cet encaissement et cette échéance : ce couple ne peut pas être rattaché de nouveau.";

export function lireMotifAnnulationRattachementCpt(texte: unknown): { ok: true; motif: string } | { ok: false; message: string } {
  const motif = typeof texte === "string" ? texte.replace(/\s+/g, " ").trim() : "";
  if (motif.length < MOTIF_ANNULATION_RATTACHEMENT_MIN_CPT) return { ok: false, message: `Le motif de l'annulation est obligatoire (${MOTIF_ANNULATION_RATTACHEMENT_MIN_CPT} caractères au moins).` };
  if (motif.length > MOTIF_ANNULATION_RATTACHEMENT_MAX_CPT) return { ok: false, message: `Le motif est trop long (${MOTIF_ANNULATION_RATTACHEMENT_MAX_CPT} caractères au plus).` };
  return { ok: true, motif };
}

/** Pourquoi ce compte ne peut pas annuler ce rattachement (même phrase à l'écran et au serveur), ou `null`. */
export function raisonBlocageAnnulationRattachementCpt(r: { statut: string; annule: boolean; valideParId: string | null; confirmeParId: string | null }, userId: string): string | null {
  if (r.annule) return MESSAGE_DEJA_ANNULE_CPT;
  if (r.statut !== "VALIDE") return MESSAGE_ANNULATION_NON_VALIDE_CPT;
  if (r.valideParId === userId) return MESSAGE_ANNULATION_VALIDEUR_CPT;
  if (r.confirmeParId === userId) return MESSAGE_ANNULATION_CONFIRMEUR_CPT;
  return null;
}

export interface ValidationDateeCpt {
  montant: bigint;
  /** Jour de la validation, AAAA-MM-JJ. */
  valideLe: string;
  /** Jour de l'annulation ; nul s'il n'y en a pas. */
  annuleLe: string | null;
}

/**
 * Écart entre l'encaissé d'une échéance AUJOURD'HUI (`montantRegle`, sans les annulés) et celui du jour passé `au` (C-43) : à retirer
 * de `montantRegle` pour obtenir la situation de ce jour. Négatif quand un rattachement validé avant `au` a été annulé après : l'annulation
 * est datée du jour où elle est faite, le relevé d'une période passée ne change pas.
 */
export function regleApresDateCpt(validations: readonly ValidationDateeCpt[], au: string): bigint {
  let ecart = BigInt(0);
  for (const v of validations) {
    const aujourdhui = v.annuleLe === null ? v.montant : BigInt(0);
    const alors = v.valideLe <= au && (v.annuleLe === null || v.annuleLe > au) ? v.montant : BigInt(0);
    ecart += aujourdhui - alors;
  }
  return ecart;
}

/** État d'une échéance recalculé depuis ce qui compte encore. Une échéance abandonnée le reste. */
export function etatEcheanceRecalculeeCpt(etat: "OUVERTE" | "SOLDEE" | "ANNULEE", regle: bigint, du: bigint): "OUVERTE" | "SOLDEE" | "ANNULEE" {
  if (etat === "ANNULEE") return "ANNULEE";
  return regle >= du ? "SOLDEE" : "OUVERTE";
}

/**
 * La taxe née d'un rattachement (lignes RATTACHEMENT et IMPUTATION, signées). Après annulation elle est « à régulariser » : rien n'est
 * modifié ni supprimé, ce résumé ne fait que la signaler.
 */
export function resumeTaxeRattachementCpt(lignes: readonly { montant: bigint; declarationId: string | null }[]): { montant: bigint; lignes: number; declarees: number } {
  return { montant: lignes.reduce((s, l) => s + l.montant, BigInt(0)), lignes: lignes.length, declarees: lignes.filter((l) => l.declarationId !== null).length };
}
