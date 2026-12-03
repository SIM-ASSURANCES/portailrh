// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/**
 * Anomalies (GC-10 10a), lecture et traitement. Chaque détection lit la fonction (ou le filtre) de son module — contrôle hebdomadaire,
 * remises, chèques, taxe, écarts avec les conventions, imports — et ne recalcule rien. Seuls les doubles comptages et la référence
 * partagée, qu'aucun module ne détectait en permanence, sont écrits ici.
 */

import { dateReconnaissanceCpt } from "./cptCloture";
import { Prisma, type PrismaClient } from "./generated/prisma/client";
import { listerTaxeARegulariserCpt } from "./cptAnnulationRattachementDb";
import { traiterAnomalieCpt } from "./cptAnomalies";
import { ecrireAudit } from "./cptAudit";
import { estLigneBancaireDuChequeCpt } from "./cptCaisse";
import { remisesNonRetrouveesWhere } from "./cptCaisseDb";
import {
  anomalieDansFiltresCpt,
  cleFaitCpt,
  faitsOuvertsCpt,
  FENETRE_DOUBLE_COMPTAGE_MIN_JOURS_CPT,
  LIBELLE_DETECTION_CPT,
  lireMotifAnomalieCpt,
  MESSAGE_ANOMALIE_DISPARUE_CPT,
  MESSAGE_FAIT_DEJA_TRAITE_CPT,
  PREFIXE_TYPE_IMPORT_CPT,
  TAILLE_PAGE_ANOMALIES_CPT,
  tranchesParTypeCpt,
  TYPE_ECART_ANOMALIE_CPT,
  TYPES_DETECTION_CPT,
  type AnomalieDetecteeCpt,
  type FiltresAnomaliesCpt,
  type TypeDetectionCpt,
} from "./cptDetection";
import { enCentimesEcheancier, texteDepuisCentimes } from "./cptEcheancier";
import { listerEcartsRemunerationCpt, traiterEcartRemunerationCpt } from "./cptEcartRemunerationDb";
import { chargerParametresCpt } from "./cptParametres";
import { contratsSansEncaissementWhere, declarationDuContratLuCpt, encaissementsSansContratWhere, SELECTION_DECLARATIONS_CONTRAT_CPT } from "./cptSuiviHebdoDb";
import type { FiltresSuiviCpt } from "./cptSuiviHebdo";
import { rattachementsSansTauxWhere } from "./cptTaxeDb";


export type CptDetectionDb = PrismaClient | Prisma.TransactionClient;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const centimes = (d: { toString(): string }) => enCentimesEcheancier(Number(d.toString()).toFixed(2)) ?? BigInt(0);
const texte = (d: { toString(): string }) => texteDepuisCentimes(centimes(d));
const jourFr = (j: string) => j.split("-").reverse().join("/");
const lienEncaissement = (reference: string) => ({ libelle: reference, href: `/compta/encaissements?reference=${encodeURIComponent(reference)}` });
const lienContrat = (police: string) => ({ libelle: `Police ${police}`, href: `/compta/production?q=${encodeURIComponent(police)}` });
const LIEN_CAISSE = { libelle: "Chèques, espèces et remises", href: "/compta/encaissements#caisse" };
const lienRattachements = { libelle: "Rattachements", href: "/compta/rattachements" };

