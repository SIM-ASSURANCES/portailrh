import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { ecrireAudit } from "./cptAudit";
import { cleEcartRemunerationCpt, detecterEcartsRemunerationCpt, repartirEcartsSelonToleranceCpt, type NatureBordereauCpt } from "./cptEcartRemuneration";
import { lireMotifRemunerationCpt } from "./cptReglementPartenaire";
import { texteDepuisCentimes } from "./cptEcheancier";
import { chargerParametresCpt } from "./cptParametres";
import type { NatureRemunerationCpt } from "./cptReferentiels";
import { contratDOrigineRemunerationCpt } from "./cptRemuneration";
import {
  centimesSignesRemunerationCpt,
  chargerConventionsRemunerationCpt,
  SELECT_CONTRAT_REMUNERATION_CPT,
  versContratRemunerationCpt,
} from "./cptRemunerationDb";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

export type EcartRemunerationDbCpt = Pick<PrismaClient, "cptContrat" | "cptConvention" | "cptLigneRemuneration" | "cptAlerteControle" | "cptParametre">;

const LOT = 1000;

/** Détail enregistré avec l'alerte : montants en texte, tels qu'ils étaient à la détection. */
export interface DetailEcartRemunerationCpt {
  contratId: string;
  numPolice: string;
  nature: NatureBordereauCpt;
  declare: string;
  attendu: string;
  ecart: string;
  conventionIds: string[];
  importId: string;
}

/**
 * Contrôle les contrats d'un import qui portent une valeur de bordereau et crée les alertes manquantes (dans la transaction de
 * l'import). La clé unique de `CptAlerteControle` rend l'opération rejouable : un second import ne double jamais une alerte.
 * Aucun envoi : l'alerte se lit sur `/compta/controle`. Renvoie le nombre d'alertes créées.
 */
export async function alerterEcartsRemunerationCpt(db: EcartRemunerationDbCpt, contratIds: readonly string[], importId: string): Promise<number> {
  if (contratIds.length === 0) return 0;
  const tolerance = BigInt(Math.round((await chargerParametresCpt(db))["remuneration.tolerance_ecart_fcfa"] * 100));
  const conventions = await chargerConventionsRemunerationCpt(db);
  const alertes: Prisma.CptAlerteControleCreateManyInput[] = [];
  for (let i = 0; i < contratIds.length; i += LOT) {
    const contrats = await db.cptContrat.findMany({
      where: { id: { in: contratIds.slice(i, i + LOT) }, OR: [{ commissionDeclaree: { not: null } }, { gestionDeclaree: { not: null } }] },
      select: { ...SELECT_CONTRAT_REMUNERATION_CPT, commissionDeclaree: true, gestionDeclaree: true },
    });
    if (contrats.length === 0) continue;
    const figees = await db.cptLigneRemuneration.findMany({
      where: { contratId: { in: contrats.map((c) => c.id) } },
      select: { id: true, contratId: true, echeanceId: true, partenaireBeneficiaireId: true, nature: true, conventionId: true, du: true },
    });
    for (const c of contrats) {
      const ecarts = detecterEcartsRemunerationCpt({
        // Le bordereau ne donne ces montants qu'à la création du contrat : ils se comparent au contrat TEL QU'IL A ÉTÉ CRÉÉ,
        // jamais aux renouvellements, tranches, retraits ou annulations venus ensuite (GC-3d).
        contrat: contratDOrigineRemunerationCpt(versContratRemunerationCpt(c)),
        declares: {
          COMMISSION: c.commissionDeclaree === null ? null : centimesSignesRemunerationCpt(c.commissionDeclaree),
          HONORAIRES: c.gestionDeclaree === null ? null : centimesSignesRemunerationCpt(c.gestionDeclaree),
        },
        conventions,
        // Seuls la convention et le dû figés comptent ici ; le payé n'intervient pas dans le dû.
        enregistrees: figees
          .filter((l) => l.contratId === c.id)
          .map((l) => ({
            id: l.id,
            contratId: l.contratId,
            echeanceId: l.echeanceId,
            beneficiaireId: l.partenaireBeneficiaireId,
            nature: l.nature as NatureRemunerationCpt,
            conventionId: l.conventionId,
            du: centimesSignesRemunerationCpt(l.du),
            paye: BigInt(0),
            payeEnUneFois: BigInt(0),
          })),
        toleranceCentimes: tolerance,
      });
      for (const e of ecarts) {
        const detail: DetailEcartRemunerationCpt = {
          contratId: c.id,
          numPolice: c.numPolice,
          nature: e.nature,
          declare: texteDepuisCentimes(e.declare),
          attendu: texteDepuisCentimes(e.attendu),
          ecart: texteDepuisCentimes(e.ecart),
          conventionIds: e.conventionIds,
          importId,
        };
        alertes.push({ objet: "ECART_REMUNERATION", objetId: cleEcartRemunerationCpt(c.id, e.nature, e.ecart), palier: "ALERTE", detail: detail as unknown as Prisma.InputJsonValue });
      }
    }
  }
  if (alertes.length === 0) return 0;
  return (await db.cptAlerteControle.createMany({ data: alertes, skipDuplicates: true })).count;
}

