// Gestion Compta, GC-10 10c : lectures des tableaux de bord. LECTURE SEULE. Chaque chiffre vient de la fonction de son module quand
// elle existe (créances, rémunération, contrôle hebdomadaire, anomalies, clôture, écart technique / réel) ; les totaux sur une période
// qui n'existaient nulle part sont lus ICI et nulle part ailleurs. Aucun import d'`enc*` ou de `treso*` (règle d'indépendance).

import { Prisma, type PrismaClient } from "./generated/prisma/client";
import { chargerEtatClotureCpt, listerPeriodesClosesCpt } from "./cptClotureDb";
import { chargerEtatCreancesCpt, type EtatCreancesCpt } from "./cptCreancesDb";
import { lireFiltresCreancesCpt } from "./cptCreances";
import { chargerVueAnomaliesCpt } from "./cptDetectionDb";
import { moisDeLaPeriodeCpt, parCanalCpt, parPartenaireCpt, taxeParMoisCpt, totalRemunerationCpt, type CanalPilotageCpt, type PartenairePilotageCpt, type PeriodePilotageCpt, type RemunerationPilotageCpt, type TaxeMoisPilotageCpt } from "./cptPilotage";
import { RATTACHEMENT_VALIDE_CPT } from "./cptRattachementActif";
import { centimesSignesRemunerationCpt as centimes, chargerRemunerationPartenaireCpt, listerPartenairesRemuneresCpt } from "./cptRemunerationDb";
import { FILTRES_SUIVI_VIDES_CPT } from "./cptSuiviHebdo";
import { calculerEcartTechniqueReelCpt, compterContratsSansEncaissementCpt, encaissementsSansContratWhere } from "./cptSuiviHebdoDb";
import { chargerAvancesNonImputeesCpt } from "./cptTaxeDb";

const enDate = (t: string) => new Date(`${t}T00:00:00.000Z`);
const bornes = (p: PeriodePilotageCpt) => ({ gte: enDate(p.du), lte: enDate(p.au) });
/** Bornes d'un horodatage : le dernier jour est compris en entier. */
const bornesInstant = (p: PeriodePilotageCpt) => ({ gte: enDate(p.du), lt: new Date(enDate(p.au).getTime() + 86_400_000) });

/** Encaissé par canal (type de compte) : les crédits de la période, par date de valeur. Virements, remboursements et tests n'y sont pas. */
export async function chargerEncaisseParCanalCpt(db: PrismaClient, p: PeriodePilotageCpt): Promise<CanalPilotageCpt[]> {
  const [groupes, comptes] = await Promise.all([
    db.cptEncaissement.groupBy({ by: ["compteId"], where: { typeFlux: "ENCAISSEMENT", dateValeur: bornes(p) }, _sum: { montant: true, montantPasUnePrime: true, resteARattacher: true }, _count: true }),
    db.cptCompte.findMany({ select: { id: true, type: true } }),
  ]);
  const types = new Map(comptes.map((c) => [c.id, c.type]));
  return parCanalCpt(
    groupes.map((g) => ({ canal: types.get(g.compteId) ?? "BANQUE", nb: g._count, recu: centimes(g._sum.montant), pasUnePrime: centimes(g._sum.montantPasUnePrime), reste: centimes(g._sum.resteARattacher) })),
  );
}

/** Nombre d'encaissements de la période encore sans contrat : le filtre du contrôle hebdomadaire. */
export async function compterSansContratPeriodeCpt(db: PrismaClient, p: PeriodePilotageCpt, maintenant: Date): Promise<number> {
  return db.cptEncaissement.count({ where: encaissementsSansContratWhere({ ...FILTRES_SUIVI_VIDES_CPT, du: p.du, au: p.au }, maintenant) });
}

