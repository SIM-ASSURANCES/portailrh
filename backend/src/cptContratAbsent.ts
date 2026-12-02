import type { PrismaClient } from "./generated/prisma/client";
import { ecrireAudit } from "./cptAudit";
import { verrouillerRattachementsCpt, type CptRattachementDb, type ParametresActionCpt } from "./cptRattachement";
import { rechercherCpt, type CptRechercheDb } from "./cptRecherche";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Contrat introuvable (GC-CORR corr-g, registre C-88) : le commercial dit ce qu'il sait d'un encaissement dont le contrat n'existe pas
 * dans l'application (produit, client, partenaire) et pourquoi. C'est une anomalie `CptAnomalie` ordinaire : elle apparaît au contrôle
 * hebdomadaire et dans les anomalies à traiter de la production, qui la marque traitée comme les autres. Aucune notification, aucun
 * contrat créé, rien de rattaché ni de payé.
 */

export const ANOMALIE_CONTRAT_A_CREER_CPT = "CONTRAT_A_CREER";
export const JUSTIFICATION_CONTRAT_ABSENT_MIN_CPT = 10;
export const JUSTIFICATION_CONTRAT_ABSENT_MAX_CPT = 500;
export const NOM_CONTRAT_ABSENT_MAX_CPT = 120;
export const CONTRATS_A_CREER_AFFICHES_CPT = 50;

export const MESSAGE_CONTRAT_DEJA_SIGNALE_CPT = "Un contrat à créer est déjà signalé pour cet encaissement : la production ne l'a pas encore traité.";

export interface SaisieContratAbsentCpt {
  produitCode?: unknown;
  client?: unknown;
  partenaire?: unknown;
  justification?: unknown;
}

export interface ContratAbsentLuCpt {
  produitCode: string | null;
  client: string | null;
  partenaire: string | null;
  justification: string;
}

const propre = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** PUR. Au moins un élément d'identification (produit, client ou partenaire) et une justification écrite. */
export function lireContratAbsentCpt(s: SaisieContratAbsentCpt): { ok: true; lu: ContratAbsentLuCpt } | { ok: false; message: string } {
  const produitCode = propre(s.produitCode);
  const client = propre(s.client);
  const partenaire = propre(s.partenaire);
  const justification = propre(s.justification);
  if (!produitCode && !client && !partenaire) return { ok: false, message: "Indiquez au moins le produit, le client ou le partenaire." };
  if ([produitCode, client, partenaire].some((v) => v.length > NOM_CONTRAT_ABSENT_MAX_CPT)) return { ok: false, message: `Une indication dépasse ${NOM_CONTRAT_ABSENT_MAX_CPT} caractères.` };
  if (justification.length < JUSTIFICATION_CONTRAT_ABSENT_MIN_CPT) return { ok: false, message: `La justification est obligatoire (${JUSTIFICATION_CONTRAT_ABSENT_MIN_CPT} caractères au moins).` };
  if (justification.length > JUSTIFICATION_CONTRAT_ABSENT_MAX_CPT) return { ok: false, message: `La justification dépasse ${JUSTIFICATION_CONTRAT_ABSENT_MAX_CPT} caractères.` };
  return { ok: true, lu: { produitCode: produitCode || null, client: client || null, partenaire: partenaire || null, justification } };
}

/** PUR. La phrase montrée à la production. */
export function messageContratAbsentCpt(d: { encaissement: string; produit: string | null; client: string | null; partenaire: string | null; justification: string }): string {
  const indications = [d.produit && `produit ${d.produit}`, d.client && `client ${d.client}`, d.partenaire && `partenaire ${d.partenaire}`].filter(Boolean).join(", ");
  return `Contrat introuvable pour l'encaissement ${d.encaissement} : ${indications}. ${d.justification}`;
}

/**
 * Enregistre le signalement, dans la transaction de l'appelant. Verrou de la ligne d'encaissement : de deux envois simultanés, un seul
 * passe. Refusé si l'encaissement n'attend plus de contrat, si une proposition est en cours, ou si sa référence client désigne un
 * contrat existant (il s'identifie alors, la production n'a rien à créer). La permission est vérifiée par l'action.
 */
