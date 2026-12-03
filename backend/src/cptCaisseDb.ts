// Gestion Compta, lot GC-4f : application en base des chèques et des espèces. Les RÈGLES sont celles de `cptCaisse.ts` (pur) ; ce module
// ajoute ce que seule la base garantit. Tout se passe dans la transaction de l'appelant, et aucun refus n'arrive après une écriture.
//  - saisie : verrou par (compte, référence) puis unicité (compte, référence) en base (RG-04) : deux saisies simultanées, une seule passe ;
//  - remise : MÊME verrou global que l'import des relevés (`cpt:releves`) : une remise et un relevé ne se disputent jamais une ligne ;
//  - impayé : l'encaissement est verrouillé comme à la validation d'un rattachement : les deux gestes ne se croisent pas. La
//    neutralisation classe le reste « pas une prime » avec son motif (RG-03) ; rien n'est supprimé ni réécrit.
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { dansLaFenetreReconnaissanceCpt, dateReconnaissanceCpt } from "./cptCloture";
import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { ecrireAudit } from "./cptAudit";
import {
  apparierRemiseCpt,
  controlerImpayeCpt,
  controlerSaisieCaisseCpt,
  estLigneBancaireDuChequeCpt,
  etatRemiseCpt,
  FENETRE_REMISE_JOURS_CPT,
  messageDoublonCaisseCpt,
  messageLigneCouverteCpt,
  motifNeutralisationCpt,
  referenceCaisseCpt,
  refusImpayeCpt,
  refusValidationChequeCpt,
  refusValidationEspecesCpt,
  refusRapprochementRemiseCpt,
  refusRemiseCpt,
  TYPE_SOURCE_CAISSE_CPT,
  TYPE_SOURCE_REMISE_CPT,
  TYPES_COMPTE_DE_REMISE_CPT,
  type ChampSaisieCaisseCpt,
  type ContexteDateCpt,
  type EtatRemiseCpt,
  type GenreCaisseCpt,
  type LigneBanqueCandidateCpt,
  type PieceARemettreCpt,
  type SaisieCaisseCpt,
  type SituationChequeCpt,
  type TypeRemiseCpt,
} from "./cptCaisse";
import { enCentimesEcheancier, texteDepuisCentimes } from "./cptEcheancier";
import { cleSequenceAnnuelle, prochainNumero } from "./cptSequence";
import { RATTACHEMENT_VIVANT_CPT } from "./cptRattachementActif";

export type CptCaisseTx = Prisma.TransactionClient;

export interface ParametresCaisseCpt {
  userId: string;
  ip?: string | null;
  maintenant?: Date;
}

export const MIMES_PHOTO_CHEQUE_CPT = ["image/jpeg", "image/png", "application/pdf"] as const;

const ZERO = BigInt(0);
const centimes = (d: { toString(): string }) => enCentimesEcheancier(d.toString()) ?? ZERO;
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

// ---------------------------------------------------------------------------------------------------------------------
// Remise de chèques, dépôt d'espèces
// ---------------------------------------------------------------------------------------------------------------------

/** La ligne de banque et le débit de caisse passent en virement interne (même sens), et le transfert est créé : comme à l'import. */
async function lierRemise(
  db: CptCaisseTx,
  p: ParametresCaisseCpt & {
    remise: { sortieId: string; compteCaisseId: string; compteBanqueId: string; reference: string };
    ligne: { id: string; montantTexte: string; dateValeur: Date };
    action: "reconnaissance_virement" | "rapprochement_remise_manuel";
  },
): Promise<boolean> {
  const maj = await db.cptEncaissement.updateMany({
    where: { id: p.ligne.id, typeFlux: "ENCAISSEMENT", statut: "A_RATTACHER", resteARattacher: p.ligne.montantTexte, montantPasUnePrime: "0" },
    data: { typeFlux: "VIREMENT_INTERNE_ENTRANT", statut: "SANS_OBJET", resteARattacher: "0.00" },
  });
  if (maj.count !== 1) return false;
  const sortie = await db.cptEncaissement.updateMany({ where: { id: p.remise.sortieId, typeFlux: "AUTRE_DEBIT" }, data: { typeFlux: "VIREMENT_INTERNE_SORTANT" } });
  if (sortie.count !== 1) throw new Error("La remise a changé pendant le rapprochement : actualisez la page et recommencez.");
  await db.cptTransfertInterne.create({
    data: {
      encaissementSortantId: p.remise.sortieId,
      encaissementEntrantId: p.ligne.id,
      compteSourceId: p.remise.compteCaisseId,
      compteCibleId: p.remise.compteBanqueId,
      creeParId: p.userId,
    },
  });
  await ecrireAudit(db, {
    entite: "CptEncaissement",
    entiteId: p.ligne.id,
    action: p.action,
    avant: { typeFlux: "ENCAISSEMENT" },
    apres: { typeFlux: "VIREMENT_INTERNE_ENTRANT", remise: p.remise.reference },
    mois: p.ligne.dateValeur,
    userId: p.userId,
    ip: p.ip,
  });
  return true;
}

