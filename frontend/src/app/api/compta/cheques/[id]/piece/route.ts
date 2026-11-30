import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

import { prisma } from "backend";

import { getSession, hasPermission } from "@/lib/auth";
import { cheminFichierCpt } from "@/lib/compta/pieceJointe";

/** Photo d'un chèque (lot GC-4f) : lecture réservée à qui consulte le module (`cpt.consulter`). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!hasPermission(session, "cpt.consulter")) return NextResponse.json({ error: "Action non autorisée." }, { status: 403 });

  const { id } = await params;
  const cheque = await prisma.cptCheque.findUnique({ where: { id }, select: { piece: { select: { url: true, mime: true } } } });
  if (!cheque?.piece) return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });

  let contenu: Buffer;
  try {
    contenu = await readFile(cheminFichierCpt(cheque.piece.url));
  } catch {
    return NextResponse.json({ error: "Fichier introuvable sur le serveur." }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(contenu), {
    headers: {
      "Content-Type": cheque.piece.mime,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
