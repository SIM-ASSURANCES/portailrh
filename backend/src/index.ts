// Point d'entrée du package `backend` — tout ce que `frontend/` doit
// pouvoir importer (`import { ... } from "backend"`) est ré-exporté ici.
// Voir CLAUDE.md "Monorepo backend/frontend" pour le détail de ce qui vit
// dans ce package et pourquoi.

// Client Prisma généré (types de modèles, enums, namespace `Prisma`...) —
// ré-export intégral : le frontend doit pouvoir importer n'importe quel
// type généré (ex: `StatutDemande`) sans connaître le chemin interne
// `backend/src/generated/prisma/client`.
export * from "./generated/prisma/client";

// Singleton Prisma (connexion + driver adapter pg).
export * from "./prisma";

// Logique métier pure (calculs, règles, reporting, validation...).
export * from "./tresorerie";
export * from "./reporting";
export * from "./reportingArbre";
export * from "./dashboardFinance";
export * from "./pointageReporting";
export * from "./pointage-utils";
export * from "./justificationPointage";
export * from "./cheminRetour";
export * from "./planificateur";
export * from "./journalTechnique";
export * from "./clotureInitiale";
export * from "./reinitialisationPointage";
export * from "./absencesDebut";
export * from "./reseauLocal";
export * from "./urlPublique";
export * from "./equipe";
export * from "./cronAuth";
export * from "./geo-utils";
export * from "./reference";
export * from "./validation";
export * from "./beneficiaire";
export * from "./beneficiaireArticles";
export * from "./motifLigne";
export * from "./categorisationObligatoire";
export * from "./parametresTresorerie";
export * from "./budgets";
export * from "./budgetsDb";
export * from "./motifReglement";
export * from "./montant";
export * from "./motifEchange";
export * from "./retourNul";
export * from "./retourExterneRattache";
export * from "./regularisationDepenses";
export * from "./regularisationArticle";
export * from "./dateLivraisonArticle";
export * from "./regularisationArticleDb";
export * from "./clotureDemande";
export * from "./clotureDemandeDb";
export * from "./chronoDemande";
export * from "./retourExterneRattacheDb";
export * from "./feedback";
// Limite d'un avis par jour (node:crypto + secret) : serveur uniquement, jamais dans client-safe.
export * from "./feedbackQuota";
export * from "./feedbackErreur";
export * from "./reinitialisation";
export * from "./reinitialisationClassification";
export * from "./reinitialisationFichiers";
export * from "./reinitialisationEtapes";
export * from "./reinitialisationEtapesDb";
export * from "./comptesDeTest";

