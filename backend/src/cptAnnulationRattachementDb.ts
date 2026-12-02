import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { etatEcheanceRecalculeeCpt, lireMotifAnnulationRattachementCpt, raisonBlocageAnnulationRattachementCpt, resumeTaxeRattachementCpt } from "./cptAnnulationRattachement";
import { ecrireAudit } from "./cptAudit";
import { enCentimesEcheancier, texteDepuisCentimes } from "./cptEcheancier";
import { resteARattacherCpt } from "./cptRapprochement";
import { verrouillerRattachementsCpt, type ParametresActionCpt } from "./cptRattachement";
import { RATTACHEMENT_VALIDE_CPT } from "./cptRattachementActif";
import { moisCloturePourCpt, verrouillerRemunerationCpt } from "./cptReglementPartenaireDb";
import { listerPartenairesRemuneresCpt } from "./cptRemunerationDb";
import { verrouillerTaxeCpt } from "./cptTaxeDb";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

const ZERO = BigInt(0);
const centimes = (d: { toFixed(n: number): string } | null | undefined) => {
  if (!d) return ZERO;
  const t = d.toFixed(2);
  const c = enCentimesEcheancier(t.startsWith("-") ? t.slice(1) : t) ?? ZERO;
  return t.startsWith("-") ? -c : c;
};
const jour = (d: Date) => d.toISOString().slice(0, 10);

export type ResultatAnnulationRattachementCpt =
  | { ok: true; annulationId: string; lignesTaxe: number; taxeARegulariser: bigint; resiliee: boolean }
  | { ok: false; message: string };

/**
 * Annule un rattachement VALIDÉ, dans la transaction de l'appelant (C-83). AJOUT SEUL : une ligne `CptAnnulationRattachement` ; le
 * rattachement n'est pas touché. L'échéance et l'encaissement sont recalculés depuis les rattachements qui comptent encore. Aucune ligne
 * de taxe, de rémunération ou de mouvement n'est créée, modifiée ni supprimée : la taxe déjà calculée est signalée « à régulariser ».
 *
 * Verrous : ceux des règlements de partenaires (le payable va baisser), puis encaissement et échéance (les mêmes que la validation,
 * dans le même ordre), puis la taxe. La permission est vérifiée par l'action ; le validateur et le confirmateur sont écartés ici et
 * par la base. Datée du jour : le mois du jour doit être ouvert (RG-08).
 */
