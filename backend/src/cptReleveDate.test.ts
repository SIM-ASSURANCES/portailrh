import { describe, expect, it } from "vitest";

import { contratALaDateCpt, lignesContratCpt, type ContratDateCpt, type ConventionRemunerationCpt } from "./cptRemuneration";
import {
  construireReleveRemunerationCpt,
  dateDeCalculReleveCpt,
  libelleSituationReleveCpt,
  lignesExportReleveRemunerationCpt,
  TOUT_HISTORIQUE_CPT,
  type PeriodeReleveCpt,
} from "./cptReleveRemuneration";

const F = (fcfa: number) => BigInt(fcfa) * BigInt(100);
const T1: PeriodeReleveCpt = { du: "2026-01-01", au: "2026-03-31" };

const convention: ConventionRemunerationCpt = {
  id: "c",
  partenaireId: "cabinet",
  beneficiaireId: null,
  produitCode: null,
  apporteurId: null,
  nature: "COMMISSION",
  taux: "0.100000",
  base: "TTC",
  faitGenerateur: "EMISSION",
  modeReglement: "AU_PRORATA",
  dateEffet: "2020-01-01",
  dateFin: null,
};
const echeance = (id: string, rang: number, datePrevue: string) => ({
  id,
  rang,
  datePrevue,
  etat: "OUVERTE" as const,
  primeHt: F(10000),
  accessoires: BigInt(0),
  primeTtc: F(10000),
  montantDu: F(10000),
  montantRegle: BigInt(0),
  abandonneeLe: null as string | null,
  regleApres: BigInt(0),
});
const contrat: ContratDateCpt = {
  id: "k",
  numPolice: "POL-1",
  statut: "EN_COURS",
  abandonneLe: null,
  produitCode: "P",
  apporteurId: "cabinet",
  dateEffet: "2026-01-01",
  echeances: [echeance("e1", 1, "2026-01-01"), echeance("e2", 2, "2026-02-01"), echeance("e3", 3, "2026-05-01")],
};
const annuler = (c: ContratDateCpt, id: string, le: string | null): ContratDateCpt => ({
  ...c,
  echeances: c.echeances.map((e) => (e.id === id ? { ...e, etat: "ANNULEE" as const, abandonneeLe: le } : e)),
});

/** Exactement ce que lit le chargement : l'état à la date de calcul, puis le moteur, puis le relevé. */
function releve(c: ContratDateCpt, periode: PeriodeReleveCpt, aujourdhui = "2026-11-27") {
  const situationAu = dateDeCalculReleveCpt(periode, aujourdhui);
  const lu = situationAu ? contratALaDateCpt(c, situationAu) : c;
  return construireReleveRemunerationCpt({
    nature: "COMMISSION",
    lignes: lignesContratCpt({ contrat: lu, conventions: [convention] }).lignes,
    clients: new Map(),
    reglements: [],
    compensations: [],
    periode,
    situationAu,
  });
}
const exporte = (c: ContratDateCpt, p: PeriodeReleveCpt) => lignesExportReleveRemunerationCpt(releve(c, p));

describe("C-43 — le relevé d'une période passée est reproductible", () => {
  it("identique avant et après l'annulation d'une échéance survenue après le trimestre (objet entier et export)", () => {
    const apres = annuler(contrat, "e2", "2026-06-15");
    expect(releve(apres, T1)).toEqual(releve(contrat, T1));
    expect(exporte(apres, T1)).toEqual(exporte(contrat, T1));
    expect(releve(apres, T1).soldePeriode).toEqual({ ouverture: BigInt(0), duPeriode: F(2000), versementsPeriode: BigInt(0), cloture: F(2000) });
  });

  it("de même après une résiliation du contrat survenue après le trimestre", () => {
    const resilie: ContratDateCpt = { ...contrat, statut: "RESILIE", abandonneLe: "2026-04-01" };
    expect(releve(resilie, T1)).toEqual(releve(contrat, T1));
    expect(releve(resilie, TOUT_HISTORIQUE_CPT).soldePeriode.duPeriode).toBe(BigInt(0));
  });

  it("un abandon daté du dernier jour de la période, ou avant, s'applique", () => {
    expect(releve(annuler(contrat, "e2", "2026-03-31"), T1).soldePeriode.duPeriode).toBe(F(1000));
    expect(releve({ ...contrat, statut: "ANNULE", abandonneLe: "2026-02-10" }, T1).soldePeriode.duPeriode).toBe(BigInt(0));
  });

  it("un abandon SANS date connue reste appliqué à toutes les périodes : aucune date n'est inventée", () => {
    expect(releve(annuler(contrat, "e2", null), T1).soldePeriode.duPeriode).toBe(F(1000));
  });

  it("l'encaissé validé après la date de fin ne compte pas (dû d'une prime abandonnée avant)", () => {
    const encaisse: ContratDateCpt = {
      ...annuler(contrat, "e2", "2026-03-01"),
      echeances: annuler(contrat, "e2", "2026-03-01").echeances.map((e) => (e.id === "e2" ? { ...e, montantRegle: F(5000), regleApres: F(5000) } : e)),
    };
    expect(releve(encaisse, T1).soldePeriode.duPeriode).toBe(F(1000));
    expect(releve(encaisse, TOUT_HISTORIQUE_CPT).lignes.find((l) => l.rang === 2)?.du).toBe(F(500));
  });

  it("la période en cours, une période à venir et « tout l'historique » montrent la situation du jour", () => {
    expect(dateDeCalculReleveCpt(T1, "2026-11-27")).toBe("2026-03-31");
    expect(dateDeCalculReleveCpt({ du: "2026-10-01", au: "2026-12-31" }, "2026-11-27")).toBeNull();
    expect(dateDeCalculReleveCpt({ du: "2026-11-01", au: "2026-11-27" }, "2026-11-27")).toBeNull();
    expect(dateDeCalculReleveCpt(TOUT_HISTORIQUE_CPT, "2026-11-27")).toBeNull();
    expect(libelleSituationReleveCpt("2026-03-31")).toBe("Situation au 31/03/2026");
    expect(libelleSituationReleveCpt(null)).toBe("Situation à ce jour");
  });
});
