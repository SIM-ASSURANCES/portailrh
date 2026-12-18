import { CPT_PERMISSIONS_DG, CPT_ROLES_DEPART } from "backend";

/**
 * Affichage de la matrice des droits de Gestion Compta : permissions regroupées par thème, avec les PROFILS DE DÉPART qui les
 * portent. Aide à la lecture seulement : la case reste libre et seule la permission fait autorité (jamais le profil).
 * Les profils viennent de `CPT_ROLES_DEPART` (source unique) ; une permission absente de `GROUPES_COMPTA` tombe dans « Autres ».
 */
export const GROUPES_COMPTA: readonly { titre: string; cles: readonly string[] }[] = [
  { titre: "Lecture", cles: ["cpt.consulter", "cpt.consulter_remuneration"] },
  { titre: "Production", cles: ["cpt.importer_production", "cpt.saisir_contrat"] },
  { titre: "Encaissements", cles: ["cpt.importer_releves", "cpt.identifier_encaissement", "cpt.classer_pas_une_prime"] },
  { titre: "Rattachements", cles: ["cpt.confirmer_rattachement", "cpt.valider_rattachement", "cpt.annuler_rattachement"] },
  { titre: "Taxe sur les contrats", cles: ["cpt.declarer_tca", "cpt.payer_tca"] },
  { titre: "Partenaires", cles: ["cpt.regler_partenaire", "cpt.compenser", "cpt.gerer_conventions"] },
  {
    titre: "Suivi, clôture et paramétrage",
    cles: ["cpt.relancer", "cpt.traiter_anomalie", "cpt.preparer_ecritures", "cpt.cloturer_periode", "cpt.trancher_litige", "cpt.parametrer"],
  },
];

/** Profils de départ qui portent une permission (« Production », « RFCRH »… ; « DG » pour le rôle superviseur). */
export function profilsDeDepartCompta(cle: string): string[] {
  const profils = CPT_ROLES_DEPART.filter((r) => (r.permissions as readonly string[]).includes(cle)).map((r) => r.name.replace(/^Compta\s*[–-]\s*/, ""));
  if (CPT_PERMISSIONS_DG.includes(cle)) profils.push("DG");
  return profils;
}
