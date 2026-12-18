import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  evaluerMiseEnServiceCpt,
  QUESTIONS_RFCRH_OUVERTES_CPT,
  QUESTIONS_RFCRH_REPONDUES_CPT,
  type DonneesVerificationCpt,
} from "./cptVerificationService";

const compte = (nom: string, permissions: string[], email = `${nom}@sim.test`) => ({ nom, email, permissions });

const PRET: DonneesVerificationCpt = {
  comptes: [
    compte("rfcrh", ["cpt.regler_partenaire", "cpt.valider_rattachement", "cpt.traiter_anomalie", "cpt.cloturer_periode"]),
    compte("direction", ["cpt.regler_partenaire", "cpt.annuler_rattachement"]),
  ],
  produitsActifs: [{ code: "P1", libelle: "Produit 1", branche: "ACCIDENTS" }],
  taux: [{ id: "t", branche: "ACCIDENTS", produitCode: null, natureContrat: null, taux: "0.072500", dateEffet: "2026-01-01" }],
  aujourdHui: "2026-12-03",
  moisClotures: [],
  questionsOuvertes: [],
};

const etats = (d: DonneesVerificationCpt) => Object.fromEntries(evaluerMiseEnServiceCpt(d).map((p) => [p.code, p.etat]));

describe("vérification avant mise en service de Gestion Compta", () => {
  it("tout est prêt sauf la signature, non branchée", () => {
    expect(etats(PRET)).toEqual({
      reglement: "PRET",
      annulation: "PRET",
      anomalies: "PRET",
      cloture: "PRET",
      "comptes-test": "PRET",
      signature: "A_COMPLETER",
      taux: "PRET",
      periodes: "PRET",
      questions: "PRET",
    });
  });

  it("un seul compte qui règle, et un annulateur qui est aussi validateur : à compléter", () => {
    const d = { ...PRET, comptes: [compte("rfcrh", ["cpt.regler_partenaire", "cpt.valider_rattachement", "cpt.annuler_rattachement"])] };
    expect(etats(d)).toMatchObject({ reglement: "A_COMPLETER", annulation: "A_COMPLETER", anomalies: "A_COMPLETER", cloture: "A_COMPLETER" });
  });

  it("un compte de test actif est signalé et ne compte pas comme porteur", () => {
    const d = { ...PRET, comptes: [PRET.comptes[0], compte("essai", ["cpt.regler_partenaire", "cpt.annuler_rattachement"], "essai@simassurances.test")] };
    const points = evaluerMiseEnServiceCpt(d);
    expect(etats(d)).toMatchObject({ "comptes-test": "A_COMPLETER", reglement: "A_COMPLETER", annulation: "A_COMPLETER" });
    expect(points.find((p) => p.code === "comptes-test")!.details).toEqual(["essai (essai@simassurances.test)"]);
  });

  it("taux : aucun, à venir, ou limité à une nature : à compléter, produit nommé", () => {
    expect(etats({ ...PRET, taux: [] }).taux).toBe("A_COMPLETER");
    expect(etats({ ...PRET, taux: [{ ...PRET.taux[0], dateEffet: "2027-01-01" }] }).taux).toBe("A_COMPLETER");
    expect(etats({ ...PRET, produitsActifs: [] }).taux).toBe("A_COMPLETER");
    const point = evaluerMiseEnServiceCpt({ ...PRET, taux: [{ ...PRET.taux[0], natureContrat: "GROUPE" }] }).find((p) => p.code === "taux")!;
    expect(point.etat).toBe("A_COMPLETER");
    expect(point.details).toEqual(["P1 — Produit 1 : aucun taux pour un contrat individuel"]);
  });

  it("un mois clôturé et des questions ouvertes sont signalés", () => {
    const d = { ...PRET, moisClotures: ["2026-01-01"], questionsOuvertes: ["Q8", "Q13"] };
    expect(etats(d)).toMatchObject({ periodes: "A_COMPLETER", questions: "A_COMPLETER" });
    expect(evaluerMiseEnServiceCpt(d).find((p) => p.code === "questions")!.constat).toContain("2 question(s)");
  });

  it("la liste des questions ouvertes est celle du document, moins les questions répondues", () => {
    const doc = readFileSync(path.resolve(__dirname, "../../docs/compta-questions-rfcrh.md"), "utf8");
    const dansLeDocument = [...doc.matchAll(/^\| \*\*(Q\d+(?: bis)?|E\d+)\*\* \|/gm)].map((m) => m[1]);
    expect(new Set(dansLeDocument).size).toBe(dansLeDocument.length);
    expect([...QUESTIONS_RFCRH_OUVERTES_CPT, ...QUESTIONS_RFCRH_REPONDUES_CPT].sort()).toEqual([...dansLeDocument].sort());
  });
});
