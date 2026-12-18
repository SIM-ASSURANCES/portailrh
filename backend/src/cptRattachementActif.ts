import type { Prisma } from "./generated/prisma/client";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Ce qui COMPTE parmi les rattachements (C-83). Un rattachement annulé garde le statut VALIDE (ajout seul : il n'est jamais modifié) :
 * toute lecture de l'encaissé passe par ces filtres, jamais par le seul statut.
 */
export const RATTACHEMENT_VALIDE_CPT = { statut: "VALIDE", annulation: { is: null } } satisfies Prisma.CptRattachementWhereInput;

/** Proposé, confirmé, ou validé non annulé. */
export const RATTACHEMENT_VIVANT_CPT = {
  OR: [{ statut: { in: ["PROPOSE", "CONFIRME"] } }, RATTACHEMENT_VALIDE_CPT],
} satisfies Prisma.CptRattachementWhereInput;
