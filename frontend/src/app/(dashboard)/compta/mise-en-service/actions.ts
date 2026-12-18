"use server";

// Server Action « Mise en service » de Gestion Compta (GC-11 11e). La permission est relue sur le RÔLE ici ET par la couche base
// (`cptMiseEnService.ts`), qui fait tout dans une transaction. Les fichiers déposés effacés sont supprimés APRÈS la validation.

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { CptMiseEnServiceError, getTrustedClientIp, mettreEnServiceCpt, PERMISSION_MISE_EN_SERVICE_CPT, prisma } from "backend";

import { getSession } from "@/lib/auth";
import { retirerFichierCpt } from "@/lib/compta/pieceJointe";
import { publishDataChanged } from "@/lib/eventBus";

export type ResultatMiseEnServiceAction = { status: "success" | "error"; message: string };

export async function mettreEnServiceCptAction(confirmation: string, sauvegardeSha256: string): Promise<ResultatMiseEnServiceAction> {
  const session = await getSession();
  if (!session || !session.rolePermissions.includes(PERMISSION_MISE_EN_SERVICE_CPT)) {
    return { status: "error", message: "Action non autorisée." };
  }
  if (typeof confirmation !== "string" || typeof sauvegardeSha256 !== "string") return { status: "error", message: "Saisie invalide." };
  const ip = getTrustedClientIp(await headers());
  try {
    const r = await mettreEnServiceCpt(prisma, { userId: session.user.id, confirmation, sauvegardeSha256, ip });
    await Promise.all(r.fichiers.map((url) => retirerFichierCpt(url)));
    revalidatePath("/compta", "layout");
    publishDataChanged();
    const total = Object.values(r.decompte).reduce((a, b) => a + b, 0);
    return { status: "success", message: `Gestion Compta est en service. ${total} ligne(s) de données antérieures effacée(s) ; les référentiels sont intacts.` };
  } catch (e) {
    if (e instanceof CptMiseEnServiceError) return { status: "error", message: e.message };
    console.error("[compta] mise en service impossible", e);
    return { status: "error", message: "La mise en service a échoué : rien n'a été effacé ni activé." };
  }
}
