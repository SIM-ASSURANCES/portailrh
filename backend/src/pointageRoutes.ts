// Pointage (Congés compris) — TOUTES les adresses du module, en un seul endroit (fusion, lot 4). Fichier PUR et sans dépendance : sûr pour un
// composant client (réexporté par `backend/client`).
//
// Les écrans de congés vivent sous `/pointage/conges/**` (ancien préfixe : « conges », sans le préfixe pointage). Plus aucune ancienne adresse de congés n’est écrite à la main
// dans le code : tout passe par ici. Les ANCIENNES adresses ne sont gardées que dans `frontend/redirections-pointage.mjs` (redirections
// permanentes, conservées indéfiniment : notifications stockées, e-mails déjà envoyés, favoris) et dans les tests.
//
// Les adresses du Pointage d'origine (`/pointage/pointer`, `/pointage/historique`, `/pointage/qr`, `/pointage/rh/**`…) ne changent pas.

/** Racine de l'écran « Mes congés ». */
export const ROUTE_CONGES = "/pointage/conges";

/** File UNIQUE « À décider » (justifications de retard et congés), depuis le lot 5. Remplace /pointage/justifications et la file des congés. */
export const ROUTE_A_DECIDER = "/pointage/a-decider";

export const ROUTES_CONGES = {
  mesConges: ROUTE_CONGES,
  nouvelle: `${ROUTE_CONGES}/nouvelle`,
  /** File de décision : la file unifiée du module (les congés y forment une section). */
  aDecider: ROUTE_A_DECIDER,
  toutes: `${ROUTE_CONGES}/toutes`,
  saisieRH: `${ROUTE_CONGES}/saisie-rh`,
  /** Export CSV / Excel des demandes (mêmes filtres que l'écran « Toutes les demandes »). */
  export: "/api/pointage/conges/export",
} as const;

export const routeConge = (id: string): string => `${ROUTE_CONGES}/${id}`;
export const routeCongeModifier = (id: string): string => `${ROUTE_CONGES}/${id}/modifier`;
export const routeCongesToutes = (query?: string): string => (query ? `${ROUTES_CONGES.toutes}?${query}` : ROUTES_CONGES.toutes);
export const routeExportConges = (query?: string): string => (query ? `${ROUTES_CONGES.export}?${query}` : ROUTES_CONGES.export);
