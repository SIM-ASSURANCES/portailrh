// Module Pointage : permissions (source unique) — le module absorbe les Congés (fusion, lot 1).
//
// Seize permissions sous UN module `pointage` : celles du Pointage d'origine (clés inchangées), celles des Congés (renommées de
// `conges.*` en `pointage.*_conge` par la migration 20261217090000_fusion_conges_dans_pointage) et les 2 du responsable de service
// (migration 20261218090000_pointage_permissions_responsable). Les rôles et les délégations référencent l'IDENTIFIANT de la
// permission : un renommage ne leur fait rien perdre.
//
// Les 4 permissions de congés sont reprises à l'identique par le seed ET par la migration historique 20261030090000_conges_permissions_absence
// (sous leur ANCIENNE clé, `ancienneCle` : cette migration n'est jamais réécrite), puis renommées par la migration de fusion. Un test de
// synchronisation (pointagePermissions.test.ts) lit les deux fichiers SQL. La production n'est jamais re-seedée : tout ce qui doit exister
// là-bas passe par une migration, qui attribue PAR PERMISSION « SŒUR » (les rôles qui portent déjà la permission sœur reçoivent la nouvelle),
// jamais par un nom de rôle.
//
// Fichier PUR et sans dépendance : sûr pour un composant client (réexporté par `backend/client`).

export const MODULE_POINTAGE_KEY = "pointage";
export const MODULE_POINTAGE_LABEL = "Pointage RH";

/** Les 16 permissions du module. Aucune clé littérale `"pointage.xxx"` ni `"conges.xxx"` n'est à écrire ailleurs pour les 4 de congés. */
export const POINTAGE_PERM = {
  // Pointage (clés d'origine, inchangées)
  pointer: "pointage.pointer",
  consulterHistorique: "pointage.consulter_historique",
  consulterTous: "pointage.consulter_tous",
  pointageExceptionnel: "pointage.pointage_exceptionnel",
  corrigerPointage: "pointage.corriger_pointage",
  gererHoraires: "pointage.gerer_horaires",
  voirDashboardRh: "pointage.voir_dashboard_rh",
  voirReporting: "pointage.voir_reporting",
  reinitialiser: "pointage.reinitialiser",
  // Calendrier des jours fériés (créée au lot 2 de la fusion : le code la citait sans qu'elle existe nulle part)
  gererJoursFeries: "pointage.gerer_jours_feries",
  // Congés (anciennement `conges.soumettre`, `conges.valider_rh`, `conges.annuler`, `conges.consulter_tous`)
  demanderConge: "pointage.demander_conge",
  validerConge: "pointage.valider_conge",
  annulerConge: "pointage.annuler_conge",
  consulterConges: "pointage.consulter_conges",
  // Responsable de service (2026-12-18) : distinctes de toute permission RH
  consulterEquipe: "pointage.consulter_equipe",
  deciderEquipe: "pointage.decider_equipe",
} as const;

export type ClePermissionPointage = (typeof POINTAGE_PERM)[keyof typeof POINTAGE_PERM];

/** Permission sœur : la nouvelle permission est donnée aux rôles qui portent AU MOINS UNE des sœurs. */
export interface PermissionConge {
  /** Clé actuelle (après la fusion). */
  key: string;
  /** Clé d'origine (module « Congés »), celle que la migration historique 20261030090000 crée et que la migration de fusion renomme. */
  ancienneCle: string;
  label: string;
  module: typeof MODULE_POINTAGE_KEY;
  soeurs: readonly string[];
}

// Tout le personnel : un rôle qui pointe, crée des demandes de dépense ou décide comme DG peut demander un congé.
const TOUT_LE_PERSONNEL = [POINTAGE_PERM.pointer, "treso.creer_demande", "treso.decider_dg"] as const;
const RH = [POINTAGE_PERM.corrigerPointage] as const;
const RH_ET_DG_LECTURE = [POINTAGE_PERM.corrigerPointage, POINTAGE_PERM.consulterTous, "treso.decider_dg"] as const;

export const PERMISSIONS_CONGES: readonly PermissionConge[] = [
  {
    key: POINTAGE_PERM.demanderConge,
    ancienneCle: "conges.soumettre",
    label: "Demander un congé, consulter les siens",
    module: MODULE_POINTAGE_KEY,
    soeurs: TOUT_LE_PERSONNEL,
  },
  {
    key: POINTAGE_PERM.validerConge,
    ancienneCle: "conges.valider_rh",
    label: "Valider un congé (étape RH), enregistrer un congé pour un salarié",
    module: MODULE_POINTAGE_KEY,
    soeurs: RH,
  },
  {
    key: POINTAGE_PERM.annulerConge,
    ancienneCle: "conges.annuler",
    label: "Annuler un congé, même commencé",
    module: MODULE_POINTAGE_KEY,
    soeurs: RH,
  },
  {
    key: POINTAGE_PERM.consulterConges,
    ancienneCle: "conges.consulter_tous",
    label: "Consulter les congés de tous les employés et les exporter",
    module: MODULE_POINTAGE_KEY,
    soeurs: RH_ET_DG_LECTURE,
  },
];

