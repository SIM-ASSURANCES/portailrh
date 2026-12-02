import { describe, expect, it } from "vitest";

import {
  anomalieDansFiltresCpt,
  cleFaitCpt,
  faitsOuvertsCpt,
  LIBELLE_DETECTION_CPT,
  lireFiltresAnomaliesCpt,
  lireMotifAnomalieCpt,
  requeteAnomaliesCpt,
  tranchesParTypeCpt,
  TYPES_DETECTION_CPT,
} from "./cptDetection";

const c = (n: number) => BigInt(n) * BigInt(100);

describe("Anomalies — chaque détection et chaque double comptage a un type et un libellé", () => {
  it("les trois doubles comptages connus, la remise non retrouvée, la taxe et les listes du plan sont couverts", () => {
    for (const t of ["DOUBLE_COMPTAGE_COMPTES", "PIECE_CAISSE_LIGNE_DOUBLE", "REMISE_LIGNE_DOUTEUSE", "REMISE_NON_RETROUVEE", "REFERENCE_MULTIPLE", "TAXE_A_REGULARISER", "TAUX_MANQUANT", "CONTRAT_PAYE_SANS_ENCAISSEMENT", "ENCAISSEMENT_SANS_CONTRAT"] as const) {
      expect(TYPES_DETECTION_CPT).toContain(t);
      expect(LIBELLE_DETECTION_CPT[t].length).toBeGreaterThan(5);
    }
    expect(new Set(TYPES_DETECTION_CPT).size).toBe(TYPES_DETECTION_CPT.length);
  });
});

describe("Anomalies — une anomalie traitée ne revient pas pour le même fait, revient pour un fait différent", () => {
  const traitees = (cle: string) => new Set([cle]);

  it("encaissement sans contrat : même reste traité, autre reste = autre fait", () => {
    const avant = cleFaitCpt.encaissementSansContrat("e1", c(2500));
    expect(faitsOuvertsCpt([{ cle: cleFaitCpt.encaissementSansContrat("e1", c(2500)) }], traitees(avant))).toEqual([]);
    expect(faitsOuvertsCpt([{ cle: cleFaitCpt.encaissementSansContrat("e1", c(500)) }], traitees(avant))).toHaveLength(1);
  });

  it("référence partagée : l'ordre des polices n'importe pas, un contrat de plus fait un nouveau fait", () => {
    const avant = cleFaitCpt.referenceMultiple("T_X", ["B", "A"]);
    expect(cleFaitCpt.referenceMultiple("T_X", ["A", "B"])).toBe(avant);
    expect(cleFaitCpt.referenceMultiple("T_X", ["A", "B", "C"])).not.toBe(avant);
  });

  it("double comptage : la paire est la même dans les deux sens ; une autre ligne est un autre fait", () => {
    expect(cleFaitCpt.doubleComptage("b", "a")).toBe(cleFaitCpt.doubleComptage("a", "b"));
    expect(cleFaitCpt.doubleComptage("a", "c")).not.toBe(cleFaitCpt.doubleComptage("a", "b"));
    expect(cleFaitCpt.remiseDouteuse("r", "l2")).not.toBe(cleFaitCpt.remiseDouteuse("r", "l1"));
    expect(cleFaitCpt.pieceCaisse("p", "l2")).not.toBe(cleFaitCpt.pieceCaisse("p", "l1"));
  });

  it("contrat déclaré payé : une autre référence ou date est un autre fait", () => {
    const avant = cleFaitCpt.contratSansEncaissement("k", "2026-03-01", "R1");
    expect(cleFaitCpt.contratSansEncaissement("k", "2026-03-01", "R2")).not.toBe(avant);
    expect(cleFaitCpt.contratSansEncaissement("k", "2026-04-01", "R1")).not.toBe(avant);
  });
});

describe("Anomalies — motif, filtres, pagination", () => {
  it("motif obligatoire de 10 à 500 caractères, espaces réduits", () => {
    expect(lireMotifAnomalieCpt("   court   ").ok).toBe(false);
    expect(lireMotifAnomalieCpt(undefined).ok).toBe(false);
    expect(lireMotifAnomalieCpt("x".repeat(501)).ok).toBe(false);
    expect(lireMotifAnomalieCpt("  Vérifié   avec la banque  ")).toEqual({ ok: true, motif: "Vérifié avec la banque" });
  });

  it("filtres lus de l'adresse et recopiés dans l'export ; une date mal formée est ignorée", () => {
    const f = lireFiltresAnomaliesCpt({ type: "TAXE_A_REGULARISER", etat: "TRAITEE", du: "2026-01-01", au: "hier", compte: "co", partenaire: "pa", page: "3" });
    expect(f).toEqual({ type: "TAXE_A_REGULARISER", etat: "TRAITEE", du: "2026-01-01", au: null, compteId: "co", partenaireId: "pa", page: 3 });
    const relu = lireFiltresAnomaliesCpt(Object.fromEntries(new URLSearchParams(requeteAnomaliesCpt(f))));
    expect(relu).toEqual({ ...f, page: 1 });
    expect(lireFiltresAnomaliesCpt({}).etat).toBe("OUVERTE");
  });

  it("filtres sur un fait : période, compte, partenaire", () => {
    const a = { date: "2026-03-10", compteId: "co", partenaireIds: ["p1", "p2"] };
    const vide = { du: null, au: null, compteId: null, partenaireId: null };
    expect(anomalieDansFiltresCpt(a, vide)).toBe(true);
    expect(anomalieDansFiltresCpt(a, { ...vide, du: "2026-03-11" })).toBe(false);
    expect(anomalieDansFiltresCpt(a, { ...vide, au: "2026-03-09" })).toBe(false);
    expect(anomalieDansFiltresCpt(a, { ...vide, compteId: "autre" })).toBe(false);
    expect(anomalieDansFiltresCpt(a, { ...vide, partenaireId: "p2" })).toBe(true);
    expect(anomalieDansFiltresCpt({ ...a, compteId: null }, { ...vide, compteId: "co" })).toBe(false);
  });

  it("pagination à travers les types : chaque ligne est lue une fois, dans l'ordre", () => {
    const comptes = [{ type: "A", total: 3 }, { type: "B", total: 120 }, { type: "C", total: 5 }];
    expect(tranchesParTypeCpt(comptes, 1, 50)).toEqual([{ type: "A", saut: 0, prendre: 3 }, { type: "B", saut: 0, prendre: 47 }]);
    expect(tranchesParTypeCpt(comptes, 3, 50)).toEqual([{ type: "B", saut: 97, prendre: 23 }, { type: "C", saut: 0, prendre: 5 }]);
    expect(tranchesParTypeCpt(comptes, 4, 50)).toEqual([]);
  });
});
