// Vérification avant mise en service de Gestion Compta (GC-11 11c, registre C-119, C-120). LECTURE SEULE : rien n'est modifié, et
// la vérification ne bloque pas la mise en service (elle constate). Calcul des états PUR (`evaluerMiseEnServiceCpt`), chargement
// à part. Module indépendant : seule l'infrastructure générique du portail est utilisée.

import { estCompteDeTest } from "./comptesDeTest";
import { tauxTcaEnVigueur, type BrancheCpt, type NatureContratCpt, type TauxTcaLigne } from "./cptReferentiels";
import { chargerTauxTcaCpt } from "./cptTaxeDb";
import type { PrismaClient } from "./generated/prisma/client";

/**
 * Questions RFCRH sans réponse définitive (docs/compta-questions-rfcrh.md) : les « réponses provisoires » en font partie.
 * Les documents ne sont pas dans l'image : la liste est recopiée ici et `cptVerificationService.test.ts` échoue si elle diffère
 * du document.
 */
export const QUESTIONS_RFCRH_REPONDUES_CPT: readonly string[] = ["Q4", "E1"];
export const QUESTIONS_RFCRH_OUVERTES_CPT: readonly string[] = [
  "Q5", "Q3 bis", "Q7", "Q8", "Q9", "Q30", "Q31", "Q32", "Q33", "Q34", "Q43", "Q15", "Q11", "Q16", "Q40", "Q41", "Q42", "Q17", "Q18",
  "Q19", "Q20", "Q21", "Q22", "Q23", "Q24", "Q25", "Q26", "Q27", "Q45", "Q46", "Q47", "Q48", "Q49", "Q50", "Q51", "Q52", "Q53", "Q54",
  "Q55", "Q56", "Q57", "Q58", "Q59", "Q60", "Q61", "Q62", "Q63", "Q64", "Q65", "Q66", "Q35", "Q36", "Q37", "Q38", "Q39", "Q10", "Q12",
  "Q13", "Q14", "Q67", "Q68", "Q69", "Q70", "Q71",
];

const NATURES: readonly { cle: NatureContratCpt; libelle: string }[] = [
  { cle: "INDIVIDUEL", libelle: "individuel" },
  { cle: "GROUPE", libelle: "groupe" },
];

export interface CompteVerifieCpt {
  nom: string;
  email: string;
  /** Permissions du RÔLE du compte (le module n'est pas délégable). */
  permissions: readonly string[];
}

export interface DonneesVerificationCpt {
  /** Comptes ACTIFS du portail. */
  comptes: readonly CompteVerifieCpt[];
  produitsActifs: readonly { code: string; libelle: string; branche: BrancheCpt }[];
  taux: readonly TauxTcaLigne[];
  /** AAAA-MM-JJ. */
  aujourdHui: string;
  moisClotures: readonly string[];
  questionsOuvertes: readonly string[];
}

export type EtatPointCpt = "PRET" | "A_COMPLETER";

export interface PointVerificationCpt {
  code: string;
  titre: string;
  etat: EtatPointCpt;
  constat: string;
  details: string[];
}

