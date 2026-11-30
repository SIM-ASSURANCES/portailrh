"use server";

// Server Actions des chèques et des espèces (Gestion Compta, lot GC-4f). Chacune revérifie SA permission (jamais seulement le layout ni
// le bouton grisé) :
//  - saisie d'un chèque ou d'un reçu d'espèces, remise en banque, rapprochement d'une remise : `cpt.importer_releves` (le droit qui
//    fait déjà entrer les encaissements dans le module, C-62) ;
//  - chèque impayé : `cpt.classer_pas_une_prime` (la neutralisation retire une somme des primes à rattacher, RG-03, C-62).

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import {
  declarerChequeImpayeCpt,
  enregistrerRemiseCpt,
  getTrustedClientIp,
  prisma,
  rapprocherRemiseCpt,
  saisirPieceCaisseCpt,
  type ChampSaisieCaisseCpt,
  type GenreCaisseCpt,
  type TypeRemiseCpt,
} from "backend";

import { formaterDateCpt, formaterMontantCpt } from "@/components/compta/libellesProduction";
import { getSession, hasPermission } from "@/lib/auth";
import { publishDataChanged } from "@/lib/eventBus";

export type ResultatCaisseCpt =
  | { status: "success"; message: string }
  | { status: "error"; message: string; erreurs?: Partial<Record<ChampSaisieCaisseCpt, string>> };

const REFUS: ResultatCaisseCpt = { status: "error", message: "Action non autorisée." };
const INVALIDE: ResultatCaisseCpt = { status: "error", message: "Demande invalide." };

const texte = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max;
const texteOuVide = (v: unknown, max = 200) => (texte(v, max) ? v : "");

async function sessionAvec(permission: string) {
  const session = await getSession();
  return session && hasPermission(session, permission) ? session : null;
}

function publier() {
  revalidatePath("/compta", "layout");
  publishDataChanged();
}

export async function saisirPieceCaisseAction(saisie: {
  genre: GenreCaisseCpt;
  compteId: string;
  date: string;
  numero: string;
  personne: string;
  montant: string;
  referenceClient?: string;
  pieceId?: string | null;
}): Promise<ResultatCaisseCpt> {
  const session = await sessionAvec("cpt.importer_releves");
  if (!session) return REFUS;
  if (!saisie || (saisie.genre !== "CHEQUE" && saisie.genre !== "ESPECES") || !texte(saisie.compteId)) return INVALIDE;
  const ip = getTrustedClientIp(await headers());
  const r = await prisma.$transaction((tx) =>
    saisirPieceCaisseCpt(tx, {
      genre: saisie.genre,
      compteId: saisie.compteId,
      date: texteOuVide(saisie.date, 10),
      numero: texteOuVide(saisie.numero),
      personne: texteOuVide(saisie.personne),
      montant: texteOuVide(saisie.montant, 30),
      referenceClient: texteOuVide(saisie.referenceClient),
      pieceId: texte(saisie.pieceId) ? saisie.pieceId : null,
      userId: session.user.id,
      ip,
    }),
  );
  if (!r.ok) return { status: "error", message: r.message, erreurs: r.erreurs };
  publier();
  const quoi = saisie.genre === "CHEQUE" ? "Chèque enregistré" : "Reçu d'espèces enregistré";
  return { status: "success", message: `${quoi} : encaissement ${r.reference} de ${formaterMontantCpt(r.montant)} FCFA, à rattacher.` };
}

export async function enregistrerRemiseAction(saisie: {
  type: TypeRemiseCpt;
  compteCaisseId: string;
  compteBanqueId: string;
  date: string;
  numeroBordereau?: string;
  encaissementIds: string[];
}): Promise<ResultatCaisseCpt> {
  const session = await sessionAvec("cpt.importer_releves");
  if (!session) return REFUS;
  if (!saisie || !texte(saisie.compteCaisseId) || !texte(saisie.compteBanqueId) || !Array.isArray(saisie.encaissementIds)) return INVALIDE;
  if (saisie.encaissementIds.length > 500 || saisie.encaissementIds.some((x) => !texte(x))) return INVALIDE;
  const ip = getTrustedClientIp(await headers());
  const r = await prisma.$transaction((tx) =>
    enregistrerRemiseCpt(tx, {
      type: saisie.type,
      compteCaisseId: saisie.compteCaisseId,
      compteBanqueId: saisie.compteBanqueId,
      date: texteOuVide(saisie.date, 10),
      numeroBordereau: texteOuVide(saisie.numeroBordereau),
      encaissementIds: saisie.encaissementIds,
      userId: session.user.id,
      ip,
    }),
  );
  if (!r.ok) return { status: "error", message: r.message };
  publier();
  const suite = r.retrouvee
    ? " Elle est déjà retrouvée sur le relevé de la banque."
    : r.ambigu
      ? " Plusieurs lignes du relevé peuvent lui correspondre : rapprochez-la à la main."
      : " Elle sera reconnue à l'import du relevé de la banque.";
  return {
    status: "success",
    message: `Bordereau ${r.reference} du ${formaterDateCpt(new Date(`${saisie.date}T00:00:00.000Z`))} enregistré : ${formaterMontantCpt(r.total)} FCFA.${suite}`,
  };
}

export async function rapprocherRemiseAction(remiseId: string, encaissementId: string): Promise<ResultatCaisseCpt> {
  const session = await sessionAvec("cpt.importer_releves");
  if (!session) return REFUS;
  if (!texte(remiseId) || !texte(encaissementId)) return INVALIDE;
  const ip = getTrustedClientIp(await headers());
  const r = await prisma.$transaction((tx) => rapprocherRemiseCpt(tx, { remiseId, encaissementId, userId: session.user.id, ip }));
  if (!r.ok) return { status: "error", message: r.message };
  publier();
  return { status: "success", message: "Remise rapprochée : la ligne du relevé devient un virement interne reçu, elle n'est pas comptée comme une prime." };
}

export async function declarerChequeImpayeAction(chequeId: string, date: string, motif: string): Promise<ResultatCaisseCpt> {
  const session = await sessionAvec("cpt.classer_pas_une_prime");
  if (!session) return REFUS;
  if (!texte(chequeId) || !texte(date, 10) || !texte(motif, 1000)) return INVALIDE;
  const ip = getTrustedClientIp(await headers());
  const r = await prisma.$transaction((tx) => declarerChequeImpayeCpt(tx, { chequeId, date, motif, userId: session.user.id, ip }));
  if (!r.ok) return { status: "error", message: r.message };
  publier();
  return {
    status: "success",
    message: `Chèque déclaré impayé : ${formaterMontantCpt(r.neutralise)} FCFA de l'encaissement ${r.reference} classés « pas une prime » avec le motif.`,
  };
}
