import { describe, expect, it } from "vitest";

import {
  cartesVisiblesCpt,
  largeurBarreCpt,
  LIBELLE_VENTE_DIRECTE_CPT,
  lirePeriodePilotageCpt,
  moisDeLaPeriodeCpt,
  parCanalCpt,
  parPartenaireCpt,
  taxeParMoisCpt,
  totalCanauxCpt,
  totalRemunerationCpt,
} from "./cptPilotage";

const n = (v: number) => BigInt(v);

describe("période des tableaux de bord", () => {
  it("par défaut, du 1er janvier à aujourd'hui", () => {
    expect(lirePeriodePilotageCpt({}, "2026-12-03")).toEqual({ du: "2026-01-01", au: "2026-12-03" });
  });
  it("garde les bornes valides et remet l'ordre", () => {
    expect(lirePeriodePilotageCpt({ du: "2026-03-01", au: "2026-03-31" }, "2026-12-03")).toEqual({ du: "2026-03-01", au: "2026-03-31" });
    expect(lirePeriodePilotageCpt({ du: "2026-05-01", au: "2026-03-31" }, "2026-12-03")).toEqual({ du: "2026-03-31", au: "2026-05-01" });
  });
  it("ignore une date illisible ou impossible", () => {
    expect(lirePeriodePilotageCpt({ du: "2026-02-30", au: "bonjour" }, "2026-12-03")).toEqual({ du: "2026-01-01", au: "2026-12-03" });
  });
  it("liste les mois touchés, 24 au plus, les plus récents", () => {
    expect(moisDeLaPeriodeCpt({ du: "2025-11-15", au: "2026-02-01" })).toEqual(["2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);
    const long = moisDeLaPeriodeCpt({ du: "2020-01-01", au: "2026-12-31" });
    expect(long).toHaveLength(24);
    expect(long[0]).toBe("2025-01-01");
    expect(long[23]).toBe("2026-12-01");
  });
});

describe("cartes selon les droits", () => {
  it("aucune carte sans la consultation", () => {
    expect(cartesVisiblesCpt({ consulter: false, remuneration: true })).toEqual([]);
  });
  it("la rémunération seulement avec sa lecture réservée", () => {
    const sans = cartesVisiblesCpt({ consulter: true, remuneration: false });
    const avec = cartesVisiblesCpt({ consulter: true, remuneration: true });
    expect(sans).not.toContain("REMUNERATION");
    expect(avec).toContain("REMUNERATION");
    expect(avec.filter((c) => c !== "REMUNERATION")).toEqual(sans);
  });
});

describe("regroupements", () => {
  const comptes = [
    { canal: "BANQUE", nb: 2, recu: n(1000), pasUnePrime: n(100), reste: n(300) },
    { canal: "WAVE_BUSINESS", nb: 1, recu: n(5000), pasUnePrime: n(0), reste: n(0) },
    { canal: "BANQUE", nb: 1, recu: n(500), pasUnePrime: n(0), reste: n(500) },
  ];
  it("par canal, le rattaché se déduit du reste à rattacher", () => {
    const canaux = parCanalCpt(comptes);
    expect(canaux.map((c) => c.canal)).toEqual(["WAVE_BUSINESS", "BANQUE"]);
    expect(canaux[1]).toEqual({ canal: "BANQUE", nb: 3, recu: n(1500), pasUnePrime: n(100), reste: n(800), rattache: n(600) });
    expect(totalCanauxCpt(canaux)).toEqual({ nb: 4, recu: n(6500), pasUnePrime: n(100), reste: n(800), rattache: n(5600) });
  });
  it("la vente directe est une ligne à part", () => {
    const r = parPartenaireCpt([
      { partenaireId: null, nom: null, montant: n(10) },
      { partenaireId: "p1", nom: "Courtier", montant: n(90) },
    ]);
    expect(r.map((x) => [x.nom, x.montant])).toEqual([["Courtier", n(90)], [LIBELLE_VENTE_DIRECTE_CPT, n(10)]]);
  });
  it("taxe par mois : imputée, déclarée, à payer, payée", () => {
    const r = taxeParMoisCpt(
      ["2026-01-01", "2026-02-01"],
      [
        { mois: "2026-01-01", declaree: true, montant: n(700) },
        { mois: "2026-01-01", declaree: false, montant: n(-100) },
      ],
      [{ mois: "2026-01-01", aPayer: n(700), payee: null }],
    );
    expect(r[0]).toEqual({ mois: "2026-01-01", imputee: n(600), declaree: n(700), aPayer: n(700), payee: null });
    expect(r[1]).toEqual({ mois: "2026-02-01", imputee: n(0), declaree: n(0), aPayer: null, payee: null });
  });
  it("rémunération : somme par nature, jamais de compensation", () => {
    const s = (montantReglable: number, resteDu: number, avanceNette: number) => ({ montantReglable: n(montantReglable), resteDu: n(resteDu), avanceNette: n(avanceNette) });
    const r = totalRemunerationCpt([
      { COMMISSION: s(100, 200, 0), ACCESSOIRES: s(0, 0, 50), HONORAIRES: s(0, 0, 0) },
      { COMMISSION: s(0, 10, 30), ACCESSOIRES: s(5, 5, 0), HONORAIRES: s(1, 2, 0) },
    ]);
    expect(r[0]).toEqual({ nature: "COMMISSION", netAVerser: n(100), resteDu: n(210), avance: n(30) });
    expect(r[1]).toEqual({ nature: "ACCESSOIRES", netAVerser: n(5), resteDu: n(5), avance: n(50) });
  });
  it("barres : proportionnelles, visibles dès qu'une valeur existe", () => {
    expect(largeurBarreCpt(n(50), n(200))).toBe(25);
    expect(largeurBarreCpt(n(1), n(1000000))).toBe(1);
    expect(largeurBarreCpt(n(0), n(100))).toBe(0);
    expect(largeurBarreCpt(n(-5), n(100))).toBe(0);
    expect(largeurBarreCpt(n(5), n(0))).toBe(0);
  });
});
