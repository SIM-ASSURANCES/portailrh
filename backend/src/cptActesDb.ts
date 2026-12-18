// Gestion Compta, lot GC-3d : écriture en base d'un acte sur un contrat existant. Toujours dans la transaction de l'import (qui tient
// le verrou de la police et celui des échéances ouvertes du contrat). Les décisions viennent du moteur pur cptActes.ts.
// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

import { dateHorsPeriodeCloseCpt } from "./cptCloture";
import type { Prisma } from "./generated/prisma/client";
import { preparerAudit, type CptAuditEntree } from "./cptAudit";
import { planifierActeCpt, planifierActeEnPeriodeOuverteCpt, type ContratActesCpt, type SaisieActeCpt, type SignalementActeCpt } from "./cptActes";
import { enCentimesEcheancier, texteDepuisCentimes, type FractionnementCpt } from "./cptEcheancier";

const ZERO = BigInt(0);
const jour = (d: Date) => d.toISOString().slice(0, 10);
const date = (t: string) => new Date(`${t}T00:00:00.000Z`);

/** Decimal SIGNÉ → centimes (les montants d'un retrait sont négatifs). */
export function centimesActeCpt(d: { toFixed(n: number): string }): bigint {
  const t = d.toFixed(2);
  const negatif = t.startsWith("-");
  const c = enCentimesEcheancier(negatif ? t.slice(1) : t);
  if (c === null) throw new Error(`Montant illisible en base : ${t}.`);
  return negatif ? -c : c;
}

async function chargerContratActes(tx: Prisma.TransactionClient, contratId: string): Promise<ContratActesCpt> {
  const c = await tx.cptContrat.findUniqueOrThrow({
    where: { id: contratId },
    select: {
      statut: true,
      fractionnement: true,
      dateEffet: true,
      dateEcheance: true,
      actes: { select: { id: true, type: true, date: true, periodeFin: true, primeTtc: true }, orderBy: [{ date: "asc" }, { creeAt: "asc" }] },
      echeances: {
        orderBy: { rang: "asc" },
        include: {
          rattachements: { where: { statut: { in: ["PROPOSE", "CONFIRME"] } }, select: { encaissement: { select: { cheque: { select: { numero: true } } } } } },
        },
      },
    },
  });
  return {
    statut: c.statut,
    fractionnement: c.fractionnement as FractionnementCpt,
    dateEffet: jour(c.dateEffet),
    dateEcheance: jour(c.dateEcheance),
    actes: c.actes.map((a) => ({ id: a.id, type: a.type, date: jour(a.date), dateFin: a.periodeFin ? jour(a.periodeFin) : null, primeTtc: centimesActeCpt(a.primeTtc) })),
    echeances: c.echeances.map((e) => ({
      id: e.id,
      rang: e.rang,
      periodeEffet: e.periodeEffet ? jour(e.periodeEffet) : null,
      periodeDebut: jour(e.periodeDebut),
      periodeFin: jour(e.periodeFin),
      datePrevue: jour(e.datePrevue),
      etat: e.etat,
      primeTtc: centimesActeCpt(e.primeTtc),
      primeHt: centimesActeCpt(e.primeHt),
      accessoires: centimesActeCpt(e.accessoires),
      taxe: centimesActeCpt(e.taxe),
      montantRegle: centimesActeCpt(e.montantRegle),
      enAttente: e.rattachements.length > 0,
      cheques: e.rattachements.flatMap((r) => (r.encaissement.cheque ? [r.encaissement.cheque.numero] : [])),
    })),
  };
}

export interface ParametresActeCpt {
  contratId: string;
  numPolice: string;
  saisie: SaisieActeCpt;
  /** La ligne du bordereau déclarait un paiement. */
  declarePaye?: boolean;
  /** Référence et date de paiement déclarées sur la ligne (C-82), gardées en ajout seul avec l'acte. */
  referencePaiement?: string | null;
  datePaiement?: string | null;
  importId: string;
  userId: string;
  ip?: string | null;
}

