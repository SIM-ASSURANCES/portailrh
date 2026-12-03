import { NextResponse } from "next/server";

import { CptMiseEnServiceError, genererSauvegardeCpt, PERMISSION_MISE_EN_SERVICE_CPT, prisma } from "backend";

import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Sauvegarde JSON des lignes que la mise en service de Gestion Compta effacera (GC-11 11e). 401 sans session, 403 sans
 * `cpt.mettre_en_service` (lue sur le rôle), 409 une fois le module en service. L'empreinte SHA-256 renvoyée dans `X-Backup-Sha256`
 * est exigée par la mise en service, qui revérifie que les données n'ont pas changé.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return new NextResponse("Non authentifié.", { status: 401 });
  if (!session.rolePermissions.includes(PERMISSION_MISE_EN_SERVICE_CPT)) return new NextResponse("Accès refusé.", { status: 403 });
  let sauvegarde;
  try {
    sauvegarde = await genererSauvegardeCpt(prisma, session.user.id);
  } catch (e) {
    if (e instanceof CptMiseEnServiceError) return new NextResponse(e.message, { status: 409 });
    throw e;
  }
  const horodatage = new Date().toISOString().replace(/[:.]/g, "-");
  return new NextResponse(sauvegarde.contenu, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sauvegarde-avant-mise-en-service-compta-${horodatage}.json"`,
      "X-Backup-Sha256": sauvegarde.empreinte,
      "Cache-Control": "no-store",
    },
  });
}
