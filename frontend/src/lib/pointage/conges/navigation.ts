import { hasPermission } from "@/lib/auth";
import { PERMISSION_DG_CONGE } from "backend";
import type { ModuleCongeNav } from "@/components/layout/nav";
import { chargerFileDecisionConges, type SessionPortail } from "@/lib/pointage/conges/lecture";

/** Entrées de menu du module Congés ; les layouts du module restent les gardes d'accès. */
export async function chargerNavConges(
  session: SessionPortail,
  /** `estResponsableDecideur` : responsable d'un service ET `pointage.decider_equipe`. */
  estResponsableDeService: boolean
): Promise<ModuleCongeNav | null> {
  const soumettre = hasPermission(session, "pointage.demander_conge");
  const estRH = session.rolePermissions.includes("pointage.valider_conge");
  const consulteTous = hasPermission(session, "pointage.consulter_conges");
  const estDG = session.rolePermissions.includes(PERMISSION_DG_CONGE);
  const peutDecider = estResponsableDeService || estRH || estDG;
  const acces = soumettre || estRH || consulteTous || estResponsableDeService || estDG;
  if (!acces) return null;

  const file = peutDecider ? await chargerFileDecisionConges(session) : null;
  return {
    soumettre,
    aDecider: file && (file.length > 0 || estRH || estResponsableDeService) ? file.length : null,
  };
}
