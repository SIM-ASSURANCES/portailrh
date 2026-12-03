// Gestion Compta, GC-10 10b : clôture d'un mois, en base. Les RÈGLES sont celles de `cptCloture.ts` (pur) ; les contrôles reprennent les
// fonctions de chaque module (aucun calcul réécrit ici). La clôture se fait dans UNE transaction, sous le verrou exclusif `cpt:cloture` :
// elle attend les écritures en cours, et les écritures suivantes voient le mois clôturé (trigger `cpt_periode_verrou`).
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { taxeARegulariserDuMoisCpt } from "./cptAnnulationRattachement";
import { listerTaxeARegulariserCpt } from "./cptAnnulationRattachementDb";
import { ecrireAudit } from "./cptAudit";
import { centimesActeCpt } from "./cptActesDb";
import {
  dernierJourDuMoisCpt,
  libelleMoisClotureCpt,
  moisDeCpt,
  moisSuivantClotureCpt,
  primeAcquiseCpt,
  refusClotureCpt,
  refusMoisACloturerCpt,
  tachesClotureCpt,
  type CodeTacheClotureCpt,
  type PeriodePrimeCpt,
  type TacheClotureCpt,
} from "./cptCloture";
import { cleFaitCpt, PREFIXE_TYPE_IMPORT_CPT } from "./cptDetection";
import { chargerVueAnomaliesCpt, type CptDetectionDb } from "./cptDetectionDb";
import { texteDepuisCentimes } from "./cptEcheancier";
import { encaissementsSansContratWhere } from "./cptSuiviHebdoDb";
import { rattachementsSansTauxWhere } from "./cptTaxeDb";

const ZERO = BigInt(0);
const jour = (d: Date) => d.toISOString().slice(0, 10);
const enDate = (t: string) => new Date(`${t}T00:00:00.000Z`);
const LOT = 1000;

/** Dernier mois clôturé (`AAAA-MM-01`), `null` s'il n'y en a pas. Tout mois antérieur ou égal est fermé. */
export async function dernierMoisClosCpt(db: Pick<PrismaClient, "cptPeriode">): Promise<string | null> {
  const p = await db.cptPeriode.findFirst({ where: { statut: "CLOTUREE" }, orderBy: { mois: "desc" }, select: { mois: true } });
  return p ? jour(p.mois) : null;
}

/**
 * Le mois à clôturer : celui qui suit la dernière clôture ; avant toute clôture, le plus ancien mois qui porte une écriture
 * (encaissement, ligne de taxe, règlement de partenaire), à défaut le mois précédent.
 */
export async function prochainMoisACloturerCpt(db: CptDetectionDb, aujourdhui: string): Promise<string> {
  const dernier = await dernierMoisClosCpt(db);
  if (dernier) return moisSuivantClotureCpt(dernier);
  const [enc, taxe, reglement] = await Promise.all([
    db.cptEncaissement.aggregate({ _min: { dateValeur: true } }),
    db.cptLigneTaxe.aggregate({ _min: { moisDeclaration: true } }),
    db.cptReglementPartenaire.aggregate({ _min: { date: true } }),
  ]);
  const dates = [enc._min.dateValeur, taxe._min.moisDeclaration, reglement._min.date].filter((d): d is Date => d !== null).map(jour);
  if (dates.length > 0) return moisDeCpt(dates.sort()[0]);
  return moisDeCpt(jour(new Date(enDate(moisDeCpt(aujourdhui)).getTime() - 86_400_000)));
}

