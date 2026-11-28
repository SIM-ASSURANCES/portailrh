"use server";

// Server Action du contrôle hebdomadaire : marquer une alerte d'écart avec les conventions « traitée » (C-44).

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { getTrustedClientIp, prisma, traiterEcartRemunerationCpt } from "backend";

import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import { publishDataChanged } from "@/lib/eventBus";

export type ResultatTraitementEcartAction = { status: "success"; message: string } | { status: "error"; message: string };

/**
 * `cpt.gerer_conventions` (c'est la personne qui corrige une convention, ou confirme que l'écart est justifié) ET la lecture de la
 * rémunération (C-36) : l'alerte montre des montants de commission et d'honoraires.
 */
export async function traiterEcartRemunerationAction(alerteId: string, motif: string): Promise<ResultatTraitementEcartAction> {
  const session = await getSession();
  if (!session || !peutVoirRemunerationCpt(session) || !hasPermission(session, "cpt.gerer_conventions")) return { status: "error", message: "Action non autorisée." };
  if (typeof alerteId !== "string" || typeof motif !== "string") return { status: "error", message: "Demande invalide." };
  const ip = getTrustedClientIp(await headers());
  const r = await prisma.$transaction((tx) => traiterEcartRemunerationCpt(tx, { alerteId, motif, userId: session.user.id, ip }));
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath("/compta", "layout");
  publishDataChanged();
  return { status: "success", message: "Alerte marquée traitée." };
}
