// Pointage (Congés compris) — ABSENCE AUTORISÉE : la source unique (fusion, lot 2.3). Logique PURE : aucun accès base.
//
// Une plage d'absence autorisée (congé ou ancienne permission) couvre un jour : il n'est jamais une absence. Tout ce qui s'y rapporte vit ici,
// pour la tâche des absences, « Présence du jour », « Mon équipe », le reporting et l'écran de pointage :
//   - `journeeCouverteParAbsence` / `utilisateursCouvertsParAbsence` : la journée de travail est-elle couverte ?
//   - `etatCongePlage` / `etatCongeDuJour` / `libelleAbsenceAutorisee` : COMMENT le jour s'affiche (en congé, en attente, protégé) ;
//   - `syntheseCongesPeriode` : combien de jours de congé compte une période ;
//   - `dateDebutAbsences` : à partir de quelle date la tâche peut créer des absences.
// L'état d'une plage passe toujours par `etatPlageConge` (pointageConge.ts), jamais par le seul champ `provisoire`. Aucun calcul de retard ici.
// Auparavant : `congesPointage.ts`, `absencesDebut.ts` et deux fonctions de `pointage-utils.ts`.

import { fusionnerPlages, parseTimeStringToMinutes, type PlageHoraire } from "./pointage-utils";
import { etatPlageConge, LIBELLE_ETAT_PLAGE_CONGE, type EtatPlageConge, type StatutCircuitConge } from "./pointageConge";
import { estJourOuvre, formatJourCivil, type JourCivil } from "./pointageCongeCalcul";

/** Plage telle que lue en base (champs utiles seulement). */
export interface PlageAbsenceLue {
  date: Date;
  source: "CONGE" | "PERMISSION";
  heureDebut: string;
  heureFin: string;
  provisoire: boolean;
  demandeConge: { statut: StatutCircuitConge; reference: string } | null;
}

/**
 * État d'une plage de congé ; `null` pour une plage qui n'est pas un congé (ancienne permission de quelques heures). Une plage de
 * congé sans demande liée (antérieure au module) est un congé validé si elle est définitive, en attente sinon.
 */
export function etatCongePlage(p: Pick<PlageAbsenceLue, "source" | "provisoire" | "demandeConge">): EtatPlageConge | null {
  if (p.source !== "CONGE") return null;
  if (!p.demandeConge) return p.provisoire ? "EN_ATTENTE" : "EN_CONGE";
  return etatPlageConge({ provisoire: p.provisoire, statutDemande: p.demandeConge.statut });
}

const PRIORITE_ETAT: Record<EtatPlageConge, number> = { EN_CONGE: 3, EN_ATTENTE: 2, PROTEGE: 1 };

/** État de congé d'une journée (plusieurs plages possibles) : le plus fort l'emporte (en congé > en attente > protégé). */
export function etatCongeDuJour(plages: readonly Pick<PlageAbsenceLue, "source" | "provisoire" | "demandeConge">[]): EtatPlageConge | null {
  let meilleur: EtatPlageConge | null = null;
  for (const p of plages) {
    const e = etatCongePlage(p);
    if (e && (!meilleur || PRIORITE_ETAT[e] > PRIORITE_ETAT[meilleur])) meilleur = e;
  }
  return meilleur;
}

/**
 * Libellé de l'onglet « Absence autorisée » de « Présence du jour » : « En congé (CNG-…) », « Congé en attente de validation
 * (CNG-…) », « Non compté absent (…) (CNG-…) » ; une ancienne permission garde « Permission HH:MM–HH:MM ».
 */
export function libelleAbsenceAutorisee(plages: readonly PlageAbsenceLue[]): string {
  const morceaux = plages.map((p) => {
    const etat = etatCongePlage(p);
    if (!etat) return `Permission ${p.heureDebut}–${p.heureFin}`;
    return p.demandeConge ? `${LIBELLE_ETAT_PLAGE_CONGE[etat]} (${p.demandeConge.reference})` : LIBELLE_ETAT_PLAGE_CONGE[etat];
  });
  return [...new Set(morceaux)].join(", ");
}

export interface SyntheseCongesPeriode {
  /** Jours OUVRÉS couverts par un congé validé (« en congé »), sans doublon. */
  joursConge: number;
  /** Jours ouvrés « en congé » où une arrivée a pourtant été pointée (R13 : pointé pendant un congé). */
  joursPointesEnConge: number;
}

