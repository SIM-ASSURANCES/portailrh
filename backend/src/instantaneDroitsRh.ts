// Instantané des droits Pointage et Congés — LOGIQUE PURE (fusion des Congés dans le module Pointage, lot 0).
//
// Sert à PROUVER, avant puis après la migration du lot 1, qu'aucune permission n'a été gagnée ou perdue par un rôle, qu'aucune
// délégation n'a changé et qu'aucune donnée métier n'a été touchée. Les 4 permissions de congés changent de clé (et de module) :
// toutes les comparaisons se font donc sur la clé CANONIQUE (l'ancienne clé), jamais sur la clé brute.
//
// Aucun accès base ici : la lecture est faite par `backend/prisma/instantane-droits-rh.ts` (transaction en lecture seule).

/** Les 9 permissions du Pointage (clés d'origine, inchangées par la fusion) puis les 4 permissions de congés (clés d'origine). */
export const PERMISSIONS_CANONIQUES_POINTAGE: readonly string[] = [
  "pointage.pointer",
  "pointage.consulter_historique",
  "pointage.consulter_tous",
  "pointage.pointage_exceptionnel",
  "pointage.corriger_pointage",
  "pointage.gerer_horaires",
  "pointage.voir_dashboard_rh",
  "pointage.voir_reporting",
  "pointage.reinitialiser",
];

export const PERMISSIONS_CANONIQUES_CONGES: readonly string[] = [
  "conges.soumettre",
  "conges.valider_rh",
  "conges.annuler",
  "conges.consulter_tous",
];

/** Nouvelle clé (après le lot 1) → clé d'origine. Décision D2 du plan. */
export const CLE_NOUVELLE_VERS_CANONIQUE: Readonly<Record<string, string>> = {
  "pointage.demander_conge": "conges.soumettre",
  "pointage.valider_conge": "conges.valider_rh",
  "pointage.annuler_conge": "conges.annuler",
  "pointage.consulter_conges": "conges.consulter_tous",
};

export const PERMISSIONS_CANONIQUES: readonly string[] = [...PERMISSIONS_CANONIQUES_POINTAGE, ...PERMISSIONS_CANONIQUES_CONGES];

/** Tables métier qui ne doivent JAMAIS être modifiées par la fusion (contrôle A7 de la recette). */
export const TABLES_METIER_SURVEILLEES: readonly string[] = [
  "Pointage",
  "JustificationPointage",
  "CorrectionPointage",
  "Absence",
  "PlageAbsenceAutorisee",
  "JourFerie",
  "DemandeConge",
  "ParametrageHoraire",
];

/** Clé d'origine d'une permission (la clé elle-même si elle n'a pas été renommée). */
export function cleCanonique(cle: string): string {
  return CLE_NOUVELLE_VERS_CANONIQUE[cle] ?? cle;
}

/** Une permission des 13 (quelle que soit sa clé, ancienne ou nouvelle). */
export function estPermissionDuPerimetre(cle: string): boolean {
  return PERMISSIONS_CANONIQUES.includes(cleCanonique(cle));
}

export interface PermissionInstantane {
  cle: string;
  canonique: string;
  module: string;
  label: string;
}

export interface RoleInstantane {
  name: string;
  estAdmin: boolean;
  nbComptesActifs: number;
  /** Clés canoniques triées, limitées aux 13 permissions du périmètre. */
  permissions: string[];
}

export interface DelegationInstantane {
  donneurId: string;
  beneficiaireId: string;
  /** Clé canonique. */
  permission: string;
  estActive: boolean;
  revoquee: boolean;
}

export interface DonneesInstantane {
  table: string;
  lignes: number;
  /** MD5 du contenu de toute la table (ordonné par identifiant) ; `null` si la table est vide. */
  empreinte: string | null;
}

export interface ModuleInstantane {
  key: string;
  label: string;
  isActive: boolean;
}

export interface InstantaneDroits {
  version: 1;
  genereLe: string;
  modules: ModuleInstantane[];
  permissions: PermissionInstantane[];
  roles: RoleInstantane[];
  delegations: DelegationInstantane[];
  donnees: DonneesInstantane[];
}

/** Entrées brutes lues en base (avant normalisation). */
export interface LectureDroits {
  modules: ModuleInstantane[];
  permissions: { key: string; label: string; moduleKey: string }[];
  roles: { name: string; estAdmin: boolean; nbComptesActifs: number; permissions: string[] }[];
  delegations: { donneurId: string; beneficiaireId: string; permissionKey: string; estActive: boolean; revokedAt: Date | null }[];
  donnees: DonneesInstantane[];
}

function parNom<T>(cle: (x: T) => string) {
  return (a: T, b: T) => cle(a).localeCompare(cle(b), "fr");
}

