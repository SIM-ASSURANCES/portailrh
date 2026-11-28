import type { PrismaClient } from "./generated/prisma/client";
import type { NatureRemunerationCpt } from "./cptReferentiels";
import type { ModePaiementPartenaireCpt } from "./cptReglementPartenaire";
import { construireReleveRemunerationCpt, dateDeCalculReleveCpt, type PeriodeReleveCpt, type ReleveRemunerationCpt } from "./cptReleveRemuneration";
import { chargerTropVersesCpt } from "./cptTropVerseDb";
import { centimesSignesRemunerationCpt, chargerRemunerationPartenaireCpt, type RemunerationDbCpt, type RemunerationPartenaireCpt } from "./cptRemunerationDb";

// Aucun import d'`enc*` ou de `treso*` (règle d'indépendance du module).

export type ReleveRemunerationDbCpt = RemunerationDbCpt & Pick<PrismaClient, "cptReglementPartenaire" | "cptCompensation" | "cptTropVerse" | "cptRecuperationTropVerse">;

const jour = (d: Date) => d.toISOString().slice(0, 10);
const ANNULATION = { select: { date: true, creeAt: true, motif: true, versementEffectue: true } } as const;
const versAnnulation = (a: { date: Date; creeAt: Date; motif: string; versementEffectue: boolean } | null) =>
  a ? { date: jour(a.date), creeAt: a.creeAt.toISOString(), motif: a.motif, versementEffectue: a.versementEffectue } : null;

/**
 * Relevé d'un partenaire pour une nature (écran, export, PDF) : LECTURE SEULE. `null` si le partenaire n'existe pas. Période passée :
 * calculé tel qu'il était à sa date de fin (C-43) ; le même objet pour les quatre sorties.
 */
export async function chargerReleveRemunerationCpt(
  db: ReleveRemunerationDbCpt,
  partenaireId: string,
  nature: NatureRemunerationCpt,
  aujourdhui: string,
  periode: PeriodeReleveCpt,
): Promise<{ partenaire: RemunerationPartenaireCpt["partenaire"]; releve: ReleveRemunerationCpt } | null> {
  const situationAu = dateDeCalculReleveCpt(periode, aujourdhui);
  const etat = await chargerRemunerationPartenaireCpt(db, partenaireId, situationAu ?? aujourdhui, situationAu);
  if (!etat) return null;
  const [reglements, compensations, tropVerses] = await Promise.all([
    db.cptReglementPartenaire.findMany({
      where: { partenaireId, nature },
      select: { reference: true, date: true, montant: true, montantAvance: true, mode: true, referenceReglement: true, creeAt: true, annulation: ANNULATION },
    }),
    db.cptCompensation.findMany({
      where: { partenaireId, OR: [{ natureSource: nature }, { natureCible: nature }] },
      select: { creeAt: true, natureSource: true, natureCible: true, montant: true, motif: true, annulation: ANNULATION },
    }),
    chargerTropVersesCpt(db, { partenaireId }),
  ]);
  const releve = construireReleveRemunerationCpt({
    reimputations: tropVerses.flatMap((t) =>
      t.recuperations
        .filter((x) => x.type === "REIMPUTATION" && x.nature === nature)
        .map((x) => ({ date: x.date, creeAt: x.creeAt, montant: x.montant, motif: x.motif, reglementReference: t.reglementReference })),
    ),
    creances: tropVerses
      .filter((t) => t.nature === nature)
      .map((t) => ({
        reglementReference: t.reglementReference,
        date: t.date,
        creeAt: t.creeAt,
        montant: t.montant,
        motif: t.motif,
        recuperations: t.recuperations.map((x) => ({ type: x.type, date: x.date, creeAt: x.creeAt, montant: x.montant, motif: x.motif, encaissement: x.encaissement?.reference ?? null })),
      })),
    periode,
    situationAu,
    nature,
    lignes: etat.lignes,
    clients: etat.contrats,
    reglements: reglements.map((r) => ({
      reference: r.reference,
      date: jour(r.date),
      montant: centimesSignesRemunerationCpt(r.montant),
      montantAvance: centimesSignesRemunerationCpt(r.montantAvance),
      mode: r.mode as ModePaiementPartenaireCpt,
      referenceReglement: r.referenceReglement,
      creeAt: r.creeAt.toISOString(),
      annulation: versAnnulation(r.annulation),
    })),
    compensations: compensations.map((c) => ({
      date: jour(c.creeAt),
      natureSource: c.natureSource as NatureRemunerationCpt,
      natureCible: c.natureCible as NatureRemunerationCpt,
      montant: centimesSignesRemunerationCpt(c.montant),
      motif: c.motif,
      creeAt: c.creeAt.toISOString(),
      annulation: versAnnulation(c.annulation),
    })),
  });
  return { partenaire: etat.partenaire, releve };
}