/**
 * Gérer le calendrier des jours fériés (ajouter, supprimer). Avant la fusion, l'écran vérifiait `pointage.voir_dashboard_rh` : la
 * migration 20261217100000 donne la nouvelle permission aux rôles qui portent cette permission sœur, donc personne ne perd ce droit.
 * Un rôle `estAdmin` ne la reçoit pas automatiquement (à cocher à la main), comme les droits de décision des congés.
 */
export const PERMISSION_JOURS_FERIES = {
  key: POINTAGE_PERM.gererJoursFeries,
  label: "Gérer le calendrier des jours fériés",
  module: MODULE_POINTAGE_KEY,
  soeurs: [POINTAGE_PERM.voirDashboardRh],
} as const;

/** Droits de DEMANDE : les seuls qu'un rôle `estAdmin` reçoit (décider et consulter tout lui restent à cocher à la main). */
export const PERMISSIONS_CONGES_DEMANDE: readonly string[] = [POINTAGE_PERM.demanderConge];

/** Clés d'origine des permissions de congés → clés actuelles (migration de fusion, instantané des droits, anciens libellés d'historique). */
export const CLE_CONGE_ORIGINE_VERS_ACTUELLE: Readonly<Record<string, string>> = Object.fromEntries(
  PERMISSIONS_CONGES.map((p) => [p.ancienneCle, p.key])
);

/**
 * Permissions du RESPONSABLE DE SERVICE (2026-12-18), sans aucun droit RH. La désignation (`Service.responsableId`) dit QUELLE équipe,
 * la permission du RÔLE dit QUOI faire : il faut les deux. La migration 20261218090000 les donne à TOUS les rôles existants (personne
 * ne perd un accès au déploiement) ; on les décoche ensuite dans /admin/roles. Un responsable sans `decider_equipe` ne décide pas :
 * la RH décide à sa place, comme pour un responsable désactivé.
 */
export const PERMISSIONS_RESPONSABLE = [
  {
    key: POINTAGE_PERM.consulterEquipe,
    label: "Responsable de service : consulter son équipe (« Mon équipe »)",
    module: MODULE_POINTAGE_KEY,
  },
  {
    key: POINTAGE_PERM.deciderEquipe,
    label: "Responsable de service : décider les justifications et les congés de son équipe",
    module: MODULE_POINTAGE_KEY,
  },
] as const;

/**
 * Permissions du module qu'un compte ne peut PAS recevoir par délégation (décision D5 du plan de fusion). Le module `pointage` est
 * délégable (`MODULES_DELEGABLES`) ; les permissions de congés y sont entrées par la fusion mais n'ont jamais été délégables : sans cette
 * liste, elles le deviendraient par effet de bord. `reinitialiser` (purge du Pointage) ne l'est pas non plus.
 */
export const PERMISSIONS_POINTAGE_NON_DELEGABLES: readonly string[] = [
  POINTAGE_PERM.reinitialiser,
  ...PERMISSIONS_CONGES.map((p) => p.key),
  // Liées à la désignation comme responsable, lues sur le rôle : une délégation n'aurait pas de sens.
  ...PERMISSIONS_RESPONSABLE.map((p) => p.key),
];

/**
 * Permissions Congés qu'un rôle reçoit, d'après les permissions qu'il porte déjà : la règle de la migration (permission
 * « sœur »), appliquée par le seed pour qu'une base neuve et une base migrée coïncident. `estAdmin` : droits de demande seulement.
 */
export function permissionsCongePourCles(clesDuRole: Iterable<string>, estAdmin = false): string[] {
  const portees = new Set(clesDuRole);
  return PERMISSIONS_CONGES.filter((p) => p.soeurs.some((s) => portees.has(s)))
    .map((p) => p.key)
    .filter((k) => !estAdmin || PERMISSIONS_CONGES_DEMANDE.includes(k));
}

/** `pointage.gerer_jours_feries` si le rôle porte une permission sœur (même règle que la migration) ; jamais pour un rôle `estAdmin`. */
export function permissionsJoursFeriesPourCles(clesDuRole: Iterable<string>, estAdmin = false): string[] {
  if (estAdmin) return [];
  const portees = new Set(clesDuRole);
  return PERMISSION_JOURS_FERIES.soeurs.some((s) => portees.has(s)) ? [PERMISSION_JOURS_FERIES.key] : [];
}