export type ResultatActeCpt =
  | { ok: true; acteId: string; echeancesCreees: number; echeancesAbandonnees: number; signalements: SignalementActeCpt[]; audits: CptAuditEntree[] }
  | { ok: false; message: string };

/**
 * Applique un acte : l'acte (ajout seul), les abandons datés par la DATE DE L'ACTE, les échéances ajoutées, le statut du contrat.
 * Rien n'est écrit quand le moteur juge l'acte incohérent. Aucune ligne de taxe, de rattachement ou de rémunération n'est touchée.
 */
export async function appliquerActeCpt(tx: Prisma.TransactionClient, p: ParametresActeCpt): Promise<ResultatActeCpt> {
  // GC-10 10b : une clôture attend la fin de cette écriture, ou l'acte voit le mois clôturé.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('cpt:cloture'))`;
  const contrat = await chargerContratActes(tx, p.contratId);
  const dernierClos = await tx.cptPeriode.findFirst({ where: { statut: "CLOTUREE" }, orderBy: { mois: "desc" }, select: { mois: true } });
  const ouverture = dateHorsPeriodeCloseCpt(p.saisie.date, dernierClos ? jour(dernierClos.mois) : null);
  const resultat = planifierActeEnPeriodeOuverteCpt(contrat, p.saisie, ouverture);
  if (!resultat.ok) return { ok: false, message: resultat.message };
  const { plan, saisie: s } = resultat;
  const dateOrigine = s.date === p.saisie.date ? null : p.saisie.date;

  const acte = await tx.cptActe.create({
    data: {
      contratId: p.contratId,
      type: s.type,
      date: date(s.date),
      dateEffetOrigine: dateOrigine ? date(dateOrigine) : null,
      periodeFin: date(s.dateFin),
      primeNetteHt: texteDepuisCentimes(plan.acte.primeHt),
      accessoiresHt: texteDepuisCentimes(plan.acte.accessoires),
      taxe: texteDepuisCentimes(plan.acte.taxe),
      primeTtc: texteDepuisCentimes(plan.acte.primeTtc),
      acteOrigineId: plan.acte.acteOrigineId,
      declarePaye: p.declarePaye ?? false,
      referencePaiementDeclaree: p.referencePaiement ?? null,
      datePaiementDeclaree: p.datePaiement ? date(p.datePaiement) : null,
      importId: p.importId,
      creeParId: p.userId,
    },
    select: { id: true },
  });

  if (plan.abandons.length > 0) {
    const maj = await tx.cptEcheance.updateMany({
      where: { id: { in: plan.abandons }, etat: "OUVERTE", montantRegle: 0 },
      data: { etat: "ANNULEE", abandonActeId: acte.id, abandonneeLe: date(s.date) },
    });
    // Les échéances sont verrouillées par l'import : un écart signale une écriture concurrente, l'import entier est annulé.
    if (maj.count !== plan.abandons.length) throw new Error(`Police ${p.numPolice} : l'échéancier a changé pendant l'import, recommencez.`);
  }
  if (plan.creations.length > 0) {
    await tx.cptEcheance.createMany({
      data: plan.creations.map((e) => ({
        contratId: p.contratId,
        rang: e.rang,
        periodeDebut: date(e.periodeDebut),
        periodeFin: date(e.periodeFin),
        datePrevue: date(e.datePrevue),
        primeTtc: e.primeTtc,
        primeHt: e.primeHt,
        accessoires: e.accessoires,
        taxe: e.taxe,
        montantDu: e.montantDu,
        periodeEffet: e.periodeEffet ? date(e.periodeEffet) : null,
        acteId: acte.id,
        remplaceEcheanceId: e.remplaceEcheanceId,
      })),
    });
  }
  if (plan.statutContrat) {
    await tx.cptContrat.update({
      where: { id: p.contratId },
      data: { statut: plan.statutContrat, ...(plan.statutContrat === "RESILIE" ? { abandonneLe: date(s.date) } : {}) },
    });
  }

  const audits: CptAuditEntree[] = [
    {
      entite: "CptActe",
      entiteId: acte.id,
      action: "creation",
      apres: {
        contratId: p.contratId,
        numPolice: p.numPolice,
        type: s.type,
        date: s.date,
        ...(dateOrigine ? { dateEffetOrigine: dateOrigine } : {}),
        primeTtc: texteDepuisCentimes(plan.acte.primeTtc),
        echeancesAbandonnees: plan.abandons,
        echeancesAjoutees: plan.creations.map((e) => ({ rang: e.rang, datePrevue: e.datePrevue, montantDu: e.montantDu, remplace: e.remplaceEcheanceId })),
        statutContrat: plan.statutContrat,
        importId: p.importId,
      },
      mois: date(s.date),
      userId: p.userId,
      ip: p.ip,
    },
  ];

  // Ristourne sur un contrat dont de la taxe est déjà déclarée : rien n'est réécrit et aucun crédit n'est créé (règle à décider).
  const signalements = [...plan.signalements];
  // Un paiement déclaré sur une prime ajoutée n'est jamais une preuve : on le dit (créances et contrôle hebdomadaire le comptent).
  if (p.declarePaye && plan.creations.length > 0 && s.type !== "RETRAIT") {
    signalements.push({ type: "PAIEMENT_DECLARE_SUR_ACTE", message: "La ligne de l'acte déclare un paiement : il n'est prouvé qu'une fois un encaissement rattaché et validé." });
  }
  if (s.type === "RISTOURNE") {
    const declaree = await tx.cptLigneTaxe.aggregate({ where: { contratId: p.contratId, declarationId: { not: null } }, _sum: { montant: true } });
    const total = declaree._sum.montant ? centimesActeCpt(declaree._sum.montant) : ZERO;
    const i = signalements.findIndex((x) => x.type === "RISTOURNE_A_RENDRE");
    if (total !== ZERO && i >= 0) {
      signalements[i] = {
        type: "RISTOURNE_A_RENDRE",
        message: `${signalements[i].message} Taxe déjà déclarée sur ce contrat : ${texteDepuisCentimes(total)} FCFA (taxe portée par la ristourne : ${texteDepuisCentimes(plan.acte.taxe)}). Les lignes déclarées ne changent pas et aucun crédit de taxe n'est créé automatiquement.`,
      };
    }
  }

  return { ok: true, acteId: acte.id, echeancesCreees: plan.creations.length, echeancesAbandonnees: plan.abandons.length, signalements, audits };
}

