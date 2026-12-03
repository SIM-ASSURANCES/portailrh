import { describe, expect, it } from "vitest";

import { planifierActeEnPeriodeOuverteCpt, type ContratActesCpt } from "./cptActes";
import {
  CODES_TACHES_CLOTURE_CPT,
  dateHorsPeriodeCloseCpt,
  dateReconnaissanceCpt,
  dernierJourDuMoisCpt,
  estMoisClosCpt,
  mentionDateOrigineCpt,
  messageLigneTardiveCpt,
  MENTION_METHODE_PRIME_CPT,
  primeAcquiseCpt,
  refusClotureCpt,
  refusMoisACloturerCpt,
  TACHES_BLOQUANTES_CPT,
  tachesClotureCpt,
  type CodeTacheClotureCpt,
} from "./cptCloture";

const c = (n: number) => BigInt(n) * BigInt(100);
const zero = Object.fromEntries(CODES_TACHES_CLOTURE_CPT.map((k) => [k, 0])) as Record<CodeTacheClotureCpt, number>;

describe("Clôture — quel mois", () => {
  const base = { aujourdhui: "2026-05-12", dejaCloture: false, moisAnterieurOuvert: null };
  it("un mois terminé se clôture ; le mois en cours ou à venir non", () => {
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-04-01" })).toBeNull();
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-05-01" })).toContain("n'est pas terminé");
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-06-01" })).toContain("n'est pas terminé");
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-04-15" })).toBe("Mois invalide.");
  });
  it("jamais rouvert, toujours dans l'ordre", () => {
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-04-01", dejaCloture: true })).toContain("ne se rouvre pas");
    expect(refusMoisACloturerCpt({ ...base, mois: "2026-04-01", moisAnterieurOuvert: "2026-03-01" })).toContain("03/2026");
  });
  it("dernier jour du mois", () => {
    expect(dernierJourDuMoisCpt("2026-02-01")).toBe("2026-02-28");
    expect(dernierJourDuMoisCpt("2026-12-01")).toBe("2026-12-31");
  });
});

