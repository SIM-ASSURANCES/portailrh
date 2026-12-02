"use server";

// Traitement des anomalies (GC-10 10a). Le droit dépend de la source et se revérifie ICI : un bouton grisé n'est qu'un confort.

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import {
  anomalieDImportDeReleveCpt,
  getTrustedClientIp,
  PREFIXE_TYPE_IMPORT_CPT,
  prisma,
  TYPE_ECART_ANOMALIE_CPT,
  traiterAnomalieEnregistreeCpt,
  traiterFaitDetecteCpt,
} from "backend";

import { getSession } from "@/lib/auth";
import { publishDataChanged } from "@/lib/eventBus";
import { peutTraiterAnomalieCpt } from "@/lib/compta/droitsAnomalies";

export type ResultatAnomalieCpt = { status: "success" | "error"; message: string };

export async function traiterAnomalieCptAction(type: string, cle: string, motif: string): Promise<ResultatAnomalieCpt> {
  const session = await getSession();
  if (!session || typeof type !== "string" || typeof cle !== "string") return { status: "error", message: "Action non autorisée." };

  const enregistree = type === TYPE_ECART_ANOMALIE_CPT || type.startsWith(PREFIXE_TYPE_IMPORT_CPT);
  let deReleve = false;
  if (type.startsWith(PREFIXE_TYPE_IMPORT_CPT)) {
    const r = await anomalieDImportDeReleveCpt(prisma, cle);
    if (r === null) return { status: "error", message: "Anomalie introuvable." };
    deReleve = r;
  }
  if (!peutTraiterAnomalieCpt(session, type, deReleve)) return { status: "error", message: "Action non autorisée." };

  const ip = getTrustedClientIp(await headers());
  const resultat = await prisma.$transaction(
    (tx) =>
      enregistree
        ? traiterAnomalieEnregistreeCpt(tx, { type, id: cle, motif, userId: session.user.id, ip })
        : traiterFaitDetecteCpt(tx, { type, cle, motif, userId: session.user.id, ip }),
    { timeout: 60_000 },
  );
  if (!resultat.ok) return { status: "error", message: resultat.message };
  revalidatePath("/compta", "layout");
  publishDataChanged();
  return { status: "success", message: "Anomalie marquée traitée." };
}
