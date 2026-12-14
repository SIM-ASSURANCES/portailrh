import type { IconName } from "@/components/icons";

/**
 * Rubriques du module Gestion Compta, dans l'ordre du plan (docs/compta-conception.md §10). Source unique : elles forment la
 * barre latérale (le module n'a plus de page d'accueil). Une rubrique n'apparaît que pour un compte qui a au moins une des
 * permissions listées (aucune permission listée = tout compte qui consulte le module : seulement Tableaux de bord et Référentiels).
 * Les gardes des pages utilisent `peutAccederRubriqueCompta`, jamais une liste propre à la page ; `href` absent = écran pas encore construit,
 * affiché « Bientôt disponible » dans la barre. Fichier PUR (aucun accès à la session) : le calcul des rubriques visibles se fait
 * côté serveur, dans `(dashboard)/layout.tsx`, avec `hasPermission`.
 */
export interface RubriqueCompta {
  /** Identifiant stable, passé du serveur à la barre latérale. */
  cle: string;
  label: string;
  icon: IconName;
  permissions: string[];
  href?: string;
  /** Lot du plan qui construira l'écran (information, non affichée dans la barre). */
  lot: string;
}

export const RUBRIQUES_COMPTA: readonly RubriqueCompta[] = [
  { cle: "pilotage", label: "Tableaux de bord", icon: "pie-chart", permissions: [], href: "/compta/tableaux-de-bord", lot: "GC-10c" },
  { cle: "referentiels", label: "Référentiels", icon: "book-text", permissions: [], href: "/compta/referentiels", lot: "GC-2" },
  {
    cle: "production",
    label: "Production",
    icon: "file-text",
    permissions: ["cpt.importer_production", "cpt.saisir_contrat"],
    href: "/compta/production",
    lot: "GC-3",
  },
  {
    cle: "encaissements",
    label: "Encaissements",
    icon: "wallet",
    permissions: ["cpt.importer_releves", "cpt.identifier_encaissement", "cpt.classer_pas_une_prime"],
    href: "/compta/encaissements",
    lot: "GC-4",
  },
  {
    cle: "rattachements",
    label: "Rattachements",
    icon: "check-circle",
    permissions: ["cpt.confirmer_rattachement", "cpt.valider_rattachement", "cpt.annuler_rattachement"],
    href: "/compta/rattachements",
    lot: "GC-5",
  },
  {
    cle: "controle",
    label: "Contrôle hebdomadaire",
    icon: "clock",
    permissions: ["cpt.identifier_encaissement", "cpt.saisir_contrat", "cpt.valider_rattachement", "cpt.traiter_anomalie", "cpt.trancher_litige"],
    href: "/compta/controle",
    lot: "GC-6",
  },
  { cle: "clients", label: "Clients", icon: "users", permissions: ["cpt.relancer", "cpt.trancher_litige"], href: "/compta/clients", lot: "GC-7a" },
  { cle: "creances", label: "Créances et relances", icon: "alert-triangle", permissions: ["cpt.relancer", "cpt.trancher_litige"], href: "/compta/creances", lot: "GC-7b" },
  { cle: "previsions", label: "Prévision d'encaissements", icon: "trending-up", permissions: ["cpt.cloturer_periode", "cpt.trancher_litige"], href: "/compta/previsions", lot: "GC-7e" },
  { cle: "tca", label: "Taxe sur les contrats d'assurance", icon: "scroll-text", permissions: ["cpt.declarer_tca", "cpt.payer_tca", "cpt.trancher_litige"], href: "/compta/tca", lot: "GC-8" },
  { cle: "partenaires", label: "Partenaires", icon: "users", permissions: ["cpt.consulter_remuneration"], href: "/compta/partenaires", lot: "GC-9" },
  { cle: "anomalies", label: "Anomalies", icon: "alert-triangle", permissions: ["cpt.traiter_anomalie", "cpt.trancher_litige"], href: "/compta/anomalies", lot: "GC-10a" },
  { cle: "odoo", label: "Comptabilité (Odoo)", icon: "book-text", permissions: ["cpt.preparer_ecritures"], href: "/compta/odoo", lot: "GC-10d" },
  { cle: "cloture", label: "Clôture du mois", icon: "shield-check", permissions: ["cpt.cloturer_periode"], href: "/compta/cloture", lot: "GC-10b" },
  { cle: "litiges", label: "Litiges", icon: "info", permissions: ["cpt.trancher_litige"], lot: "à préciser" },
  { cle: "mise-en-service", label: "Mise en service", icon: "shield-check", permissions: ["cpt.mettre_en_service"], href: "/compta/mise-en-service", lot: "GC-11" },
  { cle: "parametres", label: "Paramètres", icon: "settings", permissions: ["cpt.parametrer"], href: "/compta/parametres", lot: "GC-3i" },
];

function rubriqueAccessible(r: RubriqueCompta, aLaPermission: (permission: string) => boolean): boolean {
  return r.permissions.length === 0 || r.permissions.some(aLaPermission);
}

/** Clés des rubriques visibles pour un compte, d'après sa fonction de test de permission. */
export function rubriquesComptaVisibles(aLaPermission: (permission: string) => boolean): string[] {
  return RUBRIQUES_COMPTA.filter((r) => rubriqueAccessible(r, aLaPermission)).map((r) => r.cle);
}

/**
 * Garde d'une page : la MÊME règle que la barre latérale (une seule liste de permissions par rubrique), plus `cpt.consulter`.
 * Une page protégée par ce test ne peut donc jamais être atteignable par URL alors que son menu est masqué.
 */
export function peutAccederRubriqueCompta(cle: string, aLaPermission: (permission: string) => boolean): boolean {
  const r = RUBRIQUES_COMPTA.find((x) => x.cle === cle);
  return Boolean(r) && aLaPermission("cpt.consulter") && rubriqueAccessible(r!, aLaPermission);
}
