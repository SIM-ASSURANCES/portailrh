// Congés — circuit de validation (module simplifié, 2026-10-19). Moteur PUR : aucun accès base, aucun envoi.
//   - Étape responsable : `Service.responsableId` désigne le décideur ; son rôle doit porter `pointage.decider_equipe` (comme les
//     justifications de retard). Non requise quand elle n'a pas de sens (voir `resoudreParcoursConge`).
//   - Étape RH : un compte actif dont le RÔLE porte `pointage.valider_conge` ; à défaut d'un autre compte RH que le demandeur,
//     le DG (`treso.decider_dg`, repli PROVISOIRE, point ouvert O1 : une seule condition, dans `resoudreEtapeRH`) ; à défaut,
//     personne (la demande ne peut pas être déposée).
//   - Personne ne décide sa propre demande, à aucune étape. Le droit de décider se lit sur le RÔLE
//     (`session.rolePermissions`), jamais par délégation (ces permissions sont dans PERMISSIONS_DECISION_NON_DELEGABLES).
//   - Le décideur est RECALCULÉ à chaque action : un changement de responsable de service prend effet immédiatement.
//   - Repli : une demande « en attente du responsable » dont l'étape responsable n'a plus de sens (responsable désactivé,
//     service sans responsable…) est décidée par l'étape RH, qui la termine directement.

import { POINTAGE_PERM } from "./pointagePermissions";
import {
  PERMISSION_DG_REPLI,
  comptesDuNiveau,
  refusActeurSurDecideur,
  resoudreEtapeResponsableRh,
  resoudreNiveauRH,
  type EtapeResponsable,
  type RaisonEtapeResponsableNonRequise,
  type ServiceCollaborateur,
} from "./pointageCircuit";

// Étape « responsable » et niveaux RH / DG : noyau commun (`pointageCircuit.ts`, fusion lot 2). Les types restent exportés d'ici.
export type { EtapeResponsable, RaisonEtapeResponsableNonRequise };

import type { NatureConge } from "./generated/prisma/enums";

export type StatutCircuitConge =
  | "EN_ATTENTE_RESPONSABLE"
  | "EN_ATTENTE_RH"
  | "VALIDEE"
  | "REJETEE"
  | "ANNULEE"
  | "MODIFICATION_DEMANDEE";

/** Permission d'étape RH (non délégable, lue sur le rôle). */
export const PERMISSION_ETAPE_RH_CONGE = POINTAGE_PERM.validerConge;

/** Dernier recours (O1, provisoire) : le DG, désigné par la même permission que l'étape DG de la Trésorerie. */
export const PERMISSION_DG_CONGE = PERMISSION_DG_REPLI;

/** Textes d'une demande selon sa nature (« permission » est féminin : accords compris). Aucun écran n'écrit « congé » pour une permission. */
export const TEXTES_NATURE_CONGE = {
  CONGE: {
    nom: "Congé",
    objet: "un congé",
    votre: "votre congé",
    demande: "Demande de congé",
    valide: "Congé validé",
    valideAnnule: "Congé validé annulé",
    enregistre: "Congé enregistré",
    enregistreValide: "Congé enregistré et validé.",
    rejete: "rejeté",
    dejaCommence: "Ce congé a déjà commencé : seule la RH peut l'annuler.",
  },
  PERMISSION_EXCEPTIONNELLE: {
    nom: "Permission exceptionnelle",
    objet: "une permission exceptionnelle",
    votre: "votre permission",
    demande: "Demande de permission",
    valide: "Permission validée",
    valideAnnule: "Permission validée annulée",
    enregistre: "Permission enregistrée",
    enregistreValide: "Permission enregistrée et validée.",
    rejete: "rejetée",
    dejaCommence: "Cette permission a déjà commencé : seule la RH peut l'annuler.",
  },
} as const satisfies Record<NatureConge, Record<string, string>>;

export const MOTIF_CONGE_MIN = 3;
export const MOTIF_CONGE_MAX = 500;
export const OBSERVATION_RH_MAX = 500;