/** Encaissé PROUVÉ (rattachements validés non annulés, RG-01) par partenaire apporteur, selon la date de valeur de l'encaissement. */
export async function chargerEncaisseParPartenaireCpt(db: PrismaClient, p: PeriodePilotageCpt): Promise<PartenairePilotageCpt[]> {
  const lignes = await db.$queryRaw<{ partenaireId: string | null; nom: string | null; montant: string }[]>`
    SELECT c."partenaireApporteurId" AS "partenaireId", max(pa.nom) AS nom, sum(r.montant)::text AS montant
    FROM "CptRattachement" r
    JOIN "CptEncaissement" e ON e.id = r."encaissementId"
    JOIN "CptEcheance" ec ON ec.id = r."echeanceId"
    JOIN "CptContrat" c ON c.id = ec."contratId"
    LEFT JOIN "CptPartenaire" pa ON pa.id = c."partenaireApporteurId"
    WHERE r.statut = 'VALIDE' AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r.id)
      AND e."dateValeur" >= ${enDate(p.du)}::date AND e."dateValeur" <= ${enDate(p.au)}::date
    GROUP BY c."partenaireApporteurId"`;
  return parPartenaireCpt(lignes.map((l) => ({ partenaireId: l.partenaireId, nom: l.nom, montant: centimes(new Prisma.Decimal(l.montant)) })));
}

/** Les créances d'aujourd'hui : le calcul de l'état des créances, sans filtre. */
export async function chargerCreancesPilotageCpt(db: PrismaClient, aujourdhui: string): Promise<Pick<EtatCreancesCpt, "repartition" | "totaux">> {
  const { repartition, totaux } = await chargerEtatCreancesCpt(db, lireFiltresCreancesCpt({}, []), aujourdhui);
  return { repartition, totaux };
}

export async function chargerTaxePilotageCpt(db: PrismaClient, p: PeriodePilotageCpt): Promise<{ mois: TaxeMoisPilotageCpt[]; avancesNonImputees: Awaited<ReturnType<typeof chargerAvancesNonImputeesCpt>> }> {
  const mois = moisDeLaPeriodeCpt(p);
  const dans = { gte: enDate(mois[0]), lte: enDate(mois[mois.length - 1]) };
  const [declarees, ouvertes, declarations, avancesNonImputees] = await Promise.all([
    db.cptLigneTaxe.groupBy({ by: ["moisDeclaration"], where: { moisDeclaration: dans, declarationId: { not: null } }, _sum: { montant: true } }),
    db.cptLigneTaxe.groupBy({ by: ["moisDeclaration"], where: { moisDeclaration: dans, declarationId: null }, _sum: { montant: true } }),
    db.cptDeclarationTca.findMany({ where: { mois: dans }, select: { mois: true, montantAPayer: true, quittanceMontant: true } }),
    chargerAvancesNonImputeesCpt(db),
  ]);
  const versLigne = (declaree: boolean) => (g: { moisDeclaration: Date; _sum: { montant: { toFixed(n: number): string } | null } }) => ({ mois: g.moisDeclaration.toISOString().slice(0, 10), declaree, montant: centimes(g._sum.montant) });
  return {
    mois: taxeParMoisCpt(
      mois,
      [...declarees.map(versLigne(true)), ...ouvertes.map(versLigne(false))],
      declarations.map((d) => ({ mois: d.mois.toISOString().slice(0, 10), aPayer: centimes(d.montantAPayer), payee: d.quittanceMontant ? centimes(d.quittanceMontant) : null })),
    ),
    avancesNonImputees,
  };
}

/** Dû aux partenaires, nature par nature, à ce jour : la somme des soldes de la rémunération. L'appelant a vérifié la lecture réservée (C-36). */
export async function chargerRemunerationPilotageCpt(db: PrismaClient, aujourdhui: string): Promise<{ nbPartenaires: number; natures: RemunerationPilotageCpt[] }> {
  const partenaires = await listerPartenairesRemuneresCpt(db);
  const soldes = [];
  for (const p of partenaires) soldes.push((await chargerRemunerationPartenaireCpt(db, p.id, aujourdhui))!.soldes);
  return { nbPartenaires: partenaires.length, natures: totalRemunerationCpt(soldes) };
}

export interface ProductionPilotageCpt {
  /** Contrats non annulés à effet dans la période : leur prime TTC et ce qui en est prouvé encaissé à ce jour. */
  nbEffet: number;
  primeEmise: bigint;
  encaisseProuve: bigint;
  nbSaisis: number;
  nbImports: number;
  anomaliesOuvertes: number;
  payesSansEncaissement: number;
}

