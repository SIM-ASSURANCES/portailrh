import { describe, expect, it } from "vitest";

import { construireDefinitionReleve, proposerFormatReleve } from "./cptFormatApercu";

const ENTETES_WAVE = ["Horodatage", "Identifiant de transaction", "Type de transaction", "Montant brut", "Frais", "Montant net", "Contrepartie", "Colonne inutile"];
const ECHANTILLON = [["2026-08-03 10:15:00", "T_ABC1234567", "merchant_payment", "2500", "25", "2475", "Awa", "x"]];

describe("relevé : proposition et construction du format", () => {
  it("suggère les champs d'un relevé Wave et devine la date ISO", () => {
    const p = proposerFormatReleve(ENTETES_WAVE, ECHANTILLON);
    const champs = Object.fromEntries(p.colonnes.map((c) => [c.entete, c.champ]));
    expect(champs["Horodatage"]).toBe("dateValeur");
    expect(champs["Identifiant de transaction"]).toBe("reference");
    expect(champs["Montant brut"]).toBe("montant");
    expect(champs["Frais"]).toBe("frais");
    expect(champs["Montant net"]).toBe("net");
    expect(champs["Colonne inutile"]).toBeNull();
    expect(p.colonnes[0].formatDate).toBe("AAAA-MM-JJ");
    expect(p.champsObligatoiresManquants).toEqual([]);
  });

  it("signale l'absence de montant", () => {
    const p = proposerFormatReleve(["Date", "Référence"], [["2026-08-03", "R1"]]);
    expect(p.champsObligatoiresManquants.join(" ")).toMatch(/Montant/);
  });

  it("construit un format valide (crédit et débit, date JJ/MM/AAAA)", () => {
    const r = construireDefinitionReleve(2, [
      { entete: "Date de valeur", champ: "dateValeur", formatDate: "JJ/MM/AAAA" },
      { entete: "Référence", champ: "reference" },
      { entete: "Débit", champ: "debit" },
      { entete: "Crédit", champ: "credit" },
      { entete: "Autre", champ: null },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.definition.ligneEntete).toBe(2);
      expect(r.definition.colonnes).toHaveLength(4);
    }
  });

  it("refuse : date sans ordre, montant absent, champ en double, champ de bordereau", () => {
    expect(construireDefinitionReleve(1, [{ entete: "D", champ: "dateValeur" }, { entete: "R", champ: "reference" }, { entete: "M", champ: "montant" }]).ok).toBe(false);
    const sansMontant = construireDefinitionReleve(1, [{ entete: "D", champ: "dateValeur", formatDate: "AAAA-MM-JJ" }, { entete: "R", champ: "reference" }]);
    expect(sansMontant.ok).toBe(false);
    if (!sansMontant.ok) expect(sansMontant.erreurs.join(" ")).toMatch(/montant/i);
    const double = construireDefinitionReleve(1, [{ entete: "A", champ: "reference" }, { entete: "B", champ: "reference" }]);
    expect(double.ok).toBe(false);
    const intrus = construireDefinitionReleve(1, [{ entete: "P", champ: "numPolice" }]);
    expect(intrus.ok).toBe(false);
  });
});
