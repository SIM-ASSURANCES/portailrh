// Lot K (réorientation de l'étape Service) — « ce responsable est-il absent AUJOURD'HUI ? » : COPIE MINIMALE côté Trésorerie (fusion Pointage/Congés,
// lot 2.5). Logique PURE.
//
// Avant la fusion, `circuitReorientationDb.ts` importait `horairesPointage` et `utilisateursCouvertsParAbsence` du module Pointage : une dépendance
// Trésorerie → Pointage contraire à la règle d'indépendance des modules. Le code utile est donc COPIÉ ici (même démarche que Gestion Compta), jamais
// importé. Source d'origine : `pointageAbsence.ts` (`journeeCouverteParAbsence`) et `pointage-utils.ts` (horaires par défaut). Si la règle de
// journée couverte changeait côté Pointage, ce fichier ne suivrait pas tout seul : `circuitReorientationAbsence.test.ts` compare les deux sur de
// nombreux cas et échoue en cas d'écart.
//
// La seule donnée lue en base est la table `PlageAbsenceAutorisee` (une table du socle, pas un fichier d'un autre module).

export interface HorairesJournee {
  heureDebutMatin: string;
  heureFinApresMidi: string;
}

/** Mêmes valeurs par défaut que le schéma du paramétrage horaire quand aucun paramétrage n'est actif. */
const HORAIRES_PAR_DEFAUT: HorairesJournee = { heureDebutMatin: "07:45", heureFinApresMidi: "16:45" };

export function horairesJournee(parametrage: Partial<HorairesJournee> | null | undefined): HorairesJournee {
  return {
    heureDebutMatin: parametrage?.heureDebutMatin || HORAIRES_PAR_DEFAUT.heureDebutMatin,
    heureFinApresMidi: parametrage?.heureFinApresMidi || HORAIRES_PAR_DEFAUT.heureFinApresMidi,
  };
}

export interface PlageJour {
  userId: string;
  heureDebut: string;
  heureFin: string;
}

function enMinutes(heure: string): number {
  const [h, m] = heure.split(":").map(Number);
  return h * 60 + m;
}

/** Fusionne des plages qui se chevauchent ou se touchent, en minutes depuis minuit, triées ; une plage de fin ≤ début est ignorée. */
function fusionner(plages: readonly Pick<PlageJour, "heureDebut" | "heureFin">[]): Array<[number, number]> {
  const intervalles = plages
    .map((p) => [enMinutes(p.heureDebut), enMinutes(p.heureFin)] as [number, number])
    .filter(([debut, fin]) => fin > debut)
    .sort((a, b) => a[0] - b[0]);
  const fusion: Array<[number, number]> = [];
  for (const [debut, fin] of intervalles) {
    const dernier = fusion[fusion.length - 1];
    if (dernier && debut <= dernier[1]) dernier[1] = Math.max(dernier[1], fin);
    else fusion.push([debut, fin]);
  }
  return fusion;
}

/** Comptes dont les plages couvrent toute la journée de travail (de `heureDebutMatin` à `heureFinApresMidi`). */
export function comptesCouvertsParAbsence(plages: readonly PlageJour[], horaires: HorairesJournee): Set<string> {
  const debut = enMinutes(horaires.heureDebutMatin);
  const fin = enMinutes(horaires.heureFinApresMidi);
  const parCompte = new Map<string, PlageJour[]>();
  for (const p of plages) parCompte.set(p.userId, [...(parCompte.get(p.userId) ?? []), p]);
  return new Set(
    [...parCompte].filter(([, ps]) => fusionner(ps).some(([d, f]) => d <= debut && f >= fin)).map(([id]) => id)
  );
}