export type ResultatRemiseCpt =
  | { ok: true; remiseId: string; reference: string; total: string; retrouvee: boolean; ambigu: boolean }
  | { ok: false; message: string };

export async function enregistrerRemiseCpt(
  db: CptCaisseTx,
  p: ParametresCaisseCpt & {
    type: TypeRemiseCpt;
    compteCaisseId: string;
    compteBanqueId: string;
    date: string;
    numeroBordereau?: string | null;
    encaissementIds: readonly string[];
  },
): Promise<ResultatRemiseCpt> {
  const maintenant = p.maintenant ?? new Date();
  if (p.type !== "CHEQUES" && p.type !== "ESPECES") return { ok: false, message: "Type de bordereau inconnu." };
  const numeroBordereau = (p.numeroBordereau ?? "").replace(/\s+/g, " ").trim() || null;
  if (numeroBordereau && numeroBordereau.length > 60) return { ok: false, message: "Le numéro de bordereau ne dépasse pas 60 caractères." };

  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cpt:releves'))`;
  const ids = [...new Set(p.encaissementIds)].sort();
  if (ids.length > 0) await db.$queryRaw`SELECT "id" FROM "CptEncaissement" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;

  const [caisse, banque] = await Promise.all([
    db.cptCompte.findUnique({ where: { id: p.compteCaisseId }, select: { id: true, type: true } }),
    db.cptCompte.findUnique({ where: { id: p.compteBanqueId }, select: { id: true, type: true, actif: true } }),
  ]);
  if (!caisse || caisse.type !== "CAISSE") return { ok: false, message: "Choisissez le compte de caisse." };
  if (!banque || !banque.actif || !(TYPES_COMPTE_DE_REMISE_CPT as readonly string[]).includes(banque.type)) {
    return { ok: false, message: "Choisissez le compte de banque (ou de microfinance) qui reçoit la remise." };
  }

  const lignes = await db.cptEncaissement.findMany({
    where: { id: { in: ids } },
    orderBy: { reference: "asc" },
    select: {
      id: true,
      compteId: true,
      typeFlux: true,
      typeSource: true,
      dateValeur: true,
      montant: true,
      referenceReleve: true,
      cheque: { select: { id: true, statut: true, numero: true } },
      remiseLigne: { select: { id: true } },
    },
  });
  if (lignes.length !== ids.length || lignes.some((l) => l.typeFlux !== "ENCAISSEMENT" || (!l.cheque && l.typeSource !== TYPE_SOURCE_CAISSE_CPT.ESPECES))) {
    return { ok: false, message: "Une des pièces choisies n'est ni un chèque ni un reçu d'espèces : actualisez la page." };
  }
  const pieces: PieceARemettreCpt[] = lignes.map((l) => ({
    libelle: l.cheque ? `Le chèque n° ${l.cheque.numero}` : `Le reçu ${l.referenceReleve}`,
    compteId: l.compteId,
    genre: l.cheque ? "CHEQUE" : "ESPECES",
    date: iso(l.dateValeur),
    statutCheque: l.cheque?.statut ?? null,
    dejaSurBordereau: l.remiseLigne !== null,
  }));
  const refus = refusRemiseCpt(p, pieces, await contexteDates(db, maintenant));
  if (refus) return { ok: false, message: refus };

  const total = lignes.reduce((s, l) => s + centimes(l.montant), ZERO);
  const totalTexte = texteDepuisCentimes(total);
  const reference = await prochainNumero(db, cleSequenceAnnuelle("CPE", Number(p.date.slice(0, 4))));
  const sortie = await db.cptEncaissement.create({
    data: {
      reference,
      compteId: caisse.id,
      referenceReleve: `REMISE-${reference}`,
      dateValeur: jour(p.date),
      montant: totalTexte,
      typeFlux: "AUTRE_DEBIT",
      typeSource: TYPE_SOURCE_REMISE_CPT,
      libelle: `${p.type === "CHEQUES" ? "Remise de chèques" : "Dépôt d'espèces"}${numeroBordereau ? `, bordereau ${numeroBordereau}` : ""}`,
      statut: "SANS_OBJET",
      resteARattacher: "0.00",
      creeParId: p.userId,
    },
    select: { id: true },
  });
  const remise = await db.cptRemise.create({
    data: {
      type: p.type,
      date: jour(p.date),
      compteCaisseId: caisse.id,
      compteBanqueId: banque.id,
      numeroBordereau,
      total: totalTexte,
      sortieId: sortie.id,
      creeParId: p.userId,
    },
    select: { id: true },
  });
  await db.cptRemiseLigne.createMany({ data: lignes.map((l) => ({ remiseId: remise.id, encaissementId: l.id })) });
  if (p.type === "CHEQUES") {
    const maj = await db.cptCheque.updateMany({
      where: { id: { in: lignes.map((l) => l.cheque!.id) }, statut: "RECU" },
      data: { statut: "REMIS_EN_BANQUE", dateRemiseBanque: jour(p.date) },
    });
    if (maj.count !== lignes.length) throw new Error("Un des chèques a changé pendant la remise : actualisez la page et recommencez.");
  }
  await ecrireAudit(db, {
    entite: "CptRemise",
    entiteId: remise.id,
    action: p.type === "CHEQUES" ? "remise_cheques" : "depot_especes",
    apres: { reference, compteCaisseId: caisse.id, compteBanqueId: banque.id, date: p.date, numeroBordereau, total: totalTexte, encaissements: lignes.map((l) => l.id) },
    mois: jour(`${p.date.slice(0, 7)}-01`),
    userId: p.userId,
    ip: p.ip,
  });

  // Le relevé de la banque est peut-être DÉJÀ importé : même reconnaissance que pendant un import, dans l'autre sens.
  const bornes = {
    gte: new Date(jour(p.date).getTime() - FENETRE_REMISE_JOURS_CPT * 86_400_000),
    lte: new Date(jour(p.date).getTime() + FENETRE_REMISE_JOURS_CPT * 86_400_000),
  };
  const libres = await db.cptEncaissement.findMany({
    where: {
      compteId: banque.id,
      typeFlux: "ENCAISSEMENT",
      statut: "A_RATTACHER",
      montant: totalTexte,
      montantPasUnePrime: 0,
      resteARattacher: totalTexte,
      rattachements: { none: RATTACHEMENT_VIVANT_CPT },
      lignesTaxe: { none: {} },
      AND: [dansLaFenetreReconnaissanceCpt(bornes)],
    },
    select: { id: true, compteId: true, dateValeur: true, dateOrigine: true, montant: true },
  });
  const autres = await db.cptRemise.findMany({
    where: { id: { not: remise.id }, compteBanqueId: banque.id, total: totalTexte, sortie: { transfertSortant: { is: null } } },
    select: { date: true, total: true },
  });
  const appariement = apparierRemiseCpt(
    { reference: `REMISE-${reference}`, date: p.date, total, compteCaisseId: caisse.id },
    libres.map((l) => ({ id: l.id, compteId: l.compteId, dateValeur: iso(dateReconnaissanceCpt(l)), montant: centimes(l.montant) })),
    autres.map((a) => ({ date: iso(a.date), total: centimes(a.total) })),
  );
  let retrouvee = false;
  if (appariement.contrepartieId) {
    const ligne = libres.find((l) => l.id === appariement.contrepartieId)!;
    retrouvee = await lierRemise(db, {
      ...p,
      remise: { sortieId: sortie.id, compteCaisseId: caisse.id, compteBanqueId: banque.id, reference },
      ligne: { id: ligne.id, montantTexte: totalTexte, dateValeur: ligne.dateValeur },
      action: "reconnaissance_virement",
    });
  }
  return { ok: true, remiseId: remise.id, reference, total: totalTexte, retrouvee, ambigu: appariement.ambigu };
}

const SELECTION_LIGNE_BANQUE = {
  id: true,
  reference: true,
  referenceReleve: true,
  libelle: true,
  payeur: true,
  compteId: true,
  typeFlux: true,
  statut: true,
  dateValeur: true,
  dateOrigine: true,
  montant: true,
  resteARattacher: true,
  montantPasUnePrime: true,
  _count: { select: { rattachements: { where: RATTACHEMENT_VIVANT_CPT }, lignesTaxe: { where: { origine: "AVANCE" } } } },
} satisfies Prisma.CptEncaissementSelect;

type LigneBanqueLue = Prisma.CptEncaissementGetPayload<{ select: typeof SELECTION_LIGNE_BANQUE }>;

const candidate = (l: LigneBanqueLue): LigneBanqueCandidateCpt => ({
  compteId: l.compteId,
  typeFlux: l.typeFlux,
  statut: l.statut,
  dateValeur: iso(dateReconnaissanceCpt(l)),
  montant: centimes(l.montant),
  resteARattacher: centimes(l.resteARattacher),
  montantPasUnePrime: centimes(l.montantPasUnePrime),
  rattachementsVivants: l._count.rattachements,
  avanceDeTaxe: l._count.lignesTaxe > 0,
});

/** Rapprochement à la main d'une remise avec la ligne de crédit du relevé (montant exact), quand la règle automatique n'a pas tranché. */
export async function rapprocherRemiseCpt(
  db: CptCaisseTx,
  p: ParametresCaisseCpt & { remiseId: string; encaissementId: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cpt:releves'))`;
  await db.$queryRaw`SELECT "id" FROM "CptEncaissement" WHERE "id" = ${p.encaissementId} FOR UPDATE`;
  const remise = await db.cptRemise.findUnique({
    where: { id: p.remiseId },
    select: {
      date: true,
      total: true,
      compteCaisseId: true,
      compteBanqueId: true,
      sortieId: true,
      sortie: { select: { reference: true, transfertSortant: { select: { id: true } } } },
    },
  });
  if (!remise) return { ok: false, message: "Remise introuvable." };
  const ligne = await db.cptEncaissement.findUnique({ where: { id: p.encaissementId }, select: SELECTION_LIGNE_BANQUE });
  if (!ligne) return { ok: false, message: "Ligne de relevé introuvable." };
  const refus = refusRapprochementRemiseCpt(
    { compteBanqueId: remise.compteBanqueId, total: centimes(remise.total), date: iso(remise.date), retrouvee: remise.sortie.transfertSortant !== null },
    candidate(ligne),
  );
  if (refus) return { ok: false, message: refus };
  const lie = await lierRemise(db, {
    ...p,
    remise: { sortieId: remise.sortieId, compteCaisseId: remise.compteCaisseId, compteBanqueId: remise.compteBanqueId, reference: remise.sortie.reference },
    ligne: { id: ligne.id, montantTexte: ligne.montant.toString(), dateValeur: ligne.dateValeur },
    action: "rapprochement_remise_manuel",
  });
  return lie ? { ok: true } : { ok: false, message: "Cette ligne vient d'être modifiée par quelqu'un d'autre : actualisez la page." };
}