/** Statuts en cours de circuit (une décision est attendue). */
export const STATUTS_CONGE_EN_ATTENTE: readonly StatutCircuitConge[] = ["EN_ATTENTE_RESPONSABLE", "EN_ATTENTE_RH"];

/** Statuts qui occupent la période du salarié (R5 : une autre demande ne peut pas la chevaucher). */
export const STATUTS_CONGE_OCCUPANT_LA_PERIODE: readonly StatutCircuitConge[] = [
  "EN_ATTENTE_RESPONSABLE",
  "EN_ATTENTE_RH",
  "MODIFICATION_DEMANDEE",
  "VALIDEE",
];

// ---------------------------------------------------------------------------------------------------------------------
// Parcours (fixé à la soumission)
// ---------------------------------------------------------------------------------------------------------------------

/** Qui décide à l'étape RH : la RH, à défaut le DG, à défaut personne. */
export type EtapeRH = { type: "RH" } | { type: "DG" } | { type: "AUCUN" };

export interface ContexteCircuitConge {
  demandeurId: string;
  /** Service du demandeur tel que lu maintenant (`null` : aucun service). */
  service: ServiceCollaborateur | null;
  /** Comptes ACTIFS dont le rôle porte `pointage.valider_conge` (le demandeur peut y figurer). */
  comptesRH: readonly string[];
  /** Comptes ACTIFS dont le rôle porte `treso.decider_dg` (le demandeur peut y figurer). */
  comptesDG: readonly string[];
}

export function resoudreEtapeResponsable(ctx: ContexteCircuitConge): EtapeResponsable {
  return resoudreEtapeResponsableRh(ctx.demandeurId, ctx.service);
}

export function resoudreEtapeRH(ctx: ContexteCircuitConge): EtapeRH {
  // O1 (provisoire) : repli sur le DG quand la RH est le demandeur et qu'aucun autre compte RH n'existe (noyau : `resoudreNiveauRH`).
  return { type: resoudreNiveauRH({ demandeurId: ctx.demandeurId, comptesRH: ctx.comptesRH, comptesDG: ctx.comptesDG }) };
}

export const MESSAGE_AUCUN_DECIDEUR =
  "Aucun compte ne peut décider de cette demande (aucun autre compte RH, ni DG) : contactez l'administrateur.";

export type ParcoursConge =
  | {
      ok: true;
      etapeResponsable: EtapeResponsable;
      etapeRH: EtapeRH;
      premierStatut: "EN_ATTENTE_RESPONSABLE" | "EN_ATTENTE_RH";
    }
  | { ok: false; erreur: string };

/**
 * Parcours d'une demande à la soumission (ou à la resoumission après une demande de modification). Une demande qui
 * n'aurait aucun décideur à l'étape RH est refusée d'emblée : elle resterait bloquée.
 */
