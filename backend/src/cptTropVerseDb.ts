import type { PrismaClient } from "./generated/prisma/client";
import { ecrireAudit } from "./cptAudit";
import { texteDepuisCentimes } from "./cptEcheancier";
import { NATURES_REMUNERATION_CPT, type NatureRemunerationCpt } from "./cptReferentiels";
import { classerPasUnePrimeCpt, type ParametresActionCpt } from "./cptRattachement";
import {
  enregistrerLignesRemunerationCpt,
  moisCloturePourCpt,
  verrouillerRemunerationCpt,
  type ParametresRemunerationCpt,
  type RemunerationEcritureDbCpt,
} from "./cptReglementPartenaireDb";
import { lireMontantRemunerationCpt, lireMotifRemunerationCpt } from "./cptReglementPartenaire";
import { centimesSignesRemunerationCpt, chargerRemunerationPartenaireCpt } from "./cptRemunerationDb";
import { planifierReimputationCpt, refusRemboursementCpt, resteARecupererCpt, type TypeRecuperationCpt } from "./cptTropVerse";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

/** Lecture et récupérations des créances « trop-versé » (C-42). Les écritures sont toutes sous le verrou du partenaire. */
export type TropVerseDbCpt = Pick<PrismaClient, "cptTropVerse" | "cptRecuperationTropVerse">;

const jour = (d: Date) => d.toISOString().slice(0, 10);
const montant = centimesSignesRemunerationCpt;

export interface RecuperationTropVerseCpt {
  id: string;
  type: TypeRecuperationCpt;
  montant: bigint;
  date: string;
  creeAt: string;
  motif: string;
  /** Nature réimputée ; nul pour un remboursement. */
  nature: NatureRemunerationCpt | null;
  /** Référence et date de valeur de l'encaissement d'un remboursement. */
  encaissement: { reference: string; dateValeur: string } | null;
  auteur: string;
}

export interface TropVerseCpt {
  id: string;
  partenaireId: string;
  partenaireNom: string;
  montant: bigint;
  date: string;
  creeAt: string;
  /** Motif de l'annulation d'origine. */
  motif: string;
  reglementReference: string;
  /** Nature du règlement annulé : la créance figure sur le relevé de cette nature. */
  nature: NatureRemunerationCpt;
  /** Auteur du règlement d'origine : il ne réimpute jamais cette créance. */
  auteurReglementId: string;
  recuperations: RecuperationTropVerseCpt[];
  reste: bigint;
}

/** Créances d'un partenaire (ou de tous), les plus anciennes d'abord. `seulementOuvertes` : celles qui restent à récupérer. */
export async function chargerTropVersesCpt(db: TropVerseDbCpt, options: { partenaireId?: string; seulementOuvertes?: boolean } = {}): Promise<TropVerseCpt[]> {
  const lus = await db.cptTropVerse.findMany({
    where: options.partenaireId ? { partenaireId: options.partenaireId } : {},
    orderBy: [{ date: "asc" }, { creeAt: "asc" }],
    include: {
      partenaire: { select: { nom: true } },
      annulation: { select: { motif: true, reglement: { select: { reference: true, nature: true, creeParId: true } } } },
      recuperations: {
        orderBy: [{ date: "asc" }, { creeAt: "asc" }],
        include: { encaissement: { select: { reference: true, dateValeur: true } }, creePar: { select: { fullName: true } } },
      },
    },
  });
  const tous = lus.map((t) => {
    const recuperations: RecuperationTropVerseCpt[] = t.recuperations.map((r) => ({
      id: r.id,
      type: r.type,
      montant: montant(r.montant),
      date: jour(r.date),
      creeAt: r.creeAt.toISOString(),
      motif: r.motif,
      nature: r.nature as NatureRemunerationCpt | null,
      encaissement: r.encaissement ? { reference: r.encaissement.reference, dateValeur: jour(r.encaissement.dateValeur) } : null,
      auteur: r.creePar.fullName,
    }));
    const reglement = t.annulation.reglement!;
    return {
      id: t.id,
      partenaireId: t.partenaireId,
      partenaireNom: t.partenaire.nom,
      montant: montant(t.montant),
      date: jour(t.date),
      creeAt: t.creeAt.toISOString(),
      motif: t.annulation.motif,
      reglementReference: reglement.reference,
      nature: reglement.nature as NatureRemunerationCpt,
      auteurReglementId: reglement.creeParId,
      recuperations,
      reste: resteARecupererCpt(montant(t.montant), recuperations),
    };
  });
  return options.seulementOuvertes ? tous.filter((t) => t.reste > BigInt(0)) : tous;
}

