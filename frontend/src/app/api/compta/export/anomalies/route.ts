import { NextResponse } from "next/server";

import { libelleTypeAnomalieCpt, lireFiltresAnomaliesCpt, parcourirAnomaliesCpt, prisma, type ColonneExportCpt, type LigneExportCpt } from "backend";

import { getSession, hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";
import { exporterEnFlux, TYPE_MIME_EXPORT_CPT } from "@/lib/compta/exportFlux";

/**
 * Export des anomalies (GC-10 10a), en flux : `GET /api/compta/export/anomalies?format=csv|xlsx` et les MÊMES filtres que l'écran.
 * Mêmes droits que l'écran : `cpt.consulter` (401 / 403) ; les écarts avec les conventions seulement avec la lecture de la rémunération.
 */
const COLONNES: ColonneExportCpt[] = [
  { cle: "type", titre: "Type", type: "texte", largeur: 36 },
  { cle: "date", titre: "Date", type: "date" },
  { cle: "objet", titre: "Objet", type: "texte", largeur: 40 },
  { cle: "montant", titre: "Montant (FCFA)", type: "montant" },
  { cle: "detail", titre: "Détail", type: "texte", largeur: 60 },
  { cle: "etat", titre: "État", type: "texte" },
  { cle: "traiteeLe", titre: "Traitée le", type: "date" },
  { cle: "traiteePar", titre: "Traitée par", type: "texte", largeur: 24 },
  { cle: "motif", titre: "Motif", type: "texte", largeur: 40 },
];

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!hasPermission(session, "cpt.consulter")) return NextResponse.json({ error: "Action non autorisée." }, { status: 403 });

  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "csv";
  if (format !== "xlsx" && format !== "csv") return NextResponse.json({ error: "Format inconnu (xlsx ou csv)." }, { status: 400 });
  const filtres = { ...lireFiltresAnomaliesCpt(Object.fromEntries(url.searchParams)), page: 1 };
  // En flux (GC-10 10d) : les anomalies sont lues par lots, jamais toutes à la fois.
  const source = parcourirAnomaliesCpt(prisma, filtres, { avecEcarts: peutVoirRemunerationCpt(session) });
  const lignes = (async function* (): AsyncGenerator<LigneExportCpt> {
    for await (const a of source) {
      yield {
        type: libelleTypeAnomalieCpt(a.type),
        date: a.date,
        objet: a.libelle,
        montant: a.montant === null ? null : Number(a.montant),
        detail: a.detail,
        etat: a.traitement ? "Traitée" : "Ouverte",
        traiteeLe: a.traitement?.le ?? null,
        traiteePar: a.traitement?.par ?? null,
        motif: a.traitement?.motif ?? null,
      };
    }
  })();
  const flux = exporterEnFlux({ format, nomFeuille: "Anomalies", colonnes: COLONNES, lignes });
  return new Response(flux, {
    headers: { "Content-Type": TYPE_MIME_EXPORT_CPT[format], "Content-Disposition": `attachment; filename="anomalies.${format}"`, "Cache-Control": "no-store" },
  });
}
