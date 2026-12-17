import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { comptesCouvertsParAbsence, horairesJournee } from "./circuitReorientationAbsence";
import { utilisateursCouvertsParAbsence } from "./pointageAbsence";
import { horairesPointage } from "./pointage-utils";

// Fusion Pointage/Congés, lot 2.5 : la Trésorerie a sa copie de la règle « journée couverte par une absence autorisée ». Ce test la compare à
// la règle d'origine du Pointage sur beaucoup de cas : toute divergence échoue ici, au lieu de dériver en silence.

const H = { heureDebutMatin: "07:45", heureFinApresMidi: "16:45" };
const p = (userId: string, heureDebut: string, heureFin: string) => ({ userId, heureDebut, heureFin });

describe("copie Trésorerie de la journée couverte par une absence", () => {
  it("horaires par défaut identiques à ceux du Pointage, et paramétrage prioritaire", () => {
    expect(horairesJournee(null)).toEqual({ heureDebutMatin: horairesPointage(null).heureDebutMatin, heureFinApresMidi: horairesPointage(null).heureFinApresMidi });
    expect(horairesJournee({ heureDebutMatin: "08:00", heureFinApresMidi: "17:00" })).toEqual({ heureDebutMatin: "08:00", heureFinApresMidi: "17:00" });
    expect(horairesJournee({ heureDebutMatin: "", heureFinApresMidi: undefined })).toEqual(H);
  });

  const HEURES = ["00:00", "07:00", "07:45", "08:00", "10:00", "12:00", "13:00", "16:44", "16:45", "17:00", "23:59"];
  it("même verdict que la règle du Pointage pour toutes les plages simples et pour des paires de plages", () => {
    const simples = HEURES.flatMap((d) => HEURES.map((f) => [d, f] as const));
    let comparaisons = 0;
    for (const [d, f] of simples) {
      expect(comptesCouvertsParAbsence([p("u", d, f)], H).has("u"), `${d}-${f}`).toBe(utilisateursCouvertsParAbsence([p("u", d, f)], H).has("u"));
      comparaisons++;
    }
    for (const [d1, f1] of [["07:45", "12:00"], ["00:00", "10:00"], ["13:00", "16:45"]] as const) {
      for (const [d2, f2] of [["12:00", "16:45"], ["10:00", "23:59"], ["12:01", "16:45"], ["07:45", "13:00"]] as const) {
        const plages = [p("u", d1, f1), p("u", d2, f2)];
        expect(comptesCouvertsParAbsence(plages, H).has("u"), `${d1}-${f1} + ${d2}-${f2}`).toBe(utilisateursCouvertsParAbsence(plages, H).has("u"));
        comparaisons++;
      }
    }
    expect(comparaisons).toBeGreaterThan(120);
  });

  it("chaque compte est jugé avec SES plages (une plage d'un autre compte ne couvre pas)", () => {
    const plages = [p("a", "00:00", "23:59"), p("b", "07:45", "12:00")];
    expect([...comptesCouvertsParAbsence(plages, H)]).toEqual(["a"]);
    expect([...utilisateursCouvertsParAbsence(plages, H)]).toEqual(["a"]);
  });
});

describe("indépendance Trésorerie ↔ Pointage (règle du lot 2.5)", () => {
  const src = path.resolve(__dirname);
  const fichiers = readdirSync(src).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const importsDe = (f: string) => [...readFileSync(path.join(src, f), "utf8").matchAll(/from\s+"\.\/([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);

  // Fichiers du module Pointage (congés compris) et de la Trésorerie, par leur nom (convention du projet : un préfixe par domaine).
  const estPointage = (n: string) =>
    /^(pointage|justificationPointage|circuitConge|conges|equipe|planificateur|relances|jourNonOuvre|decideurJustification|clotureInitiale|absences)/.test(n);
  const estTresorerie = (n: string) =>
    /^(circuitDemande|circuitReorientation|circuitReprise|circuitEvenements|circuitNotifications|circuitLignes|tresorerie|budgets|regularisation|reglement|retourExterne|retourNul|reportingArbre|reportingDemande|clotureDemande|etatArticles|parcoursArticle|decisionArticles|categorisationObligatoire|soumissionDG|beneficiaireArticles|dateLivraisonArticle|motifLigne|motifReglement|motifEchange)/.test(n);

  it("la liste des fichiers repérés est vraisemblable (le test ne passe pas à vide)", () => {
    const noms = fichiers.map((f) => f.replace(/\.ts$/, ""));
    expect(noms.filter(estPointage).length).toBeGreaterThan(10);
    expect(noms.filter(estTresorerie).length).toBeGreaterThan(15);
  });

  it("aucun fichier de la Trésorerie n'importe un fichier du Pointage", () => {
    const fautes: string[] = [];
    for (const f of fichiers) {
      const nom = f.replace(/\.ts$/, "");
      if (!estTresorerie(nom)) continue;
      for (const i of importsDe(f)) if (estPointage(i)) fautes.push(`${f} → ${i}`);
    }
    expect(fautes).toEqual([]);
  });

  it("aucun fichier du Pointage n'importe un fichier de la Trésorerie (le repli DG lit une permission en littéral, sans import)", () => {
    const fautes: string[] = [];
    for (const f of fichiers) {
      const nom = f.replace(/\.ts$/, "");
      if (!estPointage(nom)) continue;
      for (const i of importsDe(f)) if (estTresorerie(i)) fautes.push(`${f} → ${i}`);
    }
    expect(fautes).toEqual([]);
  });
});
