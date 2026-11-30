// Gestion Compta, lot GC-4f : application en base des chèques et des espèces. Les RÈGLES sont celles de `cptCaisse.ts` (pur) ; ce module
// ajoute ce que seule la base garantit. Tout se passe dans la transaction de l'appelant, et aucun refus n'arrive après une écriture.
//  - saisie : verrou par (compte, référence) puis unicité (compte, référence) en base (RG-04) : deux saisies simultanées, une seule passe ;
//  - remise : MÊME verrou global que l'import des relevés (`cpt:releves`) : une remise et un relevé ne se disputent jamais une ligne ;
//  - impayé : l'encaissement est verrouillé comme à la validation d'un rattachement : les deux gestes ne se croisent pas. La
//    neutralisation classe le reste « pas une prime » avec son motif (RG-03) ; rien n'est supprimé ni réécrit.
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { ecrireAudit } from "./cptAudit";
import {
  controlerSaisieCaisseCpt,
  messageDoublonCaisseCpt,
  referenceCaisseCpt,
  TYPE_SOURCE_CAISSE_CPT,
  type ChampSaisieCaisseCpt,
  type ContexteDateCpt,
  type GenreCaisseCpt,
  type SaisieCaisseCpt,
} from "./cptCaisse";
import { texteDepuisCentimes } from "./cptEcheancier";
import { cleSequenceAnnuelle, prochainNumero } from "./cptSequence";

export type CptCaisseTx = Prisma.TransactionClient;

export interface ParametresCaisseCpt {
  userId: string;
  ip?: string | null;
  maintenant?: Date;
}

export const MIMES_PHOTO_CHEQUE_CPT = ["image/jpeg", "image/png", "application/pdf"] as const;

const jour = (texte: string) => new Date(`${texte}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function contexteDates(db: Pick<PrismaClient, "cptPeriode">, maintenant: Date): Promise<ContexteDateCpt> {
  const clotures = await db.cptPeriode.findMany({ where: { statut: "CLOTUREE" }, select: { mois: true } });
  return { aujourdhui: iso(maintenant), moisClotures: new Set(clotures.map((c) => iso(c.mois).slice(0, 7))) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Saisie d'un chèque ou d'un reçu d'espèces
// ---------------------------------------------------------------------------------------------------------------------

export type ResultatSaisieCaisseCpt =
  | { ok: true; encaissementId: string; reference: string; chequeId: string | null; montant: string }
  | { ok: false; message: string; erreurs?: Partial<Record<ChampSaisieCaisseCpt, string>> };

export async function saisirPieceCaisseCpt(
  db: CptCaisseTx,
  p: ParametresCaisseCpt & SaisieCaisseCpt & { genre: GenreCaisseCpt; compteId: string; pieceId?: string | null },
): Promise<ResultatSaisieCaisseCpt> {
  const maintenant = p.maintenant ?? new Date();
  const controle = controlerSaisieCaisseCpt(p.genre, p, await contexteDates(db, maintenant));
  if (!controle.ok) return controle;
  const v = controle.valeurs;

  const compte = await db.cptCompte.findUnique({ where: { id: p.compteId }, select: { id: true, libelle: true, type: true, actif: true } });
  if (!compte || compte.type !== "CAISSE") return { ok: false, message: "Choisissez un compte de type Caisse (Référentiels > Comptes)." };
  if (!compte.actif) return { ok: false, message: `Le compte « ${compte.libelle} » est désactivé.` };

  const referenceReleve = referenceCaisseCpt(p.genre, v.numero);
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cpt:caisse:${compte.id}:${referenceReleve}`}))`;
  const existant = await db.cptEncaissement.findUnique({
    where: { compteId_referenceReleve: { compteId: compte.id, referenceReleve } },
    select: { reference: true, dateValeur: true },
  });
  if (existant) {
    return { ok: false, message: messageDoublonCaisseCpt(p.genre, v.numero, compte.libelle, { reference: existant.reference, date: iso(existant.dateValeur) }) };
  }

  const pieceId = p.genre === "CHEQUE" ? p.pieceId || null : null;
  if (pieceId) {
    const piece = await db.cptPieceJointe.findUnique({
      where: { id: pieceId },
      select: { deposeeParId: true, mime: true, import: { select: { id: true } }, photoCheque: { select: { id: true } } },
    });
    if (!piece || piece.deposeeParId !== p.userId || piece.import || piece.photoCheque || !(MIMES_PHOTO_CHEQUE_CPT as readonly string[]).includes(piece.mime)) {
      return { ok: false, message: "Photo du chèque introuvable ou déjà utilisée : déposez-la de nouveau." };
    }
  }

  const reference = await prochainNumero(db, cleSequenceAnnuelle("CPE", Number(v.date.slice(0, 4))));
  const montant = texteDepuisCentimes(v.montant);
  const libelle = p.genre === "CHEQUE" ? `Chèque n° ${v.numero} — ${v.personne}` : `Espèces, reçu de caisse n° ${v.numero}`;
  const encaissement = await db.cptEncaissement.create({
    data: {
      reference,
      compteId: compte.id,
      referenceReleve,
      dateValeur: jour(v.date),
      montant,
      typeFlux: "ENCAISSEMENT",
      typeSource: TYPE_SOURCE_CAISSE_CPT[p.genre],
      payeur: v.personne,
      referenceClient: v.referenceClient,
      libelle,
      statut: "A_RATTACHER",
      resteARattacher: montant,
      creeParId: p.userId,
    },
    select: { id: true },
  });
  let chequeId: string | null = null;
  if (p.genre === "CHEQUE") {
    const cheque = await db.cptCheque.create({
      data: { encaissementId: encaissement.id, dateReception: jour(v.date), numero: v.numero, tireur: v.personne, montant, pieceId, creeParId: p.userId },
      select: { id: true },
    });
    chequeId = cheque.id;
  }
  await ecrireAudit(db, {
    entite: "CptEncaissement",
    entiteId: encaissement.id,
    action: p.genre === "CHEQUE" ? "saisie_cheque" : "saisie_especes",
    apres: { reference, compteId: compte.id, referenceReleve, montant, personne: v.personne, referenceClient: v.referenceClient, chequeId, pieceId },
    mois: jour(`${v.date.slice(0, 7)}-01`),
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true, encaissementId: encaissement.id, reference, chequeId, montant };
}