// ---------------------------------------------------------------------------------------------------------------------
// Chèque impayé
// ---------------------------------------------------------------------------------------------------------------------

const SELECTION_CHEQUE = {
  id: true,
  statut: true,
  numero: true,
  dateRemiseBanque: true,
  encaissementId: true,
  encaissement: {
    select: {
      reference: true,
      montantPasUnePrime: true,
      motifPasUnePrime: true,
      resteARattacher: true,
      rattachements: { where: RATTACHEMENT_VIVANT_CPT, select: { statut: true } },
      lignesTaxe: { where: { origine: "AVANCE" }, select: { id: true } },
    },
  },
} satisfies Prisma.CptChequeSelect;

function situationCheque(c: Prisma.CptChequeGetPayload<{ select: typeof SELECTION_CHEQUE }>): SituationChequeCpt {
  const r = c.encaissement?.rattachements ?? [];
  return {
    statut: c.statut,
    rattachementsValides: r.filter((x) => x.statut === "VALIDE").length,
    rattachementsEnCours: r.filter((x) => x.statut !== "VALIDE").length,
    avanceDeTaxe: (c.encaissement?.lignesTaxe.length ?? 0) > 0,
  };
}

export async function declarerChequeImpayeCpt(
  db: CptCaisseTx,
  p: ParametresCaisseCpt & { chequeId: string; date: string; motif: string },
): Promise<{ ok: true; reference: string; neutralise: string } | { ok: false; message: string }> {
  const maintenant = p.maintenant ?? new Date();
  const apercu = await db.cptCheque.findUnique({ where: { id: p.chequeId }, select: { encaissementId: true } });
  if (!apercu?.encaissementId) return { ok: false, message: "Chèque introuvable." };
  // Même verrou qu'à la validation d'un rattachement : on relit APRÈS l'avoir pris.
  await db.$queryRaw`SELECT "id" FROM "CptEncaissement" WHERE "id" = ${apercu.encaissementId} FOR UPDATE`;
  const cheque = await db.cptCheque.findUnique({ where: { id: p.chequeId }, select: SELECTION_CHEQUE });
  if (!cheque?.encaissement || !cheque.encaissementId) return { ok: false, message: "Chèque introuvable." };
  const controle = controlerImpayeCpt(
    situationCheque(cheque),
    { date: p.date, motif: p.motif, dateRemise: cheque.dateRemiseBanque ? iso(cheque.dateRemiseBanque) : null },
    await contexteDates(db, maintenant),
  );
  if (!controle.ok) return controle;

  const maj = await db.cptCheque.updateMany({
    where: { id: cheque.id, statut: "REMIS_EN_BANQUE" },
    data: { statut: "IMPAYE", dateImpaye: jour(controle.date), motifImpaye: controle.motif, impayeParId: p.userId },
  });
  if (maj.count !== 1) return { ok: false, message: "Ce chèque vient d'être modifié par quelqu'un d'autre : actualisez la page." };

  const e = cheque.encaissement;
  const reste = centimes(e.resteARattacher);
  if (reste > ZERO) {
    const pasUnePrime = texteDepuisCentimes(centimes(e.montantPasUnePrime) + reste);
    const motif = motifNeutralisationCpt(cheque.numero, controle.date, controle.motif);
    await db.cptEncaissement.update({
      where: { id: cheque.encaissementId },
      data: { montantPasUnePrime: pasUnePrime, motifPasUnePrime: e.motifPasUnePrime ? `${e.motifPasUnePrime} | ${motif}` : motif, resteARattacher: "0.00", statut: "SOLDE" },
    });
  }
  await ecrireAudit(db, {
    entite: "CptEncaissement",
    entiteId: cheque.encaissementId,
    action: "cheque_impaye",
    avant: { statutCheque: "REMIS_EN_BANQUE", resteARattacher: texteDepuisCentimes(reste), montantPasUnePrime: texteDepuisCentimes(centimes(e.montantPasUnePrime)) },
    apres: { statutCheque: "IMPAYE", chequeId: cheque.id, dateImpaye: controle.date, neutralise: texteDepuisCentimes(reste), resteARattacher: "0.00" },
    motif: controle.motif,
    mois: jour(`${controle.date.slice(0, 7)}-01`),
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true, reference: e.reference, neutralise: texteDepuisCentimes(reste) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Gardes du rattachement (appelées par `cptRattachement.ts` et par l'écran « Rattachements ») ; la base rejoue celles de la validation.
// ---------------------------------------------------------------------------------------------------------------------

export type CptGardeRattachementDb = Pick<PrismaClient, "cptEncaissement" | "cptRattachement" | "cptEcheance">;

export interface PaireRattachementCpt {
  encaissementId: string;
  echeanceId: string;
}

export const cleRattachementCpt = (p: PaireRattachementCpt) => `${p.encaissementId}|${p.echeanceId}`;

/** Un chèque ou un reçu d'espèces : l'argent n'est prouvé qu'une fois sa remise retrouvée sur un relevé (C-60, C-98). */
const PIECE_DE_CAISSE_CPT = {
  OR: [{ cheque: { isNot: null } }, { typeSource: TYPE_SOURCE_CAISSE_CPT.ESPECES, compte: { type: "CAISSE" } }],
} satisfies Prisma.CptEncaissementWhereInput;

const SELECTION_CHEQUE_DE_L_ENCAISSEMENT = {
  referenceReleve: true,
  montant: true,
  dateValeur: true,
  cheque: { select: { numero: true, montant: true, dateReception: true } },
  remiseLigne: {
    select: {
      remise: { select: { compteBanqueId: true, date: true, total: true, sortie: { select: { transfertSortant: { select: { id: true } } } } } },
    },
  },
} satisfies Prisma.CptEncaissementSelect;

/** Ce qu'il faut savoir d'une pièce de caisse : le chèque, sinon le reçu d'espèces porté par l'encaissement. */
function pieceDeCaisse(e: { referenceReleve: string; montant: { toFixed(n: number): string }; dateValeur: Date; cheque: { numero: string; montant: { toFixed(n: number): string }; dateReception: Date } | null }) {
  return e.cheque
    ? { genre: "CHEQUE" as const, numero: e.cheque.numero, montant: centimes(e.cheque.montant), dateReception: iso(e.cheque.dateReception) }
    : { genre: "ESPECES" as const, numero: e.referenceReleve.replace(/^ESP-/, ""), montant: centimes(e.montant), dateReception: iso(e.dateValeur) };
}

/** Remise sans ligne de relevé depuis `delaiJours` jours ou plus (seuil inclus, comme `etatRemiseCpt`) : le seul filtre de ce fait. */
export function remisesNonRetrouveesWhere(maintenant: Date, delaiJours: number): Prisma.CptRemiseWhereInput {
  const limite = new Date(jour(iso(maintenant)).getTime() - delaiJours * 86_400_000);
  return { sortie: { transfertSortant: { is: null } }, date: { lte: limite } };
}

/** Encaissements par chèque ou en espèces dont la validation est interdite (remise ou dépôt non retrouvé sur un relevé) → raison. */
export async function refusValidationChequesCpt(db: CptGardeRattachementDb, encaissementIds: readonly string[]): Promise<Map<string, string>> {
  const lus = await db.cptEncaissement.findMany({
    where: { id: { in: [...new Set(encaissementIds)] }, ...PIECE_DE_CAISSE_CPT },
    select: { id: true, ...SELECTION_CHEQUE_DE_L_ENCAISSEMENT },
  });
  const refus = new Map<string, string>();
  for (const e of lus) {
    const remise = e.remiseLigne?.remise;
    const situation = { surBordereau: !!remise, remiseRetrouvee: !!remise?.sortie.transfertSortant };
    const r = e.cheque ? refusValidationChequeCpt(situation) : refusValidationEspecesCpt(situation);
    if (r) refus.set(e.id, r);
  }
  return refus;
}

/** Pour chaque échéance : elle-même et celles qu'elle remplace, de proche en proche (réduction par retrait, GC-3d) : c'est le même dû. */
async function memeDuCpt(db: CptGardeRattachementDb, echeanceIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const dus = new Map(echeanceIds.map((id) => [id, new Set([id])]));
  let aSuivre = new Map(echeanceIds.map((id) => [id, [id]]));
  while (aSuivre.size > 0) {
    const lues = await db.cptEcheance.findMany({
      where: { id: { in: [...new Set([...aSuivre.keys()])] }, remplaceEcheanceId: { not: null } },
      select: { id: true, remplaceEcheanceId: true },
    });
    const suivant = new Map<string, string[]>();
    for (const e of lues) {
      const origine = e.remplaceEcheanceId as string;
      for (const depart of aSuivre.get(e.id) ?? []) {
        dus.get(depart)!.add(origine);
        suivant.set(origine, [...(suivant.get(origine) ?? []), depart]);
      }
    }
    aSuivre = suivant;
  }
  return dus;
}

/**
 * Paires (encaissement, échéance) qui rattacheraient une ligne de banque à une échéance déjà couverte (rattachement proposé, confirmé
 * ou validé) par un chèque non retrouvé dont cette ligne peut être le crédit → raison, par `cleRattachementCpt`. `enPlus` : des
 * rattachements pas encore écrits (propositions du même passage du moteur).
 */
export async function refusLignesCouvertesCpt(
  db: CptGardeRattachementDb,
  paires: readonly PaireRattachementCpt[],
  enPlus: readonly PaireRattachementCpt[] = [],
): Promise<Map<string, string>> {
  const refus = new Map<string, string>();
  if (paires.length === 0) return refus;
  const lignes = await db.cptEncaissement.findMany({
    where: { id: { in: [...new Set(paires.map((p) => p.encaissementId))] }, typeFlux: "ENCAISSEMENT", compte: { type: { in: [...TYPES_COMPTE_DE_REMISE_CPT] } } },
    select: { id: true, compteId: true, typeFlux: true, dateValeur: true, dateOrigine: true, montant: true, compte: { select: { type: true } } },
  });
  if (lignes.length === 0) return refus;
  const ligneParId = new Map(lignes.map((l) => [l.id, l]));
  const candidates = paires.filter((p) => ligneParId.has(p.encaissementId));
  // Un chèque qui couvre une échéance remplacée par un retrait couvre aussi sa remplaçante (C-57).
  const memeDu = await memeDuCpt(db, [...new Set(candidates.map((p) => p.echeanceId))]);
  const echeanceIds = [...new Set([...memeDu.values()].flatMap((s) => [...s]))];

  const vivants = await db.cptRattachement.findMany({
    where: { ...RATTACHEMENT_VIVANT_CPT, echeanceId: { in: echeanceIds }, encaissement: PIECE_DE_CAISSE_CPT },
    select: { echeanceId: true, encaissement: { select: SELECTION_CHEQUE_DE_L_ENCAISSEMENT } },
  });
  const couvertures: { echeanceId: string; encaissement: (typeof vivants)[number]["encaissement"] }[] = [...vivants];
  if (enPlus.length > 0) {
    const nouveaux = await db.cptEncaissement.findMany({
      where: { id: { in: [...new Set(enPlus.map((p) => p.encaissementId))] }, ...PIECE_DE_CAISSE_CPT },
      select: { id: true, ...SELECTION_CHEQUE_DE_L_ENCAISSEMENT },
    });
    const parId = new Map(nouveaux.map((e) => [e.id, e]));
    for (const p of enPlus) {
      const encaissement = parId.get(p.encaissementId);
      if (encaissement) couvertures.push({ echeanceId: p.echeanceId, encaissement });
    }
  }

  for (const paire of candidates) {
    const l = ligneParId.get(paire.encaissementId)!;
    const ligne = { compteId: l.compteId, compteType: l.compte.type, typeFlux: l.typeFlux, dateValeur: iso(dateReconnaissanceCpt(l)), montant: centimes(l.montant) };
    for (const c of couvertures) {
      const remise = c.encaissement.remiseLigne?.remise;
      if (!memeDu.get(paire.echeanceId)!.has(c.echeanceId) || remise?.sortie.transfertSortant) continue;
      const piece = pieceDeCaisse(c.encaissement);
      const concerne = estLigneBancaireDuChequeCpt(ligne, {
        dateReception: piece.dateReception,
        montant: piece.montant,
        remise: remise ? { compteBanqueId: remise.compteBanqueId, date: iso(remise.date), total: centimes(remise.total) } : null,
      });
      if (concerne) {
        refus.set(cleRattachementCpt(paire), messageLigneCouverteCpt(piece.numero, !!remise, piece.genre));
        break;
      }
    }
  }
  return refus;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecture (écran Encaissements et contrôle hebdomadaire). LECTURE SEULE.
// ---------------------------------------------------------------------------------------------------------------------

export type CptCaisseLecture = Pick<PrismaClient, "cptCheque" | "cptRemise" | "cptEncaissement">;

export const LIGNES_CAISSE_MAX_CPT = 100;
const CANDIDATES_PAR_REMISE_MAX = 10;

export interface RemiseSuivieCpt {
  id: string;
  reference: string;
  type: TypeRemiseCpt;
  date: string;
  numeroBordereau: string | null;
  total: string;
  compteCaisse: string;
  compteBanque: string;
  nbPieces: number;
  nbImpayes: number;
  etat: EtatRemiseCpt;
  age: number;
  /** Ligne de relevé appariée. */
  ligneReleve: { reference: string; date: string } | null;
  /** Remise non encore retrouvée : lignes du relevé de la banque de même montant, avec la raison si elles ne conviennent pas. */
  candidates: { id: string; reference: string; referenceReleve: string; date: string; libelle: string | null; refus: string | null }[];
}

/** Toutes les remises non retrouvées (en attente ou au-delà du délai), les plus anciennes d'abord, puis les dernières retrouvées. */
export async function chargerRemisesCpt(
  db: CptCaisseLecture,
  p: { maintenant?: Date; delaiJours: number; avecCandidates?: boolean },
): Promise<{ nonRetrouvees: RemiseSuivieCpt[]; retrouvees: RemiseSuivieCpt[]; nbEnAttente: number; nbNonRetrouvees: number; nbRetrouvees: number }> {
  const aujourdhui = iso(p.maintenant ?? new Date());
  const include = {
    sortie: { select: { reference: true, transfertSortant: { select: { encaissementEntrant: { select: { reference: true, dateValeur: true, dateOrigine: true } } } } } },
    compteCaisse: { select: { libelle: true } },
    compteBanque: { select: { libelle: true } },
    lignes: { select: { encaissement: { select: { cheque: { select: { statut: true } } } } } },
  } satisfies Prisma.CptRemiseInclude;
  const ouvertes = { sortie: { transfertSortant: { is: null } } } satisfies Prisma.CptRemiseWhereInput;
  const fermees = { sortie: { transfertSortant: { isNot: null } } } satisfies Prisma.CptRemiseWhereInput;
  const [lignesOuvertes, lignesFermees, nbOuvertes, nbNonRetrouvees, nbRetrouvees] = await Promise.all([
    db.cptRemise.findMany({ where: ouvertes, include, orderBy: [{ date: "asc" }, { creeAt: "asc" }], take: LIGNES_CAISSE_MAX_CPT }),
    db.cptRemise.findMany({ where: fermees, include, orderBy: [{ date: "desc" }, { creeAt: "desc" }], take: 20 }),
    db.cptRemise.count({ where: ouvertes }),
    db.cptRemise.count({ where: remisesNonRetrouveesWhere(p.maintenant ?? new Date(), p.delaiJours) }),
    db.cptRemise.count({ where: fermees }),
  ]);

  const suivie = async (r: (typeof lignesOuvertes)[number]): Promise<RemiseSuivieCpt> => {
    const transfert = r.sortie.transfertSortant;
    const { etat, age } = etatRemiseCpt({ date: iso(r.date), retrouvee: transfert !== null }, aujourdhui, p.delaiJours);
    let candidates: RemiseSuivieCpt["candidates"] = [];
    if (!transfert && p.avecCandidates) {
      const trouvees = await db.cptEncaissement.findMany({
        where: {
          compteId: r.compteBanqueId,
          montant: r.total,
          typeFlux: "ENCAISSEMENT",
          AND: [dansLaFenetreReconnaissanceCpt({ gte: new Date(r.date.getTime() - FENETRE_REMISE_JOURS_CPT * 86_400_000) })],
        },
        orderBy: [{ dateValeur: "asc" }, { reference: "asc" }],
        take: CANDIDATES_PAR_REMISE_MAX,
        select: SELECTION_LIGNE_BANQUE,
      });
      candidates = trouvees.map((l) => ({
        id: l.id,
        reference: l.reference,
        referenceReleve: l.referenceReleve,
        date: iso(dateReconnaissanceCpt(l)),
        libelle: l.libelle ?? l.payeur,
        refus: refusRapprochementRemiseCpt({ compteBanqueId: r.compteBanqueId, total: centimes(r.total), date: iso(r.date), retrouvee: false }, candidate(l)),
      }));
    }
    return {
      id: r.id,
      reference: r.sortie.reference,
      type: r.type,
      date: iso(r.date),
      numeroBordereau: r.numeroBordereau,
      total: r.total.toFixed(2),
      compteCaisse: r.compteCaisse.libelle,
      compteBanque: r.compteBanque.libelle,
      nbPieces: r.lignes.length,
      nbImpayes: r.lignes.filter((l) => l.encaissement.cheque?.statut === "IMPAYE").length,
      etat,
      age,
      ligneReleve: transfert ? { reference: transfert.encaissementEntrant.reference, date: iso(dateReconnaissanceCpt(transfert.encaissementEntrant)) } : null,
      candidates,
    };
  };
  return {
    nonRetrouvees: await Promise.all(lignesOuvertes.map(suivie)),
    retrouvees: await Promise.all(lignesFermees.map(suivie)),
    nbEnAttente: nbOuvertes - nbNonRetrouvees,
    nbNonRetrouvees,
    nbRetrouvees,
  };
}

export interface ChequeSuiviCpt {
  id: string;
  encaissementReference: string;
  numero: string;
  tireur: string;
  montant: string;
  dateReception: string;
  compteId: string;
  compte: string;
  encaissementId: string;
  referenceClient: string | null;
  statut: "RECU" | "REMIS_EN_BANQUE" | "IMPAYE";
  dateRemise: string | null;
  dateImpaye: string | null;
  motifImpaye: string | null;
  avecPhoto: boolean;
  /** Raison qui interdit de le marquer impayé (bouton grisé), `null` s'il peut l'être. */
  refusImpaye: string | null;
}

export interface RecuEspecesSuiviCpt {
  encaissementId: string;
  reference: string;
  numero: string;
  payeur: string;
  montant: string;
  date: string;
  compteId: string;
  compte: string;
  referenceClient: string | null;
}

export async function chargerChequesEtEspecesCpt(db: CptCaisseLecture) {
  const selection = {
    ...SELECTION_CHEQUE,
    tireur: true,
    montant: true,
    dateReception: true,
    dateImpaye: true,
    motifImpaye: true,
    pieceId: true,
    encaissement: {
      select: { ...SELECTION_CHEQUE.encaissement.select, referenceClient: true, compteId: true, compte: { select: { libelle: true } } },
    },
  } satisfies Prisma.CptChequeSelect;
  const parStatut = (statut: "RECU" | "REMIS_EN_BANQUE" | "IMPAYE") =>
    db.cptCheque.findMany({
      where: { statut, encaissementId: { not: null } },
      orderBy: [{ dateReception: statut === "RECU" ? "asc" : "desc" }, { numero: "asc" }],
      take: LIGNES_CAISSE_MAX_CPT,
      select: selection,
    });
  const filtreEspeces = {
    typeSource: TYPE_SOURCE_CAISSE_CPT.ESPECES,
    typeFlux: "ENCAISSEMENT" as const,
    compte: { type: "CAISSE" as const },
    cheque: { is: null },
    remiseLigne: { is: null },
  } satisfies Prisma.CptEncaissementWhereInput;
  const [recus, remis, impayes, nbRecus, nbRemis, nbImpayes, especes, nbEspeces] = await Promise.all([
    parStatut("RECU"),
    parStatut("REMIS_EN_BANQUE"),
    parStatut("IMPAYE"),
    db.cptCheque.count({ where: { statut: "RECU", encaissementId: { not: null } } }),
    db.cptCheque.count({ where: { statut: "REMIS_EN_BANQUE" } }),
    db.cptCheque.count({ where: { statut: "IMPAYE" } }),
    db.cptEncaissement.findMany({
      where: filtreEspeces,
      orderBy: [{ dateValeur: "asc" }, { reference: "asc" }],
      take: LIGNES_CAISSE_MAX_CPT,
      select: { id: true, reference: true, referenceReleve: true, payeur: true, montant: true, dateValeur: true, compteId: true, referenceClient: true, compte: { select: { libelle: true } } },
    }),
    db.cptEncaissement.count({ where: filtreEspeces }),
  ]);
  const vue = (c: (typeof recus)[number]): ChequeSuiviCpt => ({
    id: c.id,
    encaissementId: c.encaissementId!,
    encaissementReference: c.encaissement!.reference,
    numero: c.numero,
    tireur: c.tireur,
    montant: c.montant.toFixed(2),
    dateReception: iso(c.dateReception),
    compteId: c.encaissement!.compteId,
    compte: c.encaissement!.compte.libelle,
    referenceClient: c.encaissement!.referenceClient,
    statut: c.statut,
    dateRemise: c.dateRemiseBanque ? iso(c.dateRemiseBanque) : null,
    dateImpaye: c.dateImpaye ? iso(c.dateImpaye) : null,
    motifImpaye: c.motifImpaye,
    avecPhoto: c.pieceId !== null,
    refusImpaye: refusImpayeCpt(situationCheque(c)),
  });
  return {
    recus: recus.map(vue),
    remis: remis.map(vue),
    impayes: impayes.map(vue),
    nbRecus,
    nbRemis,
    nbImpayes,
    especes: especes.map(
      (e): RecuEspecesSuiviCpt => ({
        encaissementId: e.id,
        reference: e.reference,
        numero: e.referenceReleve.replace(/^ESP-/, ""),
        payeur: e.payeur ?? "—",
        montant: e.montant.toFixed(2),
        date: iso(e.dateValeur),
        compteId: e.compteId,
        compte: e.compte.libelle,
        referenceClient: e.referenceClient,
      }),
    ),
    nbEspeces,
  };
}
