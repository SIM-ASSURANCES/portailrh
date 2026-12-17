// Pointage (Congés compris) — lecture base du noyau commun du circuit (fusion, lot 2.1). Pendant base de `pointageCircuit.ts` (pur).

import type { Prisma } from "./generated/prisma/client";

/**
 * Comptes ACTIFS dont le RÔLE porte la permission `cle` (même lecture que `notifyByPermission`). UNE seule fonction pour les comptes RH des
 * justifications (`pointage.corriger_pointage`), ceux des congés (`pointage.valider_conge`) et les comptes DG (repli) : avant la fusion, chaque
 * module avait la sienne.
 */
export async function comptesActifsAvecPermission(db: Prisma.TransactionClient, cle: string): Promise<string[]> {
  const comptes = await db.user.findMany({
    where: { isActive: true, role: { permissions: { some: { permission: { key: cle } } } } },
    select: { id: true },
  });
  return comptes.map((c) => c.id);
}
