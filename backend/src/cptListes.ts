// Gestion Compta, GC-10 10d : les filtres des listes, partagés entre l'écran et son export (une seule définition). PUR : seuls des types
// Prisma sont importés. Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import type { Prisma } from "./generated/prisma/client";

export interface FiltresEncaissementsCpt {
  /** Un seul encaissement, par son identifiant métier ; vide = tous. */
  reference: string;
  compteId: string;
  statut: "" | "A_RATTACHER" | "SOLDE" | "SANS_OBJET";
  flux: "" | "ENCAISSEMENT" | "VIREMENT_INTERNE_ENTRANT" | "VIREMENT_INTERNE_SORTANT" | "REMBOURSEMENT" | "TEST" | "FRAIS" | "AUTRE_DEBIT";
}

const STATUTS = ["A_RATTACHER", "SOLDE", "SANS_OBJET"] as const;
const FLUX = ["ENCAISSEMENT", "VIREMENT_INTERNE_ENTRANT", "VIREMENT_INTERNE_SORTANT", "REMBOURSEMENT", "TEST", "FRAIS", "AUTRE_DEBIT"] as const;

/** Paramètres GET de la liste des encaissements ; une valeur inconnue est ignorée. */
export function lireFiltresEncaissementsCpt(recherche: { reference?: unknown; compte?: unknown; statut?: unknown; flux?: unknown }, comptesIds: readonly string[]): FiltresEncaissementsCpt {
  const texte = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    reference: /^CPE-\d{4}-\d{6,}$/.test(texte(recherche.reference)) ? texte(recherche.reference) : "",
    compteId: comptesIds.includes(texte(recherche.compte)) ? texte(recherche.compte) : "",
    statut: STATUTS.find((s) => s === recherche.statut) ?? "",
    flux: FLUX.find((f) => f === recherche.flux) ?? "",
  };
}

export function whereListeEncaissementsCpt(f: FiltresEncaissementsCpt): Prisma.CptEncaissementWhereInput {
  return {
    ...(f.reference ? { reference: f.reference } : {}),
    ...(f.compteId ? { compteId: f.compteId } : {}),
    ...(f.statut ? { statut: f.statut } : {}),
    ...(f.flux ? { typeFlux: f.flux } : {}),
  };
}

/** Les files de l'écran « Rattachements ». */
export const RATTACHEMENTS_A_CONFIRMER_WHERE_CPT: Prisma.CptRattachementWhereInput = { statut: "PROPOSE", niveauPreuve: { not: "PREUVE" } };
export const RATTACHEMENTS_A_VALIDER_WHERE_CPT: Prisma.CptRattachementWhereInput = { OR: [{ statut: "CONFIRME" }, { statut: "PROPOSE", niveauPreuve: "PREUVE" }] };
export const ENCAISSEMENTS_SANS_PROPOSITION_WHERE_CPT: Prisma.CptEncaissementWhereInput = {
  typeFlux: "ENCAISSEMENT",
  statut: "A_RATTACHER",
  resteARattacher: { gt: 0 },
  rattachements: { none: { statut: { in: ["PROPOSE", "CONFIRME"] } } },
};

/** Rattachements validés (ou annulés), avec la recherche de l'écran (police ou référence). */
export function whereRattachementsValidesCpt(p: { annules: boolean; q?: string }): Prisma.CptRattachementWhereInput {
  const q = (p.q ?? "").trim();
  return {
    statut: "VALIDE",
    annulation: p.annules ? { isNot: null } : { is: null },
    ...(q ? { OR: [{ encaissement: { reference: { contains: q, mode: "insensitive" } } }, { echeance: { contrat: { numPolice: { contains: q, mode: "insensitive" } } } }] } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Non comptabilisés (GC-10 10d) : ce qui n'a pas de numéro de pièce Odoo. Aucun format Odoo (10e).
// ---------------------------------------------------------------------------------------------------------------------

/** Les mouvements d'un compte qui attendent leur pièce : tout sauf les transactions test. */
export const ENCAISSEMENTS_NON_COMPTABILISES_WHERE_CPT: Prisma.CptEncaissementWhereInput = { pieceOdoo: null, typeFlux: { not: "TEST" } };
/** Les règlements aux partenaires non annulés sans pièce. */
export const REGLEMENTS_NON_COMPTABILISES_WHERE_CPT: Prisma.CptReglementPartenaireWhereInput = { pieceOdoo: null, annulation: { is: null } };
/** Les quittances (déclarations payées) sans pièce. */
export const QUITTANCES_NON_COMPTABILISEES_WHERE_CPT: Prisma.CptDeclarationTcaWhereInput = { statut: "PAYEE", pieceOdoo: null };
