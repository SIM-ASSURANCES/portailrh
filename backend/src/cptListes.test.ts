import { describe, expect, it } from "vitest";

import { lireFiltresEncaissementsCpt, whereListeEncaissementsCpt, whereRattachementsValidesCpt } from "./cptListes";

describe("filtres partagés entre l'écran et l'export", () => {
  it("ignore ce qui n'est pas connu", () => {
    expect(lireFiltresEncaissementsCpt({ reference: "x", compte: "inconnu", statut: "TOUT", flux: "?" }, ["c1"])).toEqual({ reference: "", compteId: "", statut: "", flux: "" });
    expect(whereListeEncaissementsCpt({ reference: "", compteId: "", statut: "", flux: "" })).toEqual({});
  });
  it("traduit les filtres valides", () => {
    const f = lireFiltresEncaissementsCpt({ reference: "CPE-2026-000001", compte: "c1", statut: "A_RATTACHER", flux: "FRAIS" }, ["c1"]);
    expect(whereListeEncaissementsCpt(f)).toEqual({ reference: "CPE-2026-000001", compteId: "c1", statut: "A_RATTACHER", typeFlux: "FRAIS" });
  });
  it("sépare les rattachements validés des annulés, avec la recherche", () => {
    expect(whereRattachementsValidesCpt({ annules: false })).toEqual({ statut: "VALIDE", annulation: { is: null } });
    const w = whereRattachementsValidesCpt({ annules: true, q: " POL " });
    expect(w.annulation).toEqual({ isNot: null });
    expect(w.OR).toHaveLength(2);
  });
});
