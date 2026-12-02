import { describe, expect, it } from "vitest";

import { construireReleveRemunerationCpt, lignesExportReleveRemunerationCpt, type CreanceReleveCpt } from "./cptReleveRemuneration";
import { controlePayeurTropVerseCpt, creanceTropVerseCpt, planifierReimputationCpt, refusRemboursementCpt, resteARecupererCpt } from "./cptTropVerse";
import { lignesContratCpt, type ContratRemunerationCpt, type ConventionRemunerationCpt, type LigneEnregistreeCpt } from "./cptRemuneration";

const F = (fcfa: number) => BigInt(fcfa) * BigInt(100);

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
/** Deux échéances de 100 de commission ; la première prime est encaissée à 80 %, la seconde pas du tout. */
const contrat: ContratRemunerationCpt = {
  id: "k",
  numPolice: "POL-1",
  statut: "EN_COURS",
  produitCode: "P",
  apporteurId: "cabinet",
  dateEffet: "2026-01-01",
  echeances: [
    { id: "e1", rang: 1, datePrevue: "2026-01-01", etat: "OUVERTE", primeHt: F(1000), accessoires: BigInt(0), primeTtc: F(1000), montantDu: F(1000), montantRegle: F(800) },
    { id: "e2", rang: 2, datePrevue: "2026-07-01", etat: "OUVERTE", primeHt: F(1000), accessoires: BigInt(0), primeTtc: F(1000), montantDu: F(1000), montantRegle: BigInt(0) },
  ],
};
const lignes = (enregistrees: LigneEnregistreeCpt[] = []) => lignesContratCpt({ contrat, conventions: [convention], enregistrees }).lignes;

