"use server";

// Server Action de la rubrique « Clôture du mois » de Gestion Compta (GC-10 10b). L'action REVÉRIFIE sa permission puis appelle la
// couche base `cptClotureDb.ts`, qui relit tous les contrôles sous le verrou de clôture. Tracé dans `CptAudit` (signature D5 non branchée).

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { cloturerMoisCpt, getTrustedClientIp, libelleMoisClotureCpt, PERMISSION_CLOTURE_CPT, prisma } from "backend";

import { getSession, hasPermission } from "@/lib/auth";
import { publishDataChanged } from "@/lib/eventBus";

export type ResultatClotureAction = { status: "success" | "error"; message: string };

const DELAI_TRANSACTION_MS = 300_000;

export async function cloturerMoisAction(mois: string): Promise<ResultatClotureAction> {
  const session = await getSession();
  if (!session || !hasPermission(session, PERMISSION_CLOTURE_CPT)) return { status: "error", message: "Action non autorisée." };
  if (typeof mois !== "string" || !/^\d{4}-\d{2}-01$/.test(mois)) return { status: "error", message: "Mois invalide." };
  const ip = getTrustedClientIp(await headers());
  try {
    const r = await prisma.$transaction((tx) => cloturerMoisCpt(tx, { mois, userId: session.user.id, ip }), { timeout: DELAI_TRANSACTION_MS, maxWait: 10_000 });
    if (!r.ok) return { status: "error", message: r.message };
    revalidatePath("/compta", "layout");
    publishDataChanged();
    return { status: "success", message: `Mois ${libelleMoisClotureCpt(r.mois)} clôturé. Photo de la prime acquise : ${r.contratsPhotographies} contrat(s).` };
  } catch (e) {
    console.error("[compta] clôture impossible", e);
    return { status: "error", message: "La clôture a échoué : rien n'a été enregistré." };
  }
}