// ---------------------------------------------------------------------------------------------------------------------
// Actes à effet futur (C-58)
// ---------------------------------------------------------------------------------------------------------------------

/** La saisie telle qu'elle est gardée en attente (les centimes en texte). */
function versJson(s: SaisieActeCpt): Prisma.InputJsonObject {
  const t = (m: bigint | null) => (m === null ? null : m.toString());
  return { type: s.type, date: s.date, dateFin: s.dateFin, primeTtc: s.primeTtc.toString(), primeHt: t(s.primeHt), accessoires: t(s.accessoires), taxe: t(s.taxe), fractionnement: s.fractionnement };
}

export function saisieDepuisAttenteCpt(json: unknown): SaisieActeCpt {
  const j = json as Record<string, string | null>;
  const n = (m: string | null) => (m === null ? null : BigInt(m));
  return {
    type: j.type as SaisieActeCpt["type"],
    date: j.date as string,
    dateFin: j.dateFin as string,
    primeTtc: BigInt(j.primeTtc as string),
    primeHt: n(j.primeHt),
    accessoires: n(j.accessoires),
    taxe: n(j.taxe),
    fractionnement: j.fractionnement as FractionnementCpt | null,
  };
}

/** Garde l'acte en attente de sa date d'effet : RIEN n'est modifié. Un acte déjà incohérent aujourd'hui est refusé tout de suite. */
export async function mettreActeEnAttenteCpt(tx: Prisma.TransactionClient, p: ParametresActeCpt): Promise<{ ok: true; audit: CptAuditEntree } | { ok: false; message: string }> {
  const essai = planifierActeCpt(await chargerContratActes(tx, p.contratId), p.saisie);
  if (!essai.ok) return essai;
  const attente = await tx.cptActeAttente.create({
    data: {
      contratId: p.contratId,
      type: p.saisie.type,
      dateEffet: date(p.saisie.date),
      saisie: versJson(p.saisie),
      referencePaiementDeclaree: p.referencePaiement ?? null,
      datePaiementDeclaree: p.datePaiement ? date(p.datePaiement) : null,
      importId: p.importId,
      creeParId: p.userId,
    },
    select: { id: true },
  });
  return {
    ok: true,
    audit: {
      entite: "CptActeAttente",
      entiteId: attente.id,
      action: "creation",
      apres: { contratId: p.contratId, numPolice: p.numPolice, type: p.saisie.type, dateEffet: p.saisie.date, importId: p.importId },
      mois: date(p.saisie.date),
      userId: p.userId,
      ip: p.ip,
    },
  };
}

