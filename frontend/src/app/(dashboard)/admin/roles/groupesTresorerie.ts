/**
 * Affichage de la matrice des droits de « Gestion des demandes et trésorerie » : permissions regroupées par thème, avec les
 * rôles qui les portent par défaut (voir `themesModules.ts`). Aide à la lecture seulement : la case reste libre et seule la permission fait autorité. Une permission absente de la liste tombe dans « Autres ».
 */
export const GROUPES_TRESORERIE: readonly { titre: string; cles: readonly string[] }[] = [
  {
    titre: "Demande",
    cles: ["treso.creer_demande", "treso.saisir_depense_directe", "treso.modifier_description", "treso.categoriser_demande", "treso.reorienter_demande"],
  },
  { titre: "Validation", cles: ["treso.decider_finance", "treso.valider_demande", "treso.soumettre_dg", "treso.decider_dg"] },
  { titre: "Règlement", cles: ["treso.effectuer_reglement", "treso.annuler_reglement"] },
  {
    titre: "Retours de caisse",
    cles: [
      "treso.declarer_retour",
      "treso.receptionner_retour",
      "treso.ajuster_retour",
      "treso.valider_remboursement",
      "treso.valider_retour_exceptionnel",
      "treso.creer_retour_externe",
    ],
  },
  { titre: "Clôture", cles: ["treso.cloturer_demande", "treso.approuver_validation_complete"] },
  { titre: "Caisse", cles: ["treso.alimenter_caisse", "treso.corriger_solde_ouverture"] },
  { titre: "Budgets et catalogue", cles: ["treso.modifier_budget_categorie", "treso.valider_budget", "treso.gerer_categories"] },
  { titre: "Consultation et délégation", cles: ["treso.voir_dashboard_finance", "treso.voir_reporting", "treso.deleguer_acces"] },
];