/** Les compteurs des contrôles d'un mois, chacun lu par la fonction de son module. */
export async function compterTachesClotureCpt(db: CptDetectionDb, mois: string, maintenant: Date): Promise<TacheClotureCpt[]> {
  const fin = dernierJourDuMoisCpt(mois);
  // Avant la première clôture, tout ce qui précède le mois se ferme avec lui : les contrôles le couvrent aussi.
  const du = (await dernierMoisClosCpt(db)) ? mois : null;
  const periode = { ...(du ? { gte: enDate(du) } : {}), lte: enDate(fin) };
  const filtresSuivi = { du, au: fin, compteId: null, partenaireId: null, branche: null };

  const [rattachements, encaissements, taxe, tauxManquants, aRegulariser, vue] = await Promise.all([
    db.cptRattachement.count({ where: { statut: { in: ["PROPOSE", "CONFIRME"] }, encaissement: { dateValeur: periode } } }),
    db.cptEncaissement.count({ where: encaissementsSansContratWhere(filtresSuivi, maintenant) }),
    db.cptLigneTaxe.count({ where: { declarationId: null, moisDeclaration: { lte: enDate(mois) } } }),
    db.cptRattachement.count({ where: rattachementsSansTauxWhere(mois) }),
    listerTaxeARegulariserCpt(db),
    chargerVueAnomaliesCpt(db, { type: null, etat: "OUVERTE", du, au: fin, compteId: null, partenaireId: null, page: 1 }, { avecEcarts: false, maintenant, taille: 1 }),
  ]);
  const cles = [...new Set(taxeARegulariserDuMoisCpt(aRegulariser, mois).lignes.map((l) => cleFaitCpt.taxeARegulariser(l.rattachementId)))];
  const traitees = cles.length > 0 ? await db.cptTraitementAnomalie.count({ where: { type: "TAXE_A_REGULARISER", cle: { in: cles } } }) : 0;
  const compte = (...types: string[]) => vue.comptes.filter((c) => types.includes(c.type)).reduce((s, c) => s + c.total, 0);

  const restes: Record<CodeTacheClotureCpt, number> = {
    RATTACHEMENTS_EN_ATTENTE: rattachements,
    ENCAISSEMENTS_SANS_STATUT_FINAL: encaissements,
    TAXE_NON_DECLAREE: taxe,
    TAUX_MANQUANT: tauxManquants,
    TAXE_A_REGULARISER: cles.length - traitees,
    DOUBLES_COMPTAGES: compte("DOUBLE_COMPTAGE_COMPTES", "PIECE_CAISSE_LIGNE_DOUBLE", "REMISE_LIGNE_DOUTEUSE"),
    REMISES_NON_RETROUVEES: compte("REMISE_NON_RETROUVEE"),
    ANOMALIES_IMPORT: vue.comptes.filter((c) => c.type.startsWith(PREFIXE_TYPE_IMPORT_CPT)).reduce((s, c) => s + c.total, 0),
    REFERENCES_PARTAGEES: compte("REFERENCE_MULTIPLE"),
    CONTRATS_SANS_ENCAISSEMENT: compte("CONTRAT_PAYE_SANS_ENCAISSEMENT"),
  };
  return tachesClotureCpt(mois, restes);
}

export interface EtatClotureCpt {
  mois: string;
  taches: TacheClotureCpt[];
  /** Pourquoi la clôture de ce mois est impossible, `null` si elle est possible. */
  refus: string | null;
}