// Module Encaissements : socle technique (séquences, audit, paramètres, permissions). Le moteur de calcul
// (encCalcul.ts) n'est pas réexporté ici : il est importé directement là où il sert.
export * from "./encSequence";
export * from "./encAudit";
export * from "./encParametres";
export * from "./encPermissions";
export * from "./congesPermissions";
export * from "./congesCalcul";
export * from "./circuitConge";
export * from "./congesNotifications";
export * from "./congesPasse";
export * from "./congesDb";
export * from "./congesPointage";
export * from "./congesVueEnsemble";
export * from "./congesVueEnsembleDb";
export * from "./congesRappels";
export * from "./encReferentiels";
// F1 (import mensuel du fichier de production) : lecture (4a), règles (4b), application en base (4c) — encCalcul.ts,
// lui, reste non réexporté (importé directement là où il sert, commentaire ci-dessus).
export * from "./encImportLecture";
export * from "./encImportRegles";
export * from "./encImportApplication";
// F2 (recherche, fiche police) — commit 5a.
export * from "./encRecherche";
export * from "./encSituation";
// Gestion Compta (GC-1f) : formats d'import, lecture de tableurs, exports CSV. Les noms sont tous suffixés ou préfixés
// « Cpt » / « CPT_ » pour ne jamais entrer en collision avec ceux d'Encaissements. `cptAudit` et `cptParametres` ne sont
// PAS réexportés en bloc : ils ont les mêmes noms qu'`encAudit` et `encParametres` (`ecrireAudit`, `assemblerParametres`…),
// d'où des ré-exports nommés.
export * from "./cptFormatImport";
export * from "./cptImportLecture";
export * from "./cptExportCsv";
// Référentiels de Gestion Compta (GC-2b) : validations, taux de TCA en vigueur, conventions — PUR, tous les noms finissent par « Cpt ».
export * from "./cptReferentiels";
// Recherche rapide par début de mot (GC-2d) : tous les noms finissent par « Cpt » (`indexerMotsCpt`, `rechercherCpt`…).
export * from "./cptRecherche";
export * from "./cptCorrespondancesOdoo";
export * from "./cptEcheancier";
export * from "./cptCreances";
export * from "./cptFicheClientDb";
export * from "./cptCreancesDb";
export * from "./cptRelances";
export * from "./cptPromessesDb";
export * from "./cptRelancesClientDb";
export * from "./cptPrevision";
export * from "./cptPrevisionDb";
export * from "./cptProduction";
export * from "./cptActes";
export * from "./cptActesDb";
export * from "./cptHistoriqueActes";
// Application en base d'un bordereau de production (GC-3c) : la fonction finit par « Cpt » (Encaissements exporte déjà `appliquerImportProduction`).
export * from "./cptImportProduction";
// Création d'un format d'import à partir d'un fichier d'exemple (GC-3i).
export * from "./cptFormatApercu";
export * from "./cptReleve";
export * from "./cptReconnaissance";
export * from "./cptImportReleve";
export * from "./cptControleReleves";
export * from "./cptControleRelevesDb";
// Chèques et espèces (GC-4f) : règles pures et application en base.
export * from "./cptCaisse";
export * from "./cptCaisseDb";
export * from "./cptRapprochement";
export * from "./cptRattachement";
export * from "./cptSuiviHebdo";
export * from "./cptSuiviHebdoDb";
export * from "./cptTaxe";
export * from "./cptTaxeDb";
export * from "./cptRappelTca";
export * from "./cptRappelTcaDb";
// Rémunération des partenaires (GC-9) : moteur pur ; noms finissant par « Cpt ».
export * from "./cptRemuneration";
export * from "./cptHonoraires";
export * from "./cptRemunerationDb";
export * from "./cptReglementPartenaire";
export * from "./cptReglementPartenaireDb";
export * from "./cptCompensation";
export * from "./cptCompensationDb";
export * from "./cptAnnulationRemuneration";
export * from "./cptAnnulationRemunerationDb";
export * from "./cptTropVerse";
export * from "./cptTropVerseDb";
export * from "./cptAnnulationRattachement";
export * from "./cptAnnulationRattachementDb";
export * from "./cptDetection";
export * from "./cptDetectionDb";
export * from "./cptRattachementActif";
export * from "./cptEcartRemuneration";
export * from "./cptEcartRemunerationDb";
export * from "./cptReleveRemuneration";
export * from "./cptReleveRemunerationDb";
export * from "./cptRelancesDb";
// Traitement des anomalies de l'import (GC-3h) : noms finissant par « Cpt ».
export * from "./cptAnomalies";
export * from "./cptContratAbsent";
// Remise à zéro et mise en service du module (GC-11 11e).
export * from "./cptMiseEnService";
export * from "./cptVerificationService";
export { CPT_PERMISSIONS_DEPOT_PIECE_JOINTE, CPT_ROLES_DEPART, CPT_PERMISSIONS_DG } from "./cptPermissions";
export { CPT_PARAMETRES, chargerParametresCpt, modifierParametreCpt, type CptParametresValeurs } from "./cptParametres";
export { ecrireAudit as ecrireAuditCpt, type CptAuditEntree } from "./cptAudit";
// Services et responsables (circuit de validation des demandes, 2026-10-06).
export * from "./services";
// Circuit de validation des demandes (commit 3) : moteur pur et application en base.
export * from "./etatArticles";
export * from "./reglementArticle";
export * from "./repriseReglements";
export * from "./parcoursArticle";
export * from "./parcoursArticleDb";
export * from "./dateGestionDemande";
export * from "./circuitDemande";
export * from "./delegations";
export * from "./soumissionDGEcran";
export * from "./circuitDemandeDb";
export * from "./circuitReorientation";
export * from "./circuitReorientationDb";
export * from "./circuitReprise";
export * from "./circuitEvenementsDb";
export * from "./circuitRepriseDb";
export * from "./circuitNotifications";
// Onglet « À vérifier » (traitement des signalements) — commit 5b.
export * from "./encSignalements";
export * from "./encConfirmation";
export * from "./encConfirmationLot";
export * from "./encSaisie";

// Règles de permissions (extraites de `frontend/src/lib/auth.ts`, voir
// `permissions.ts` pour le détail du raisonnement).
export * from "./permissions";
export * from "./recapRetourCaisseDb";
export * from "./signature";
export * from "./signatureDb";
export * from "./signatureTransaction";
export * from "./signatureReprise";
export * from "./cptCloture";
export * from "./cptClotureDb";
export * from "./cptListes";
export * from "./cptPilotage";
export * from "./cptPilotageDb";