export async function chargerProductionPilotageCpt(db: PrismaClient, p: PeriodePilotageCpt, maintenant: Date): Promise<ProductionPilotageCpt> {
  const effet = { dateEffet: bornes(p), statut: { not: "ANNULE" as const } };
  const [emis, regle, nbSaisis, nbImports, anomaliesOuvertes, payesSansEncaissement] = await Promise.all([
    db.cptContrat.aggregate({ where: effet, _sum: { primeTtc: true }, _count: true }),
    db.cptRattachement.aggregate({ where: { ...RATTACHEMENT_VALIDE_CPT, echeance: { contrat: effet } }, _sum: { montant: true } }),
    db.cptContrat.count({ where: { creeAt: bornesInstant(p) } }),
    db.cptImport.count({ where: { type: "PRODUCTION", creeAt: bornesInstant(p) } }),
    db.cptAnomalie.count({ where: { statut: "A_TRAITER", import: { type: "PRODUCTION" } } }),
    compterContratsSansEncaissementCpt(db, { ...FILTRES_SUIVI_VIDES_CPT, du: p.du, au: p.au }, maintenant),
  ]);
  return { nbEffet: emis._count, primeEmise: centimes(emis._sum.primeTtc), encaisseProuve: centimes(regle._sum.montant), nbSaisis, nbImports, anomaliesOuvertes, payesSansEncaissement };
}

export interface CommercialPilotageCpt {
  userId: string;
  nom: string;
  nbConfirmes: number;
  montantConfirme: bigint;
  nbValides: number;
  montantValide: bigint;
}

/**
 * Activité par commercial : les rattachements CONFIRMÉS par chacun dans la période, et ce qui en est validé (non annulé). Aucun
 * commercial n'est rattaché aux contrats (Q18) : on ne mesure que le travail de confirmation.
 */
export async function chargerCommerciauxPilotageCpt(db: PrismaClient, p: PeriodePilotageCpt): Promise<CommercialPilotageCpt[]> {
  const where = { confirmeParId: { not: null }, confirmeAt: bornesInstant(p) };
  const [confirmes, valides] = await Promise.all([
    db.cptRattachement.groupBy({ by: ["confirmeParId"], where, _sum: { montant: true }, _count: true }),
    db.cptRattachement.groupBy({ by: ["confirmeParId"], where: { ...where, ...RATTACHEMENT_VALIDE_CPT }, _sum: { montant: true }, _count: true }),
  ]);
  const users = await db.user.findMany({ where: { id: { in: confirmes.map((c) => c.confirmeParId!) } }, select: { id: true, fullName: true } });
  return confirmes
    .map((c) => {
      const v = valides.find((x) => x.confirmeParId === c.confirmeParId);
      return { userId: c.confirmeParId!, nom: users.find((u) => u.id === c.confirmeParId)?.fullName ?? "—", nbConfirmes: c._count, montantConfirme: centimes(c._sum.montant), nbValides: v?._count ?? 0, montantValide: centimes(v?._sum.montant) };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom));
}

/** Anomalies ouvertes de la période, par type : la vue des anomalies. Les écarts de rémunération seulement avec sa lecture. */
export async function chargerAnomaliesPilotageCpt(db: PrismaClient, p: PeriodePilotageCpt, avecEcarts: boolean, maintenant: Date) {
  const vue = await chargerVueAnomaliesCpt(db, { type: null, etat: "OUVERTE", du: p.du, au: p.au, compteId: null, partenaireId: null, page: 1 }, { avecEcarts, maintenant, taille: 1 });
  return vue.comptes.filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
}

export async function chargerCloturePilotageCpt(db: PrismaClient, maintenant: Date) {
  const [etat, closes] = await Promise.all([chargerEtatClotureCpt(db, maintenant), listerPeriodesClosesCpt(db)]);
  return { prochain: etat.mois, bloquantes: etat.taches.filter((t) => t.bloquante && t.etat === "A_FAIRE").length, refus: etat.refus, derniere: closes[0] ?? null };
}

export { calculerEcartTechniqueReelCpt };