/**
 * Jours de congé d'un salarié sur une période, à partir de SES plages et de SES arrivées déjà filtrées sur la période. Seuls les
 * jours ouvrés (lundi à vendredi, hors `joursFeries`) comptent ; un jour « en attente » ou « protégé » n'est pas un jour de congé.
 */
export function syntheseCongesPeriode(p: {
  plages: readonly Pick<PlageAbsenceLue, "date" | "source" | "provisoire" | "demandeConge">[];
  arrivees: readonly Date[];
  joursFeries: readonly JourCivil[];
}): SyntheseCongesPeriode {
  const parJour = new Map<JourCivil, Pick<PlageAbsenceLue, "source" | "provisoire" | "demandeConge">[]>();
  for (const pl of p.plages) {
    const j = formatJourCivil(pl.date);
    parJour.set(j, [...(parJour.get(j) ?? []), pl]);
  }
  const joursEnConge = new Set<JourCivil>();
  for (const [jour, plages] of parJour) {
    if (estJourOuvre(jour, p.joursFeries) && etatCongeDuJour(plages) === "EN_CONGE") joursEnConge.add(jour);
  }
  const joursArrivee = new Set(p.arrivees.map((d) => formatJourCivil(d)));
  let joursPointesEnConge = 0;
  for (const j of joursEnConge) if (joursArrivee.has(j)) joursPointesEnConge++;
  return { joursConge: joursEnConge.size, joursPointesEnConge };
}

// ---------------------------------------------------------------------------------------------------------------------
// Journée couverte par une absence autorisée (venait de pointage-utils.ts)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `true` si les plages d'absence autorisée couvrent toute la journée de travail (de `heureDebutMatin` à
 * `heureFinApresMidi`) : un collaborateur en congé ce jour-là n'est jamais marqué absent.
 */
export function journeeCouverteParAbsence(
  plages: readonly PlageHoraire[],
  horaires: { heureDebutMatin: string; heureFinApresMidi: string }
): boolean {
  const debut = parseTimeStringToMinutes(horaires.heureDebutMatin);
  const fin = parseTimeStringToMinutes(horaires.heureFinApresMidi);
  return fusionnerPlages(plages).some(([d, f]) => d <= debut && f >= fin);
}

/**
 * Collaborateurs dont la journée est entièrement couverte par une absence autorisée (Pointage V2, lot 7, présence du
 * jour) : même règle que le cron des absences et l'écran de pointage (`journeeCouverteParAbsence`), jamais recalculée.
 */
export function utilisateursCouvertsParAbsence(
  plages: readonly ({ userId: string } & PlageHoraire)[],
  horaires: { heureDebutMatin: string; heureFinApresMidi: string }
): Set<string> {
  const parUtilisateur = new Map<string, PlageHoraire[]>();
  for (const p of plages) parUtilisateur.set(p.userId, [...(parUtilisateur.get(p.userId) ?? []), p]);
  return new Set([...parUtilisateur].filter(([, ps]) => journeeCouverteParAbsence(ps, horaires)).map(([id]) => id));
}

// ---------------------------------------------------------------------------------------------------------------------
// Date de départ de la tâche des absences (venait de absencesDebut.ts)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Date de départ de la tâche des absences — LOGIQUE PURE (2026-10-14). La tâche ne crée jamais d'absence antérieure à la plus
 * récente de ces trois dates, ce qui supprime toute dépendance au superviseur pour `SYSTEM_START_DATE` après une purge :
 * - `SYSTEM_START_DATE` (plancher de configuration) ;
 * - le LENDEMAIN du jour de la dernière purge du Pointage : la purge a supprimé les pointages de ce jour-là, la tâche y verrait
 *   à tort des absents ; l'audit des purges (`ReinitialisationPointage.effectueeAt`) en garde la date ;
 * - le jour de la mise en service du Pointage (`PointageMiseEnService.misEnServiceAt`), inclus : rien n'y a été supprimé.
 * Toutes les dates sont ramenées à 00:00 en heure locale du serveur, comme le reste du module.
 */

function debutDuJour(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

export function dateDebutAbsences(params: {
  systemStartDate: Date;
  dernierePurge?: Date | null;
  miseEnService?: Date | null;
}): Date {
  const candidats = [debutDuJour(params.systemStartDate)];
  if (params.dernierePurge) {
    const p = params.dernierePurge;
    candidats.push(new Date(p.getFullYear(), p.getMonth(), p.getDate() + 1));
  }
  if (params.miseEnService) candidats.push(debutDuJour(params.miseEnService));
  return new Date(Math.max(...candidats.map((c) => c.getTime())));
}