describe("Clôture — chaque contrôle bloquant", () => {
  it("les contrôles du §6.6 et les anomalies jugées bloquantes bloquent ; les autres informent", () => {
    expect(TACHES_BLOQUANTES_CPT).toEqual(["RATTACHEMENTS_EN_ATTENTE", "ENCAISSEMENTS_SANS_STATUT_FINAL", "TAXE_NON_DECLAREE", "TAUX_MANQUANT", "TAXE_A_REGULARISER", "DOUBLES_COMPTAGES", "REMISES_NON_RETROUVEES"]);
  });

  it.each(CODES_TACHES_CLOTURE_CPT)("%s ouvert : bloque seulement s'il est bloquant", (code) => {
    const taches = tachesClotureCpt("2026-04-01", { ...zero, [code]: 2 });
    const refus = refusClotureCpt(null, taches);
    const tache = taches.find((t) => t.code === code)!;
    expect(tache.etat).toBe("A_FAIRE");
    expect(tache.href).toMatch(/^\/compta\//);
    if (TACHES_BLOQUANTES_CPT.includes(code)) expect(refus).toContain("(2)");
    else expect(refus).toBeNull();
  });

  it("tout fait : aucune raison ; le refus du mois passe avant", () => {
    expect(refusClotureCpt(null, tachesClotureCpt("2026-04-01", zero))).toBeNull();
    expect(refusClotureCpt("Mois invalide.", tachesClotureCpt("2026-04-01", zero))).toBe("Mois invalide.");
  });
});

describe("Clôture — prime acquise / non acquise (prorata au jour, provisoire)", () => {
  const annee = [{ debut: "2026-01-01", fin: "2026-12-31", prime: c(365_000) }];
  it("début de période", () => {
    expect(primeAcquiseCpt(annee, "2026-01-01")).toEqual({ acquise: c(1000), nonAcquise: c(364_000) });
    expect(primeAcquiseCpt(annee, "2025-12-31")).toEqual({ acquise: c(0), nonAcquise: c(365_000) });
  });
  it("milieu de période : 90 jours courus à fin mars", () => {
    expect(primeAcquiseCpt(annee, "2026-03-31")).toEqual({ acquise: c(90_000), nonAcquise: c(275_000) });
  });
  it("fin de période et au-delà : tout acquis", () => {
    expect(primeAcquiseCpt(annee, "2026-12-31")).toEqual({ acquise: c(365_000), nonAcquise: c(0) });
    expect(primeAcquiseCpt(annee, "2027-06-30")).toEqual({ acquise: c(365_000), nonAcquise: c(0) });
  });
  it("contrat résilié : la part courue reste acquise, rien à reporter", () => {
    expect(primeAcquiseCpt(annee, "2026-06-30", "2026-04-01")).toEqual({ acquise: c(90_000), nonAcquise: c(0) });
    // Résiliation postérieure à l'arrêté : pas encore connue à cette date.
    expect(primeAcquiseCpt(annee, "2026-03-31", "2026-04-15")).toEqual({ acquise: c(90_000), nonAcquise: c(275_000) });
  });
  it("au centime : acquise + non acquise = prime, retrait compris", () => {
    const r = primeAcquiseCpt([{ debut: "2026-01-01", fin: "2026-12-31", prime: BigInt(10_000_01) }, { debut: "2026-07-01", fin: "2026-12-31", prime: BigInt(-3_333_33) }], "2026-08-31");
    expect(r.acquise + r.nonAcquise).toBe(BigInt(10_000_01 - 3_333_33));
  });
  it("la mention de méthode dit qu'elle est provisoire et informative", () => {
    expect(MENTION_METHODE_PRIME_CPT).toContain("Q8");
    expect(MENTION_METHODE_PRIME_CPT).toContain("Information seulement");
  });
});

describe("flux tardifs (GC-10 10b)", () => {
  const d = (t: string) => new Date(`${t}T00:00:00.000Z`);

  it("un mois antérieur au dernier mois clôturé est fermé lui aussi", () => {
    expect(estMoisClosCpt("2026-03-31", "2026-03-01")).toBe(true);
    expect(estMoisClosCpt("2025-11-02", "2026-03-01")).toBe(true);
    expect(estMoisClosCpt("2026-04-01", "2026-03-01")).toBe(false);
    expect(estMoisClosCpt("2026-04-01", null)).toBe(false);
  });

  it("une date d'une période fermée s'écrit au premier jour de la période ouverte", () => {
    expect(dateHorsPeriodeCloseCpt("2026-03-15", "2026-03-01")).toBe("2026-04-01");
    expect(dateHorsPeriodeCloseCpt("2026-12-31", "2026-12-01")).toBe("2027-01-01");
    expect(dateHorsPeriodeCloseCpt("2026-04-01", "2026-03-01")).toBe("2026-04-01");
    expect(dateHorsPeriodeCloseCpt("2020-01-01", null)).toBe("2020-01-01");
  });

  it("la reconnaissance lit la date d'origine quand elle existe", () => {
    expect(dateReconnaissanceCpt({ dateValeur: d("2026-05-10"), dateOrigine: d("2026-03-04") })).toEqual(d("2026-03-04"));
    expect(dateReconnaissanceCpt({ dateValeur: d("2026-05-10"), dateOrigine: null })).toEqual(d("2026-05-10"));
    expect(messageLigneTardiveCpt("2026-03-04", "2026-05-10")).toContain("date d'origine 04/03/2026 conservée");
    expect(mentionDateOrigineCpt("10/05/2026", "04/03/2026")).toBe("10/05/2026 (origine 04/03/2026)");
    expect(mentionDateOrigineCpt("10/05/2026", null)).toBe("10/05/2026");
  });
});

describe("retrait ou annulation à effet dans un mois clôturé", () => {
  const contrat: ContratActesCpt = {
    statut: "EN_COURS",
    fractionnement: "MENSUEL",
    dateEffet: "2026-01-01",
    dateEcheance: "2026-12-31",
    actes: [{ id: "a0", type: "AFFAIRE_NOUVELLE", date: "2026-01-01", dateFin: "2026-12-31", primeTtc: c(200) }],
    echeances: ["2026-03-20", "2026-04-20"].map((datePrevue, i) => ({
      id: `e${i + 1}`,
      rang: i + 1,
      periodeEffet: null,
      periodeDebut: datePrevue,
      periodeFin: "2026-12-31",
      datePrevue,
      etat: "OUVERTE" as const,
      primeTtc: c(100),
      primeHt: c(100),
      accessoires: BigInt(0),
      taxe: BigInt(0),
      montantRegle: BigInt(0),
      enAttente: false,
    })),
  };
  const annulation = { type: "ANNULATION" as const, date: "2026-03-10", dateFin: "2026-12-31", primeTtc: BigInt(0), primeHt: null, accessoires: null, taxe: null, fractionnement: null };

  it("s'applique à l'ouverture : l'échéance due dans le mois fermé reste due, la date d'origine est signalée", () => {
    const r = planifierActeEnPeriodeOuverteCpt(contrat, annulation, "2026-04-01");
    if (!r.ok) throw new Error(r.message);
    expect(r.saisie.date).toBe("2026-04-01");
    expect(r.plan.abandons).toEqual(["e2"]);
    expect(r.plan.signalements[0]).toMatchObject({ type: "ACTE_PERIODE_CLOTUREE" });
    expect(r.plan.signalements[0].message).toContain("10/03/2026");
  });

  it("hors période fermée, rien ne change", () => {
    const r = planifierActeEnPeriodeOuverteCpt(contrat, annulation, "2026-03-10");
    if (!r.ok) throw new Error(r.message);
    expect(r.saisie).toBe(annulation);
    expect(r.plan.abandons).toEqual(["e1", "e2"]);
    expect(r.plan.signalements.map((s) => s.type)).not.toContain("ACTE_PERIODE_CLOTUREE");
  });

  it("n'applique rien quand la date d'application sort de ce que l'acte indique", () => {
    const court = planifierActeEnPeriodeOuverteCpt(contrat, { ...annulation, dateFin: "2026-03-31" }, "2026-04-01");
    expect(court.ok).toBe(false);
    const apres = planifierActeEnPeriodeOuverteCpt(contrat, annulation, "2027-02-01");
    expect(apres.ok).toBe(false);
    if (!apres.ok) expect(apres.message).toContain("mois clôturé");
  });

  it("les autres actes gardent leur date", () => {
    const tranche = { ...annulation, type: "TRANCHE" as const, primeTtc: c(50) };
    const r = planifierActeEnPeriodeOuverteCpt(contrat, tranche, "2026-04-01");
    expect(r.saisie).toBe(tranche);
  });
});