export function resoudreParcoursConge(ctx: ContexteCircuitConge): ParcoursConge {
  const etapeResponsable = resoudreEtapeResponsable(ctx);
  const etapeRH = resoudreEtapeRH(ctx);
  if (etapeRH.type === "AUCUN") return { ok: false, erreur: MESSAGE_AUCUN_DECIDEUR };
  return {
    ok: true,
    etapeResponsable,
    etapeRH,
    premierStatut: etapeResponsable.requise ? "EN_ATTENTE_RESPONSABLE" : "EN_ATTENTE_RH",
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Décideur de l'étape en cours (recalculé à chaque action)
// ---------------------------------------------------------------------------------------------------------------------

export type DecideurConge =
  | { type: "RESPONSABLE"; responsableId: string }
  | { type: "RH"; repli: boolean }
  | { type: "DG"; repli: boolean }
  | { type: "AUCUN"; repli: boolean };

/**
 * Qui décide pour ce statut, `null` s'il n'y a rien à décider (statut final, rejeté, annulé, modification demandée).
 * `repli` : le responsable ne peut plus décider (désactivé, plus de responsable…), la RH ou le DG décide à sa place.
 */
export function decideurPourStatutConge(statut: StatutCircuitConge, ctx: ContexteCircuitConge): DecideurConge | null {
  if (!STATUTS_CONGE_EN_ATTENTE.includes(statut)) return null;
  if (statut === "EN_ATTENTE_RESPONSABLE") {
    const etape = resoudreEtapeResponsable(ctx);
    if (etape.requise) return { type: "RESPONSABLE", responsableId: etape.responsableId };
    return decideurRH(ctx, true);
  }
  return decideurRH(ctx, false);
}

function decideurRH(ctx: ContexteCircuitConge, repli: boolean): DecideurConge {
  const etape = resoudreEtapeRH(ctx);
  return etape.type === "RH" ? { type: "RH", repli } : etape.type === "DG" ? { type: "DG", repli } : { type: "AUCUN", repli };
}

/** Compte qui agit : son identifiant et les permissions de son RÔLE (jamais celles reçues par délégation). */
export interface ActeurConge {
  id: string;
  rolePermissions: readonly string[];
}

export const MESSAGE_PROPRE_DEMANDE_CONGE = "Vous ne pouvez pas décider de votre propre demande.";
export const MESSAGE_RESERVE_RESPONSABLE_CONGE = "Seul le responsable du service du demandeur peut décider de cette demande.";
export const MESSAGE_RESERVE_RH_CONGE = "Cette demande est décidée par la RH.";
export const MESSAGE_RESERVE_DG_CONGE = "Cette demande est décidée par le DG (aucun autre compte RH ne peut le faire).";

/** Raison du refus si `acteur` ne peut pas décider à cette étape, `null` s'il le peut. */
export function refusDecideurConge(decideur: DecideurConge | null, acteur: ActeurConge, demandeurId: string): string | null {
  if (!decideur) return "Cette demande n'attend plus de décision.";
  // Le décideur n'est jamais le demandeur, même s'il détient la permission RH.
  if (acteur.id === demandeurId) return MESSAGE_PROPRE_DEMANDE_CONGE;
  if (decideur.type === "AUCUN") return MESSAGE_AUCUN_DECIDEUR;
  return refusActeurSurDecideur({
    decideur: decideur.type === "RESPONSABLE" ? decideur : { type: decideur.type },
    acteur,
    demandeurId,
    permissionRH: PERMISSION_ETAPE_RH_CONGE,
    messages: {
      propre: MESSAGE_PROPRE_DEMANDE_CONGE,
      reserveResponsable: MESSAGE_RESERVE_RESPONSABLE_CONGE,
      reserveRH: MESSAGE_RESERVE_RH_CONGE,
      reserveDG: MESSAGE_RESERVE_DG_CONGE,
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------------------------------------------------

export type ActionCircuitConge =
  | { type: "APPROUVER" }
  | { type: "REJETER"; motif: string }
  | { type: "DEMANDER_MODIFICATION"; motif: string }
  /** Le demandeur renvoie sa demande modifiée : le circuit repart de la première étape applicable. */
  | { type: "RESOUMETTRE"; premierStatut: "EN_ATTENTE_RESPONSABLE" | "EN_ATTENTE_RH" }
  | { type: "ANNULER"; motif: string };

export interface ParamsTransitionConge {
  statut: StatutCircuitConge;
  /** Nature de la demande, pour que les messages disent « permission » ou « congé » (défaut : congé). */
  nature?: NatureConge;
  action: ActionCircuitConge;
  acteur: ActeurConge;
  demandeurId: string;
  /** `decideurPourStatutConge(statut, ctx)` calculé par l'appelant au moment de l'action. */
  decideur: DecideurConge | null;
  /** La date de début est atteinte (aujourd'hui >= début) : le demandeur n'annule plus (R9). */
  adebute?: boolean;
  /** L'acteur porte `pointage.annuler_conge` : il annule à tout moment (R9). */
  peutAnnulerApresDebut?: boolean;
}

/**
 * Effet sur les plages d'absence autorisée (R10) :
 *   - VALIDER : la demande est accordée, les plages de sa période deviennent définitives ;
 *   - SUPPRIMER_PLAGES : refus, modification demandée (O4, décision du 2026-10-19 : la protection ne joue que pendant l'attente du
 *     décideur) ou annulation. Les jours DÉJÀ PASSÉS restent couverts (la base tranche : voir `pointageCongeDb.ts`), sauf refus tardif avec
 *     la case « compter les jours passés » cochée (R11) ;
 *   - AUCUN : les plages provisoires restent (étape suivante, resoumission traitée à part).
 */
export type EffetTransitionConge = "VALIDER" | "SUPPRIMER_PLAGES" | "AUCUN";

export type ResultatTransitionConge =
  | {
      ok: true;
      statut: StatutCircuitConge;
      motif?: string;
      effet: EffetTransitionConge;
      /** L'approbation a été donnée par la RH/le DG à la place d'un responsable qui ne peut plus décider. */
      viaRepli?: boolean;
      /** L'étape franchie, pour l'historique et l'horodatage (`approuveParId` / `valideParId`). */
      etape?: "RESPONSABLE" | "RH";
    }
  | { ok: false; erreur: string };

/** Espaces de début et de fin retirés, suites d'espaces réduites à un seul. */
export function nettoyerMotifConge(motif: string): string {
  return motif.replace(/\s+/g, " ").trim();
}

function controlerMotif(motif: string, libelle: string): { ok: true; motif: string } | { ok: false; erreur: string } {
  const propre = nettoyerMotifConge(motif);
  if (propre.length < MOTIF_CONGE_MIN) {
    return { ok: false, erreur: `${libelle} doit contenir au moins ${MOTIF_CONGE_MIN} caractères.` };
  }
  if (propre.length > MOTIF_CONGE_MAX) {
    return { ok: false, erreur: `${libelle} ne doit pas dépasser ${MOTIF_CONGE_MAX} caractères.` };
  }
  return { ok: true, motif: propre };
}

const MESSAGE_STATUT: Partial<Record<StatutCircuitConge, string>> = {
  REJETEE: "Cette demande a déjà été rejetée.",
  ANNULEE: "Cette demande a déjà été annulée.",
  MODIFICATION_DEMANDEE: "Cette demande attend une modification du demandeur.",
  VALIDEE: "Cette demande est déjà validée.",
};

export const MESSAGE_ANNULATION_NON_AUTORISEE = "Vous n'avez pas l'autorisation d'annuler cette demande.";
export const MESSAGE_CONGE_COMMENCE: string = TEXTES_NATURE_CONGE.CONGE.dejaCommence;

/**
 * Transitions permises (une seule fonction, utilisée par les écrans pour griser un bouton ET par le serveur pour
 * refuser) :
 *   - approuver : étape en cours → étape suivante ; responsable → EN_ATTENTE_RH ; RH ou DG → VALIDEE (effet VALIDER) ;
 *     la RH qui remplace un responsable empêché termine directement (`viaRepli`) ;
 *   - rejeter / demander une modification : par le décideur de l'étape en cours, motif obligatoire ;
 *   - resoumettre : le demandeur seul, depuis MODIFICATION_DEMANDEE ;
 *   - annuler (R9) : le demandeur tant que la date de début n'est pas atteinte (demande en cours, à modifier ou validée) ;
 *     un compte qui porte `pointage.annuler_conge` (`peutAnnulerApresDebut`) à tout moment ; jamais une demande rejetée ou annulée.
 */
export function transitionConge(p: ParamsTransitionConge): ResultatTransitionConge {
  const { statut, action, acteur, demandeurId, decideur } = p;
  const estDemandeur = acteur.id === demandeurId;

  if (action.type === "RESOUMETTRE") {
    if (statut !== "MODIFICATION_DEMANDEE") {
      return { ok: false, erreur: "Seule une demande dont la modification a été demandée peut être renvoyée." };
    }
    if (!estDemandeur) return { ok: false, erreur: "Seul le demandeur peut renvoyer sa demande modifiée." };
    return { ok: true, statut: action.premierStatut, effet: "AUCUN" };
  }

  if (action.type === "ANNULER") {
    const motif = controlerMotif(action.motif, "Le motif d'annulation");
    if (!motif.ok) return motif;
    if (statut === "REJETEE" || statut === "ANNULEE") return { ok: false, erreur: MESSAGE_STATUT[statut]! };
    if (!p.peutAnnulerApresDebut) {
      if (!estDemandeur) return { ok: false, erreur: MESSAGE_ANNULATION_NON_AUTORISEE };
      if (p.adebute) return { ok: false, erreur: TEXTES_NATURE_CONGE[p.nature ?? "CONGE"].dejaCommence };
    }
    return { ok: true, statut: "ANNULEE", motif: motif.motif, effet: "SUPPRIMER_PLAGES" };
  }

  // Approuver / rejeter / demander une modification : le décideur de l'étape en cours, et lui seul.
  if (!STATUTS_CONGE_EN_ATTENTE.includes(statut)) {
    return { ok: false, erreur: MESSAGE_STATUT[statut] ?? "Cette demande n'attend plus de décision." };
  }
  const refus = refusDecideurConge(decideur, acteur, demandeurId);
  if (refus) return { ok: false, erreur: refus };
  const viaRepli = decideur !== null && decideur.type !== "RESPONSABLE" && statut === "EN_ATTENTE_RESPONSABLE";
  const etape: "RESPONSABLE" | "RH" = decideur?.type === "RESPONSABLE" ? "RESPONSABLE" : "RH";

  if (action.type === "APPROUVER") {
    // Le responsable envoie à la RH ; la RH (ou le DG en repli) valide.
    if (decideur?.type === "RESPONSABLE") return { ok: true, statut: "EN_ATTENTE_RH", effet: "AUCUN", etape };
    return { ok: true, statut: "VALIDEE", effet: "VALIDER", etape, ...(viaRepli ? { viaRepli: true } : {}) };
  }

  const motif = controlerMotif(action.motif, action.type === "REJETER" ? "Le motif du rejet" : "Le motif de la demande de modification");
  if (!motif.ok) return motif;
  const rejet = action.type === "REJETER";
  return {
    ok: true,
    statut: rejet ? "REJETEE" : "MODIFICATION_DEMANDEE",
    motif: motif.motif,
    effet: "SUPPRIMER_PLAGES",
    etape,
    ...(viaRepli ? { viaRepli: true } : {}),
  };
}

/**
 * Observation facultative de la RH, jointe à sa décision : réservée à l'étape RH (un responsable n'en écrit pas), 500 caractères
 * au plus, espaces nettoyés. `null` si vide.
 */
export function controlerObservationRH(brut: unknown, etape: "RESPONSABLE" | "RH" | undefined): { ok: true; texte: string | null } | { ok: false; erreur: string } {
  if (brut === undefined || brut === null) return { ok: true, texte: null };
  if (typeof brut !== "string") return { ok: false, erreur: "Observation invalide." };
  const texte = nettoyerMotifConge(brut);
  if (texte === "") return { ok: true, texte: null };
  if (etape !== "RH") return { ok: false, erreur: "L'observation est réservée à la RH, au moment de sa décision." };
  if (texte.length > OBSERVATION_RH_MAX) return { ok: false, erreur: `L'observation ne doit pas dépasser ${OBSERVATION_RH_MAX} caractères.` };
  return { ok: true, texte };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ce que chaque bouton peut faire (affichage grisé + phrase)
// ---------------------------------------------------------------------------------------------------------------------

export interface ActionsPossiblesConge {
  approuver: string | null;
  rejeter: string | null;
  demanderModification: string | null;
  resoumettre: string | null;
  annuler: string | null;
}

/**
 * Pour chaque action : `null` si l'acteur peut la faire maintenant, sinon la phrase du refus (la même que renverrait
 * le serveur). Les écrans grisent le bouton avec cette phrase au lieu de le masquer.
 */
export function actionsPossiblesConge(p: Omit<ParamsTransitionConge, "action">): ActionsPossiblesConge {
  const essayer = (action: ActionCircuitConge): string | null => {
    const r = transitionConge({ ...p, action });
    return r.ok ? null : r.erreur;
  };
  return {
    approuver: essayer({ type: "APPROUVER" }),
    rejeter: essayer({ type: "REJETER", motif: "motif de test" }),
    demanderModification: essayer({ type: "DEMANDER_MODIFICATION", motif: "motif de test" }),
    resoumettre: essayer({ type: "RESOUMETTRE", premierStatut: "EN_ATTENTE_RH" }),
    annuler: essayer({ type: "ANNULER", motif: "motif de test" }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Destinataires des notifications (ciblés : le décideur, jamais tous les porteurs d'une permission)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Comptes à prévenir quand une demande arrive à `statut` : le responsable désigné, ou la RH (tous ses comptes,
 * sauf le demandeur), ou à défaut le DG. Jamais le demandeur.
 */
export function destinatairesEtapeConge(statut: StatutCircuitConge, ctx: ContexteCircuitConge): string[] {
  const decideur = decideurPourStatutConge(statut, ctx);
  if (!decideur) return [];
  if (decideur.type === "RESPONSABLE") return [decideur.responsableId];
  return comptesDuNiveau({ niveau: decideur.type, demandeurId: ctx.demandeurId, comptesRH: ctx.comptesRH, comptesDG: ctx.comptesDG });
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et frise
// ---------------------------------------------------------------------------------------------------------------------

export const LIBELLE_STATUT_CONGE: Record<StatutCircuitConge, string> = {
  EN_ATTENTE_RESPONSABLE: "En attente du responsable",
  EN_ATTENTE_RH: "En attente de la RH",
  VALIDEE: "Validée",
  REJETEE: "Rejetée",
  ANNULEE: "Annulée",
  MODIFICATION_DEMANDEE: "Modification demandée",
};

export const LIBELLE_NATURE_CONGE: Record<NatureConge, string> = {
  CONGE: "Congé",
  PERMISSION_EXCEPTIONNELLE: "Permission exceptionnelle",
};

export const MESSAGE_PERMISSION_UN_SEUL_JOUR =
  "Une permission exceptionnelle porte sur une seule journée. Pour plusieurs jours, choisissez « Congé ».";

/** Une permission exceptionnelle tient dans la journée ; seul un congé couvre une plage de jours. `null` si la période convient. */
export function refusPeriodeSelonNature(nature: NatureConge, dateDebut: string, dateFin: string): string | null {
  return nature === "PERMISSION_EXCEPTIONNELLE" && dateFin !== dateDebut ? MESSAGE_PERMISSION_UN_SEUL_JOUR : null;
}

/** Actions d'historique (`HistoriqueEntry.entity = "DemandeConge"`). */
export const ACTION_HISTORIQUE_CONGE = {
  SOUMETTRE: "soumission",
  APPROUVER_RESPONSABLE: "approbation_responsable",
  ACCORDER: "accord_rh",
  ACCORDER_PAR_REPLI: "accord_par_repli",
  REJETER: "rejet",
  DEMANDER_MODIFICATION: "demande_modification",
  RESOUMETTRE: "resoumission",
  ANNULER: "annulation",
  /** Congé enregistré par la RH pour le salarié (aucun circuit). */
  SAISIE_RH: "saisie_rh",
  /** Refus après le début : choix de compter ou non les jours déjà passés comme absences (R11). */
  JOURS_PASSES: "jours_passes",
  RAPPEL: "rappel",
} as const;

export type EtatEtapeFrise = "faite" | "en_cours" | "a_venir" | "non_requise" | "interrompue";

export interface EtapeFrise {
  cle: "DEPOT" | "RESPONSABLE" | "RH" | "DECISION";
  libelle: string;
  etat: EtatEtapeFrise;
}

/**
 * Frise d'avancement : Dépôt → Responsable (ou « non requise ») → RH → Décision. Une demande rejetée, annulée ou en
 * attente de modification interrompt l'étape où elle se trouvait.
 */
export function friseConge(params: { statut: StatutCircuitConge; etapeResponsableRequise: boolean; nature: NatureConge }): EtapeFrise[] {
  const { statut, etapeResponsableRequise, nature } = params;
  const validee = statut === "VALIDEE";
  const interrompue = statut === "REJETEE" || statut === "ANNULEE" || statut === "MODIFICATION_DEMANDEE";
  const position = statut === "EN_ATTENTE_RESPONSABLE" ? 1 : statut === "EN_ATTENTE_RH" ? 2 : validee ? 3 : 0;

  const etat = (index: number, requise = true): EtatEtapeFrise => {
    if (!requise) return "non_requise";
    if (position === index) return "en_cours";
    if (position > index) return "faite";
    return interrompue ? "interrompue" : "a_venir";
  };

  return [
    { cle: "DEPOT", libelle: "Dépôt", etat: "faite" },
    { cle: "RESPONSABLE", libelle: "Responsable du service", etat: etat(1, etapeResponsableRequise) },
    { cle: "RH", libelle: "RH", etat: etat(2) },
    { cle: "DECISION", libelle: TEXTES_NATURE_CONGE[nature].valide, etat: validee ? "faite" : interrompue ? "interrompue" : "a_venir" },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellé d'un jour couvert par une plage de congé (Pointage, reporting, « Mon équipe ») : UNE seule règle
// ---------------------------------------------------------------------------------------------------------------------

export type EtatPlageConge = "EN_CONGE" | "EN_ATTENTE" | "PROTEGE";

export const LIBELLE_ETAT_PLAGE_CONGE: Record<EtatPlageConge, string> = {
  EN_CONGE: "En congé",
  EN_ATTENTE: "Congé en attente de validation",
  PROTEGE: "Non compté absent (demande non validée à temps)",
};

/**
 * État d'un jour couvert par une plage de congé. Le champ `provisoire` ne suffit pas : une plage provisoire peut rester sur un
 * jour passé d'une demande refusée (case « compter les jours passés » décochée), annulée, à modifier, ou d'une ancienne période
 * renvoyée. Le jour n'est jamais une absence, mais ce n'est pas un congé validé.
 *   - plage définitive : congé validé (ou saisi par la RH), y compris les jours vécus d'un congé annulé après son début ;
 *   - plage provisoire d'une demande qui attend une décision : en attente ;
 *   - toute autre plage provisoire : jour protégé.
 */
export function etatPlageConge(p: { provisoire: boolean; statutDemande: StatutCircuitConge }): EtatPlageConge {
  if (!p.provisoire) return "EN_CONGE";
  return STATUTS_CONGE_EN_ATTENTE.includes(p.statutDemande) ? "EN_ATTENTE" : "PROTEGE";
}

// ---------------------------------------------------------------------------------------------------------------------
// Qui peut consulter une demande (page de détail)
// ---------------------------------------------------------------------------------------------------------------------

/** Permissions de consultation de toutes les demandes (RH, DG en lecture). */
export const PERMISSIONS_CONSULTATION_CONGE: readonly string[] = [POINTAGE_PERM.validerConge, POINTAGE_PERM.consulterConges];

/**
 * Le demandeur, le responsable ACTUEL de son service, les comptes RH et ceux qui consultent tout.
 * `permissions` : celles du compte (rôle et délégations : consulter n'engage rien).
 */
export function peutConsulterConge(p: {
  acteurId: string;
  demandeurId: string;
  responsableDuServiceId: string | null;
  permissions: readonly string[];
}): boolean {
  if (p.acteurId === p.demandeurId) return true;
  if (p.responsableDuServiceId !== null && p.responsableDuServiceId === p.acteurId) return true;
  return PERMISSIONS_CONSULTATION_CONGE.some((k) => p.permissions.includes(k));
}
