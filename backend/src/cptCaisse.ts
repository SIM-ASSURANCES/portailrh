// Gestion Compta, lot GC-4f : chèques et espèces — règles PURES (docs/compta-conception.md, registre C-60 à C-66).
//
//  - un chèque ou un reçu de caisse crée tout de suite un encaissement sur un compte de CAISSE : il suit le circuit de rattachement ;
//  - la remise en banque (chèques) et le dépôt (espèces) écrivent un DÉBIT sur ce compte de caisse ; le crédit du relevé de la banque
//    vient l'apparier par la reconnaissance des virements internes de GC-4c (aucun second mécanisme) : l'argent est compté une fois ;
//  - un chèque impayé n'est jamais défait automatiquement s'il porte un rattachement.
// Les mêmes fonctions servent au serveur (refus) et à l'écran (raison d'un bouton grisé).
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { lireMontant } from "./montant";

export type GenreCaisseCpt = "CHEQUE" | "ESPECES";
export type TypeRemiseCpt = "CHEQUES" | "ESPECES";

/** `CptEncaissement.typeSource` des écritures saisies par ce lot. */
export const TYPE_SOURCE_CAISSE_CPT: Record<GenreCaisseCpt, string> = { CHEQUE: "CHEQUE", ESPECES: "ESPECES" };
export const TYPE_SOURCE_REMISE_CPT = "REMISE_BANQUE";

export const TYPES_COMPTE_DE_REMISE_CPT = ["BANQUE", "MICROFINANCE"] as const;
export const MOTIF_IMPAYE_MIN_CPT = 10;
export const MOTIF_IMPAYE_MAX_CPT = 300;
export const PIECES_PAR_REMISE_MAX_CPT = 100;
/** Fenêtre de la reconnaissance automatique : celle des virements internes (GC-4c), non modifiée. */
export const FENETRE_REMISE_JOURS_CPT = 3;

const PREFIXE: Record<GenreCaisseCpt, string> = { CHEQUE: "CHQ-", ESPECES: "ESP-" };
const LIBELLE_NUMERO: Record<GenreCaisseCpt, string> = { CHEQUE: "numéro de chèque", ESPECES: "numéro de reçu" };

const reduire = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
export const dateFrCpt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Numéro comparable : sans espaces, en majuscules ; `null` s'il n'est pas utilisable. Les zéros de tête sont gardés. */
export function normaliserNumeroCaisseCpt(valeur: unknown): string | null {
  const n = typeof valeur === "string" ? valeur.replace(/\s+/g, "").toUpperCase() : "";
  return /^[A-Z0-9][A-Z0-9./_-]{0,39}$/.test(n) ? n : null;
}

/** Référence de la ligne d'encaissement : avec le compte, elle porte l'identité RG-04. */
export function referenceCaisseCpt(genre: GenreCaisseCpt, numeroNormalise: string): string {
  return `${PREFIXE[genre]}${numeroNormalise}`;
}

export function messageDoublonCaisseCpt(genre: GenreCaisseCpt, numero: string, compte: string, existant: { reference: string; date: string }): string {
  const quoi = genre === "CHEQUE" ? `Le chèque n° ${numero}` : `Le reçu de caisse n° ${numero}`;
  return `${quoi} est déjà enregistré sur le compte « ${compte} » (${existant.reference}, du ${dateFrCpt(existant.date)}) : il n'est pas saisi une seconde fois.`;
}

/** Une date `AAAA-MM-JJ` réelle. */
export function dateValideCpt(valeur: unknown): valeur is string {
  if (typeof valeur !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return false;
  const d = new Date(`${valeur}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valeur && valeur >= "2000-01-01";
}

export interface ContexteDateCpt {
  /** `AAAA-MM-JJ`. */
  aujourdhui: string;
  /** Mois clôturés, `AAAA-MM`. */
  moisClotures: ReadonlySet<string>;
}

/** Date d'une opération de caisse : réelle, pas dans le futur, dans un mois ouvert (RG-08), jamais avant `pasAvant`. */
export function refusDateOperationCpt(date: unknown, contexte: ContexteDateCpt, pasAvant?: { date: string; message: string }): string | null {
  if (!dateValideCpt(date)) return "La date est obligatoire.";
  if (date > contexte.aujourdhui) return "La date ne peut pas être dans le futur.";
  if (contexte.moisClotures.has(date.slice(0, 7))) return `Le mois ${date.slice(5, 7)}/${date.slice(0, 4)} est clôturé : aucune écriture ne peut y être ajoutée.`;
  if (pasAvant && date < pasAvant.date) return pasAvant.message;
  return null;
}

export interface SaisieCaisseCpt {
  date: unknown;
  numero: unknown;
  /** Tireur (chèque) ou payeur (espèces). */
  personne: unknown;
  /** Texte saisi ou nombre : toujours réanalysé ici (FCFA, sans décimales). */
  montant: unknown;
  /** Référence saisie par le payeur (numéro de police si connu), facultative. */
  referenceClient?: unknown;
}

export interface ValeursSaisieCaisseCpt {
  date: string;
  numero: string;
  personne: string;
  /** Centimes. */
  montant: bigint;
  referenceClient: string | null;
}

export type ChampSaisieCaisseCpt = keyof ValeursSaisieCaisseCpt;

export function controlerSaisieCaisseCpt(
  genre: GenreCaisseCpt,
  saisie: SaisieCaisseCpt,
  contexte: ContexteDateCpt,
): { ok: true; valeurs: ValeursSaisieCaisseCpt } | { ok: false; message: string; erreurs: Partial<Record<ChampSaisieCaisseCpt, string>> } {
  const erreurs: Partial<Record<ChampSaisieCaisseCpt, string>> = {};
  const refusDate = refusDateOperationCpt(saisie.date, contexte);
  if (refusDate) erreurs.date = refusDate;
  const numero = normaliserNumeroCaisseCpt(saisie.numero);
  if (!numero) erreurs.numero = `Le ${LIBELLE_NUMERO[genre]} est obligatoire (40 caractères au plus : lettres, chiffres, « . / _ - »).`;
  const personne = reduire(saisie.personne);
  if (personne.length < 2 || personne.length > 120) erreurs.personne = `Le ${genre === "CHEQUE" ? "tireur" : "payeur"} est obligatoire (2 à 120 caractères).`;
  const lu = lireMontant(saisie.montant, { devise: "XOF" });
  if (!lu.ok) erreurs.montant = lu.message;
  else if (lu.centimes <= 0) erreurs.montant = "Le montant doit être positif.";
  const referenceClient = reduire(saisie.referenceClient);
  if (referenceClient.length > 100) erreurs.referenceClient = "La référence ne dépasse pas 100 caractères.";
  const premiere = Object.values(erreurs)[0];
  if (premiere || !lu.ok || !numero) return { ok: false, message: premiere ?? "Saisie invalide.", erreurs };
  return { ok: true, valeurs: { date: saisie.date as string, numero, personne, montant: BigInt(lu.centimes), referenceClient: referenceClient || null } };
}
