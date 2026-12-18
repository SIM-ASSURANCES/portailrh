import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth";
import { exporterEnFlux, TYPE_MIME_EXPORT_CPT } from "@/lib/compta/exportFlux";
import { LISTES_EXPORT_CPT } from "@/lib/compta/listesExport";

/**
 * Export en flux des listes de Gestion Compta (GC-10 10d) : `GET /api/compta/export/listes/[liste]?format=csv|xlsx` et les MÊMES filtres
 * que l'écran. Mêmes droits que l'écran, revérifiés ici : 401 sans session, 403 sans le droit, 404 liste inconnue.
 */
export async function GET(request: Request, { params }: { params: Promise<{ liste: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const { liste } = await params;
  if (!Object.hasOwn(LISTES_EXPORT_CPT, liste)) return NextResponse.json({ error: "Liste inconnue." }, { status: 404 });
  const definition = LISTES_EXPORT_CPT[liste];
  if (!definition.autorise(session)) return NextResponse.json({ error: "Action non autorisée." }, { status: 403 });

  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "csv";
  if (format !== "xlsx" && format !== "csv") return NextResponse.json({ error: "Format inconnu (xlsx ou csv)." }, { status: 400 });
  const flux = exporterEnFlux({ format, nomFeuille: definition.feuille, colonnes: definition.colonnes, lignes: definition.lignes(Object.fromEntries(url.searchParams)) });
  return new Response(flux, {
    headers: {
      "Content-Type": TYPE_MIME_EXPORT_CPT[format],
      "Content-Disposition": `attachment; filename="${liste}-${new Date().toISOString().slice(0, 10)}.${format}"`,
      "Cache-Control": "no-store",
    },
  });
}
