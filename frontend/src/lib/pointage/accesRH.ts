import { PERMISSION_ETAPE_RH_CONGE } from "backend";

import { hasPermission } from "@/lib/auth";
import type { SessionPortail } from "@/lib/pointage/conges/lecture";

/**
 * Accès à la « Boîte à Outils RH » (`/pointage/rh`). Deux familles distinctes : les écrans RH du pointage et les outils RH des congés.
 * Un droit de congés ouvre la Boîte à Outils et ses cartes de congés, JAMAIS les écrans du pointage.
 */
const PERMISSIONS_ECRANS_RH_POINTAGE = [
  "pointage.consulter_tous",
  "pointage.pointage_exceptionnel",
  "pointage.corriger_pointage",
  "pointage.gerer_horaires",
  "pointage.voir_dashboard_rh",
  "pointage.voir_reporting",
] as const;

export function aAccesEcransRHPointage(session: SessionPortail): boolean {
  return PERMISSIONS_ECRANS_RH_POINTAGE.some((permission) => hasPermission(session, permission));
}

/** Mêmes conditions que les pages elles-mêmes : « Toutes les demandes de congé » et « Saisir un congé » (permission du RÔLE). */
export function outilsCongesRH(session: SessionPortail): { toutes: boolean; saisie: boolean } {
  const saisie = session.rolePermissions.includes(PERMISSION_ETAPE_RH_CONGE);
  return { saisie, toutes: saisie || hasPermission(session, "pointage.consulter_conges") };
}

export function aAccesBoiteAOutilsRH(session: SessionPortail): boolean {
  const conges = outilsCongesRH(session);
  return aAccesEcransRHPointage(session) || conges.toutes || conges.saisie;
}

/** Carte raccourci « À décider » : comptes RH seulement (décision par le RÔLE, comme la file). */
export function aRaccourciADeciderRH(session: SessionPortail): boolean {
  return [PERMISSION_ETAPE_RH_CONGE, "pointage.corriger_pointage"].some((permission) => session.rolePermissions.includes(permission));
}