/** Normalise une lecture brute : périmètre des 13 permissions, clés canoniques, tout trié (comparaison stable). */
export function construireInstantane(lecture: LectureDroits, genereLe: string): InstantaneDroits {
  const permissions = lecture.permissions
    .filter((p) => estPermissionDuPerimetre(p.key))
    .map((p) => ({ cle: p.key, canonique: cleCanonique(p.key), module: p.moduleKey, label: p.label }))
    .sort(parNom((p) => p.canonique));
  const roles = lecture.roles
    .map((r) => ({
      name: r.name,
      estAdmin: r.estAdmin,
      nbComptesActifs: r.nbComptesActifs,
      permissions: [...new Set(r.permissions.filter(estPermissionDuPerimetre).map(cleCanonique))].sort(),
    }))
    .sort(parNom((r) => r.name));
  const delegations = lecture.delegations
    .filter((d) => estPermissionDuPerimetre(d.permissionKey))
    .map((d) => ({
      donneurId: d.donneurId,
      beneficiaireId: d.beneficiaireId,
      permission: cleCanonique(d.permissionKey),
      estActive: d.estActive,
      revoquee: d.revokedAt !== null,
    }))
    .sort(parNom((d) => `${d.permission}|${d.donneurId}|${d.beneficiaireId}|${d.estActive}|${d.revoquee}`));
  const modules = lecture.modules.filter((m) => ["pointage", "conges"].includes(m.key)).sort(parNom((m) => m.key));
  const donnees = [...lecture.donnees].sort(parNom((d) => d.table));
  return { version: 1, genereLe, modules, permissions, roles, delegations, donnees };
}

export interface ComparaisonInstantanes {
  /** Différences qui signifient une régression (droit gagné ou perdu, délégation modifiée, donnée touchée). */
  differences: string[];
  /** Changements attendus de la fusion (modules, clés renommées) : à lire, pas à corriger. */
  informations: string[];
}

const cleDelegation = (d: DelegationInstantane) => `${d.permission} | ${d.donneurId} → ${d.beneficiaireId} | ${d.estActive ? "active" : "inactive"}${d.revoquee ? ", révoquée" : ""}`;

/** Compare deux instantanés (avant / après). `differences` vide = aucune régression de droits ni de données. */
export function comparerInstantanes(avant: InstantaneDroits, apres: InstantaneDroits): ComparaisonInstantanes {
  const differences: string[] = [];
  const informations: string[] = [];

  // Permissions du périmètre : mêmes 13 clés canoniques des deux côtés.
  const permAvant = new Set(avant.permissions.map((p) => p.canonique));
  const permApres = new Set(apres.permissions.map((p) => p.canonique));
  for (const c of permAvant) if (!permApres.has(c)) differences.push(`Permission disparue : ${c}`);
  for (const c of permApres) if (!permAvant.has(c)) differences.push(`Permission apparue : ${c}`);

  // Droits rôle par rôle.
  const rolesAvant = new Map(avant.roles.map((r) => [r.name, r]));
  const rolesApres = new Map(apres.roles.map((r) => [r.name, r]));
  for (const [nom, r] of rolesAvant) {
    const a = rolesApres.get(nom);
    if (!a) {
      differences.push(`Rôle disparu : ${nom}`);
      continue;
    }
    for (const p of r.permissions) if (!a.permissions.includes(p)) differences.push(`Rôle « ${nom} » : permission PERDUE ${p}`);
    for (const p of a.permissions) if (!r.permissions.includes(p)) differences.push(`Rôle « ${nom} » : permission GAGNÉE ${p}`);
    if (r.estAdmin !== a.estAdmin) differences.push(`Rôle « ${nom} » : estAdmin ${r.estAdmin} → ${a.estAdmin}`);
    if (r.nbComptesActifs !== a.nbComptesActifs) differences.push(`Rôle « ${nom} » : comptes actifs ${r.nbComptesActifs} → ${a.nbComptesActifs}`);
  }
  for (const nom of rolesApres.keys()) if (!rolesAvant.has(nom)) differences.push(`Rôle apparu : ${nom}`);

  // Délégations : ensemble identique.
  const dAvant = new Set(avant.delegations.map(cleDelegation));
  const dApres = new Set(apres.delegations.map(cleDelegation));
  for (const d of dAvant) if (!dApres.has(d)) differences.push(`Délégation disparue ou modifiée : ${d}`);
  for (const d of dApres) if (!dAvant.has(d)) differences.push(`Délégation apparue ou modifiée : ${d}`);

  // Données métier : mêmes comptes, mêmes empreintes.
  const tAvant = new Map(avant.donnees.map((d) => [d.table, d]));
  const tApres = new Map(apres.donnees.map((d) => [d.table, d]));
  for (const [table, d] of tAvant) {
    const a = tApres.get(table);
    if (!a) {
      differences.push(`Table non relevée après : ${table}`);
      continue;
    }
    if (d.lignes !== a.lignes) differences.push(`Table ${table} : ${d.lignes} → ${a.lignes} ligne(s)`);
    else if (d.empreinte !== a.empreinte) differences.push(`Table ${table} : contenu modifié (empreinte différente, même nombre de lignes)`);
  }

  // Informations : modules et clés renommées (attendus).
  const modAvant = avant.modules.map((m) => m.key).join(", ") || "(aucun)";
  const modApres = apres.modules.map((m) => m.key).join(", ") || "(aucun)";
  if (modAvant !== modApres) informations.push(`Modules concernés : ${modAvant} → ${modApres}`);
  const cleAvant = new Map(avant.permissions.map((p) => [p.canonique, p]));
  for (const p of apres.permissions) {
    const a = cleAvant.get(p.canonique);
    if (a && (a.cle !== p.cle || a.module !== p.module)) informations.push(`${a.cle} (${a.module}) → ${p.cle} (${p.module})`);
  }
  return { differences, informations };
}