/** Total encore à récupérer, tous partenaires (carte du contrôle hebdomadaire). Les créances sont rares : lecture directe. */
export async function totalTropVerseARecupererCpt(db: TropVerseDbCpt): Promise<{ reste: bigint; creances: number }> {
  const ouvertes = await chargerTropVersesCpt(db, { seulementOuvertes: true });
  return { reste: ouvertes.reduce((s, t) => s + t.reste, BigInt(0)), creances: ouvertes.length };
}

export type ResultatRecuperationCpt = { ok: true } | { ok: false; message: string; erreurs?: Record<string, string> };

async function lireCreance(db: RemunerationEcritureDbCpt, tropVerseId: string): Promise<TropVerseCpt | null> {
  const cible = await db.cptTropVerse.findUnique({ where: { id: tropVerseId }, select: { partenaireId: true } });
  if (!cible) return null;
  // Verrou du partenaire (le même que règlements, compensations et annulations), puis relecture : le reste est calculé SOUS le verrou.
  await verrouillerRemunerationCpt(db, cible.partenaireId);
  return (await chargerTropVersesCpt(db, { partenaireId: cible.partenaireId })).find((t) => t.id === tropVerseId)!;
}

/**
 * Réimpute une créance sur le net payable du moment du même partenaire, comme un règlement sans argent qui circule. `cpt.regler_partenaire`
 * (vérifiée par l'action) ; jamais l'auteur du règlement d'origine. Datée du jour (mois ouvert, RG-08).
 */
