import { PERMISSION_TRAITER_ANOMALIE_CPT, PREFIXE_TYPE_IMPORT_CPT, TYPE_ECART_ANOMALIE_CPT } from "backend/client";

import { hasPermission } from "@/lib/auth";
import { peutVoirRemunerationCpt } from "@/lib/compta/droitsRemuneration";

type Session = Parameters<typeof hasPermission>[0];

/**
 * Qui traite une anomalie (GC-10, C-99) : les anomalies déjà traitables gardent leur droit existant (import de production : importer ou
 * saisir ; import de relevé : importer ou identifier ; écart avec les conventions : gérer les conventions et lire la rémunération) ;
 * les détections calculées demandent `cpt.traiter_anomalie`. Toujours avec la consultation.
 */
export function peutTraiterAnomalieCpt(session: Session, type: string, deReleve: boolean): boolean {
  if (!hasPermission(session, "cpt.consulter")) return false;
  if (type === TYPE_ECART_ANOMALIE_CPT) return peutVoirRemunerationCpt(session) && hasPermission(session, "cpt.gerer_conventions");
  if (type.startsWith(PREFIXE_TYPE_IMPORT_CPT)) {
    return deReleve
      ? hasPermission(session, "cpt.importer_releves") || hasPermission(session, "cpt.identifier_encaissement")
      : hasPermission(session, "cpt.importer_production") || hasPermission(session, "cpt.saisir_contrat");
  }
  return hasPermission(session, PERMISSION_TRAITER_ANOMALIE_CPT);
}

export function raisonSansDroitAnomalieCpt(type: string, deReleve: boolean): string {
  if (type === TYPE_ECART_ANOMALIE_CPT) return "Réservé à qui gère les conventions et lit la rémunération.";
  if (type.startsWith(PREFIXE_TYPE_IMPORT_CPT)) return deReleve ? "Réservé à qui importe les relevés ou identifie les encaissements." : "Réservé à la production (import ou saisie des contrats).";
  return "Réservé à qui porte « traiter les anomalies ».";
}