export function evaluerMiseEnServiceCpt(d: DonneesVerificationCpt): PointVerificationCpt[] {
  // Les comptes de test ne comptent jamais comme porteurs : ils doivent être désactivés avant l'ouverture (C-119).
  const reels = d.comptes.filter((c) => !estCompteDeTest(c.email));
  const porteurs = (permission: string, sans?: string) =>
    reels.filter((c) => c.permissions.includes(permission) && (!sans || !c.permissions.includes(sans)));
  const nommer = (liste: readonly CompteVerifieCpt[]) => liste.map((c) => `${c.nom} (${c.email})`);
  const pointPorteurs = (code: string, titre: string, liste: CompteVerifieCpt[], minimum: number): PointVerificationCpt => ({
    code,
    titre,
    etat: liste.length >= minimum ? "PRET" : "A_COMPLETER",
    constat: `${liste.length} compte(s) actif(s) hors comptes de test, ${minimum} au minimum.`,
    details: nommer(liste),
  });

  const tests = d.comptes.filter((c) => estCompteDeTest(c.email));

  const enVigueur = d.taux.filter((t) => t.dateEffet <= d.aujourdHui);
  const sansTaux: string[] = [];
  for (const p of d.produitsActifs) {
    const manquantes = NATURES.filter(
      (n) => !tauxTcaEnVigueur(d.taux, { branche: p.branche, produitCode: p.code, natureContrat: n.cle, date: d.aujourdHui })
    );
    if (manquantes.length > 0) sansTaux.push(`${p.code} — ${p.libelle} : aucun taux pour un contrat ${manquantes.map((n) => n.libelle).join(" ni ")}`);
  }
  const tauxPret = enVigueur.length > 0 && d.produitsActifs.length > 0 && sansTaux.length === 0;

  return [
    pointPorteurs("reglement", "Au moins deux comptes peuvent régler un partenaire", porteurs("cpt.regler_partenaire"), 2),
    pointPorteurs(
      "annulation",
      "Un compte peut annuler un rattachement validé sans être validateur",
      porteurs("cpt.annuler_rattachement", "cpt.valider_rattachement"),
      1
    ),
    pointPorteurs("anomalies", "Un compte peut traiter les anomalies", porteurs("cpt.traiter_anomalie"), 1),
    pointPorteurs("cloture", "Un compte peut clôturer un mois", porteurs("cpt.cloturer_periode"), 1),
    {
      code: "comptes-test",
      titre: "Les comptes de test sont désactivés",
      etat: tests.length === 0 ? "PRET" : "A_COMPLETER",
      constat: tests.length === 0 ? "Aucun compte de test actif." : `${tests.length} compte(s) de test encore actif(s) : les désactiver (jamais les supprimer).`,
      details: nommer(tests),
    },
    {
      code: "signature",
      titre: "Signature des validations (D5)",
      etat: "A_COMPLETER",
      constat: "Non branchée : les validations, déclarations, règlements et clôtures sont tracés dans l'audit, sans signature.",
      details: [],
    },
    {
      code: "taux",
      titre: "Des taux de taxe sont en vigueur pour chaque produit actif",
      etat: tauxPret ? "PRET" : "A_COMPLETER",
      constat: `${enVigueur.length} taux en vigueur, ${d.produitsActifs.length} produit(s) actif(s), ${sansTaux.length} produit(s) sans taux. Un taux saisi sur le contrat n'est pas compté ici.`,
      details: sansTaux,
    },
    {
      code: "periodes",
      titre: "Aucun mois n'est clôturé (pas de clôture avant la reprise des données)",
      etat: d.moisClotures.length === 0 ? "PRET" : "A_COMPLETER",
      constat:
        d.moisClotures.length === 0
          ? "Aucun mois clôturé."
          : "Un mois clôturé ferme aussi tous les mois antérieurs : les données antérieures ne pourront plus être reprises à leur date.",
      details: d.moisClotures.map((m) => m.slice(0, 7)),
    },
    {
      code: "questions",
      titre: "Questions au Responsable Finances encore ouvertes",
      etat: d.questionsOuvertes.length === 0 ? "PRET" : "A_COMPLETER",
      constat: `${d.questionsOuvertes.length} question(s) sans réponse définitive (les réponses provisoires comprises).`,
      details: d.questionsOuvertes.length === 0 ? [] : [d.questionsOuvertes.join(", ")],
    },
  ];
}

export async function chargerVerificationServiceCpt(db: PrismaClient, aujourdHui: string): Promise<DonneesVerificationCpt> {
  const [utilisateurs, produits, taux, periodes] = await Promise.all([
    db.user.findMany({
      where: { isActive: true },
      select: { fullName: true, email: true, role: { select: { permissions: { select: { permission: { select: { key: true } } } } } } },
      orderBy: { fullName: "asc" },
    }),
    db.cptProduit.findMany({ where: { actif: true }, select: { code: true, libelle: true, branche: true }, orderBy: { code: "asc" } }),
    chargerTauxTcaCpt(db),
    db.cptPeriode.findMany({ where: { statut: "CLOTUREE" }, select: { mois: true }, orderBy: { mois: "asc" } }),
  ]);
  return {
    comptes: utilisateurs.map((u) => ({ nom: u.fullName, email: u.email, permissions: u.role.permissions.map((p) => p.permission.key) })),
    produitsActifs: produits.map((p) => ({ code: p.code, libelle: p.libelle, branche: p.branche as BrancheCpt })),
    taux,
    aujourdHui,
    moisClotures: periodes.map((p) => p.mois.toISOString().slice(0, 10)),
    questionsOuvertes: QUESTIONS_RFCRH_OUVERTES_CPT,
  };
}