export async function enregistrerReimputationTropVerseCpt(
  db: RemunerationEcritureDbCpt,
  saisie: Record<string, unknown>,
  p: ParametresRemunerationCpt,
): Promise<ResultatRecuperationCpt> {
  const nature = NATURES_REMUNERATION_CPT.find((n) => n === saisie.nature);
  const somme = lireMontantRemunerationCpt(saisie.montant);
  const motif = lireMotifRemunerationCpt(saisie.motif);
  const erreurs: Record<string, string> = {};
  if (!nature) erreurs.nature = "La nature est obligatoire.";
  if (!somme.ok) erreurs.montant = somme.message;
  if (!motif.ok) erreurs.motif = motif.message;
  if (!nature || !somme.ok || !motif.ok) return { ok: false, message: Object.values(erreurs)[0], erreurs };

  const creance = await lireCreance(db, String(saisie.tropVerseId ?? ""));
  if (!creance) return { ok: false, message: "Créance introuvable." };
  if (creance.auteurReglementId === p.userId) return { ok: false, message: "Vous avez saisi le règlement d'origine : une autre personne doit réimputer cette créance." };
  const maintenant = p.maintenant ?? new Date();
  const aujourdhui = jour(maintenant);
  if (await moisCloturePourCpt(db, aujourdhui)) return { ok: false, message: "Le mois en cours est clôturé : aucune écriture ne peut y être datée." };
  const etat = await chargerRemunerationPartenaireCpt(db, creance.partenaireId, aujourdhui);
  if (!etat) return { ok: false, message: "Partenaire introuvable." };
  const lignes = etat.lignes.filter((l) => l.nature === nature);
  const plan = planifierReimputationCpt(lignes, somme.centimes, creance.reste);
  if (!plan.ok) return { ok: false, message: plan.message, erreurs: { montant: plan.message } };

  const ids = await enregistrerLignesRemunerationCpt(db, lignes, new Set(plan.parts.map((x) => x.cle)), p);
  const recuperation = await db.cptRecuperationTropVerse.create({
    data: {
      tropVerseId: creance.id,
      type: "REIMPUTATION",
      montant: texteDepuisCentimes(somme.centimes),
      date: new Date(`${aujourdhui}T00:00:00.000Z`),
      motif: motif.motif,
      nature,
      creeParId: p.userId,
      creeAt: maintenant,
    },
    select: { id: true },
  });
  await db.cptAffectationReimputation.createMany({
    data: plan.parts.map((x) => ({ recuperationId: recuperation.id, ligneRemunerationId: ids.get(x.cle)!, montant: texteDepuisCentimes(x.montant) })),
  });
  await ecrireAudit(db, {
    entite: "CptRecuperationTropVerse",
    entiteId: recuperation.id,
    action: "reimputation_trop_verse",
    avant: { resteARecuperer: texteDepuisCentimes(creance.reste) },
    apres: {
      partenaire: creance.partenaireNom,
      reglementOrigine: creance.reglementReference,
      nature,
      montant: texteDepuisCentimes(somme.centimes),
      resteARecuperer: texteDepuisCentimes(creance.reste - somme.centimes),
      affectations: plan.parts.map((x) => ({ police: x.numPolice, echeance: x.rang, montant: texteDepuisCentimes(x.montant) })),
    },
    motif: motif.motif,
    mois: maintenant,
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true };
}

/**
 * Classe tout ou partie d'un encaissement « pas une prime » (mécanisme existant, RG-03) EN LE LIANT à une créance trop-versé : le
 * montant classé est le montant remboursé. Tous les contrôles passent AVANT la première écriture (un refus n'écrit rien).
 * `cpt.classer_pas_une_prime` et la lecture de la rémunération sont vérifiées par l'action.
 */
export async function classerRemboursementTropVerseCpt(
  db: RemunerationEcritureDbCpt,
  p: ParametresActionCpt & { tropVerseId: string; encaissementId: string; montant: bigint; motif: string },
): Promise<ResultatRecuperationCpt> {
  const motif = lireMotifRemunerationCpt(p.motif);
  if (!motif.ok) return { ok: false, message: motif.message };
  const creance = await lireCreance(db, p.tropVerseId);
  if (!creance) return { ok: false, message: "Créance introuvable." };
  // La part « pas une prime » liée est exactement celle que cette opération classe (le classement refuse au-delà du reste à rattacher).
  const refus = refusRemboursementCpt({ montant: p.montant, reste: creance.reste, partDisponible: p.montant });
  if (refus) return { ok: false, message: refus };
  const maintenant = p.maintenant ?? new Date();
  const aujourdhui = jour(maintenant);
  if (await moisCloturePourCpt(db, aujourdhui)) return { ok: false, message: "Le mois en cours est clôturé : aucune écriture ne peut y être datée." };
  const classement = await classerPasUnePrimeCpt(db, p);
  if (!classement.ok) return classement;
  const recuperation = await db.cptRecuperationTropVerse.create({
    data: {
      tropVerseId: creance.id,
      type: "REMBOURSEMENT",
      montant: texteDepuisCentimes(p.montant),
      date: new Date(`${aujourdhui}T00:00:00.000Z`),
      motif: motif.motif,
      encaissementId: p.encaissementId,
      creeParId: p.userId,
      creeAt: maintenant,
    },
    select: { id: true },
  });
  await ecrireAudit(db, {
    entite: "CptRecuperationTropVerse",
    entiteId: recuperation.id,
    action: "remboursement_trop_verse",
    avant: { resteARecuperer: texteDepuisCentimes(creance.reste) },
    apres: {
      partenaire: creance.partenaireNom,
      reglementOrigine: creance.reglementReference,
      encaissement: p.encaissementId,
      montant: texteDepuisCentimes(p.montant),
      resteARecuperer: texteDepuisCentimes(creance.reste - p.montant),
    },
    motif: motif.motif,
    mois: maintenant,
    userId: p.userId,
    ip: p.ip,
  });
  return { ok: true };
}