export async function chargerEtatClotureCpt(db: CptDetectionDb, maintenant: Date = new Date()): Promise<EtatClotureCpt> {
  const aujourdhui = jour(maintenant);
  const mois = await prochainMoisACloturerCpt(db, aujourdhui);
  const taches = await compterTachesClotureCpt(db, mois, maintenant);
  return { mois, taches, refus: refusClotureCpt(refusMoisACloturerCpt({ mois, aujourdhui, dejaCloture: false, moisAnterieurOuvert: null }), taches) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Photo prime acquise / non acquise : information seulement, aucun calcul ne la relit.
// ---------------------------------------------------------------------------------------------------------------------

/** Les contrats dont la couverture touche le mois ou le dépasse, à la date d'arrêté. */
export async function calculerPrimesAcquisesCpt(db: CptDetectionDb, mois: string): Promise<{ contratId: string; acquise: bigint; nonAcquise: bigint }[]> {
  const arrete = dernierJourDuMoisCpt(mois);
  const contrats = await db.cptContrat.findMany({
    where: { dateEffet: { lte: enDate(arrete) }, OR: [{ dateEcheance: { gte: enDate(mois) } }, { actes: { some: { periodeFin: { gte: enDate(mois) } } } }] },
    orderBy: { id: "asc" },
    select: { id: true, statut: true, abandonneLe: true, dateEffet: true, dateEcheance: true, primeNetteHt: true, actes: { select: { type: true, date: true, periodeFin: true, primeNetteHt: true } } },
  });
  const photo: { contratId: string; acquise: bigint; nonAcquise: bigint }[] = [];
  for (const c of contrats) {
    // Un contrat annulé sans date d'abandon connue n'a jamais couru : il n'entre pas dans la photo.
    if (c.statut === "ANNULE" && !c.abandonneLe) continue;
    const effet = jour(c.dateEffet);
    const periodes: PeriodePrimeCpt[] = [{ debut: effet, fin: jour(c.dateEcheance), prime: centimesActeCpt(c.primeNetteHt) }];
    for (const a of c.actes) {
      const date = jour(a.date);
      const ouverture = a.type === "AFFAIRE_NOUVELLE" || a.type === "RENOUVELLEMENT";
      // L'acte d'origine du contrat est déjà la première période ; ristourne et annulation ne portent pas une prime qui court.
      if ((ouverture && date <= effet) || a.type === "RISTOURNE" || a.type === "ANNULATION" || !a.periodeFin) continue;
      if (date > arrete && !ouverture) continue;
      periodes.push({ debut: date, fin: jour(a.periodeFin), prime: centimesActeCpt(a.primeNetteHt) });
    }
    const p = primeAcquiseCpt(periodes, arrete, c.abandonneLe ? jour(c.abandonneLe) : null);
    if (p.acquise !== ZERO || p.nonAcquise !== ZERO) photo.push({ contratId: c.id, ...p });
  }
  return photo;
}

// ---------------------------------------------------------------------------------------------------------------------
// Clôture
// ---------------------------------------------------------------------------------------------------------------------

export type ResultatClotureCpt = { ok: true; mois: string; contratsPhotographies: number } | { ok: false; message: string };

/**
 * Clôture le mois demandé (qui doit être le prochain à clôturer). Définitive. Tout est relu sous le verrou : un contrôle bloquant
 * apparu entre l'affichage et le clic refuse la clôture. Droit vérifié par l'appelant ; `tx` = transaction de l'appelant.
 */
export async function cloturerMoisCpt(tx: Prisma.TransactionClient, p: { mois: string; userId: string; ip?: string | null; maintenant?: Date }): Promise<ResultatClotureCpt> {
  const maintenant = p.maintenant ?? new Date();
  const aujourdhui = jour(maintenant);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cpt:cloture'))`;
  const prochain = await prochainMoisACloturerCpt(tx, aujourdhui);
  const dernier = await dernierMoisClosCpt(tx);
  const dejaCloture = dernier !== null && p.mois <= dernier;
  const refusMois = refusMoisACloturerCpt({ mois: p.mois, aujourdhui, dejaCloture, moisAnterieurOuvert: p.mois > prochain ? prochain : null });
  if (refusMois) return { ok: false, message: refusMois };
  if (p.mois !== prochain) return { ok: false, message: `Le mois à clôturer est ${libelleMoisClotureCpt(prochain)}.` };
  const taches = await compterTachesClotureCpt(tx, p.mois, maintenant);
  const refus = refusClotureCpt(null, taches);
  if (refus) return { ok: false, message: refus };

  const photo = await calculerPrimesAcquisesCpt(tx, p.mois);
  const periode = await tx.cptPeriode.upsert({
    where: { mois: enDate(p.mois) },
    create: { mois: enDate(p.mois), statut: "CLOTUREE", clotureeParId: p.userId, clotureeAt: maintenant },
    update: { statut: "CLOTUREE", clotureeParId: p.userId, clotureeAt: maintenant },
    select: { id: true },
  });
  await tx.cptTacheCloture.createMany({
    data: taches.map((t, rang) => ({ periodeId: periode.id, code: t.code, libelle: t.libelle, etat: t.etat, reste: t.reste, bloquante: t.bloquante, rang })),
  });
  for (let i = 0; i < photo.length; i += LOT) {
    await tx.cptPrimeAcquise.createMany({
      data: photo.slice(i, i + LOT).map((l) => ({ periodeId: periode.id, contratId: l.contratId, acquise: signe(l.acquise), nonAcquise: signe(l.nonAcquise) })),
    });
  }
  await ecrireAudit(tx, {
    entite: "CptPeriode",
    entiteId: periode.id,
    action: "cloture",
    apres: { mois: p.mois, taches: taches.map((t) => ({ code: t.code, reste: t.reste })), contratsPhotographies: photo.length },
    mois: enDate(p.mois),
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true, mois: p.mois, contratsPhotographies: photo.length };
}

/** Centimes signés → texte décimal. */
const signe = (c: bigint) => (c < ZERO ? `-${texteDepuisCentimes(-c)}` : texteDepuisCentimes(c));

// ---------------------------------------------------------------------------------------------------------------------
// Lecture : historique, changements depuis la clôture, photo
// ---------------------------------------------------------------------------------------------------------------------

export interface PeriodeCloseCpt {
  id: string;
  mois: string;
  clotureeLe: Date;
  clotureePar: string;
}

export async function listerPeriodesClosesCpt(db: Pick<PrismaClient, "cptPeriode">): Promise<PeriodeCloseCpt[]> {
  const lues = await db.cptPeriode.findMany({
    where: { statut: "CLOTUREE" },
    orderBy: { mois: "desc" },
    select: { id: true, mois: true, clotureeAt: true, clotureePar: { select: { fullName: true } } },
  });
  return lues.map((l) => ({ id: l.id, mois: jour(l.mois), clotureeLe: l.clotureeAt!, clotureePar: l.clotureePar?.fullName ?? "—" }));
}

export interface ChangementClotureCpt {
  /** Jour de l'enregistrement, `AAAA-MM-JJ`. */
  le: string;
  libelle: string;
  href: string;
}

export interface RubriqueChangementsCpt {
  code: string;
  libelle: string;
  total: number;
  lignes: ChangementClotureCpt[];
}

export const CHANGEMENTS_PAR_RUBRIQUE_CPT = 100;

/** Tout ce qui a été enregistré APRÈS la clôture d'un mois et le concerne. Lecture seule ; `null` si le mois n'est pas clôturé. */
export async function changementsDepuisClotureCpt(db: PrismaClient, mois: string, parRubrique: number = CHANGEMENTS_PAR_RUBRIQUE_CPT): Promise<RubriqueChangementsCpt[] | null> {
  const periode = await db.cptPeriode.findFirst({ where: { mois: enDate(mois), statut: "CLOTUREE" }, select: { clotureeAt: true } });
  if (!periode?.clotureeAt) return null;
  const apres = { gt: periode.clotureeAt };
  const bornes = { gte: enDate(mois), lte: enDate(dernierJourDuMoisCpt(mois)) };
  const duMois = { OR: [{ dateOrigine: null, dateValeur: bornes }, { dateOrigine: bornes }] };
  const fr = (d: Date) => jour(d).split("-").reverse().join("/");
  const lienEnc = (r: string) => `/compta/encaissements?reference=${encodeURIComponent(r)}`;
  const lienPolice = (n: string) => `/compta/production?q=${encodeURIComponent(n)}`;
  const rubrique = async <T>(code: string, libelle: string, compter: Promise<number>, lire: Promise<T[]>, versLigne: (x: T) => ChangementClotureCpt): Promise<RubriqueChangementsCpt> => {
    const [total, lues] = await Promise.all([compter, lire]);
    return { code, libelle, total, lignes: lues.map(versLigne) };
  };
  const prendre = parRubrique;

  const tardives = { dateOrigine: bornes, creeAt: apres } satisfies Prisma.CptEncaissementWhereInput;
  const decales = { dateEffetOrigine: bornes, creeAt: apres } satisfies Prisma.CptActeWhereInput;
  const dates = { date: bornes, dateEffetOrigine: null, creeAt: apres } satisfies Prisma.CptActeWhereInput;
  const contrats = { dateEffet: bornes, creeAt: apres } satisfies Prisma.CptContratWhereInput;
  const validations = { valideAt: apres, encaissement: duMois } satisfies Prisma.CptRattachementWhereInput;
  const annulations = { creeAt: apres, rattachement: { OR: [{ encaissement: duMois }, { valideAt: { gte: bornes.gte, lt: enDate(moisSuivantClotureCpt(mois)) } }] } } satisfies Prisma.CptAnnulationRattachementWhereInput;
  const virements = { creeAt: apres, OR: [{ encaissementEntrant: duMois }, { encaissementSortant: duMois }] } satisfies Prisma.CptTransfertInterneWhereInput;
  const taxes = { creeAt: apres, encaissement: duMois } satisfies Prisma.CptLigneTaxeWhereInput;
  const idsDuMois = (await db.cptAudit.findMany({ where: { entite: "CptEncaissement", action: "pas_une_prime", at: apres }, select: { entiteId: true } })).map((a) => a.entiteId);
  const pup = { id: { in: idsDuMois }, ...duMois } satisfies Prisma.CptEncaissementWhereInput;
  const acteDe = { select: { type: true, date: true, dateEffetOrigine: true, creeAt: true, contrat: { select: { numPolice: true } } } } as const;

  return Promise.all([
    rubrique("LIGNES_TARDIVES", "Lignes de relevé de ce mois arrivées après la clôture", db.cptEncaissement.count({ where: tardives }), db.cptEncaissement.findMany({ where: tardives, orderBy: { creeAt: "asc" }, take: prendre, select: { reference: true, creeAt: true, dateValeur: true, dateOrigine: true, montant: true } }), (e) => ({
      le: jour(e.creeAt),
      libelle: `${e.reference} : ${e.montant.toFixed(2)} FCFA du ${fr(e.dateOrigine!)}, enregistrée au ${fr(e.dateValeur)}`,
      href: lienEnc(e.reference),
    })),
    rubrique("ACTES_DECALES", "Retraits et annulations à effet dans ce mois, appliqués à l'ouverture", db.cptActe.count({ where: decales }), db.cptActe.findMany({ where: decales, orderBy: { creeAt: "asc" }, take: prendre, ...acteDe }), (a) => ({
      le: jour(a.creeAt),
      libelle: `Police ${a.contrat.numPolice} : ${a.type.toLowerCase()} à effet du ${fr(a.dateEffetOrigine!)}, appliqué au ${fr(a.date)}`,
      href: lienPolice(a.contrat.numPolice),
    })),
    rubrique("ACTES_ENREGISTRES", "Autres actes datés de ce mois, enregistrés après la clôture", db.cptActe.count({ where: dates }), db.cptActe.findMany({ where: dates, orderBy: { creeAt: "asc" }, take: prendre, ...acteDe }), (a) => ({
      le: jour(a.creeAt),
      libelle: `Police ${a.contrat.numPolice} : ${a.type.toLowerCase().replace(/_/g, " ")} du ${fr(a.date)}`,
      href: lienPolice(a.contrat.numPolice),
    })),
    rubrique("CONTRATS", "Contrats à effet dans ce mois, enregistrés après la clôture", db.cptContrat.count({ where: contrats }), db.cptContrat.findMany({ where: contrats, orderBy: { creeAt: "asc" }, take: prendre, select: { numPolice: true, creeAt: true, dateEffet: true } }), (c) => ({
      le: jour(c.creeAt),
      libelle: `Police ${c.numPolice}, effet du ${fr(c.dateEffet)}`,
      href: lienPolice(c.numPolice),
    })),
    rubrique("VALIDATIONS", "Rattachements validés après la clôture sur des encaissements de ce mois", db.cptRattachement.count({ where: validations }), db.cptRattachement.findMany({ where: validations, orderBy: { valideAt: "asc" }, take: prendre, select: { valideAt: true, montant: true, encaissement: { select: { reference: true } } } }), (r) => ({
      le: jour(r.valideAt!),
      libelle: `${r.encaissement.reference} : ${r.montant.toFixed(2)} FCFA validés`,
      href: lienEnc(r.encaissement.reference),
    })),
    rubrique("ANNULATIONS", "Rattachements de ce mois annulés après la clôture", db.cptAnnulationRattachement.count({ where: annulations }), db.cptAnnulationRattachement.findMany({ where: annulations, orderBy: { creeAt: "asc" }, take: prendre, select: { creeAt: true, motif: true, rattachement: { select: { montant: true, encaissement: { select: { reference: true } } } } } }), (a) => ({
      le: jour(a.creeAt),
      libelle: `${a.rattachement.encaissement.reference} : ${a.rattachement.montant.toFixed(2)} FCFA annulés (${a.motif})`,
      href: lienEnc(a.rattachement.encaissement.reference),
    })),
    rubrique("VIREMENTS", "Lignes de ce mois reconnues comme virement interne après la clôture", db.cptTransfertInterne.count({ where: virements }), db.cptTransfertInterne.findMany({ where: virements, orderBy: { creeAt: "asc" }, take: prendre, select: { creeAt: true, encaissementSortant: { select: { reference: true } }, encaissementEntrant: { select: { reference: true } } } }), (t) => ({
      le: jour(t.creeAt),
      libelle: `${t.encaissementSortant.reference} → ${t.encaissementEntrant.reference}`,
      href: lienEnc(t.encaissementEntrant.reference),
    })),
    rubrique("PAS_UNE_PRIME", "Encaissements de ce mois classés « pas une prime » après la clôture", db.cptEncaissement.count({ where: pup }), db.cptEncaissement.findMany({ where: pup, orderBy: { reference: "asc" }, take: prendre, select: { reference: true, majAt: true, montantPasUnePrime: true, motifPasUnePrime: true } }), (e) => ({
      le: jour(e.majAt),
      libelle: `${e.reference} : ${e.montantPasUnePrime.toFixed(2)} FCFA (${e.motifPasUnePrime ?? "motif non renseigné"})`,
      href: lienEnc(e.reference),
    })),
    rubrique("TAXE", "Lignes de taxe créées après la clôture pour des encaissements de ce mois", db.cptLigneTaxe.count({ where: taxes }), db.cptLigneTaxe.findMany({ where: taxes, orderBy: { creeAt: "asc" }, take: prendre, select: { creeAt: true, montant: true, moisDeclaration: true, encaissement: { select: { reference: true } } } }), (l) => ({
      le: jour(l.creeAt),
      libelle: `${l.encaissement?.reference ?? "—"} : taxe de ${l.montant.toFixed(2)} FCFA imputée au mois ${libelleMoisClotureCpt(jour(l.moisDeclaration))}`,
      href: `/compta/tca?mois=${jour(l.moisDeclaration).slice(0, 7)}`,
    })),
  ]);
}

export const PRIMES_PAR_PAGE_CPT = 50;

export interface PhotoPrimeCpt {
  total: number;
  /** Totaux en centimes. */
  acquise: bigint;
  nonAcquise: bigint;
  lignes: { numPolice: string; client: string; acquise: string; nonAcquise: string }[];
}

export async function chargerPhotoPrimeCpt(db: PrismaClient, periodeId: string, page: number): Promise<PhotoPrimeCpt> {
  const [somme, lignes] = await Promise.all([
    db.cptPrimeAcquise.aggregate({ where: { periodeId }, _count: true, _sum: { acquise: true, nonAcquise: true } }),
    db.cptPrimeAcquise.findMany({
      where: { periodeId },
      orderBy: { contrat: { numPolice: "asc" } },
      skip: (Math.max(1, page) - 1) * PRIMES_PAR_PAGE_CPT,
      take: PRIMES_PAR_PAGE_CPT,
      select: { acquise: true, nonAcquise: true, contrat: { select: { numPolice: true, client: { select: { nom: true } } } } },
    }),
  ]);
  return {
    total: somme._count,
    acquise: somme._sum.acquise ? centimesActeCpt(somme._sum.acquise) : ZERO,
    nonAcquise: somme._sum.nonAcquise ? centimesActeCpt(somme._sum.nonAcquise) : ZERO,
    lignes: lignes.map((l) => ({ numPolice: l.contrat.numPolice, client: l.contrat.client.nom, acquise: l.acquise.toFixed(2), nonAcquise: l.nonAcquise.toFixed(2) })),
  };
}
