import { routeConge } from "backend/client";
import {
  chargerContexteCircuit,
  comptesActifsAvecPermission,
  destinatairesAnnulationConge,
  destinatairesEtapeConge,
  LIBELLE_STATUT_CONGE,
  prisma,
  TEXTES_NATURE_CONGE,
  type DecisionConge,
  type EntreeConge,
  type SoumissionConge,
} from "backend";
import { notify } from "@/lib/notifications";
import { frDate, libelleJours } from "@/lib/pointage/conges/format";

function destinatairesUniques(ids: readonly string[], auteurId: string): string[] {
  return [...new Set(ids)].filter((id) => id !== auteurId);
}

function libellePeriode(dateDebut: string, dateFin: string): string {
  return dateDebut === dateFin ? frDate(dateDebut) : `du ${frDate(dateDebut)} au ${frDate(dateFin)}`;
}

export async function notifierSoumissionConge(params: {
  soumission: SoumissionConge;
  demandeurNom: string;
  nature: EntreeConge["nature"];
  dateDebut: string;
  dateFin: string;
  auteurId: string;
}): Promise<void> {
  const destinataires = destinatairesUniques(params.soumission.destinataires, params.auteurId);
  const textes = TEXTES_NATURE_CONGE[params.nature];
  const message = `${params.demandeurNom} a soumis ${textes.objet} ${params.soumission.reference}, ${libellePeriode(params.dateDebut, params.dateFin)} (${libelleJours(params.soumission.nbJoursOuvres)}).`;

  await Promise.all(
    destinataires.map((userId) =>
      notify({
        userId,
        titre: `${textes.demande} à examiner`,
        message,
        lien: routeConge(params.soumission.id),
        priority: "IMPORTANT",
        category: "RH",
      })
    )
  );
}

export async function notifierDecisionConge(params: {
  decision: DecisionConge;
  acteurId: string;
  acteurNom: string;
}): Promise<void> {
  const { decision } = params;
  const textes = TEXTES_NATURE_CONGE[decision.nature];
  const titreParStatut: Record<DecisionConge["statut"], string> = {
    EN_ATTENTE_RESPONSABLE: `${textes.demande} à examiner`,
    EN_ATTENTE_RH: `${textes.demande} transmise à la RH`,
    MODIFICATION_DEMANDEE: `Modification demandée pour ${textes.votre}`,
    VALIDEE: `${textes.demande} validée`,
    REJETEE: `${textes.demande} rejetée`,
    ANNULEE: `${textes.demande} annulée`,
  };

  if (decision.statut === "ANNULEE") {
    const [comptesRH, contexte] = await Promise.all([
      comptesActifsAvecPermission(prisma, "pointage.valider_conge"),
      chargerContexteCircuit(prisma, decision.demandeurId),
    ]);
    const destinataires = destinatairesAnnulationConge({
      ancienStatut: decision.ancienStatut,
      acteurId: params.acteurId,
      demandeurId: decision.demandeurId,
      comptesRH,
      destinatairesEtapeEnCours: destinatairesEtapeConge(decision.ancienStatut, contexte),
    });
    const titre = decision.ancienStatut === "VALIDEE" ? textes.valideAnnule : titreParStatut.ANNULEE;
    const details = [
      `${params.acteurNom} a annulé la demande ${decision.reference} (${libellePeriode(decision.dateDebut, decision.dateFin)}).`,
      decision.motif ? `Motif : ${decision.motif}` : null,
    ].filter((detail): detail is string => detail !== null);

    await Promise.all(
      destinataires.map((userId) =>
        notify({
          userId,
          titre,
          message: details.join(" "),
          lien: routeConge(decision.id),
          priority: "IMPORTANT",
          category: "RH",
        })
      )
    );
    return;
  }

  const destinataires = destinatairesUniques(
    [decision.demandeurId, ...decision.destinatairesSuivants],
    params.acteurId
  );
  // Seule la première lettre passe en minuscule : « en attente de la RH », jamais « de la rh ».
  const libelle = LIBELLE_STATUT_CONGE[decision.statut];
  const details = [
    `${params.acteurNom} a mis à jour la demande ${decision.reference} : ${libelle.charAt(0).toLowerCase()}${libelle.slice(1)}.`,
    decision.motif ? `Motif : ${decision.motif}` : null,
    decision.observationRH ? `Observation RH : ${decision.observationRH}` : null,
    decision.absencesCreees > 0
      ? `${decision.absencesCreees} jour(s) passé(s) ont été enregistrés comme absence à contrôler.`
      : null,
  ].filter((detail): detail is string => detail !== null);

  await Promise.all(
    destinataires.map((userId) =>
      notify({
        userId,
        titre: titreParStatut[decision.statut],
        message: details.join(" "),
        lien: routeConge(decision.id),
        priority: "IMPORTANT",
        category: "RH",
      })
    )
  );
}

export async function notifierSaisieRHConge(params: {
  demandeId: string;
  reference: string;
  nature: EntreeConge["nature"];
  dateDebut: string;
  dateFin: string;
  salarieId: string;
  auteurId: string;
}): Promise<void> {
  const destinataires = destinatairesUniques([params.salarieId], params.auteurId);
  const textes = TEXTES_NATURE_CONGE[params.nature];
  await Promise.all(
    destinataires.map((userId) =>
      notify({
        userId,
        titre: `${textes.enregistre} par la RH`,
        message: `La RH a enregistré et validé ${textes.objet} ${params.reference}, ${libellePeriode(params.dateDebut, params.dateFin)}.`,
        lien: routeConge(params.demandeId),
        priority: "IMPORTANT",
        category: "RH",
      })
    )
  );
}