describe("C-42 — la créance trop-versé", () => {
  it("n'est créée que pour un règlement annulé en « versement fait », du montant du règlement", () => {
    expect(creanceTropVerseCpt({ type: "REGLEMENT", versementEffectue: true, montant: F(100) })).toBe(F(100));
    expect(creanceTropVerseCpt({ type: "REGLEMENT", versementEffectue: false, montant: F(100) })).toBeNull();
    expect(creanceTropVerseCpt({ type: "COMPENSATION", versementEffectue: true, montant: F(100) })).toBeNull();
  });

  it("le reste à récupérer est calculé : montant moins les récupérations, jamais négatif", () => {
    expect(resteARecupererCpt(F(100), [])).toBe(F(100));
    expect(resteARecupererCpt(F(100), [{ montant: F(80) }])).toBe(F(20));
    expect(resteARecupererCpt(F(100), [{ montant: F(80) }, { montant: F(20) }])).toBe(BigInt(0));
    expect(resteARecupererCpt(F(100), [{ montant: F(120) }])).toBe(BigInt(0));
  });

  it("un remboursement : jamais au-delà du reste, ni de la part « pas une prime » de l'encaissement", () => {
    expect(refusRemboursementCpt({ montant: F(20), reste: F(20), partDisponible: F(20) })).toBeNull();
    expect(refusRemboursementCpt({ montant: F(21), reste: F(20), partDisponible: F(21) })).toMatch(/dépasse ce qu'il reste à récupérer/);
    expect(refusRemboursementCpt({ montant: F(20), reste: F(50), partDisponible: F(19) })).toMatch(/pas une prime/);
    expect(refusRemboursementCpt({ montant: F(1), reste: BigInt(0), partDisponible: F(1) })).toMatch(/déjà entièrement récupérée/);
    expect(refusRemboursementCpt({ montant: BigInt(0), reste: F(20), partDisponible: F(20) })).toMatch(/supérieur à zéro/);
  });
});

describe("C-42 — la réimputation, un règlement sans argent", () => {
  it("« 100 versés au lieu de 80 » : 80 réimputés sur le net payable, jamais au-delà", () => {
    // Net payable aujourd'hui : 80 (80 % de la première échéance). La créance est de 100.
    const plan = planifierReimputationCpt(lignes(), F(80), F(100));
    expect(plan.ok && plan.parts.map((p) => [p.rang, p.montant])).toEqual([[1, F(80)]]);
    const auDela = planifierReimputationCpt(lignes(), F(81), F(100));
    expect(auDela.ok).toBe(false);
    expect(!auDela.ok && auDela.message).toMatch(/net payable aujourd'hui dans cette nature \(80 FCFA\) : on ne réimpute jamais sur un montant futur/);
  });

  it("refusée au-delà du reste à récupérer, même si le net payable le permet", () => {
    const r = planifierReimputationCpt(lignes(), F(30), F(20));
    expect(!r.ok && r.message).toMatch(/dépasse ce qu'il reste à récupérer sur cette créance \(20 FCFA\)/);
    expect(planifierReimputationCpt(lignes(), F(10), BigInt(0)).ok).toBe(false);
    expect(planifierReimputationCpt(lignes(), BigInt(0), F(20)).ok).toBe(false);
  });

  it("ce qui est déjà payé ne se réimpute pas une seconde fois", () => {
    const payee: LigneEnregistreeCpt = { id: "l1", contratId: "k", echeanceId: "e1", beneficiaireId: "cabinet", nature: "COMMISSION", conventionId: "c", du: F(100), paye: F(80), payeEnUneFois: BigInt(0) };
    expect(planifierReimputationCpt(lignes([payee]), F(1), F(20)).ok).toBe(false);
  });
});

describe("C-42 — le relevé montre la créance et ses récupérations à leurs dates", () => {
  const creance: CreanceReleveCpt = {
    reglementReference: "CPR-2026-000009",
    date: "2026-02-10",
    creeAt: "2026-02-10T10:00:00.000Z",
    montant: F(100),
    motif: "100 versés au lieu de 80",
    recuperations: [
      { type: "REIMPUTATION", date: "2026-03-05", creeAt: "2026-03-05T10:00:00.000Z", montant: F(80), motif: "Part réellement due", encaissement: null },
      { type: "REMBOURSEMENT", date: "2026-04-02", creeAt: "2026-04-02T10:00:00.000Z", montant: F(20), motif: "Virement du partenaire", encaissement: { reference: "CPE-2026-000001", dateValeur: "2026-03-28" } },
    ],
  };
  const releve = (periode?: { du: string; au: string }) =>
    construireReleveRemunerationCpt({
      nature: "COMMISSION",
      lignes: lignes(),
      clients: new Map(),
      reglements: [],
      compensations: [],
      reimputations: [{ date: "2026-03-05", creeAt: "2026-03-05T10:00:00.000Z", montant: F(80), motif: "Part réellement due", reglementReference: "CPR-2026-000009" }],
      creances: [creance],
      periode,
    });

  it("tout l'historique : créance, deux récupérations, reste 0 ; la réimputation est aussi un versement de la nature", () => {
    const r = releve();
    expect(r.tropVerse?.mouvements.map((m) => [m.type, m.montant])).toEqual([
      ["CREANCE", F(100)],
      ["REIMPUTATION", F(-80)],
      ["REMBOURSEMENT", F(-20)],
    ]);
    expect(r.tropVerse?.cloture).toBe(BigInt(0));
    expect(r.mouvements.map((m) => [m.type, m.montant])).toEqual([["REIMPUTATION", F(80)]]);
  });

  it("une écriture datée après la fin n'entre pas dans la période ; celles d'avant forment l'ouverture", () => {
    expect(releve({ du: "2026-01-01", au: "2026-03-31" }).tropVerse).toMatchObject({ ouverture: BigInt(0), cloture: F(20) });
    const t2 = releve({ du: "2026-04-01", au: "2026-06-30" }).tropVerse!;
    expect([t2.ouverture, t2.mouvements.length, t2.cloture]).toEqual([F(20), 1, BigInt(0)]);
    expect(releve({ du: "2025-10-01", au: "2025-12-31" }).tropVerse).toBeNull();
  });

  it("export : les lignes du trop-versé suivent le solde de clôture ; sans créance, rien n'est ajouté", () => {
    const sections = lignesExportReleveRemunerationCpt(releve()).map((l) => l.section);
    expect(sections.slice(sections.indexOf("Solde de clôture") + 1)).toEqual([
      "Trop-versé : solde d'ouverture",
      "Trop-versé : créance trop-versé",
      "Trop-versé : réimputation sur ce qui lui est dû",
      "Trop-versé : remboursement par la banque",
      "Trop-versé : reste à récupérer",
    ]);
    const sans = construireReleveRemunerationCpt({ nature: "COMMISSION", lignes: lignes(), clients: new Map(), reglements: [], compensations: [] });
    expect(sans.tropVerse).toBeNull();
    expect(lignesExportReleveRemunerationCpt(sans).at(-1)?.section).toBe("Solde de clôture");
  });
});

describe("C-81 — le payeur du virement lié à une créance : avertissement, jamais un blocage", () => {
  const nom = "Courtage Alpha";
  it("noms proches (casse, accents, mots en plus, ordre) : aucun avertissement", () => {
    for (const payeur of ["Courtage Alpha", "COURTAGE ALPHA SARL", "Alpha Courtage", "courtage  álpha"]) {
      expect(controlePayeurTropVerseCpt({ payeur, libelle: null }, nom)).toEqual({ contrepartie: payeur.trim(), avertissement: null });
    }
  });
  it("noms différents : avertissement qui nomme les deux et dit que la liaison reste possible", () => {
    const r = controlePayeurTropVerseCpt({ payeur: "Awa Kone", libelle: "VIREMENT COURTAGE ALPHA" }, nom);
    expect(r.contrepartie).toBe("Awa Kone");
    expect(r.avertissement).toMatch(/payeur du relevé \(« Awa Kone »\) ne ressemble pas au nom du partenaire « Courtage Alpha »/);
    expect(r.avertissement).toMatch(/La liaison reste possible/);
  });
  it("payeur absent : le libellé sert de contrepartie ; ni l'un ni l'autre : avertissement", () => {
    expect(controlePayeurTropVerseCpt({ payeur: null, libelle: "VIREMENT COURTAGE ALPHA" }, nom)).toEqual({ contrepartie: "VIREMENT COURTAGE ALPHA", avertissement: null });
    expect(controlePayeurTropVerseCpt({ payeur: " ", libelle: "REMISE CHEQUE" }, nom).avertissement).toMatch(/^Le libellé du relevé/);
    const vide = controlePayeurTropVerseCpt({ payeur: null, libelle: "  " }, nom);
    expect(vide.contrepartie).toBeNull();
    expect(vide.avertissement).toMatch(/ni payeur ni libellé/);
  });
});

describe("C-80 — le relevé affiche la date de valeur du virement sans changer la date de la récupération", () => {
  it("récupération datée du classement, virement antérieur cité dans le détail (écran et export)", () => {
    const r = construireReleveRemunerationCpt({
      nature: "COMMISSION",
      lignes: lignes(),
      clients: new Map(),
      reglements: [],
      compensations: [],
      creances: [
        {
          reglementReference: "CPR-2026-000009",
          date: "2026-02-10",
          creeAt: "2026-02-10T10:00:00.000Z",
          montant: F(20),
          motif: "versement à tort",
          recuperations: [{ type: "REMBOURSEMENT", date: "2026-04-02", creeAt: "2026-04-02T10:00:00.000Z", montant: F(20), motif: "Virement rendu", encaissement: { reference: "CPE-2026-000001", dateValeur: "2026-03-28" } }],
        },
      ],
      periode: { du: "2026-01-01", au: "2026-03-31" },
    });
    // Le virement est du premier trimestre, son classement du deuxième : le relevé du premier ne bouge pas.
    expect(r.tropVerse?.mouvements.map((m) => m.type)).toEqual(["CREANCE"]);
    const t = construireReleveRemunerationCpt({ nature: "COMMISSION", lignes: lignes(), clients: new Map(), reglements: [], compensations: [], creances: [{ reglementReference: "CPR-2026-000009", date: "2026-02-10", creeAt: "2026-02-10T10:00:00.000Z", montant: F(20), motif: "m", recuperations: [{ type: "REMBOURSEMENT", date: "2026-04-02", creeAt: "2026-04-02T10:00:00.000Z", montant: F(20), motif: "Virement rendu", encaissement: { reference: "CPE-2026-000001", dateValeur: "2026-03-28" } }] }] });
    const rembourse = t.tropVerse!.mouvements.find((m) => m.type === "REMBOURSEMENT")!;
    expect([rembourse.date, rembourse.detail]).toEqual(["2026-04-02", "Encaissement CPE-2026-000001, virement du 28/03/2026 (date de valeur) — Virement rendu"]);
    expect(lignesExportReleveRemunerationCpt(t).some((l) => String(l.detail).includes("virement du 28/03/2026"))).toBe(true);
  });
});
