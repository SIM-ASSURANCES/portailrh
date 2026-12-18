// Pointage (Congés compris) — NOYAU COMMUN du circuit de décision (fusion, lot 2.1). Logique PURE : aucun accès base, aucun envoi.
//
// La chaîne « responsable du service → RH → DG » existait en deux exemplaires (justifications de retard : `justificationPointage.ts` ;
// congés : `pointageConge.ts`). Elle est ici une seule fois. Les deux moteurs gardent leurs statuts, leurs transitions, leurs libellés et
// LEURS MESSAGES mot pour mot, et lui délèguent seulement la résolution du décideur et le refus d'un acteur.
//
// Deux paramètres, jamais deux copies de la règle :
//   - la permission de l'étape RH (décision D3 : deux permissions « RH » conservées, `pointage.corriger_pointage` pour les justifications,
//     `pointage.valider_conge` pour les congés) ;
//   - le repli sur le DG (décision D4) : UNE constante, `PERMISSION_DG_REPLI`.
//
// EXCEPTION DOCUMENTÉE à l'indépendance des modules : le repli sur le DG lit la permission `treso.decider_dg` (l'étape DG du circuit des
// demandes), faute d'une permission « DG » propre au Pointage. C'est la seule référence à un autre module de ce fichier, en littéral
// (aucun import de Trésorerie) ; un test d'indépendance la fixe. Pour retirer ce lien : changer cette constante, et elle seule.
//
// Le droit de décider se lit sur le RÔLE (`rolePermissions`), jamais sur une délégation : ces permissions ne sont pas délégables.

/** Permission qui désigne le DG, dernier recours de la décision. Donnée au seul rôle DG ; jamais délégable. */
export const PERMISSION_DG_REPLI = "treso.decider_dg";

/**
 * Service du demandeur tel que lu au moment de l'action (`null` : aucun service). `responsableActif` : le responsable peut décider
 * (`responsableUtilisable` : compte actif ET permission `pointage.decider_equipe`).
 */
export interface ServiceCollaborateur {
  name: string;
  responsableId: string | null;
  responsableActif: boolean;
}

/** Le responsable lu avec `SELECT_RESPONSABLE_CIRCUIT` peut-il décider : compte actif dont le RÔLE porte la permission. */
export function responsableUtilisable(
  responsable: { isActive: boolean; role: { permissions: readonly unknown[] } } | null | undefined
): boolean {
  return !!responsable && responsable.isActive && responsable.role.permissions.length > 0;
}

/** Pourquoi l'étape « responsable » n'a pas de sens : la RH (ou, à défaut, le DG) décide à sa place. */
export type RaisonEtapeResponsableNonRequise = "SANS_SERVICE" | "SANS_RESPONSABLE" | "EST_RESPONSABLE" | "RESPONSABLE_INACTIF";

export type EtapeResponsable =
  | { requise: true; responsableId: string }
  | { requise: false; raison: RaisonEtapeResponsableNonRequise };

/**
 * Étape « responsable » : le responsable ACTUEL du service, tant qu'il est un autre compte que le demandeur et qu'il est actif. Ordre des
 * raisons (il décide laquelle est annoncée) : pas de service, pas de responsable, le demandeur EST le responsable, responsable désactivé.
 */
export function resoudreEtapeResponsableRh(demandeurId: string, service: ServiceCollaborateur | null): EtapeResponsable {
  if (!service) return { requise: false, raison: "SANS_SERVICE" };
  if (!service.responsableId) return { requise: false, raison: "SANS_RESPONSABLE" };
  if (service.responsableId === demandeurId) return { requise: false, raison: "EST_RESPONSABLE" };
  if (!service.responsableActif) return { requise: false, raison: "RESPONSABLE_INACTIF" };
  return { requise: true, responsableId: service.responsableId };
}

/** Qui décide à l'étape RH : la RH, à défaut le DG, à défaut personne. */
export type NiveauRH = "RH" | "DG" | "AUCUN";

/**
 * Niveau qui décide quand le responsable ne décide pas : la RH s'il existe un compte RH actif AUTRE que le demandeur ; sinon le DG
 * (D4) ; sinon personne.
 * `comptesDG` absent : le DG est supposé disponible (les justifications de retard n'ont jamais refusé un dépôt faute de DG ; elles
 * retombent sur lui sans le chercher). Les congés, eux, le fournissent et refusent le dépôt si personne ne peut décider.
 */
export function resoudreNiveauRH(params: {
  demandeurId: string;
  comptesRH: readonly string[];
  comptesDG?: readonly string[];
}): NiveauRH {
  const { demandeurId, comptesRH, comptesDG } = params;
  if (comptesRH.some((id) => id !== demandeurId)) return "RH";
  if (comptesDG === undefined || comptesDG.some((id) => id !== demandeurId)) return "DG";
  return "AUCUN";
}

/** Décideur d'une étape, quel que soit le module. */
export type DecideurCommun = { type: "RESPONSABLE"; responsableId: string } | { type: "RH" } | { type: "DG" };

/** Compte qui agit : son identifiant et les permissions de son RÔLE (jamais celles reçues par délégation). */
export interface ActeurDecisionRh {
  id: string;
  rolePermissions: readonly string[];
}

/** Les quatre messages de refus de chaque moteur (mot pour mot ceux qu'il affichait avant la fusion). */
export interface MessagesRefusCircuit {
  propre: string;
  reserveResponsable: string;
  reserveRH: string;
  reserveDG: string;
}

/**
 * Raison du refus si `acteur` ne peut pas décider à cette étape, `null` s'il le peut. Le demandeur ne décide jamais, même porteur de la
 * permission RH ; recalculée à chaque action (un changement de responsable prend effet immédiatement).
 */
export function refusActeurSurDecideur(params: {
  decideur: DecideurCommun;
  acteur: ActeurDecisionRh;
  demandeurId: string;
  permissionRH: string;
  messages: MessagesRefusCircuit;
}): string | null {
  const { decideur, acteur, demandeurId, permissionRH, messages } = params;
  if (acteur.id === demandeurId) return messages.propre;
  switch (decideur.type) {
    case "RESPONSABLE":
      return acteur.id === decideur.responsableId ? null : messages.reserveResponsable;
    case "RH":
      return acteur.rolePermissions.includes(permissionRH) ? null : messages.reserveRH;
    case "DG":
      return acteur.rolePermissions.includes(PERMISSION_DG_REPLI) ? null : messages.reserveDG;
  }
}

/** Permission que doit porter un compte pour être prévenu à ce niveau (la RH selon `permissionRH`, le DG selon le repli). */
export function permissionDuNiveau(niveau: "RH" | "DG", permissionRH: string): string {
  return niveau === "DG" ? PERMISSION_DG_REPLI : permissionRH;
}

/** Comptes à prévenir quand la décision revient à la RH ou au DG : tous leurs comptes, jamais le demandeur. */
export function comptesDuNiveau(params: {
  niveau: NiveauRH;
  demandeurId: string;
  comptesRH: readonly string[];
  comptesDG: readonly string[];
}): string[] {
  const source = params.niveau === "RH" ? params.comptesRH : params.niveau === "DG" ? params.comptesDG : [];
  return source.filter((id) => id !== params.demandeurId);
}