export async function signalerContratAbsentCpt(
  db: CptRattachementDb,
  p: ParametresActionCpt & SaisieContratAbsentCpt & { encaissementId: string },
): Promise<{ ok: true; anomalieId: string } | { ok: false; message: string }> {
  const saisie = lireContratAbsentCpt(p);
  if (!saisie.ok) return saisie;
  await verrouillerRattachementsCpt(db, [p.encaissementId], []);
  const enc = await db.cptEncaissement.findUnique({
    where: { id: p.encaissementId },
    select: { reference: true, typeFlux: true, statut: true, referenceClient: true, rattachements: { where: { statut: { in: ["PROPOSE", "CONFIRME"] } }, select: { id: true }, take: 1 } },
  });
  if (!enc) return { ok: false, message: "Encaissement introuvable." };
  if (enc.typeFlux !== "ENCAISSEMENT" || enc.statut !== "A_RATTACHER") return { ok: false, message: "Cet encaissement n'attend plus de contrat." };
  if (enc.rattachements.length > 0) return { ok: false, message: "Une proposition de rattachement est en cours sur cet encaissement : elle se confirme ou se rejette d'abord." };
  const refClient = (enc.referenceClient ?? "").trim();
  if (refClient) {
    const existant = await db.cptContrat.findFirst({ where: { numPolice: { equals: refClient, mode: "insensitive" } }, select: { numPolice: true } });
    if (existant) return { ok: false, message: `La référence du client désigne le contrat existant ${existant.numPolice} : identifiez l'encaissement sur ce contrat.` };
  }
  const deja = await db.cptAnomalie.findFirst({
    where: { type: ANOMALIE_CONTRAT_A_CREER_CPT, objetEntite: "CptEncaissement", objetId: p.encaissementId, statut: "A_TRAITER" },
    select: { id: true },
  });
  if (deja) return { ok: false, message: MESSAGE_CONTRAT_DEJA_SIGNALE_CPT };
  let produit: string | null = null;
  if (saisie.lu.produitCode) {
    const trouve = await db.cptProduit.findUnique({ where: { code: saisie.lu.produitCode }, select: { code: true, libelle: true } });
    if (!trouve) return { ok: false, message: "Produit inconnu." };
    produit = `${trouve.code} (${trouve.libelle})`;
  }
  const detail = {
    encaissement: enc.reference,
    produit,
    client: saisie.lu.client,
    partenaire: saisie.lu.partenaire,
    justification: saisie.lu.justification,
    signaleParId: p.userId,
  };
  const anomalie = await db.cptAnomalie.create({
    data: {
      type: ANOMALIE_CONTRAT_A_CREER_CPT,
      objetEntite: "CptEncaissement",
      objetId: p.encaissementId,
      detail: { ...detail, message: messageContratAbsentCpt(detail) },
      ...(p.maintenant ? { creeAt: p.maintenant } : {}),
    },
    select: { id: true },
  });
  await ecrireAudit(db, {
    entite: "CptAnomalie",
    entiteId: anomalie.id,
    action: "signalement_contrat_absent",
    apres: detail,
    motif: saisie.lu.justification,
    mois: p.maintenant ?? new Date(),
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true, anomalieId: anomalie.id };
}

export interface ContratACreerCpt {
  id: string;
  encaissementId: string;
  encaissement: string;
  dateValeur: Date | null;
  payeur: string | null;
  telephone: string | null;
  reste: string | null;
  produit: string | null;
  client: string | null;
  partenaire: string | null;
  justification: string;
  signalePar: string | null;
  signaleLe: Date;
}

type LectureDb = Pick<PrismaClient, "cptAnomalie" | "cptEncaissement" | "user">;

const champ = (d: unknown, cle: string): string | null => {
  const v = d && typeof d === "object" ? (d as Record<string, unknown>)[cle] : null;
  return typeof v === "string" && v ? v : null;
};

/** Signalements encore à traiter, les plus anciens d'abord ; `encaissementIds` restreint à ces encaissements. */
export async function listerContratsACreerCpt(db: LectureDb, p: { encaissementIds?: string[] } = {}): Promise<{ total: number; lignes: ContratACreerCpt[] }> {
  const where = {
    type: ANOMALIE_CONTRAT_A_CREER_CPT,
    objetEntite: "CptEncaissement",
    statut: "A_TRAITER" as const,
    ...(p.encaissementIds ? { objetId: { in: p.encaissementIds } } : {}),
  };
  const [total, anomalies] = await Promise.all([
    db.cptAnomalie.count({ where }),
    db.cptAnomalie.findMany({ where, orderBy: [{ creeAt: "asc" }, { id: "asc" }], take: CONTRATS_A_CREER_AFFICHES_CPT }),
  ]);
  const [encaissements, auteurs] = await Promise.all([
    db.cptEncaissement.findMany({ where: { id: { in: anomalies.map((a) => a.objetId) } }, select: { id: true, dateValeur: true, payeur: true, telephone: true, resteARattacher: true } }),
    db.user.findMany({ where: { id: { in: anomalies.map((a) => champ(a.detail, "signaleParId") ?? "") } }, select: { id: true, fullName: true } }),
  ]);
  return {
    total,
    lignes: anomalies.map((a) => {
      const e = encaissements.find((x) => x.id === a.objetId);
      return {
        id: a.id,
        encaissementId: a.objetId,
        encaissement: champ(a.detail, "encaissement") ?? "—",
        dateValeur: e?.dateValeur ?? null,
        payeur: e?.payeur ?? null,
        telephone: e?.telephone ?? null,
        reste: e ? e.resteARattacher.toString() : null,
        produit: champ(a.detail, "produit"),
        client: champ(a.detail, "client"),
        partenaire: champ(a.detail, "partenaire"),
        justification: champ(a.detail, "justification") ?? "",
        signalePar: auteurs.find((u) => u.id === champ(a.detail, "signaleParId"))?.fullName ?? null,
        signaleLe: a.creeAt,
      };
    }),
  };
}

export interface ContratTrouveCpt {
  numPolice: string;
  client: string;
  produit: string;
  partenaire: string | null;
  /** Plus ancienne échéance ouverte ; nulle s'il n'y en a plus. */
  echeance: { rang: number; datePrevue: Date; reste: string } | null;
}

export const CONTRATS_TROUVES_MAX_CPT = 10;

type RechercheContratDb = CptRechercheDb & Pick<PrismaClient, "cptContrat">;

/**
 * Retrouver un contrat par ce que le commercial sait (client, partenaire, produit, police, référence) : même recherche par début de mot
 * que l'écran Production (GC-3f). Lecture seule.
 */
export async function chercherContratsCpt(db: RechercheContratDb, saisie: string): Promise<{ complet: boolean; contrats: ContratTrouveCpt[] }> {
  const trouves = await rechercherCpt(db, saisie, { entite: "CONTRAT", limite: CONTRATS_TROUVES_MAX_CPT + 1 });
  const contrats = await db.cptContrat.findMany({
    where: { id: { in: trouves.slice(0, CONTRATS_TROUVES_MAX_CPT).map((t) => t.entiteId) } },
    orderBy: { numPolice: "asc" },
    select: {
      numPolice: true,
      client: { select: { nom: true } },
      produit: { select: { libelle: true } },
      partenaireApporteur: { select: { nom: true } },
      echeances: { where: { etat: "OUVERTE" }, orderBy: [{ datePrevue: "asc" }, { rang: "asc" }], take: 1, select: { rang: true, datePrevue: true, montantDu: true, montantRegle: true } },
    },
  });
  return {
    complet: trouves.length <= CONTRATS_TROUVES_MAX_CPT,
    contrats: contrats.map((c) => {
      const e = c.echeances[0];
      return {
        numPolice: c.numPolice,
        client: c.client.nom,
        produit: c.produit.libelle,
        partenaire: c.partenaireApporteur?.nom ?? null,
        echeance: e ? { rang: e.rang, datePrevue: e.datePrevue, reste: e.montantDu.minus(e.montantRegle).toString() } : null,
      };
    }),
  };
}