function fait(type: TypeDetectionCpt, a: Omit<AnomalieDetecteeCpt, "type" | "traitement">): AnomalieDetecteeCpt {
  return { ...a, type, traitement: null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Détections calculées à l'affichage
// ---------------------------------------------------------------------------------------------------------------------

interface PaireDoublonCpt {
  aId: string; aRef: string; aDate: Date; aOrigine: Date | null; aCompte: string; aLib: string; bId: string; bRef: string; bDate: Date; bOrigine: Date | null; bLib: string; montant: Prisma.Decimal; motif: string;
}

const MOTIFS_DOUBLON: Record<string, string> = { ref: "même référence", tel: "même numéro de téléphone", cli: "même référence du client", pay: "même payeur" };

function faitsDoublons(paires: PaireDoublonCpt[]): AnomalieDetecteeCpt[] {
  return paires.map((p) =>
    fait("DOUBLE_COMPTAGE_COMPTES", {
      cle: cleFaitCpt.doubleComptage(p.aId, p.bId),
      libelle: `${p.aRef} (${p.aLib}) et ${p.bRef} (${p.bLib})`,
      detail: `Même montant sur deux comptes, ${MOTIFS_DOUBLON[p.motif] ?? "même identifiant"}, les ${jourFr(iso(p.aOrigine ?? p.aDate))} et ${jourFr(iso(p.bOrigine ?? p.bDate))}.`,
      date: iso(p.aDate > p.bDate ? p.aDate : p.bDate),
      compteId: p.aCompte,
      partenaireIds: [],
      montant: texte(p.montant),
      liens: [lienEncaissement(p.aRef), lienEncaissement(p.bRef)],
    }),
  );
}

/**
 * Doubles comptages entre comptes : les paires candidates inscrites par la base (`CptPaireDoublon`), dont on ne garde que celles encore
 * éligibles AUJOURD'HUI (deux crédits qui comptent une prime, hors caisse). Jamais périmé : rien n'est à rafraîchir.
 */
export async function doublesComptagesCpt(db: CptDetectionDb): Promise<AnomalieDetecteeCpt[]> {
  return faitsDoublons(
    await db.$queryRaw<PaireDoublonCpt[]>`
      SELECT x."id" AS "aId", x."reference" AS "aRef", x."dateValeur" AS "aDate", x."dateOrigine" AS "aOrigine", x."compteId" AS "aCompte", kx."libelle" AS "aLib",
             y."id" AS "bId", y."reference" AS "bRef", y."dateValeur" AS "bDate", y."dateOrigine" AS "bOrigine", ky."libelle" AS "bLib", x."montant", p."motif"
      FROM "CptPaireDoublon" p
      JOIN "CptEncaissement" x ON x."id" = p."encaissementAId" AND x."typeFlux" = 'ENCAISSEMENT' AND x."montant" > x."montantPasUnePrime"
      JOIN "CptCompte" kx ON kx."id" = x."compteId" AND kx."type" <> 'CAISSE'
      JOIN "CptEncaissement" y ON y."id" = p."encaissementBId" AND y."typeFlux" = 'ENCAISSEMENT' AND y."montant" > y."montantPasUnePrime"
      JOIN "CptCompte" ky ON ky."id" = y."compteId" AND ky."type" <> 'CAISSE'
      -- GC-10 10b : une ligne arrivée après clôture se compare à sa date d'origine (une paire inscrite sur sa seule date d'enregistrement tombe).
      WHERE upper(btrim(x."referenceReleve")) = upper(btrim(y."referenceReleve"))
        OR abs(COALESCE(x."dateOrigine", x."dateValeur") - COALESCE(y."dateOrigine", y."dateValeur")) <= 1
      ORDER BY greatest(x."dateValeur", y."dateValeur") DESC, x."reference", y."reference"`,
  );
}

/** Le même résultat calculé DIRECTEMENT sur tous les encaissements : la référence des tests (trop lent pour un écran). */
export async function doublesComptagesDirectsCpt(db: CptDetectionDb): Promise<AnomalieDetecteeCpt[]> {
  return faitsDoublons(
    await db.$queryRaw<PaireDoublonCpt[]>`
      WITH c AS (
        SELECT e."id", e."compteId", e."montant", COALESCE(e."dateOrigine", e."dateValeur") AS "dateValeur", e."referenceReleve", e."telephone", e."referenceClient", e."payeur"
        FROM "CptEncaissement" e JOIN "CptCompte" k ON k."id" = e."compteId" AND k."type" <> 'CAISSE'
        WHERE e."typeFlux" = 'ENCAISSEMENT' AND e."montant" > e."montantPasUnePrime"
      ), cles AS (
        SELECT "id", "compteId", "montant", "dateValeur", 'ref:' || upper(btrim("referenceReleve")) AS cle FROM c
        UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'tel:' || regexp_replace("telephone", '\D', '', 'g') FROM c WHERE length(regexp_replace(COALESCE("telephone", ''), '\D', '', 'g')) >= 8
        UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'cli:' || upper(btrim("referenceClient")) FROM c WHERE length(btrim(COALESCE("referenceClient", ''))) >= 4
        UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'pay:' || upper(btrim("payeur")) FROM c WHERE length(btrim(COALESCE("payeur", ''))) >= 4
      ), p AS (
        SELECT a."id" AS "aId", b."id" AS "bId", min(left(a.cle, 3)) AS motif
        FROM cles a JOIN cles b ON a."montant" = b."montant" AND a.cle = b.cle AND a."compteId" <> b."compteId" AND a."id" < b."id"
          AND (a.cle LIKE 'ref:%' OR abs(a."dateValeur" - b."dateValeur") <= 1)
        GROUP BY a."id", b."id"
      )
      SELECT p."aId", x."reference" AS "aRef", x."dateValeur" AS "aDate", x."dateOrigine" AS "aOrigine", x."compteId" AS "aCompte", kx."libelle" AS "aLib",
             p."bId", y."reference" AS "bRef", y."dateValeur" AS "bDate", y."dateOrigine" AS "bOrigine", ky."libelle" AS "bLib", x."montant", p.motif
      FROM p
      JOIN "CptEncaissement" x ON x."id" = p."aId" JOIN "CptCompte" kx ON kx."id" = x."compteId"
      JOIN "CptEncaissement" y ON y."id" = p."bId" JOIN "CptCompte" ky ON ky."id" = y."compteId"
      ORDER BY greatest(x."dateValeur", y."dateValeur") DESC, x."reference", y."reference"`,
  );
}

async function referencesMultiples(db: CptDetectionDb): Promise<AnomalieDetecteeCpt[]> {
  const lignes = await db.$queryRaw<{ reference: string; polices: string[]; partenaires: (string | null)[]; date: Date }[]>`
    WITH r AS (
      SELECT "referencePaiementDeclaree" AS reference, "id" AS "contratId" FROM "CptContrat" WHERE "referencePaiementDeclaree" IS NOT NULL
      UNION ALL SELECT "referencePaiementDeclaree", "contratId" FROM "CptActe" WHERE "referencePaiementDeclaree" IS NOT NULL
      UNION ALL SELECT "referencePaiementDeclaree", "contratId" FROM "CptActeAttente" WHERE "referencePaiementDeclaree" IS NOT NULL AND "traiteAt" IS NULL
    ), partagees AS (
      SELECT reference FROM r GROUP BY reference HAVING min("contratId") <> max("contratId")
    ), d AS (
      SELECT c."referencePaiementDeclaree" AS reference, c."numPolice", c."partenaireApporteurId" AS p, c."creeAt"
      FROM partagees g JOIN "CptContrat" c ON c."referencePaiementDeclaree" = g.reference
      UNION ALL
      SELECT a."referencePaiementDeclaree", c."numPolice", c."partenaireApporteurId", a."creeAt"
      FROM partagees g JOIN "CptActe" a ON a."referencePaiementDeclaree" = g.reference JOIN "CptContrat" c ON c."id" = a."contratId"
      UNION ALL
      SELECT a."referencePaiementDeclaree", c."numPolice", c."partenaireApporteurId", a."creeAt"
      FROM partagees g JOIN "CptActeAttente" a ON a."referencePaiementDeclaree" = g.reference AND a."traiteAt" IS NULL JOIN "CptContrat" c ON c."id" = a."contratId"
    )
    SELECT reference, array_agg(DISTINCT "numPolice") AS polices, array_agg(DISTINCT p) AS partenaires, max("creeAt") AS date
    FROM d GROUP BY reference
    ORDER BY max("creeAt") DESC, reference`;
  return lignes.map((l) =>
    fait("REFERENCE_MULTIPLE", {
      cle: cleFaitCpt.referenceMultiple(l.reference, l.polices),
      libelle: `Référence ${l.reference}`,
      detail: `Déclarée par ${l.polices.length} contrats : ${[...l.polices].sort().slice(0, 6).join(", ")}${l.polices.length > 6 ? "…" : ""}. Un paiement groupé se constate puis se marque traité.`,
      date: iso(l.date),
      compteId: null,
      partenaireIds: l.partenaires.filter((x): x is string => x !== null),
      montant: null,
      liens: [...l.polices].sort().slice(0, 4).map(lienContrat),
    }),
  );
}

async function remisesDouteuses(db: CptDetectionDb, delaiJours: number): Promise<AnomalieDetecteeCpt[]> {
  const lignes = await db.$queryRaw<{ remiseId: string; date: Date; total: Prisma.Decimal; sortie: string; banque: string; ligneId: string; ref: string; dateLigne: Date; apparie: string }[]>`
    SELECT r."id" AS "remiseId", r."date", r."total", s."reference" AS sortie, r."compteBanqueId" AS banque,
           b."id" AS "ligneId", b."reference" AS ref, COALESCE(b."dateOrigine", b."dateValeur") AS "dateLigne", e."reference" AS apparie
    FROM "CptRemise" r
    JOIN "CptEncaissement" s ON s."id" = r."sortieId"
    JOIN "CptTransfertInterne" t ON t."encaissementSortantId" = s."id"
    JOIN "CptEncaissement" e ON e."id" = t."encaissementEntrantId"
    JOIN "CptEncaissement" b ON b."compteId" = r."compteBanqueId" AND b."montant" = r."total" AND b."typeFlux" = 'ENCAISSEMENT'
      AND b."montant" > b."montantPasUnePrime" AND COALESCE(b."dateOrigine", b."dateValeur") BETWEEN r."date" - 3 AND r."date" + ${delaiJours}::int
    ORDER BY b."dateValeur" DESC, b."reference"`;
  return lignes.map((l) =>
    fait("REMISE_LIGNE_DOUTEUSE", {
      cle: cleFaitCpt.remiseDouteuse(l.remiseId, l.ligneId),
      libelle: `Remise ${l.sortie} appariée à ${l.apparie}`,
      detail: `La ligne ${l.ref} du ${jourFr(iso(l.dateLigne))}, du même montant et sur la même banque, reste à rattacher : si la remise a été appariée à la mauvaise ligne, la prime serait comptée deux fois.`,
      date: iso(l.dateLigne),
      compteId: l.banque,
      partenaireIds: [],
      montant: texte(l.total),
      liens: [lienEncaissement(l.ref), lienEncaissement(l.apparie), LIEN_CAISSE],
    }),
  );
}

async function piecesDeCaisseDoubles(db: CptDetectionDb, delaiJours: number): Promise<AnomalieDetecteeCpt[]> {
  const fenetre = Math.max(delaiJours, FENETRE_DOUBLE_COMPTAGE_MIN_JOURS_CPT);
  const lignes = await db.$queryRaw<
    {
      pieceId: string; pieceRef: string; numero: string; cheque: boolean; montantPiece: Prisma.Decimal; recu: Date;
      remiseBanque: string | null; remiseDate: Date | null; remiseTotal: Prisma.Decimal | null;
      ligneId: string; ref: string; compteId: string; compteType: string; typeFlux: string; dateLigne: Date; montant: Prisma.Decimal; vivants: number;
    }[]
  >`
    WITH pieces AS (
      SELECT p."id", p."reference", COALESCE(c."numero", regexp_replace(p."referenceReleve", '^ESP-', '')) AS numero, (c."id" IS NOT NULL) AS cheque,
             COALESCE(c."montant", p."montant") AS montant, COALESCE(c."dateReception", p."dateOrigine", p."dateValeur") AS recu,
             r."compteBanqueId" AS "remiseBanque", r."date" AS "remiseDate", r."total" AS "remiseTotal"
      FROM "CptEncaissement" p
      JOIN "CptCompte" k ON k."id" = p."compteId" AND k."type" = 'CAISSE'
      LEFT JOIN "CptCheque" c ON c."encaissementId" = p."id"
      LEFT JOIN "CptRemiseLigne" l ON l."encaissementId" = p."id"
      LEFT JOIN "CptRemise" r ON r."id" = l."remiseId"
      WHERE p."typeFlux" = 'ENCAISSEMENT' AND ((c."id" IS NOT NULL AND c."statut" <> 'IMPAYE') OR (c."id" IS NULL AND p."typeSource" = 'ESPECES'))
        AND NOT EXISTS (SELECT 1 FROM "CptTransfertInterne" t WHERE t."encaissementSortantId" = r."sortieId")
    ), montants AS (
      SELECT *, montant AS cherche FROM pieces
      UNION SELECT *, "remiseTotal" FROM pieces WHERE "remiseTotal" IS NOT NULL
    )
    SELECT m."id" AS "pieceId", m."reference" AS "pieceRef", m.numero, m.cheque, m.montant AS "montantPiece", m.recu,
           m."remiseBanque", m."remiseDate", m."remiseTotal",
           b."id" AS "ligneId", b."reference" AS ref, b."compteId", kb."type"::text AS "compteType", b."typeFlux"::text AS "typeFlux", COALESCE(b."dateOrigine", b."dateValeur") AS "dateLigne", b."montant",
           (SELECT count(*)::int FROM "CptRattachement" x WHERE x."encaissementId" = b."id" AND x."statut" IN ('PROPOSE', 'CONFIRME', 'VALIDE')
              AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = x."id")) AS vivants
    FROM montants m
    JOIN "CptEncaissement" b ON b."montant" = m.cherche AND b."typeFlux" = 'ENCAISSEMENT' AND b."montant" > b."montantPasUnePrime"
      AND COALESCE(b."dateOrigine", b."dateValeur") >= COALESCE(m."remiseDate" - 3, m.recu) AND COALESCE(b."dateOrigine", b."dateValeur") <= COALESCE(m."remiseDate", m.recu) + ${fenetre}::int
    JOIN "CptCompte" kb ON kb."id" = b."compteId" AND kb."type" IN ('BANQUE', 'MICROFINANCE')
    ORDER BY b."dateValeur" DESC, b."reference"`;
  const vus = new Set<string>();
  const faits: AnomalieDetecteeCpt[] = [];
  for (const l of lignes) {
    const cle = cleFaitCpt.pieceCaisse(l.pieceId, l.ligneId);
    if (vus.has(cle)) continue;
    // La règle « cette ligne peut être ce crédit » est celle de la garde des chèques (C-67), jamais réécrite.
    const concerne = estLigneBancaireDuChequeCpt(
      { compteId: l.compteId, compteType: l.compteType, typeFlux: l.typeFlux, dateValeur: iso(l.dateLigne), montant: centimes(l.montant) },
      {
        dateReception: iso(l.recu),
        montant: centimes(l.montantPiece),
        remise: l.remiseBanque && l.remiseDate && l.remiseTotal ? { compteBanqueId: l.remiseBanque, date: iso(l.remiseDate), total: centimes(l.remiseTotal) } : null,
      },
    );
    if (!concerne) continue;
    vus.add(cle);
    const quoi = l.cheque ? `chèque n° ${l.numero}` : `espèces, reçu n° ${l.numero}`;
    faits.push(
      fait("PIECE_CAISSE_LIGNE_DOUBLE", {
        cle,
        libelle: `${l.ref} et ${l.pieceRef} (${quoi})`,
        detail: `La ligne de banque ${l.ref} du ${jourFr(iso(l.dateLigne))} peut être le crédit du ${quoi}, pas encore retrouvé : ${l.vivants > 0 ? "elle porte déjà un rattachement" : "elle reste à rattacher"}. La prime pourrait être comptée deux fois.`,
        date: iso(l.dateLigne),
        compteId: l.compteId,
        partenaireIds: [],
        montant: texte(l.montant),
        liens: [lienEncaissement(l.ref), lienEncaissement(l.pieceRef), LIEN_CAISSE, ...(l.vivants > 0 ? [lienRattachements] : [])],
      }),
    );
  }
  return faits;
}

async function remisesNonRetrouvees(db: CptDetectionDb, maintenant: Date, delaiJours: number): Promise<AnomalieDetecteeCpt[]> {
  const remises = await db.cptRemise.findMany({
    where: remisesNonRetrouveesWhere(maintenant, delaiJours),
    orderBy: [{ date: "desc" }, { id: "asc" }],
    select: { id: true, date: true, total: true, type: true, compteBanqueId: true, sortie: { select: { reference: true } }, compteBanque: { select: { libelle: true } } },
  });
  return remises.map((r) =>
    fait("REMISE_NON_RETROUVEE", {
      cle: cleFaitCpt.remiseNonRetrouvee(r.id),
      libelle: `${r.type === "CHEQUES" ? "Remise de chèques" : "Dépôt d'espèces"} ${r.sortie.reference}`,
      detail: `Remis le ${jourFr(iso(r.date))} à ${r.compteBanque.libelle} : aucune ligne de relevé ne l'a rejoint depuis ${delaiJours} jours ou plus.`,
      date: iso(r.date),
      compteId: r.compteBanqueId,
      partenaireIds: [],
      montant: texte(r.total),
      liens: [LIEN_CAISSE, lienEncaissement(r.sortie.reference)],
    }),
  );
}

async function taxesARegulariser(db: CptDetectionDb): Promise<AnomalieDetecteeCpt[]> {
  const lignes = await listerTaxeARegulariserCpt(db);
  const parRattachement = new Map<string, typeof lignes>();
  for (const l of lignes) parRattachement.set(l.rattachementId, [...(parRattachement.get(l.rattachementId) ?? []), l]);
  return [...parRattachement.entries()].map(([rattachementId, ls]) => {
    const l = ls[0];
    const montant = ls.reduce((s, x) => s + x.montant, BigInt(0));
    const mois = [...new Set(ls.map((x) => x.mois))].sort();
    return fait("TAXE_A_REGULARISER", {
      cle: cleFaitCpt.taxeARegulariser(rattachementId),
      libelle: `${l.police} · ${l.encaissement}`,
      detail: `Taxe de ${texteDepuisCentimes(montant)} FCFA, mois ${mois.map((m) => m.slice(0, 7)).join(", ")} (${ls.some((x) => x.declaration) ? "déclarée" : "pas encore déclarée"}). Rattachement annulé le ${jourFr(l.annuleLe)} : ${l.motif}`,
      date: l.annuleLe,
      compteId: l.compteId,
      partenaireIds: l.partenaireId ? [l.partenaireId] : [],
      montant: texteDepuisCentimes(montant),
      liens: [{ libelle: `Taxe de ${mois[0].slice(0, 7)}`, href: `/compta/tca?mois=${mois[0].slice(0, 7)}#taxe-a-regulariser` }, lienContrat(l.police), lienEncaissement(l.encaissement)],
    });
  });
}

async function tauxManquants(db: CptDetectionDb): Promise<AnomalieDetecteeCpt[]> {
  const lignes = await db.cptRattachement.findMany({
    where: rattachementsSansTauxWhere(),
    orderBy: [{ valideAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      montant: true,
      encaissement: { select: { dateValeur: true, dateOrigine: true, reference: true, compteId: true } },
      echeance: { select: { contrat: { select: { numPolice: true, partenaireApporteurId: true, produit: { select: { code: true } } } } } },
    },
  });
  return lignes.map((l) => {
    const c = l.echeance.contrat;
    return fait("TAUX_MANQUANT", {
      cle: cleFaitCpt.tauxManquant(l.id),
      libelle: `${c.numPolice} · ${l.encaissement.reference}`,
      detail: `Aucun taux de TCA pour le produit ${c.produit.code} à la date de valeur du ${jourFr(iso(dateReconnaissanceCpt(l.encaissement)))} : aucune taxe n'est calculée.`,
      date: iso(l.encaissement.dateValeur),
      compteId: l.encaissement.compteId,
      partenaireIds: c.partenaireApporteurId ? [c.partenaireApporteurId] : [],
      montant: texte(l.montant),
      liens: [{ libelle: "Taxe : taux manquants", href: "/compta/tca" }, lienContrat(c.numPolice)],
    });
  });
}

/** Les détections « en liste » : bornées par nature, lues en entier puis filtrées et paginées. */
const LISTES: Partial<Record<TypeDetectionCpt, (db: CptDetectionDb, p: { maintenant: Date; delaiRemise: number }) => Promise<AnomalieDetecteeCpt[]>>> = {
  DOUBLE_COMPTAGE_COMPTES: (db) => doublesComptagesCpt(db),
  PIECE_CAISSE_LIGNE_DOUBLE: (db, p) => piecesDeCaisseDoubles(db, p.delaiRemise),
  REMISE_LIGNE_DOUTEUSE: (db, p) => remisesDouteuses(db, p.delaiRemise),
  REMISE_NON_RETROUVEE: (db, p) => remisesNonRetrouvees(db, p.maintenant, p.delaiRemise),
  REFERENCE_MULTIPLE: (db) => referencesMultiples(db),
  TAXE_A_REGULARISER: (db) => taxesARegulariser(db),
  TAUX_MANQUANT: (db) => tauxManquants(db),
};

// ---------------------------------------------------------------------------------------------------------------------
// Les deux listes potentiellement longues (contrôle hebdomadaire) : comptées et paginées en base avec LEUR filtre.
// ---------------------------------------------------------------------------------------------------------------------

const filtresSuivi = (f: FiltresAnomaliesCpt): FiltresSuiviCpt => ({ du: f.du, au: f.au, compteId: f.compteId, partenaireId: f.partenaireId, branche: null });

const SELECTION_ENC = { id: true, reference: true, compteId: true, dateValeur: true, resteARattacher: true, payeur: true, compte: { select: { libelle: true } } } satisfies Prisma.CptEncaissementSelect;

function faitEncaissement(e: Prisma.CptEncaissementGetPayload<{ select: typeof SELECTION_ENC }>): AnomalieDetecteeCpt {
  return fait("ENCAISSEMENT_SANS_CONTRAT", {
    cle: cleFaitCpt.encaissementSansContrat(e.id, centimes(e.resteARattacher)),
    libelle: `${e.reference} (${e.compte.libelle})`,
    detail: `${texte(e.resteARattacher)} FCFA à rattacher depuis le ${jourFr(iso(e.dateValeur))}${e.payeur ? `, payeur ${e.payeur}` : ""}.`,
    date: iso(e.dateValeur),
    compteId: e.compteId,
    partenaireIds: [],
    montant: texte(e.resteARattacher),
    liens: [lienEncaissement(e.reference), lienRattachements],
  });
}

const SELECTION_CT = { id: true, numPolice: true, partenaireApporteurId: true, primeTtc: true, ...SELECTION_DECLARATIONS_CONTRAT_CPT } satisfies Prisma.CptContratSelect;

function faitContrat(c: Prisma.CptContratGetPayload<{ select: typeof SELECTION_CT }>): AnomalieDetecteeCpt {
  const d = declarationDuContratLuCpt(c);
  return fait("CONTRAT_PAYE_SANS_ENCAISSEMENT", {
    cle: cleFaitCpt.contratSansEncaissement(c.id, iso(d.date), d.reference),
    libelle: `Police ${c.numPolice}`,
    detail: `Déclaré payé ${d.dateParDefaut ? "(date d'import)" : `le ${jourFr(iso(d.date))}`}${d.reference ? `, référence ${d.reference}` : ", sans référence"} : aucun encaissement rattaché.`,
    date: iso(d.date),
    compteId: null,
    partenaireIds: c.partenaireApporteurId ? [c.partenaireApporteurId] : [],
    montant: null,
    liens: [lienContrat(c.numPolice)],
  });
}

interface SourceLongue {
  compter(): Promise<number>;
  lire(saut: number, prendre: number): Promise<AnomalieDetecteeCpt[]>;
  /** Le fait d'un objet précis, s'il est toujours détecté. */
  retrouver(cle: string): Promise<AnomalieDetecteeCpt | null>;
}

/** Identifiants dont le fait ACTUEL est déjà traité : écartés en base. */
function idsTraites(faits: AnomalieDetecteeCpt[], cles: ReadonlySet<string>): string[] {
  return faits.filter((f) => cles.has(f.cle)).map((f) => f.cle.split(":")[1]);
}

async function sourceEncaissements(db: CptDetectionDb, f: FiltresAnomaliesCpt, maintenant: Date, cles: ReadonlySet<string>): Promise<SourceLongue> {
  const base = encaissementsSansContratWhere(filtresSuivi(f), maintenant);
  const ids = [...cles].map((c) => c.split(":")[1]);
  const dejaLa = ids.length ? await db.cptEncaissement.findMany({ where: { ...base, id: { in: ids } }, select: SELECTION_ENC }) : [];
  const where: Prisma.CptEncaissementWhereInput = f.partenaireId ? { id: { in: [] } } : { AND: [base, { id: { notIn: idsTraites(dejaLa.map(faitEncaissement), cles) } }] };
  return {
    compter: () => db.cptEncaissement.count({ where }),
    lire: async (saut, prendre) => (await db.cptEncaissement.findMany({ where, orderBy: [{ dateValeur: "asc" }, { reference: "asc" }], skip: saut, take: prendre, select: SELECTION_ENC })).map(faitEncaissement),
    retrouver: async (cle) => {
      const e = await db.cptEncaissement.findFirst({ where: { AND: [base, { id: cle.split(":")[1] ?? "" }] }, select: SELECTION_ENC });
      const trouve = e ? faitEncaissement(e) : null;
      return trouve?.cle === cle ? trouve : null;
    },
  };
}

/**
 * Les mêmes contrats que `contratsSansEncaissementWhere` (contrôle hebdomadaire), en une requête groupée : le filtre généré par Prisma
 * évalue deux sous-requêtes corrélées sous un OU et ne tient pas à ce volume. Le test `compta-gc10a-identite.ts` compare les deux, filtre
 * par filtre. `exclus` : contrats dont le fait actuel est déjà traité.
 */
export function sqlContratsSansEncaissementCpt(f: Pick<FiltresAnomaliesCpt, "du" | "au" | "compteId" | "partenaireId">, exclus: readonly string[]) {
  const du = f.du;
  const au = f.au;
  const partenaire = f.partenaireId;
  // Un contrat n'a pas de compte d'encaissement : un filtre de compte écarte tout.
  const aucun = f.compteId !== null;
  return Prisma.sql`
    WITH ids AS (
      SELECT c."id" FROM "CptContrat" c
      WHERE c."declarePaye" AND c."statut" <> 'ANNULE'
        AND (${du}::date IS NULL OR c."datePaiementDeclaree" >= ${du}::date OR (c."datePaiementDeclaree" IS NULL AND c."creeAt" >= ${du}::date))
        AND (${au}::date IS NULL OR c."datePaiementDeclaree" <= ${au}::date OR (c."datePaiementDeclaree" IS NULL AND c."creeAt" < ${au}::date + 1))
        AND NOT EXISTS (
          SELECT 1 FROM "CptEcheance" e JOIN "CptRattachement" r ON r."echeanceId" = e."id"
          WHERE e."contratId" = c."id" AND r."statut" IN ('PROPOSE', 'CONFIRME', 'VALIDE') AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" n WHERE n."rattachementId" = r."id"))
      UNION
      SELECT c."id" FROM "CptActe" a
      JOIN "CptEcheance" e ON e."acteId" = a."id" AND e."etat" <> 'ANNULEE'
      JOIN "CptContrat" c ON c."id" = e."contratId" AND c."statut" <> 'ANNULE'
      WHERE a."declarePaye"
        AND (${du}::date IS NULL OR a."datePaiementDeclaree" >= ${du}::date
             OR (a."datePaiementDeclaree" IS NULL AND (c."datePaiementDeclaree" >= ${du}::date OR (c."datePaiementDeclaree" IS NULL AND c."creeAt" >= ${du}::date))))
        AND (${au}::date IS NULL OR a."datePaiementDeclaree" <= ${au}::date
             OR (a."datePaiementDeclaree" IS NULL AND (c."datePaiementDeclaree" <= ${au}::date OR (c."datePaiementDeclaree" IS NULL AND c."creeAt" < ${au}::date + 1))))
        AND NOT EXISTS (
          SELECT 1 FROM "CptRattachement" r
          WHERE r."echeanceId" = e."id" AND r."statut" IN ('PROPOSE', 'CONFIRME', 'VALIDE') AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" n WHERE n."rattachementId" = r."id"))
    )
    SELECT c."id", c."datePaiementDeclaree", c."numPolice" FROM ids JOIN "CptContrat" c ON c."id" = ids."id"
    WHERE NOT ${aucun}::boolean AND (${partenaire}::text IS NULL OR c."partenaireApporteurId" = ${partenaire}::text) AND NOT (c."id" = ANY(${[...exclus]}::text[]))`;
}

async function sourceContrats(db: CptDetectionDb, f: FiltresAnomaliesCpt, maintenant: Date, cles: ReadonlySet<string>): Promise<SourceLongue> {
  // La référence (calcul direct du module) sert aux faits précis : traités à écarter, fait à retrouver.
  const base = contratsSansEncaissementWhere(filtresSuivi(f), maintenant);
  const ids = [...cles].map((c) => c.split(":")[1]);
  const dejaLa = ids.length ? await db.cptContrat.findMany({ where: { AND: [base, { id: { in: ids } }] }, select: SELECTION_CT }) : [];
  const requete = sqlContratsSansEncaissementCpt(f, idsTraites(dejaLa.map(faitContrat), cles));
  return {
    compter: async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (${requete}) t`)[0].n,
    lire: async (saut, prendre) => {
      const page = await db.$queryRaw<{ id: string }[]>`SELECT t."id" FROM (${requete}) t ORDER BY t."datePaiementDeclaree" ASC NULLS LAST, t."numPolice" OFFSET ${saut} LIMIT ${Math.min(prendre, 2_000_000_000)}`;
      const lus = new Map((await db.cptContrat.findMany({ where: { id: { in: page.map((p) => p.id) } }, select: SELECTION_CT })).map((c) => [c.id, c]));
      return page.map((p) => faitContrat(lus.get(p.id)!));
    },
    retrouver: async (cle) => {
      const c = await db.cptContrat.findFirst({ where: { AND: [base, { id: cle.split(":")[1] ?? "" }] }, select: SELECTION_CT });
      const trouve = c ? faitContrat(c) : null;
      return trouve?.cle === cle ? trouve : null;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Anomalies enregistrées (imports) et alertes d'écart
// ---------------------------------------------------------------------------------------------------------------------

function whereImportSql(f: FiltresAnomaliesCpt) {
  const statut = f.etat === "TRAITEE" ? "TRAITEE" : "A_TRAITER";
  return { statut, du: f.du, au: f.au, compte: f.compteId, partenaire: f.partenaireId };
}

async function comptesImports(db: CptDetectionDb, f: FiltresAnomaliesCpt): Promise<{ type: string; total: number }[]> {
  const w = whereImportSql(f);
  if (!w.compte && !w.partenaire) {
    const sansJointure = await db.$queryRaw<{ type: string; total: number }[]>`
      SELECT a."type", count(*)::int AS total FROM "CptAnomalie" a
      WHERE a."statut"::text = ${w.statut} AND (${w.du}::date IS NULL OR a."creeAt"::date >= ${w.du}::date) AND (${w.au}::date IS NULL OR a."creeAt"::date <= ${w.au}::date)
      GROUP BY a."type" ORDER BY a."type"`;
    return sansJointure.map((l) => ({ type: PREFIXE_TYPE_IMPORT_CPT + l.type, total: l.total }));
  }
  const lignes = await db.$queryRaw<{ type: string; total: number }[]>`
    SELECT a."type", count(*)::int AS total
    FROM "CptAnomalie" a
    LEFT JOIN "CptImport" i ON i."id" = a."importId"
    LEFT JOIN "CptReleve" rl ON rl."importId" = i."id"
    LEFT JOIN "CptEncaissement" e ON a."objetEntite" = 'ENCAISSEMENT' AND e."id" = a."objetId"
    LEFT JOIN "CptContrat" c ON a."objetEntite" = 'CONTRAT' AND c."id" = a."objetId"
    WHERE a."statut"::text = ${w.statut}
      AND (${w.du}::date IS NULL OR a."creeAt"::date >= ${w.du}::date) AND (${w.au}::date IS NULL OR a."creeAt"::date <= ${w.au}::date)
      AND (${w.compte}::text IS NULL OR COALESCE(e."compteId", rl."compteId") = ${w.compte}::text)
      AND (${w.partenaire}::text IS NULL OR c."partenaireApporteurId" = ${w.partenaire}::text)
    GROUP BY a."type" ORDER BY a."type"`;
  return lignes.map((l) => ({ type: PREFIXE_TYPE_IMPORT_CPT + l.type, total: l.total }));
}

async function lireImports(db: CptDetectionDb, f: FiltresAnomaliesCpt, type: string, saut: number, prendre: number): Promise<AnomalieDetecteeCpt[]> {
  const w = whereImportSql(f);
  const code = type.slice(PREFIXE_TYPE_IMPORT_CPT.length);
  const lignes = await db.$queryRaw<
    { id: string; objetEntite: string; objetId: string; detail: Record<string, unknown> | null; creeAt: Date; compteId: string | null; p: string | null; police: string | null; ref: string | null; importType: string | null; resolution: string | null; traiteeAt: Date | null; par: string | null }[]
  >`
    SELECT a."id", a."objetEntite", a."objetId", a."detail", a."creeAt", COALESCE(e."compteId", rl."compteId") AS "compteId", c."partenaireApporteurId" AS p,
           c."numPolice" AS police, e."reference" AS ref, i."type"::text AS "importType", a."resolution", a."traiteeAt", u."fullName" AS par
    FROM "CptAnomalie" a
    LEFT JOIN "CptImport" i ON i."id" = a."importId"
    LEFT JOIN "CptReleve" rl ON rl."importId" = i."id"
    LEFT JOIN "CptEncaissement" e ON a."objetEntite" = 'ENCAISSEMENT' AND e."id" = a."objetId"
    LEFT JOIN "CptContrat" c ON a."objetEntite" = 'CONTRAT' AND c."id" = a."objetId"
    LEFT JOIN "User" u ON u."id" = a."traiteeParId"
    WHERE a."type" = ${code} AND a."statut"::text = ${w.statut}
      AND (${w.du}::date IS NULL OR a."creeAt"::date >= ${w.du}::date) AND (${w.au}::date IS NULL OR a."creeAt"::date <= ${w.au}::date)
      AND (${w.compte}::text IS NULL OR COALESCE(e."compteId", rl."compteId") = ${w.compte}::text)
      AND (${w.partenaire}::text IS NULL OR c."partenaireApporteurId" = ${w.partenaire}::text)
    ORDER BY a."creeAt" DESC, a."id" OFFSET ${saut} LIMIT ${prendre}`;
  return lignes.map((l) => {
    const d = l.detail ?? {};
    const message = typeof d.message === "string" ? d.message : "";
    const police = l.police ?? (typeof d.numPolice === "string" ? d.numPolice : null);
    const releve = l.importType !== null && l.importType !== "PRODUCTION";
    return {
      type,
      cle: l.id,
      libelle: police ? `Police ${police}` : l.ref ? l.ref : `${releve ? "Relevé" : "Production"} · ${code}`,
      detail: message || code,
      date: iso(l.creeAt),
      compteId: l.compteId,
      partenaireIds: l.p ? [l.p] : [],
      montant: null,
      liens: [...(police ? [lienContrat(police)] : []), ...(l.ref ? [lienEncaissement(l.ref)] : []), { libelle: releve ? "Encaissements" : "Production", href: releve ? "/compta/encaissements" : "/compta/production" }],
      traitement: l.traiteeAt ? { motif: l.resolution ?? "", par: l.par ?? "—", le: iso(l.traiteeAt) } : null,
    };
  });
}

async function faitsEcarts(db: PrismaClient, etat: FiltresAnomaliesCpt["etat"]): Promise<AnomalieDetecteeCpt[]> {
  const liste = await listerEcartsRemunerationCpt(db, 100_000);
  return (etat === "TRAITEE" ? liste.traitees : liste.aTraiter).map((l) => ({
    type: TYPE_ECART_ANOMALIE_CPT,
    cle: l.id,
    libelle: `Police ${l.numPolice}`,
    detail: `Écart avec les conventions (${l.nature === "COMMISSION" ? "commission" : "gestion"}) : déclaré ${l.declare}, attendu ${l.attendu} FCFA.`,
    date: iso(l.detecteLe),
    compteId: null,
    partenaireIds: [],
    montant: l.ecart,
    liens: [lienContrat(l.numPolice), { libelle: "Contrôle hebdomadaire", href: "/compta/controle" }],
    traitement: l.traitement ? { motif: l.traitement.motif, par: l.traitement.par, le: iso(l.traitement.le) } : null,
  }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Vue d'ensemble
// ---------------------------------------------------------------------------------------------------------------------

export interface VueAnomaliesCpt {
  /** Compteur par type sous les filtres de période, compte, partenaire et état (le filtre de type n'y entre pas). */
  comptes: { type: string; total: number }[];
  total: number;
  page: number;
  lignes: AnomalieDetecteeCpt[];
}

export interface OptionsVueAnomaliesCpt {
  maintenant?: Date;
  /** Alertes d'écart avec les conventions : seulement pour qui lit la rémunération (C-36). */
  avecEcarts: boolean;
  /** Taille de page (l'export lit tout). */
  taille?: number;
}

async function traitementsDe(db: CptDetectionDb, types: readonly string[]) {
  return db.cptTraitementAnomalie.findMany({ where: { type: { in: [...types] } }, orderBy: [{ traiteeAt: "desc" }, { id: "asc" }], include: { traiteePar: { select: { fullName: true } } } });
}

/** Faits traités : relus du traitement (la photo du fait au moment du traitement), même quand le fait n'est plus détecté. */
function faitTraite(t: Awaited<ReturnType<typeof traitementsDe>>[number]): AnomalieDetecteeCpt {
  const photo = t.fait as unknown as AnomalieDetecteeCpt;
  return { ...photo, type: t.type, cle: t.cle, traitement: { motif: t.motif, par: t.traiteePar.fullName, le: iso(t.traiteeAt) } };
}

export async function chargerVueAnomaliesCpt(db: CptDetectionDb, f: FiltresAnomaliesCpt, options: OptionsVueAnomaliesCpt): Promise<VueAnomaliesCpt> {
  const taille = options.taille ?? TAILLE_PAGE_ANOMALIES_CPT;
  const sources = await sourcesAnomaliesCpt(db, f, options);
  const comptes = sources.map((s) => ({ type: s.type, total: s.total })).filter((c) => c.total > 0);
  const retenus = comptes.filter((c) => !f.type || c.type === f.type);
  const total = retenus.reduce((s, c) => s + c.total, 0);
  const tranches = tranchesParTypeCpt(retenus, f.page, taille);
  const lignes: AnomalieDetecteeCpt[] = [];
  for (const t of tranches) lignes.push(...(await sources.find((s) => s.type === t.type)!.lire(t.saut, t.prendre)));
  return { comptes, total, page: f.page, lignes };
}

/** Les sources de la vue, une par type d'anomalie : combien, et comment en lire une tranche. */
async function sourcesAnomaliesCpt(db: CptDetectionDb, f: FiltresAnomaliesCpt, options: OptionsVueAnomaliesCpt) {
  const maintenant = options.maintenant ?? new Date();
  const parametres = await chargerParametresCpt(db);
  const delaiRemise = parametres["remise.delai_alerte_jours"];
  const traitements = await traitementsDe(db, TYPES_DETECTION_CPT);

  type Source = { type: string; total: number; lire(saut: number, prendre: number): Promise<AnomalieDetecteeCpt[]> };
  const deListe = (type: string, faits: AnomalieDetecteeCpt[]): Source => ({ type, total: faits.length, lire: async (s, n) => faits.slice(s, s + n) });

  const detections: Source[] = await Promise.all(
    TYPES_DETECTION_CPT.map(async (type): Promise<Source> => {
      const siens = traitements.filter((t) => t.type === type);
      if (f.etat === "TRAITEE") return deListe(type, siens.map(faitTraite).filter((x) => anomalieDansFiltresCpt(x, f)));
      const cles = new Set(siens.map((t) => t.cle));
      if (type === "ENCAISSEMENT_SANS_CONTRAT" || type === "CONTRAT_PAYE_SANS_ENCAISSEMENT") {
        const source = type === "ENCAISSEMENT_SANS_CONTRAT" ? await sourceEncaissements(db, f, maintenant, cles) : await sourceContrats(db, f, maintenant, cles);
        return { type, total: await source.compter(), lire: source.lire };
      }
      const faits = await LISTES[type]!(db, { maintenant, delaiRemise });
      return deListe(type, faitsOuvertsCpt(faits, cles).filter((x) => anomalieDansFiltresCpt(x, f)));
    }),
  );
  const ecarts = options.avecEcarts ? [deListe(TYPE_ECART_ANOMALIE_CPT, (await faitsEcarts(db as PrismaClient, f.etat)).filter((x) => anomalieDansFiltresCpt(x, f)))] : [];
  const imports: Source[] = (await comptesImports(db, f)).map((c) => ({ type: c.type, total: c.total, lire: (s, n) => lireImports(db, f, c.type, s, n) }));

  return [...detections, ...ecarts, ...imports];
}

export const LOT_EXPORT_ANOMALIES_CPT = 1000;

/** Toutes les anomalies retenues par les filtres, lues par lots (l'export en flux) : les détections ne sont faites qu'une fois. */
export async function* parcourirAnomaliesCpt(db: CptDetectionDb, f: FiltresAnomaliesCpt, options: OptionsVueAnomaliesCpt): AsyncGenerator<AnomalieDetecteeCpt> {
  const sources = await sourcesAnomaliesCpt(db, f, options);
  for (const s of sources) {
    if (s.total === 0 || (f.type && s.type !== f.type)) continue;
    for (let saut = 0; saut < s.total; saut += LOT_EXPORT_ANOMALIES_CPT) yield* await s.lire(saut, LOT_EXPORT_ANOMALIES_CPT);
  }
}

export function libelleTypeAnomalieCpt(type: string): string {
  if (type === TYPE_ECART_ANOMALIE_CPT) return "Écart avec les conventions";
  if (type.startsWith(PREFIXE_TYPE_IMPORT_CPT)) {
    const code = type.slice(PREFIXE_TYPE_IMPORT_CPT.length).replace(/_/g, " ").toLowerCase();
    return `Import : ${code}`;
  }
  return LIBELLE_DETECTION_CPT[type as TypeDetectionCpt] ?? type;
}

// ---------------------------------------------------------------------------------------------------------------------
// Traitement
// ---------------------------------------------------------------------------------------------------------------------

export type ResultatTraitementFaitCpt = { ok: true } | { ok: false; message: string };

/** Le fait encore détecté qui porte cette clé, ou `null`. */
export async function retrouverFaitCpt(db: CptDetectionDb, type: TypeDetectionCpt, cle: string, maintenant: Date): Promise<AnomalieDetecteeCpt | null> {
  const vides: FiltresAnomaliesCpt = { type: null, etat: "OUVERTE", du: null, au: null, compteId: null, partenaireId: null, page: 1 };
  if (type === "ENCAISSEMENT_SANS_CONTRAT") return (await sourceEncaissements(db, vides, maintenant, new Set())).retrouver(cle);
  if (type === "CONTRAT_PAYE_SANS_ENCAISSEMENT") return (await sourceContrats(db, vides, maintenant, new Set())).retrouver(cle);
  const delaiRemise = (await chargerParametresCpt(db))["remise.delai_alerte_jours"];
  const faits = await LISTES[type]!(db, { maintenant, delaiRemise });
  return faits.find((f) => f.cle === cle) ?? null;
}

/**
 * Marque un fait détecté « traité » (motif, auteur, date), une fois pour toutes : ajout seul, unique par (type, clé). Le fait est relu
 * ici : une clé inventée ou périmée n'enregistre rien. Rien n'est corrigé dans les données. Droit vérifié par l'action.
 */
export async function traiterFaitDetecteCpt(
  tx: Prisma.TransactionClient,
  p: { type: string; cle: string; motif: unknown; userId: string; ip?: string | null; maintenant?: Date },
): Promise<ResultatTraitementFaitCpt> {
  const motif = lireMotifAnomalieCpt(p.motif);
  if (!motif.ok) return motif;
  if (!(TYPES_DETECTION_CPT as readonly string[]).includes(p.type)) return { ok: false, message: "Type d'anomalie inconnu." };
  const maintenant = p.maintenant ?? new Date();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cpt:anomalie:${p.type}:${p.cle}`}))`;
  if (await tx.cptTraitementAnomalie.findUnique({ where: { type_cle: { type: p.type, cle: p.cle } }, select: { id: true } })) {
    return { ok: false, message: MESSAGE_FAIT_DEJA_TRAITE_CPT };
  }
  const fait = await retrouverFaitCpt(tx, p.type as TypeDetectionCpt, p.cle, maintenant);
  if (!fait) return { ok: false, message: MESSAGE_ANOMALIE_DISPARUE_CPT };
  const cree = await tx.cptTraitementAnomalie.create({
    data: { type: p.type, cle: p.cle, fait: fait as unknown as Prisma.InputJsonValue, motif: motif.motif, traiteeParId: p.userId, traiteeAt: maintenant },
    select: { id: true },
  });
  await ecrireAudit(tx, { entite: "CptTraitementAnomalie", entiteId: cree.id, action: "traitement_anomalie", apres: { type: p.type, cle: p.cle }, motif: motif.motif, userId: p.userId, ip: p.ip });
  return { ok: true };
}

/** Anomalie d'import ou alerte d'écart : son traitement existant, avec le motif exigé par cet écran. */
export async function traiterAnomalieEnregistreeCpt(
  tx: Prisma.TransactionClient,
  p: { type: string; id: string; motif: unknown; userId: string; ip?: string | null },
): Promise<ResultatTraitementFaitCpt> {
  const motif = lireMotifAnomalieCpt(p.motif);
  if (!motif.ok) return motif;
  if (p.type === TYPE_ECART_ANOMALIE_CPT) return traiterEcartRemunerationCpt(tx, { alerteId: p.id, motif: motif.motif, userId: p.userId, ip: p.ip });
  return traiterAnomalieCpt(tx, p.id, { userId: p.userId, resolution: motif.motif, ip: p.ip });
}

/** Ce qu'il faut pour juger le droit de traiter une anomalie d'import : vient-elle d'un relevé ? */
export async function anomalieDImportDeReleveCpt(db: CptDetectionDb, id: string): Promise<boolean | null> {
  const a = await db.cptAnomalie.findUnique({ where: { id }, select: { import: { select: { type: true } } } });
  return a ? a.import !== null && a.import.type !== "PRODUCTION" : null;
}
