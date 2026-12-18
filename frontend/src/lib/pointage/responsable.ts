import { POINTAGE_PERM, prisma } from "backend";

/**
 * Droits du responsable de service (2026-12-18). Il faut LES DEUX : être désigné responsable (`Service.responsableId`, qui dit quelle
 * équipe) et porter la permission sur son RÔLE (qui dit quoi faire). Aucune de ces permissions ne donne un droit RH.
 */
interface SessionResponsable {
  user: { id: string };
  rolePermissions: string[];
}

async function estResponsableAvec(session: SessionResponsable, permission: string): Promise<boolean> {
  if (!session.rolePermissions.includes(permission)) return false;
  return (await prisma.service.count({ where: { responsableId: session.user.id } })) > 0;
}

/** Décide les justifications et les congés de son équipe (« À décider », détail des demandes de son service). */
export function estResponsableDecideur(session: SessionResponsable): Promise<boolean> {
  return estResponsableAvec(session, POINTAGE_PERM.deciderEquipe);
}

/** Consulte « Mon équipe ». */
export function estResponsableConsultant(session: SessionResponsable): Promise<boolean> {
  return estResponsableAvec(session, POINTAGE_PERM.consulterEquipe);
}
