// Sous-chemin d'export dédié aux Client Components du frontend
// (`import { ... } from "backend/client"`), voir `backend/package.json`
// ("exports"). Existe UNIQUEMENT parce que `backend/src/index.ts` (le point
// d'entrée principal) ré-exporte aussi `./prisma` (singleton PrismaClient +
// driver `pg`) : un Client Component qui importerait une simple VALEUR
// (pas un type, qui serait de toute façon effacé à la compilation) depuis
// `"backend"` — ex: `IDLE_ACTION_STATE` — entraînerait tout le graphe de
// `backend/src/index.ts` dans le bundle navigateur, y compris `pg`
// (dépendances Node pures : `tls`, `util/types`...), faisant échouer
// `next build` ("Module not found: Can't resolve 'tls'"). Constaté
// explicitement lors de la restructuration en monorepo (voir CLAUDE.md
// "Monorepo backend/frontend").
//
// Ne réexporte QUE des valeurs sans aucune dépendance Node : les enums
// Prisma générés (fichier séparé de `client.ts`, explicitement documenté
// par Prisma comme sûr à importer directement — aucun import, aucun effet
// de bord), la forme `ActionState`/`IDLE_ACTION_STATE`/`fieldErrorsFromZod`
// (validation, dépend seulement de `zod`), et les libellés bénéficiaire
// (dépend uniquement du TYPE `BeneficiaireType`, effacé à la compilation).
// Les imports de TYPES depuis `"backend"` (le point d'entrée principal)
// restent, eux, sans risque quelle que soit leur origine — TypeScript les
// efface avant même que le bundler ne les voie (`isolatedModules`) — donc
// jamais besoin de les rediriger ici.
export * from "./generated/prisma/enums";
export * from "./validation";
export * from "./beneficiaire";
export * from "./beneficiaireArticles";
export * from "./motifLigne";
export * from "./cheminRetour";
export * from "./categorisationObligatoire";
export * from "./budgets";
export * from "./motifReglement";
export * from "./montant";
export * from "./retourNul";
export * from "./retourExterneRattache";
export * from "./regularisationDepenses";
// Pas de congé dans le passé : phrase et règle partagées avec le formulaire (pure, importe seulement pointageCongeCalcul).
export * from "./pointageCongeCalcul";
export * from "./pointageCongePasse";
export * from "./pointageCongeVueEnsemble";
export * from "./regularisationArticle";
export * from "./clotureDemande";
export * from "./dateLivraisonArticle";
// Constantes/validations pures uniquement (compteur de caractères côté
// client) — depuis `./feedback-constants`, JAMAIS depuis `./feedback` :
// même un `export { X } from "./feedback"` nommé (pas `export *`)
// entraînerait l'évaluation complète de ce module, qui importe `./prisma`
// en tête de fichier, cassant le bundle navigateur exactement comme
// documenté ci-dessus pour `"./prisma"` (constaté concrètement : "Module
// not found: Can't resolve 'dns'" via `pg` en Client Component). Voir
// `./feedback-constants.ts`, qui n'importe rien de Prisma par construction.
export {
  FEEDBACK_CONTENT_MIN,
  FEEDBACK_CONTENT_MAX,
  MESSAGE_QUOTA_COLLABORATION,
  MESSAGE_QUOTA_CONDITIONS_TRAVAIL,
} from "./feedback-constants";
// Définitions de questions (notation structurée) — nécessaires au Client
// Component qui affiche le formulaire (étoiles/curseurs/choix, libellés,
// options). `./feedback-questions.ts` n'importe que `./feedback-constants`
// et le type `FeedbackType` généré par Prisma (fichier séparé, sûr) —
// jamais `./prisma`. La fonction de génération du commentaire
// (`generateFeedbackComment`) est elle aussi exportée d'ici : sans risque
// pour le bundle (fichier pur), même si seul le serveur l'appelle en
// pratique (jamais faire confiance à un `content` envoyé par le client).
export * from "./feedback-questions";
// Circuit de validation des demandes : moteur PUR (import de types seulement), sûr pour un Client Component.
export * from "./etatArticles";
export * from "./reglementArticle";
export * from "./parcoursArticle";
export * from "./circuitDemande";
export * from "./circuitReorientation";
export * from "./circuitReprise";
export * from "./soumissionDGEcran";
export * from "./signatureConstantes";
export * from "./motifEchange";
// Gestion Compta : libellés des énumérations et suggestions des formulaires de référentiels (pur, n'importe que ./montant).
export * from "./cptReferentiels";
export * from "./cptCorrespondancesOdoo";
// Rémunération des partenaires (GC-9e) : libellés et valeurs des formulaires (module pur).
export { MODES_PAIEMENT_PARTENAIRE_CPT, LIBELLE_MODE_PAIEMENT_PARTENAIRE_CPT } from "./cptReglementPartenaire";
export { CASE_AUCUN_VERSEMENT_CPT, CASE_VERSEMENT_EFFECTUE_CPT, type TypeOperationRemunerationCpt } from "./cptAnnulationRemuneration";
export * from "./cptRelances";
export { MOTIF_ANOMALIE_MIN_CPT, PERMISSION_TRAITER_ANOMALIE_CPT, PREFIXE_TYPE_IMPORT_CPT, TYPE_ECART_ANOMALIE_CPT } from "./cptDetection";
export * from "./reinitialisationEtapes";

// Permissions du module Pointage (Congés compris) : fichier pur, sûr pour un composant client.
export * from "./pointagePermissions";

// Adresses du module Pointage (congés compris) : pures, sans dépendance.
export * from "./pointageRoutes";
