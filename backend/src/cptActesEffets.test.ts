import { describe, expect, it } from "vitest";

import { syntheseContratCreanceCpt } from "./cptCreances";
import { detecterEcartsRemunerationCpt } from "./cptEcartRemuneration";
import { texteDepuisCentimes } from "./cptEcheancier";
import {
  contratALaDateCpt,
  contratDOrigineRemunerationCpt,
  lignesContratCpt,
  soldesParNatureCpt,
  type ContratRemunerationCpt,
  type ConventionRemunerationCpt,
  type EcheanceRemunerationCpt,
} from "./cptRemuneration";

const f = (francs: number) => BigInt(francs) * BigInt(100);

// ---------------------------------------------------------------------------------------------------------------------
// Effets sur le reste du module : rémunération (C-31, C-43), écart bordereau (C-39), créances (C-20)
// ---------------------------------------------------------------------------------------------------------------------

const convention = (plus: Partial<ConventionRemunerationCpt>): ConventionRemunerationCpt => ({
  id: "c1",
  partenaireId: "courtier",
  produitCode: null,
  nature: "COMMISSION",
  apporteurId: null,
  beneficiaireId: null,
  taux: "0.100000",
  base: "TTC",
  faitGenerateur: "EMISSION",
  modeReglement: "AU_PRORATA",
  dateEffet: "2025-01-01",
  dateFin: null,
  ...plus,
});

const echeanceRem = (id: string, rang: number, datePrevue: string, du: number, plus: Partial<EcheanceRemunerationCpt> = {}): EcheanceRemunerationCpt => ({
  id,
  rang,
  datePrevue,
  etat: "OUVERTE",
  primeHt: f(du),
  accessoires: BigInt(0),
  primeTtc: f(du),
  montantDu: f(du),
  montantRegle: BigInt(0),
  ...plus,
});

const contratRem = (echeances: EcheanceRemunerationCpt[], statut = "EN_COURS"): ContratRemunerationCpt => ({
  id: "k",
  numPolice: "P-1",
  statut,
  produitCode: "P1",
  apporteurId: "courtier",
  dateEffet: "2026-01-01",
  echeances,
});

