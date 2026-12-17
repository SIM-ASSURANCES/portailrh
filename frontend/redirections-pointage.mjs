// Redirections PERMANENTES des anciennes adresses des congés (fusion Pointage/Congés, lot 4). Lues par `next.config.ts` ; testées une par une par
// `backend/src/pointageRoutes.test.ts` et `e2e/pointage-redirections.mjs`.
//
// Les congés ont quitté `/conges/**` pour `/pointage/conges/**`. Ces redirections sont conservées INDÉFINIMENT : des notifications stockées, des e-mails
// déjà envoyés et des favoris portent encore l'ancienne adresse. Next.js conserve la chaîne de requête. Une redirection passe avant l'authentification :
// un visiteur sans session est d'abord redirigé, puis envoyé à /login avec la NOUVELLE adresse comme retour.
//
// Fichier .mjs sans dépendance : importable depuis `next.config.ts` sans transpilation.
export const REDIRECTIONS_POINTAGE = [
  // L'export d'abord : adresse d'API, distincte des pages.
  { source: "/api/conges/export", destination: "/api/pointage/conges/export", permanent: true },
  // La file « À décider » est UNIQUE depuis le lot 5 : les trois anciennes files (justifications, congés) y mènent. Avant le joker /conges.
  { source: "/pointage/justifications", destination: "/pointage/a-decider", permanent: true },
  { source: "/pointage/conges/a-decider", destination: "/pointage/a-decider", permanent: true },
  { source: "/conges/a-decider", destination: "/pointage/a-decider", permanent: true },
  // Toutes les autres pages : /conges, /conges/nouvelle, /conges/a-decider, /conges/toutes, /conges/saisie-rh, /conges/<id>, /conges/<id>/modifier.
  { source: "/conges/:path*", destination: "/pointage/conges/:path*", permanent: true },
];