export interface LigneEcartRemunerationCpt extends DetailEcartRemunerationCpt {
  id: string;
  detecteLe: Date;
  traitement: { le: Date; par: string; motif: string } | null;
}

export const TAILLE_LISTE_ECARTS_CPT = 100;

export interface ListeEcartsRemunerationCpt {
  /** Ni traitées, ni couvertes par la tolérance actuelle ; les plus récentes d'abord. */
  aTraiter: LigneEcartRemunerationCpt[];
  nbATraiter: number;
  /** Non traitées mais couvertes par la tolérance actuelle : consultables. */
  sousTolerance: LigneEcartRemunerationCpt[];
  nbSousTolerance: number;
  /** Marquées traitées : consultables, les plus récemment traitées d'abord. */
  traitees: LigneEcartRemunerationCpt[];
  nbTraitees: number;
  toleranceFcfa: number;
}

/** Les alertes d'écart (écran de contrôle). Montre des montants de rémunération : lecture C-36 exigée par l'écran. */
export async function listerEcartsRemunerationCpt(db: Pick<PrismaClient, "cptAlerteControle" | "cptParametre">): Promise<ListeEcartsRemunerationCpt> {
  const where = { objet: "ECART_REMUNERATION" } as const;
  const inclusion = { traiteePar: { select: { fullName: true } } } as const;
  const [parametres, ouvertes, traitees, nbTraitees] = await Promise.all([
    chargerParametresCpt(db),
    db.cptAlerteControle.findMany({ where: { ...where, traiteeAt: null }, orderBy: [{ creeAt: "desc" }, { objetId: "asc" }], include: inclusion }),
    db.cptAlerteControle.findMany({ where: { ...where, traiteeAt: { not: null } }, orderBy: [{ traiteeAt: "desc" }, { objetId: "asc" }], take: TAILLE_LISTE_ECARTS_CPT, include: inclusion }),
    db.cptAlerteControle.count({ where: { ...where, traiteeAt: { not: null } } }),
  ]);
  const ligne = (a: (typeof ouvertes)[number]): LigneEcartRemunerationCpt => ({
    ...(a.detail as unknown as DetailEcartRemunerationCpt),
    id: a.id,
    detecteLe: a.creeAt,
    traitement: a.traiteeAt ? { le: a.traiteeAt, par: a.traiteePar?.fullName ?? "—", motif: a.motifTraitement ?? "" } : null,
  });
  const toleranceFcfa = parametres["remuneration.tolerance_ecart_fcfa"];
  // L'écart enregistré est un montant en texte, signé, à deux décimales.
  const enCentimes = ouvertes.map((a) => {
    const l = ligne(a);
    return { l, ecart: BigInt(Math.round(Number(l.ecart) * 100)) };
  });
  const { aTraiter, sousTolerance } = repartirEcartsSelonToleranceCpt(enCentimes, BigInt(Math.round(toleranceFcfa * 100)));
  return {
    aTraiter: aTraiter.slice(0, TAILLE_LISTE_ECARTS_CPT).map((x) => x.l),
    nbATraiter: aTraiter.length,
    sousTolerance: sousTolerance.slice(0, TAILLE_LISTE_ECARTS_CPT).map((x) => x.l),
    nbSousTolerance: sousTolerance.length,
    traitees: traitees.map(ligne),
    nbTraitees,
    toleranceFcfa,
  };
}

export type ResultatTraitementEcartCpt = { ok: true } | { ok: false; message: string };

/**
 * Marque une alerte d'écart « traitée » : motif obligatoire, auteur et date, une fois pour toutes. Mise à jour conditionnée à l'état
 * non traité (deux clics simultanés : un seul passe). Elle ne réapparaît pas tant que l'écart est le même (clé unique de l'alerte).
 * `cpt.gerer_conventions` et la lecture de la rémunération sont vérifiées par l'action.
 */
export async function traiterEcartRemunerationCpt(
  db: Prisma.TransactionClient,
  p: { alerteId: string; motif: unknown; userId: string; ip?: string | null; maintenant?: Date },
): Promise<ResultatTraitementEcartCpt> {
  const motif = lireMotifRemunerationCpt(p.motif);
  if (!motif.ok) return { ok: false, message: motif.message };
  const maintenant = p.maintenant ?? new Date();
  const { count } = await db.cptAlerteControle.updateMany({
    where: { id: p.alerteId, objet: "ECART_REMUNERATION", traiteeAt: null },
    data: { traiteeAt: maintenant, traiteeParId: p.userId, motifTraitement: motif.motif },
  });
  if (count === 0) {
    const existe = await db.cptAlerteControle.findFirst({ where: { id: p.alerteId, objet: "ECART_REMUNERATION" }, select: { id: true } });
    return { ok: false, message: existe ? "Cette alerte est déjà traitée." : "Alerte introuvable." };
  }
  const alerte = await db.cptAlerteControle.findUniqueOrThrow({ where: { id: p.alerteId }, select: { detail: true } });
  await ecrireAudit(db, {
    entite: "CptAlerteControle",
    entiteId: p.alerteId,
    action: "traitement_ecart_remuneration",
    apres: alerte.detail as Record<string, unknown>,
    motif: motif.motif,
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true };
}
