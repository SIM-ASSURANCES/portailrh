import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  decompteSauvegardeCpt,
  empreinteSauvegardeCpt,
  messageDejaEnServiceCpt,
  TABLE_PARTIELLE_CPT,
  TABLES_CONSERVEES_CPT,
  TABLES_REMISE_A_ZERO_CPT,
} from "./cptMiseEnService";

const schema = readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf8").replace(/\r\n/g, "\n");
const modeles = new Map([...schema.matchAll(/^model (Cpt\w+) \{\n([\s\S]*?)^\}/gm)].map((m) => [m[1], m[2]]));
/** Modèles `Cpt*` visés par une clé étrangère de ce modèle. */
const parents = (modele: string) =>
  [...modeles.get(modele)!.matchAll(/^\s*\w+\s+(Cpt\w+)\??\s+@relation\([^)]*fields:/gm)].map((m) => m[1]);

describe("remise à zéro de Gestion Compta : classement des tables", () => {
  const effacees: readonly string[] = TABLES_REMISE_A_ZERO_CPT;
  const conservees: readonly string[] = TABLES_CONSERVEES_CPT;

  it("classe chaque modèle Cpt du schéma une fois et une seule", () => {
    const classes = [...effacees, ...conservees, TABLE_PARTIELLE_CPT.table];
    expect(new Set(classes).size).toBe(classes.length);
    expect([...classes].sort()).toEqual([...modeles.keys()].sort());
  });

  it("ne vide aucun référentiel ni paramétrage", () => {
    for (const t of ["CptPartenaire", "CptClient", "CptProduit", "CptTauxTca", "CptConvention", "CptCompte", "CptFormatImport", "CptParametre"]) {
      expect(conservees).toContain(t);
    }
  });

  it("aucune table conservée ne référence une table vidée (sinon le TRUNCATE sans CASCADE échouerait)", () => {
    for (const modele of conservees) expect(parents(modele).filter((p) => effacees.includes(p)), modele).toEqual([]);
  });

  it("la lecture des relations du schéma fonctionne", () => {
    expect(parents("CptEcheance")).toContain("CptContrat");
    expect(parents("CptConvention")).toContain("CptPartenaire");
  });
});

describe("sauvegarde avant mise en service", () => {
  const jeux = { CptContrat: ['{"id": "a"}'], CptAudit: [] };

  it("l'empreinte ne dépend pas de l'ordre des tables et change avec une ligne", () => {
    expect(empreinteSauvegardeCpt({ CptAudit: [], CptContrat: ['{"id": "a"}'] })).toBe(empreinteSauvegardeCpt(jeux));
    expect(empreinteSauvegardeCpt({ ...jeux, CptContrat: ['{"id": "b"}'] })).not.toBe(empreinteSauvegardeCpt(jeux));
    expect(empreinteSauvegardeCpt({ ...jeux, CptAudit: ["{}"] })).not.toBe(empreinteSauvegardeCpt(jeux));
  });

  it("décompte les lignes par table", () => {
    expect(decompteSauvegardeCpt(jeux)).toEqual({ CptContrat: 1, CptAudit: 0 });
  });

  it("dit depuis quand le module est en service", () => {
    expect(messageDejaEnServiceCpt(new Date("2026-12-03T10:00:00Z"), "DG Test")).toContain("depuis le 03/12/2026 (DG Test)");
  });
});