export async function annulerRattachementCpt(
  db: Prisma.TransactionClient,
  p: ParametresActionCpt & { rattachementId: string; motif: string; pieceOdoo?: string | null },
): Promise<ResultatAnnulationRattachementCpt> {
  const motif = lireMotifAnnulationRattachementCpt(p.motif);
  if (!motif.ok) return motif;
  const cible = await db.cptRattachement.findUnique({ where: { id: p.rattachementId }, select: { encaissementId: true, echeanceId: true } });
  if (!cible) return { ok: false, message: "Rattachement introuvable." };

  // Un règlement de partenaire calcule le payable depuis l'encaissé : il attend la fin de l'annulation (ordre fixe des partenaires).
  const partenaires = (await listerPartenairesRemuneresCpt(db)).map((x) => x.id).sort();
  for (const id of partenaires) await verrouillerRemunerationCpt(db, id);
  await verrouillerRattachementsCpt(db, [cible.encaissementId], [cible.echeanceId]);
  await verrouillerTaxeCpt(db);

  // Relu SOUS VERROU : de deux annulations simultanées, la seconde voit la première.
  const r = await db.cptRattachement.findUniqueOrThrow({
    where: { id: p.rattachementId },
    select: {
      statut: true,
      montant: true,
      valideParId: true,
      valideAt: true,
      confirmeParId: true,
      annulation: { select: { id: true } },
      encaissement: { select: { reference: true, montant: true, montantPasUnePrime: true, resteARattacher: true } },
      echeance: { select: { rang: true, etat: true, montantDu: true, montantRegle: true, datePrevue: true, contrat: { select: { numPolice: true, statut: true } } } },
    },
  });
  const raison = raisonBlocageAnnulationRattachementCpt({ statut: r.statut, annule: r.annulation !== null, valideParId: r.valideParId, confirmeParId: r.confirmeParId }, p.userId);
  if (raison) return { ok: false, message: raison };
  const maintenant = p.maintenant ?? new Date();
  const aujourdhui = jour(maintenant);
  if (await moisCloturePourCpt(db, aujourdhui)) return { ok: false, message: "Le mois en cours est clôturé : aucune écriture ne peut y être datée." };

  const annulation = await db.cptAnnulationRattachement.create({
    data: {
      rattachementId: p.rattachementId,
      date: new Date(`${aujourdhui}T00:00:00.000Z`),
      motif: motif.motif,
      pieceOdoo: p.pieceOdoo?.trim() || null,
      creeParId: p.userId,
      creeAt: maintenant,
    },
    select: { id: true },
  });

  // Recalcul depuis les sommes (jamais en décrémentant), comme à la validation.
  const [surEncaissement, surEcheance] = await Promise.all([
    db.cptRattachement.aggregate({ where: { ...RATTACHEMENT_VALIDE_CPT, encaissementId: cible.encaissementId }, _sum: { montant: true } }),
    db.cptRattachement.aggregate({ where: { ...RATTACHEMENT_VALIDE_CPT, echeanceId: cible.echeanceId }, _sum: { montant: true } }),
  ]);
  const { reste, statut } = resteARattacherCpt(centimes(r.encaissement.montant), centimes(surEncaissement._sum.montant), centimes(r.encaissement.montantPasUnePrime));
  await db.cptEncaissement.update({ where: { id: cible.encaissementId }, data: { resteARattacher: texteDepuisCentimes(reste), statut } });
  const regle = centimes(surEcheance._sum.montant);
  const etat = etatEcheanceRecalculeeCpt(r.echeance.etat, regle, centimes(r.echeance.montantDu));
  await db.cptEcheance.update({ where: { id: cible.echeanceId }, data: { montantRegle: texteDepuisCentimes(regle), etat } });

  const taxe = await db.cptLigneTaxe.aggregate({ where: { rattachementId: p.rattachementId }, _sum: { montant: true }, _count: true });
  // Contrat résilié : une échéance encore à venir qui redevient impayée n'est pas abandonnée d'office (aucune règle) ; on le dit.
  const resiliee = r.echeance.contrat.statut === "RESILIE" && jour(r.echeance.datePrevue) > aujourdhui;

  await ecrireAudit(db, {
    entite: "CptAnnulationRattachement",
    entiteId: annulation.id,
    action: "annulation_rattachement",
    avant: {
      rattachement: p.rattachementId,
      montant: texteDepuisCentimes(centimes(r.montant)),
      valideLe: r.valideAt ? jour(r.valideAt) : null,
      encaissement: r.encaissement.reference,
      resteARattacher: texteDepuisCentimes(centimes(r.encaissement.resteARattacher)),
      police: r.echeance.contrat.numPolice,
      echeance: r.echeance.rang,
      montantRegle: texteDepuisCentimes(centimes(r.echeance.montantRegle)),
    },
    apres: {
      date: aujourdhui,
      resteARattacher: texteDepuisCentimes(reste),
      montantRegle: texteDepuisCentimes(regle),
      lignesTaxeARegulariser: taxe._count,
      taxeARegulariser: texteDepuisCentimesSignes(centimes(taxe._sum.montant)),
      pieceOdoo: p.pieceOdoo?.trim() || null,
    },
    motif: motif.motif,
    mois: maintenant,
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true, annulationId: annulation.id, lignesTaxe: taxe._count, taxeARegulariser: centimes(taxe._sum.montant), resiliee };
}

function texteDepuisCentimesSignes(c: bigint): string {
  return c < ZERO ? `-${texteDepuisCentimes(-c)}` : texteDepuisCentimes(c);
}

export interface RattachementValideCpt {
  id: string;
  encaissement: string;
  dateValeur: string;
  payeur: string | null;
  police: string;
  client: string;
  rang: number;
  montant: bigint;
  valideLe: string;
  valideParId: string | null;
  validePar: string | null;
  confirmeParId: string | null;
  confirmePar: string | null;
  /** Le chèque de l'encaissement, le cas échéant (corr-f). */
  cheque: string | null;
  annulation: { date: string; motif: string; auteur: string } | null;
  /** Somme signée des lignes de taxe du rattachement et leur nombre : « à régulariser » une fois annulé. */
  taxe: { montant: bigint; lignes: number; declarees: number };
}

export const RATTACHEMENTS_VALIDES_AFFICHES_CPT = 50;

type LectureDb = Pick<PrismaClient, "cptRattachement">;

/**
 * Rattachements validés (les plus récents d'abord) ou annulés, avec ce qu'il faut pour décider d'une annulation. `q` : référence de
 * l'encaissement ou numéro de police.
 */
export async function listerRattachementsValidesCpt(db: LectureDb, p: { annules: boolean; q?: string }): Promise<{ total: number; lignes: RattachementValideCpt[] }> {
  const q = (p.q ?? "").trim();
  const where: Prisma.CptRattachementWhereInput = {
    statut: "VALIDE",
    annulation: p.annules ? { isNot: null } : { is: null },
    ...(q ? { OR: [{ encaissement: { reference: { contains: q, mode: "insensitive" } } }, { echeance: { contrat: { numPolice: { contains: q, mode: "insensitive" } } } }] } : {}),
  };
  const [total, lus] = await Promise.all([
    db.cptRattachement.count({ where }),
    db.cptRattachement.findMany({
      where,
      orderBy: p.annules ? [{ annulation: { creeAt: "desc" } }, { id: "asc" }] : [{ valideAt: "desc" }, { id: "asc" }],
      take: RATTACHEMENTS_VALIDES_AFFICHES_CPT,
      select: {
        id: true,
        montant: true,
        valideAt: true,
        valideParId: true,
        confirmeParId: true,
        validePar: { select: { fullName: true } },
        confirmePar: { select: { fullName: true } },
        encaissement: { select: { reference: true, dateValeur: true, payeur: true, cheque: { select: { numero: true } } } },
        echeance: { select: { rang: true, contrat: { select: { numPolice: true, client: { select: { nom: true } } } } } },
        annulation: { select: { date: true, motif: true, creePar: { select: { fullName: true } } } },
        lignesTaxe: { select: { montant: true, declarationId: true } },
      },
    }),
  ]);
  return {
    total,
    lignes: lus.map((r) => ({
      id: r.id,
      encaissement: r.encaissement.reference,
      dateValeur: jour(r.encaissement.dateValeur),
      payeur: r.encaissement.payeur,
      police: r.echeance.contrat.numPolice,
      client: r.echeance.contrat.client.nom,
      rang: r.echeance.rang,
      montant: centimes(r.montant),
      valideLe: r.valideAt ? jour(r.valideAt) : "",
      valideParId: r.valideParId,
      validePar: r.validePar?.fullName ?? null,
      confirmeParId: r.confirmeParId,
      confirmePar: r.confirmePar?.fullName ?? null,
      cheque: r.encaissement.cheque?.numero ?? null,
      annulation: r.annulation ? { date: jour(r.annulation.date), motif: r.annulation.motif, auteur: r.annulation.creePar.fullName } : null,
      taxe: resumeTaxeRattachementCpt(r.lignesTaxe.map((l) => ({ montant: centimes(l.montant), declarationId: l.declarationId }))),
    })),
  };
}

export interface LigneTaxeARegulariserCpt {
  id: string;
  origine: "AVANCE" | "RATTACHEMENT" | "IMPUTATION";
  mois: string;
  montant: bigint;
  declaration: string | null;
  police: string;
  encaissement: string;
  annuleLe: string;
  motif: string;
  rattachementId: string;
  compteId: string;
  partenaireId: string | null;
}

/** « Taxe à régulariser » (C-83) : lignes de taxe nées d'un rattachement annulé depuis. Elles restent comptées telles quelles. */
export async function listerTaxeARegulariserCpt(db: Pick<PrismaClient, "cptLigneTaxe">): Promise<LigneTaxeARegulariserCpt[]> {
  const lignes = await db.cptLigneTaxe.findMany({
    where: { rattachement: { annulation: { isNot: null } } },
    orderBy: [{ moisDeclaration: "asc" }, { creeAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      origine: true,
      moisDeclaration: true,
      montant: true,
      declaration: { select: { reference: true } },
      rattachement: {
        select: {
          id: true,
          encaissement: { select: { reference: true, compteId: true } },
          echeance: { select: { contrat: { select: { numPolice: true, partenaireApporteurId: true } } } },
          annulation: { select: { date: true, motif: true } },
        },
      },
    },
  });
  return lignes.map((l) => ({
    rattachementId: l.rattachement!.id,
    compteId: l.rattachement!.encaissement.compteId,
    partenaireId: l.rattachement!.echeance.contrat.partenaireApporteurId,
    id: l.id,
    origine: l.origine,
    mois: jour(l.moisDeclaration),
    montant: centimes(l.montant),
    declaration: l.declaration?.reference ?? null,
    police: l.rattachement!.echeance.contrat.numPolice,
    encaissement: l.rattachement!.encaissement.reference,
    annuleLe: jour(l.rattachement!.annulation!.date),
    motif: l.rattachement!.annulation!.motif,
  }));
}