export interface BilanActesEchusCpt {
  appliques: number;
  /** Devenus inapplicables entre-temps : anomalie, rien d'écrit sur le contrat. */
  nonAppliques: number;
}

/**
 * Applique les actes en attente dont la date d'effet est atteinte (date d'effet <= jour), dans l'ordre des dates : le calcul se
 * fait à ce moment-là, avec la DATE D'EFFET pour référence. Chaque acte est d'abord réservé (deux passages simultanés : un seul).
 * Appelée au début de chaque import de production et par la tâche des relances ; dans la transaction de l'appelant.
 */
export async function appliquerActesEchusCpt(tx: Prisma.TransactionClient, p: { maintenant?: Date; ip?: string | null } = {}): Promise<BilanActesEchusCpt> {
  const maintenant = p.maintenant ?? new Date();
  const bilan: BilanActesEchusCpt = { appliques: 0, nonAppliques: 0 };
  const echus = await tx.cptActeAttente.findMany({
    where: { traiteAt: null, dateEffet: { lte: date(jour(maintenant)) } },
    orderBy: [{ dateEffet: "asc" }, { creeAt: "asc" }, { id: "asc" }],
    include: { contrat: { select: { numPolice: true } } },
  });
  for (const a of echus) {
    const numPolice = a.contrat.numPolice;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cpt:police:${numPolice}`}))`;
    const reserve = await tx.cptActeAttente.updateMany({ where: { id: a.id, traiteAt: null }, data: { traiteAt: maintenant } });
    if (reserve.count !== 1) continue;
    await tx.$queryRaw`SELECT "id" FROM "CptEcheance" WHERE "contratId" = ${a.contratId} AND "etat" = 'OUVERTE' ORDER BY "id" FOR UPDATE`;
    const saisie = saisieDepuisAttenteCpt(a.saisie);
    // `declarePaye` n'est pas gardé en attente : un retrait ou une annulation n'ajoute aucune prime à déclarer payée.
    const r = await appliquerActeCpt(tx, {
      contratId: a.contratId,
      numPolice,
      saisie,
      referencePaiement: a.referencePaiementDeclaree,
      datePaiement: a.datePaiementDeclaree ? jour(a.datePaiementDeclaree) : null,
      importId: a.importId,
      userId: a.creeParId,
      ip: p.ip,
    });
    const detail = { numPolice, typeActe: saisie.type, dateEffet: saisie.date };
    const anomalie = (type: string, message: string, acteId?: string) =>
      tx.cptAnomalie.create({ data: { type, objetEntite: "CONTRAT", objetId: a.contratId, importId: a.importId, detail: { ...detail, ...(acteId ? { acteId } : {}), message } } });
    if (!r.ok) {
      bilan.nonAppliques += 1;
      await anomalie("ACTE_INCOHERENT", `Acte en attente non appliqué à sa date d'effet : ${r.message}`);
      continue;
    }
    bilan.appliques += 1;
    await tx.cptActeAttente.update({ where: { id: a.id }, data: { acteId: r.acteId } });
    for (const s of r.signalements) await anomalie(s.type, s.message, r.acteId);
    await tx.cptAudit.createMany({ data: r.audits.map((x) => preparerAudit(x)) });
  }
  return bilan;
}
