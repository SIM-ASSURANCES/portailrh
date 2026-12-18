import { describe, expect, it } from "vitest";

import { etatEcheanceRecalculeeCpt, lireMotifAnnulationRattachementCpt, MESSAGE_ANNULATION_CONFIRMEUR_CPT, MESSAGE_ANNULATION_NON_VALIDE_CPT, MESSAGE_ANNULATION_VALIDEUR_CPT, MESSAGE_DEJA_ANNULE_CPT, raisonBlocageAnnulationRattachementCpt, regleApresDateCpt, resumeTaxeRattachementCpt, mentionCoupleAnnuleCpt, taxeARegulariserDuMoisCpt } from "./cptAnnulationRattachement";
import { syntheseContratCreanceCpt } from "./cptCreances";
import { resteARattacherCpt } from "./cptRapprochement";
import { contratALaDateCpt, lignesContratCpt, soldesParNatureCpt, type ContratRemunerationCpt, type ConventionRemunerationCpt, type LigneEnregistreeCpt } from "./cptRemuneration";

const F = (fcfa: number) => BigInt(fcfa) * BigInt(100);
const ZERO = BigInt(0);

describe("qui peut annuler (C-83)", () => {
  const r = { statut: "VALIDE", annule: false, valideParId: "rf", confirmeParId: "com" };
  it("un tiers le peut ; ni le validateur ni le confirmateur ; ni deux fois ; ni une simple proposition", () => {
    expect(raisonBlocageAnnulationRattachementCpt(r, "dir")).toBeNull();
    expect(raisonBlocageAnnulationRattachementCpt(r, "rf")).toBe(MESSAGE_ANNULATION_VALIDEUR_CPT);
    expect(raisonBlocageAnnulationRattachementCpt(r, "com")).toBe(MESSAGE_ANNULATION_CONFIRMEUR_CPT);
    expect(raisonBlocageAnnulationRattachementCpt({ ...r, annule: true }, "dir")).toBe(MESSAGE_DEJA_ANNULE_CPT);
    expect(raisonBlocageAnnulationRattachementCpt({ ...r, statut: "CONFIRME" }, "dir")).toBe(MESSAGE_ANNULATION_NON_VALIDE_CPT);
  });
  it("motif de 10 caractères au moins, espaces réduits", () => {
    expect(lireMotifAnnulationRattachementCpt("  trop   court ").ok).toBe(true);
    expect(lireMotifAnnulationRattachementCpt("court    ").ok).toBe(false);
    expect(lireMotifAnnulationRattachementCpt(undefined).ok).toBe(false);
    expect(lireMotifAnnulationRattachementCpt("x".repeat(501)).ok).toBe(false);
  });
});

describe("effets sur l'échéance et l'encaissement", () => {
  it("l'échéance redevient due, avec son ancienneté depuis sa date prévue d'origine", () => {
    expect(etatEcheanceRecalculeeCpt("SOLDEE", ZERO, F(10000))).toBe("OUVERTE");
    expect(etatEcheanceRecalculeeCpt("SOLDEE", F(10000), F(10000))).toBe("SOLDEE");
    expect(etatEcheanceRecalculeeCpt("ANNULEE", ZERO, F(10000))).toBe("ANNULEE");
    const s = syntheseContratCreanceCpt({ statut: "EN_COURS", declarePaye: false, echeances: [{ rang: 1, etat: "OUVERTE", datePrevue: "2026-08-01", montantDu: "10000", montantRegle: "0" }] }, "2026-12-02");
    expect([s.resteDu, s.depuisLe, s.joursAnciennete]).toEqual([F(10000), "2026-08-01", 123]);
  });
  it("le montant revient « à rattacher » ; une part « pas une prime » reste classée", () => {
    expect(resteARattacherCpt(F(30000), F(20000), ZERO)).toEqual({ reste: F(10000), statut: "A_RATTACHER" });
    expect(resteARattacherCpt(F(30000), ZERO, F(2000))).toEqual({ reste: F(28000), statut: "A_RATTACHER" });
  });
});

