import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { aAccesBoiteAOutilsRH } from "@/lib/pointage/accesRH";

/**
 * Layout protégé pour l'espace RH du Pointage.
 * Vérifie que l'utilisateur a au moins une permission RH (pointage ou outils des congés) avant de permettre l'accès.
 * Ce n'est jamais une garde suffisante : chaque page revérifie SA permission.
 */
export default async function PointageRHLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  
  if (!session) {
    redirect("/login");
  }

  if (!aAccesBoiteAOutilsRH(session)) {
    redirect("/pointage/pointer?error=acces_refuse_pointage_rh");
  }

  return children;
}