describe("rémunération après les actes", () => {
  const conventions = [convention({ dateFin: "2026-12-31" }), convention({ id: "c2", taux: "0.200000", dateEffet: "2027-01-01" })];
  const origine = echeanceRem("e1", 1, "2026-01-01", 100000);
  const renouvelee = echeanceRem("r1", 2, "2027-01-01", 100000, { periodeEffet: "2027-01-01", acteId: "a-renouv" });

  it("renouvellement sous le même numéro : la convention est celle de la période (C-31)", () => {
    const { lignes } = lignesContratCpt({ contrat: contratRem([origine, renouvelee]), conventions });
    expect(lignes.map((l) => [l.echeanceId, l.conventionId, l.du])).toEqual([
      ["e1", "c1", f(10000)],
      ["r1", "c2", f(20000)],
    ]);
  });

  it("des lignes figées sur la première période ne figent pas la convention de la suivante", () => {
    const { lignes } = lignesContratCpt({
      contrat: contratRem([origine, renouvelee]),
      conventions,
      enregistrees: [{ id: "L1", contratId: "k", echeanceId: "e1", beneficiaireId: "courtier", nature: "COMMISSION", conventionId: "c1", du: f(10000), paye: f(10000), payeEnUneFois: BigInt(0) }],
    });
    expect(lignes.map((l) => [l.echeanceId, l.conventionId, l.du, l.paye])).toEqual([
      ["e1", "c1", f(10000), f(10000)],
      ["r1", "c2", f(20000), BigInt(0)],
    ]);
  });

  it("chaque ligne porte sa période : c'est par elle que le règlement fige les lignes", () => {
    const { lignes } = lignesContratCpt({ contrat: contratRem([origine, renouvelee]), conventions });
    expect(lignes.map((l) => l.periode)).toEqual(["2026-01-01", "2027-01-01"]);
  });

  it("une tranche ajoutée ne change jamais le dû déjà calculé (arrondi par lot)", () => {
    const base = [1, 2, 3].map((r) => echeanceRem(`e${r}`, r, `2026-0${r}-01`, 3335));
    const avant = lignesContratCpt({ contrat: contratRem(base), conventions: [convention({})] }).lignes.map((l) => l.du);
    const apres = lignesContratCpt({ contrat: contratRem([...base, echeanceRem("t", 4, "2026-04-01", 3335, { acteId: "a-tranche" })]), conventions: [convention({})] }).lignes.map((l) => l.du);
    expect(apres.slice(0, 3)).toEqual(avant);
    expect(apres[3]).toBe(f(334));
  });

  it("retrait : « à régulariser » ne porte que sur la réduction, pas sur toute l'échéance remplacée", () => {
    const c = contratRem([
      echeanceRem("e1", 1, "2026-06-01", 10000, { etat: "ANNULEE" }),
      echeanceRem("n1", 2, "2026-06-01", 7000, { acteId: "a-retrait", remplaceEcheanceId: "e1" }),
    ]);
    const s = soldesParNatureCpt(lignesContratCpt({ contrat: c, conventions: [convention({})] }).lignes).COMMISSION;
    expect(s.du).toBe(f(700));
    expect(s.aRegulariser).toBe(f(300));
  });

  it("résiliation : seule la part encaissée reste due ; le relevé d'avant la date de l'acte est inchangé", () => {
    const dater = (e: EcheanceRemunerationCpt, abandonneeLe: string | null) => ({ ...e, abandonneeLe, acteLe: null, regleApres: BigInt(0) });
    const payee = echeanceRem("e1", 1, "2026-01-01", 100000, { montantRegle: f(40000) });
    const future = echeanceRem("e2", 2, "2026-07-01", 100000, { etat: "ANNULEE" });
    const resilie = { ...contratRem([payee, future], "RESILIE"), abandonneLe: "2026-05-01", echeances: [dater(payee, null), dater(future, "2026-05-01")] };
    const total = (c: ContratRemunerationCpt) => soldesParNatureCpt(lignesContratCpt({ contrat: c, conventions: [convention({})] }).lignes).COMMISSION.du;
    expect(total(resilie)).toBe(f(4000));
    expect(total(contratALaDateCpt(resilie, "2026-04-30"))).toBe(f(20000));
    expect(total(contratALaDateCpt(resilie, "2026-05-01"))).toBe(f(4000));
  });

  it("une échéance de remplacement n'existe pas avant la date de son acte, sauf si un versement la touche", () => {
    const original = { ...echeanceRem("e1", 1, "2026-06-01", 10000, { etat: "ANNULEE" }), abandonneeLe: "2026-04-15", acteLe: null, regleApres: BigInt(0) };
    const remplacement = { ...echeanceRem("n1", 2, "2026-06-01", 7000, { acteId: "a", remplaceEcheanceId: "e1" }), abandonneeLe: null, acteLe: "2026-04-15", regleApres: BigInt(0) };
    const c = { ...contratRem([]), abandonneLe: null, echeances: [original, remplacement] };
    expect(contratALaDateCpt(c, "2026-03-31").echeances.map((e) => [e.id, e.etat])).toEqual([["e1", "OUVERTE"]]);
    expect(contratALaDateCpt(c, "2026-04-30").echeances.map((e) => [e.id, e.etat])).toEqual([
      ["e1", "ANNULEE"],
      ["n1", "OUVERTE"],
    ]);
    expect(contratALaDateCpt(c, "2026-03-31", new Set(["n1"])).echeances.map((e) => e.id)).toEqual(["e1", "n1"]);
  });

  it("l'écart avec le bordereau se mesure sur le contrat tel qu'il a été créé (C-39)", () => {
    const c = contratRem([echeanceRem("e1", 1, "2026-01-01", 100000, { etat: "ANNULEE" }), renouvelee], "RESILIE");
    const ecarts = detecterEcartsRemunerationCpt({
      contrat: contratDOrigineRemunerationCpt(c),
      declares: { COMMISSION: f(10000), HONORAIRES: null },
      conventions,
      toleranceCentimes: BigInt(0),
    });
    expect(ecarts).toEqual([]);
  });
});

describe("créances après les actes", () => {
  const echeance = (datePrevue: string, du: number, plus: Partial<{ etat: "OUVERTE" | "ANNULEE"; ajoutee: boolean }> = {}) => ({
    rang: 1,
    etat: "OUVERTE" as const,
    datePrevue,
    montantDu: texteDepuisCentimes(f(du)),
    montantRegle: "0",
    ...plus,
  });

  it("contrat résilié : les échéances dues restent en créance, les abandonnées disparaissent", () => {
    const s = syntheseContratCreanceCpt(
      { statut: "RESILIE", declarePaye: false, echeances: [echeance("2026-04-01", 10000), echeance("2026-08-01", 10000, { etat: "ANNULEE" })] },
      "2026-09-01"
    );
    expect(s.resteDu).toBe(f(10000));
    expect(s.depuisLe).toBe("2026-04-01");
  });

  it("une prime ajoutée entre dans le reste dû ; « déclaré payé non prouvé » suit la déclaration de SA ligne", () => {
    const contrat = (declarePaye: boolean, declareeParActe: boolean) =>
      syntheseContratCreanceCpt(
        { statut: "EN_COURS", declarePaye, echeances: [echeance("2026-01-01", 10000), { ...echeance("2027-01-01", 12000, { ajoutee: true }), declareeParActe }] },
        "2026-09-01"
      );
    expect(contrat(true, false).resteDu).toBe(f(22000));
    expect(contrat(true, false).declarePayeNonProuve).toBe(f(10000));
    expect(contrat(true, true).declarePayeNonProuve).toBe(f(22000));
    expect(contrat(false, true).declarePayeNonProuve).toBe(f(12000));
  });
});