describe("effets sur la rémunération des partenaires", () => {
  const convention: ConventionRemunerationCpt = {
    id: "c", partenaireId: "courtier", beneficiaireId: null, produitCode: null, apporteurId: null, nature: "COMMISSION", taux: "0.100000", base: "TTC",
    faitGenerateur: "ENCAISSEMENT", modeReglement: "AU_PRORATA", dateEffet: "2020-01-01", dateFin: null,
  };
  const contrat = (regle: number): ContratRemunerationCpt => ({
    id: "k", numPolice: "POL-1", statut: "EN_COURS", produitCode: "P", apporteurId: "courtier", dateEffet: "2026-01-01",
    echeances: [{ id: "e1", rang: 1, datePrevue: "2026-01-01", etat: regle >= 10000 ? "SOLDEE" : "OUVERTE", primeHt: F(10000), accessoires: ZERO, primeTtc: F(10000), montantDu: F(10000), montantRegle: F(regle) }],
  });
  const payee: LigneEnregistreeCpt = { id: "l1", contratId: "k", echeanceId: "e1", beneficiaireId: "courtier", nature: "COMMISSION", conventionId: "c", du: F(1000), paye: F(1000), payeEnUneFois: ZERO };
  const solde = (c: ContratRemunerationCpt) => soldesParNatureCpt(lignesContratCpt({ contrat: c, conventions: [convention], enregistrees: [payee], decisions: [] }).lignes).COMMISSION;

  it("la commission payable baisse ; ce qui est déjà versé au-delà devient une avance (mécanisme de C-37)", () => {
    expect([solde(contrat(10000)).payable, solde(contrat(10000)).avance]).toEqual([F(1000), ZERO]);
    expect([solde(contrat(0)).payable, solde(contrat(0)).avance]).toEqual([ZERO, F(1000)]);
  });

  it("le relevé d'une période passée ne change pas : l'annulation postérieure est remise dans l'encaissé de ce jour", () => {
    // Validé le 10/02, annulé le 02/12 : au 31/03 l'échéance était payée.
    const ecart = regleApresDateCpt([{ montant: F(10000), valideLe: "2026-02-10", annuleLe: "2026-12-02" }], "2026-03-31");
    expect(ecart).toBe(-F(10000));
    const alors = contratALaDateCpt({ ...contrat(0), abandonneLe: null, echeances: contrat(0).echeances.map((e) => ({ ...e, abandonneeLe: null, regleApres: ecart })) }, "2026-03-31");
    expect(alors.echeances[0].montantRegle).toBe(F(10000));
    expect(solde(alors).avance).toBe(ZERO);
  });

  it("écart d'encaissé selon les dates : validé après, annulé avant, annulé après, jamais annulé", () => {
    expect(regleApresDateCpt([{ montant: F(5), valideLe: "2026-04-02", annuleLe: null }], "2026-03-31")).toBe(F(5));
    expect(regleApresDateCpt([{ montant: F(5), valideLe: "2026-02-01", annuleLe: "2026-03-01" }], "2026-03-31")).toBe(ZERO);
    expect(regleApresDateCpt([{ montant: F(5), valideLe: "2026-04-02", annuleLe: "2026-05-01" }], "2026-03-31")).toBe(ZERO);
    expect(regleApresDateCpt([{ montant: F(5), valideLe: "2026-02-01", annuleLe: null }], "2026-03-31")).toBe(ZERO);
  });
});

describe("effets sur la taxe", () => {
  it("les lignes ne changent pas : elles sont signalées, déclarées ou non (imputations négatives comprises)", () => {
    const lignes = [{ montant: F(678), declarationId: "d1" }, { montant: -F(101), declarationId: null }];
    expect(resumeTaxeRattachementCpt(lignes)).toEqual({ montant: F(577), lignes: 2, declarees: 1 });
    expect(lignes[0]).toEqual({ montant: F(678), declarationId: "d1" });
    expect(resumeTaxeRattachementCpt([])).toEqual({ montant: ZERO, lignes: 0, declarees: 0 });
  });
});

describe("GC-10 : couple annulé rattachable de nouveau, taxe à régulariser d'un mois", () => {
  it("la mention porte la dernière annulation, rien sans annulation", () => {
    expect(mentionCoupleAnnuleCpt([])).toBe("");
    expect(mentionCoupleAnnuleCpt(["2026-05-02", "2026-04-20"])).toContain("annulé le 02/05/2026");
  });

  it("un mois prend ses lignes et les plus anciennes pas encore déclarées, jamais les suivantes ni les anciennes déjà déclarées", () => {
    const l = (mois: string, montant: number, declaration: string | null) => ({ mois, montant: BigInt(montant), declaration });
    const lignes = [l("2026-03-01", 100, "CPD-2026-01"), l("2026-03-01", 200, null), l("2026-04-01", 400, "CPD-2026-02"), l("2026-04-01", -50, null), l("2026-05-01", 800, null)];
    const r = taxeARegulariserDuMoisCpt(lignes, "2026-04-01");
    expect(r.lignes.map((x) => x.montant)).toEqual([BigInt(200), BigInt(400), BigInt(-50)]);
    expect(r.montant).toBe(BigInt(550));
    expect(taxeARegulariserDuMoisCpt(lignes, "2026-02-01").lignes).toEqual([]);
  });
});

