import { redirect } from "next/navigation";

import { getSession, hasPermission } from "@/lib/auth";
import { estResponsableDecideur } from "@/lib/pointage/responsable";
import { PERMISSION_DG_CONGE } from "backend";

/**
 * Module Congés. Chaque page revérifie elle-même ce dont elle a besoin ; ce layout ne fait que garder la session et fixer la
 * largeur (jamais une garde suffisante à elle seule). La navigation vit dans le menu et la « Boîte à Outils RH ».
 */
export default async function CongesLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const estRH = session.rolePermissions.includes("pointage.valider_conge");
  const estDG = session.rolePermissions.includes(PERMISSION_DG_CONGE);
  const peutSoumettre = hasPermission(session, "pointage.demander_conge");
  const consulteTous = hasPermission(session, "pointage.consulter_conges");
  // Responsable ACTUEL d'un service avec `pointage.decider_equipe` : il décide les demandes de son service sans droit RH. Cet accès
  // ne donne que « À décider » et le détail des demandes de son service, jamais « Mes congés ».
  const estResponsable = await estResponsableDecideur(session);
  if (!peutSoumettre && !estRH && !consulteTous && !estResponsable && !estDG) redirect("/?error=acces_refuse_conges");

  return <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">{children}</div>;
}
