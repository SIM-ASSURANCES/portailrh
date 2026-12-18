import { NextResponse } from "next/server";

import { ecrireAuditCpt, getTrustedClientIp, prisma } from "backend";

import { getSession, hasPermission } from "@/lib/auth";
import {
  CptPieceJointeError,
  deposerFichierCpt,
  enregistrerCptPieceJointe,
  retirerFichierCpt,
  type ExtensionCpt,
} from "@/lib/compta/pieceJointe";

/**
 * Dépôt de la photo d'un chèque (lot GC-4f) : facultative, rattachée au chèque par l'action de saisie. Même droit que la saisie
 * (`cpt.importer_releves`). Le type est déduit du CONTENU (signature binaire), jamais du nom ni du type annoncés par le navigateur.
 */

const TAILLE_MAX_MO = 8;
const OCTETS_MAX = TAILLE_MAX_MO * 1024 * 1024;

function typeDeLaPhoto(contenu: Buffer): ExtensionCpt | null {
  if (contenu.subarray(0, 4).toString("latin1") === "%PDF") return "pdf";
  if (contenu.length > 3 && contenu[0] === 0xff && contenu[1] === 0xd8 && contenu[2] === 0xff) return "jpg";
  if (contenu.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return null;
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!hasPermission(session, "cpt.importer_releves")) return NextResponse.json({ error: "Action non autorisée." }, { status: 403 });

  const messageTropGros = `La photo dépasse la taille maximale autorisée (${TAILLE_MAX_MO} Mo).`;
  const annonce = Number(request.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > OCTETS_MAX + 1024 * 1024) return NextResponse.json({ error: messageTropGros }, { status: 400 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: messageTropGros }, { status: 400 });
  }
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
  if (file.size > OCTETS_MAX) return NextResponse.json({ error: messageTropGros }, { status: 400 });

  const contenu = Buffer.from(await file.arrayBuffer());
  const type = typeDeLaPhoto(contenu);
  if (!type) return NextResponse.json({ error: "Type de fichier non reconnu (photo JPG ou PNG, ou PDF)." }, { status: 400 });

  const url = await deposerFichierCpt(contenu, type);
  try {
    const piece = await prisma.$transaction(async (tx) => {
      const creee = await enregistrerCptPieceJointe(tx, { url, nomOrigine: file.name, userId: session.user.id });
      await ecrireAuditCpt(tx, {
        entite: "CptPieceJointe",
        entiteId: creee.id,
        action: "depot_photo_cheque",
        apres: { nomOrigine: creee.nomOrigine, type, taille: creee.taille, sha256: creee.sha256 },
        userId: session.user.id,
        ip: getTrustedClientIp(request.headers),
      });
      return creee;
    });
    return NextResponse.json({ pieceJointeId: piece.id });
  } catch (erreur) {
    await retirerFichierCpt(url);
    if (erreur instanceof CptPieceJointeError) return NextResponse.json({ error: erreur.message }, { status: 400 });
    throw erreur;
  }
}
