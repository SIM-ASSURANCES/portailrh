import { ROLES_CIBLES } from "backend";

import { GROUPES_COMPTA, profilsDeDepartCompta } from "./groupesCompta";
import { GROUPES_TRESORERIE } from "./groupesTresorerie";

/**
 * Modules dont la matrice des droits est présentée par thème, avec les profils / rôles qui portent chaque permission.
 * Les autres modules gardent la liste simple. Affichage seulement : la permission reste la seule autorité.
 */
export interface ThemeModule {
  groupes: readonly { titre: string; cles: readonly string[] }[];
  profils: (cle: string) => string[];
  /** Préfixe du libellé en base, retiré à l'affichage (le titre du module le dit déjà). */
  prefixeLibelle?: RegExp;
}

/** Rôles du portail qui portent une permission dans l'état cible (`rolesCibles.ts`, source unique du seed). */
export function rolesPortant(cle: string): string[] {
  return ROLES_CIBLES.filter((r) => r.permissions.includes(cle)).map((r) => r.name);
}

/** Rôles éligibles comme destinataires FeedbackApp dans l'état cible. */
export function rolesDestinatairesFeedback(): string[] {
  return ROLES_CIBLES.filter((r) => r.peutRecevoirFeedback).map((r) => r.name);
}

const GROUPES_POINTAGE: ThemeModule["groupes"] = [
  { titre: "Mon pointage", cles: ["pointage.pointer", "pointage.consulter_historique"] },
  { titre: "Suivi des équipes", cles: ["pointage.consulter_tous", "pointage.voir_dashboard_rh", "pointage.voir_reporting"] },
  { titre: "Corrections et paramétrage", cles: ["pointage.pointage_exceptionnel", "pointage.corriger_pointage", "pointage.gerer_horaires"] },
  { titre: "Mise en service", cles: ["pointage.reinitialiser"] },
];

const GROUPES_CONGES: ThemeModule["groupes"] = [
  { titre: "Demande", cles: ["conges.soumettre"] },
  { titre: "Décision RH", cles: ["conges.valider_rh", "conges.annuler"] },
  { titre: "Consultation", cles: ["conges.consulter_tous"] },
];

export const THEMES_MODULES: Record<string, ThemeModule> = {
  compta: { groupes: GROUPES_COMPTA, profils: profilsDeDepartCompta, prefixeLibelle: /^Gestion Compta : / },
  tresorerie: { groupes: GROUPES_TRESORERIE, profils: rolesPortant },
  pointage: { groupes: GROUPES_POINTAGE, profils: rolesPortant },
  conges: { groupes: GROUPES_CONGES, profils: rolesPortant },
};
