// Pointage (Congés compris) — LA règle du jour non ouvré (fusion, lot 2.2). Logique PURE.
//
// Avant la fusion elle vivait dans `pointage-utils.ts` (Pointage et détection des absences) ; `pointageCongeCalcul.ts` l'appelait déjà
// (`estJourOuvre` n'en est que l'adaptation sur des jours civils `AAAA-MM-JJ`) : il n'y a donc jamais eu deux règles, seulement deux façons
// de lui fournir les données. Le test `pointageJoursOuvres.test.ts` fixe cette règle commune.
//
// POINT D'ATTENTION LATENT (signalé, non modifié : aucune règle métier ne change dans cette fusion). Les jours fériés viennent de la colonne
// SQL `DATE` `JourFerie.date`, que Prisma renvoie à minuit UTC. Ici la comparaison se fait sur les composantes LOCALES du serveur : c'est
// exact tant que le serveur est à l'heure d'Abidjan (UTC+0, production), ce que supposait déjà tout le module. Sur un serveur à décalage
// NÉGATIF, un jour férié lu en base serait compris comme la veille. Le chemin des congés convertit, lui, les fériés en jours civils UTC.

/**
 * Jour non ouvré : samedi, dimanche, ou jour férié enregistré par la RH (table `JourFerie`). Même règle que la détection des absences
 * (`/api/cron/absences`) : jour de semaine local et date locale du jour férié.
 */
export function estJourNonOuvre(date: Date, joursFeries: readonly Date[] = []): boolean {
  const jour = date.getDay();
  if (jour === 0 || jour === 6) return true;
  return joursFeries.some(
    (f) => f.getFullYear() === date.getFullYear() && f.getMonth() === date.getMonth() && f.getDate() === date.getDate()
  );
}
