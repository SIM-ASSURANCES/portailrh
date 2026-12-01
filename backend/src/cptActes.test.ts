import { describe, expect, it } from "vitest";

import { acteDiffereCpt, periodesDuContratCpt, planifierActeCpt, vuePeriodesContratCpt, type ContratActesCpt, type EcheanceActeCpt, type PlanActeCpt, type SaisieActeCpt } from "./cptActes";
import { construireEcheancier, enCentimesEcheancier, type FractionnementCpt } from "./cptEcheancier";

const f = (francs: number) => BigInt(francs) * BigInt(100);
const signe = (t: string) => (t.startsWith("-") ? -(enCentimesEcheancier(t.slice(1)) as bigint) : (enCentimesEcheancier(t) as bigint));

/** Échéancier d'origine réel (moteur GC-3e), avec des montants réglés par rang. */
function echeancier(fractionnement: FractionnementCpt, primeTtc: number, regle: Record<number, number> = {}, effet = "2026-01-01", fin = "2026-12-31"): EcheanceActeCpt[] {
  const r = construireEcheancier({ fractionnement, dateEffet: effet, dateEcheance: fin, primeTtc, accessoires: 0, taxe: 0 });
  if (!r.ok) throw new Error(r.erreur);
  return r.echeances.map((e) => {
    const paye = f(regle[e.rang] ?? 0);
    return {
      id: `e${e.rang}`,
      rang: e.rang,
      periodeEffet: null,
      periodeDebut: e.periodeDebut,
      periodeFin: e.periodeFin,
      datePrevue: e.datePrevue,
      etat: paye >= signe(e.montantDu) ? "SOLDEE" : "OUVERTE",
      primeTtc: signe(e.primeTtc),
      primeHt: signe(e.primeHt),
      accessoires: signe(e.accessoires),
      taxe: signe(e.taxe),
      montantRegle: paye,
      enAttente: false,
    };
  });
}

function contrat(echeances: EcheanceActeCpt[], plus: Partial<ContratActesCpt> = {}): ContratActesCpt {
  return {
    statut: "EN_COURS",
    fractionnement: "MENSUEL",
    dateEffet: "2026-01-01",
    dateEcheance: "2026-12-31",
    actes: [{ id: "a-origine", type: "AFFAIRE_NOUVELLE", date: "2026-01-01", dateFin: "2026-12-31", primeTtc: f(120000) }],
    echeances,
    ...plus,
  };
}

const saisie = (plus: Partial<SaisieActeCpt> & Pick<SaisieActeCpt, "type" | "date" | "primeTtc">): SaisieActeCpt => ({
  dateFin: "2026-12-31",
  primeHt: null,
  accessoires: null,
  taxe: null,
  fractionnement: null,
  ...plus,
});

function plan(c: ContratActesCpt, s: SaisieActeCpt): PlanActeCpt {
  const r = planifierActeCpt(c, s);
  if (!r.ok) throw new Error(r.message);
  return r.plan;
}
const motif = (c: ContratActesCpt, s: SaisieActeCpt) => {
  const r = planifierActeCpt(c, s);
  return r.ok ? "" : r.message;
};
const dus = (p: PlanActeCpt) => p.creations.map((e) => e.montantDu);

describe("renouvellement", () => {
  const renouvellement = saisie({ type: "RENOUVELLEMENT", date: "2027-01-01", dateFin: "2027-12-31", primeTtc: f(132000) });

  it("ouvre une nouvelle période avec son échéancier (fractionnement du contrat à défaut de celui de la ligne)", () => {
    const p = plan(contrat(echeancier("MENSUEL", 120000)), renouvellement);
    expect(p.creations).toHaveLength(12);
    expect(new Set(dus(p))).toEqual(new Set(["11000.00"]));
    expect(p.creations.every((e) => e.periodeEffet === "2027-01-01" && e.remplaceEcheanceId === null)).toBe(true);
    expect(p.creations[0].rang).toBe(13);
    expect(p.creations[0].datePrevue).toBe("2027-01-01");
    expect(p.abandons).toEqual([]);
    expect(p.acte.acteOrigineId).toBe("a-origine");
    expect(p.statutContrat).toBeNull();
  });

  it("prend le fractionnement de la ligne quand elle en donne un, et remet un contrat échu en cours", () => {
    const p = plan(contrat(echeancier("MENSUEL", 120000), { statut: "ECHU" }), { ...renouvellement, fractionnement: "COMPTANT" });
    expect(dus(p)).toEqual(["132000.00"]);
    expect(p.statutContrat).toBe("EN_COURS");
  });

  it("un renouvellement qui chevauche la période en cours n'écrit rien", () => {
    expect(motif(contrat(echeancier("MENSUEL", 120000)), { ...renouvellement, date: "2026-12-31" })).toContain("chevaucher");
  });

  it("fractionnement libre : l'acte est retenu, l'échéancier est signalé non généré", () => {
    const p = plan(contrat([], { fractionnement: "LIBRE" }), renouvellement);
    expect(p.creations).toEqual([]);
    expect(p.signalements.map((s) => s.type)).toEqual(["ECHEANCIER_NON_GENERE"]);
  });
});

describe("tranche et avenant d'incorporation", () => {
  it("tranche : une échéance de plus à la date de l'acte, dans la période en cours", () => {
    const p = plan(contrat(echeancier("COMPTANT", 50000)), saisie({ type: "TRANCHE", date: "2026-04-01", primeTtc: f(50000), fractionnement: "MENSUEL" }));
    expect(p.creations).toHaveLength(1);
    expect(p.creations[0]).toMatchObject({ rang: 2, datePrevue: "2026-04-01", montantDu: "50000.00", periodeEffet: null });
  });

  it("avenant sur un échéancier partiellement payé : ajout seul, rien d'existant n'est touché", () => {
    const base = echeancier("MENSUEL", 120000, { 1: 10000, 2: 10000, 3: 4000 });
    const copie = JSON.stringify(base, (_, v) => (typeof v === "bigint" ? v.toString() : v));
    const p = plan(contrat(base), saisie({ type: "AVENANT_INCORPORATION", date: "2026-03-15", primeTtc: f(9000) }));
    expect(p.abandons).toEqual([]);
    expect(dus(p)).toEqual(["9000.00"]);
    expect(p.creations[0]).toMatchObject({ rang: 13, datePrevue: "2026-03-15" });
    expect(JSON.stringify(base, (_, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(copie);
  });

  it("avenant au fractionnement donné par la ligne : réparti de la date de l'acte à la fin de la période", () => {
    const p = plan(contrat(echeancier("MENSUEL", 120000)), saisie({ type: "AVENANT_INCORPORATION", date: "2026-07-01", primeTtc: f(60000), fractionnement: "MENSUEL" }));
    expect(p.creations).toHaveLength(6);
    expect(dus(p).every((d) => d === "10000.00")).toBe(true);
  });

  it("hors période, au-delà de la fin de période ou en négatif : non appliqué", () => {
    const c = contrat(echeancier("MENSUEL", 120000));
    expect(motif(c, saisie({ type: "TRANCHE", date: "2027-02-01", dateFin: "2027-12-31", primeTtc: f(1000) }))).toContain("hors de toute période");
    expect(motif(c, saisie({ type: "TRANCHE", date: "2026-06-01", dateFin: "2027-05-31", primeTtc: f(1000) }))).toContain("au-delà de la fin");
    expect(motif(c, saisie({ type: "AVENANT_INCORPORATION", date: "2026-06-01", primeTtc: f(-1000) }))).toContain("ne peuvent pas être négatifs");
  });

  it("une affaire nouvelle sur une police connue ne recrée rien", () => {
    expect(motif(contrat(echeancier("COMPTANT", 1000)), saisie({ type: "AFFAIRE_NOUVELLE", date: "2026-05-01", primeTtc: f(1000) }))).toContain("déjà enregistrée");
  });
});

describe("retrait et ristourne (cas du plan)", () => {
  // 120 000 en 12 mensualités, les 3 premières payées ; retrait au 15 avril de 27 000 : les 9 échéances futures passent de 90 000 à 63 000.
  const base = () => echeancier("MENSUEL", 120000, { 1: 10000, 2: 10000, 3: 10000 });
  const retrait = saisie({ type: "RETRAIT", date: "2026-04-15", primeTtc: f(-27000) });

  it("remplace les échéances intactes non dues, sans toucher aux dues ni aux payées", () => {
    const p = plan(contrat(base()), retrait);
    // Échéances 5 à 12 (prévues après le 15 avril) : 80 000 − 27 000 = 53 000. L'échéance d'avril (due) reste.
    expect(p.abandons).toEqual(["e5", "e6", "e7", "e8", "e9", "e10", "e11", "e12"]);
    expect(p.creations).toHaveLength(8);
    expect(p.creations.reduce((s, e) => s + signe(e.montantDu), BigInt(0))).toBe(f(53000));
    expect(p.creations.map((e) => e.remplaceEcheanceId)).toEqual(p.abandons);
    expect(p.creations[0]).toMatchObject({ rang: 13, datePrevue: "2026-05-01", montantDu: "6625.00" });
    expect(p.signalements).toEqual([]);
    expect(p.statutContrat).toBeNull();
    expect(p.acte.primeTtc).toBe(f(-27000));
  });

  it("une échéance future payée en partie n'est jamais réécrite : elle est signalée", () => {
    const e = echeancier("MENSUEL", 120000, { 6: 2000 });
    const p = plan(contrat(e), retrait);
    expect(p.abandons).not.toContain("e6");
    expect(p.signalements[0].message).toContain("n° 6");
  });

  it("retrait supérieur aux échéances intactes : le reste n'est imputé nulle part, et c'est dit", () => {
    const p = plan(contrat(base()), { ...retrait, primeTtc: f(-100000) });
    expect(p.abandons).toHaveLength(8);
    expect(p.creations).toEqual([]);
    expect(p.signalements[0].message).toContain("20000.00 FCFA ne sont imputés sur aucune échéance");
  });

  it("des montants positifs sur un retrait ne sont pas retournés en négatif", () => {
    expect(motif(contrat(base()), { ...retrait, primeTtc: f(27000) })).toContain("aucun signe n'est inversé");
    expect(motif(contrat(base()), { ...retrait, primeTtc: BigInt(0) })).toContain("sans montant");
  });

  it("accessoires et taxe sont réduits des montants de l'acte ; une répartition impossible ne modifie pas l'échéancier", () => {
    const avecTaxe = echeancier("COMPTANT", 0 + 10000).map((e) => ({ ...e, datePrevue: "2026-06-01", primeHt: f(9000), taxe: f(1000) }));
    const p = plan(contrat(avecTaxe), saisie({ type: "RETRAIT", date: "2026-04-15", primeTtc: f(-5000), taxe: f(-500) }));
    expect(p.creations[0]).toMatchObject({ montantDu: "5000.00", taxe: "500.00", primeHt: "4500.00" });
    const impossible = plan(contrat(avecTaxe), saisie({ type: "RETRAIT", date: "2026-04-15", primeTtc: f(-5000), taxe: f(-2000) }));
    expect(impossible.abandons).toEqual([]);
    expect(impossible.creations).toEqual([]);
    expect(impossible.signalements[0].message).toContain("l'échéancier n'est pas modifié");
  });

  it("la ristourne montre un montant à rendre, liée au retrait, sans toucher à l'échéancier", () => {
    const c = contrat(base(), {
      actes: [
        { id: "a-origine", type: "AFFAIRE_NOUVELLE", date: "2026-01-01", dateFin: "2026-12-31", primeTtc: f(120000) },
        { id: "a-retrait", type: "RETRAIT", date: "2026-04-15", dateFin: "2026-12-31", primeTtc: f(-27000) },
      ],
    });
    const p = plan(c, saisie({ type: "RISTOURNE", date: "2026-04-20", primeTtc: f(-4000) }));
    expect(p.abandons).toEqual([]);
    expect(p.creations).toEqual([]);
    expect(p.acte.acteOrigineId).toBe("a-retrait");
    expect(p.signalements[0]).toMatchObject({ type: "RISTOURNE_A_RENDRE" });
    expect(p.signalements[0].message).toContain("4000.00 FCFA à rendre");
  });

  it("un rattachement en attente sur une échéance abandonnée est signalé", () => {
    const e = base().map((x) => (x.id === "e7" ? { ...x, enAttente: true } : x));
    expect(plan(contrat(e), retrait).signalements.at(-1)?.message).toContain("échéance n° 7");
    expect(plan(contrat(e), retrait).signalements.at(-1)?.message).not.toContain("Chèque");
  });
});

describe("chèque en attente sur une échéance abandonnée", () => {
  it("le signalement nomme le chèque : ni lui ni le rattachement ne changent", () => {
    const e = echeancier("MENSUEL", 120000).map((x) => (x.id === "e9" ? { ...x, enAttente: true, cheques: ["0001234"] } : x));
    const message = plan(contrat(e), saisie({ type: "ANNULATION", date: "2026-05-01", primeTtc: BigInt(0) })).signalements.at(-1)?.message;
    expect(message).toContain("ne peut plus être confirmé ni validé");
    expect(message).toContain("Chèque n° 0001234");
  });
});

describe("annulation en cours de période", () => {
  const base = () => echeancier("MENSUEL", 120000, { 1: 10000 });
  const annulation = saisie({ type: "ANNULATION", date: "2026-05-01", primeTtc: BigInt(0) });

  it("abandonne les échéances non encore dues et résilie ; une échéance du jour reste due", () => {
    const p = plan(contrat(base()), annulation);
    expect(p.abandons).toEqual(["e6", "e7", "e8", "e9", "e10", "e11", "e12"]);
    expect(p.statutContrat).toBe("RESILIE");
    expect(p.creations).toEqual([]);
  });

  it("abandonne aussi une période suivante déjà enregistrée", () => {
    const c = contrat(
      [...base(), { ...base()[0], id: "r1", rang: 13, periodeEffet: "2027-01-01", datePrevue: "2027-01-01", montantRegle: BigInt(0), etat: "OUVERTE" }],
      {
        actes: [
          { id: "a-origine", type: "AFFAIRE_NOUVELLE", date: "2026-01-01", dateFin: "2026-12-31", primeTtc: f(120000) },
          { id: "a-renouv", type: "RENOUVELLEMENT", date: "2027-01-01", dateFin: "2027-12-31", primeTtc: f(10000) },
        ],
      }
    );
    expect(plan(c, annulation).abandons).toContain("r1");
  });

  it("signale un montant différent du bordereau et une échéance future déjà payée, sans calculer de somme à rendre", () => {
    const p = plan(contrat(echeancier("MENSUEL", 120000, { 8: 10000 })), { ...annulation, primeTtc: f(-99000) });
    expect(p.abandons).not.toContain("e8");
    expect(p.signalements.map((s) => s.type)).toEqual(["ACTE_ECHEANCIER_A_VERIFIER", "ACTE_MONTANT_ANNULATION"]);
  });

  it("rien d'autre qu'une ristourne sur un contrat résilié", () => {
    const c = contrat(base(), { statut: "RESILIE" });
    expect(motif(c, annulation)).toContain("déjà annulé ou résilié");
    expect(motif(c, saisie({ type: "TRANCHE", date: "2026-06-01", primeTtc: f(1) }))).toContain("déjà annulé ou résilié");
    expect(planifierActeCpt(c, saisie({ type: "RISTOURNE", date: "2026-06-01", primeTtc: f(-1) })).ok).toBe(true);
  });
});

describe("acte à effet futur (C-58)", () => {
  it("seuls un retrait et une annulation attendent leur date d'effet ; le jour même s'applique", () => {
    expect(acteDiffereCpt("ANNULATION", "2027-03-01", "2026-12-01")).toBe(true);
    expect(acteDiffereCpt("RETRAIT", "2027-03-01", "2027-02-28")).toBe(true);
    expect(acteDiffereCpt("ANNULATION", "2027-03-01", "2027-03-01")).toBe(false);
    expect(acteDiffereCpt("RENOUVELLEMENT", "2027-03-01", "2026-12-01")).toBe(false);
  });
});

describe("périodes et vue d'un contrat", () => {
  const actes = [
    { id: "a1", type: "AFFAIRE_NOUVELLE" as const, date: "2026-01-01", dateFin: null, primeTtc: f(120000) },
    { id: "a2", type: "RISTOURNE" as const, date: "2026-03-01", dateFin: "2026-12-31", primeTtc: f(-3000) },
    { id: "a3", type: "RENOUVELLEMENT" as const, date: "2027-01-01", dateFin: "2027-12-31", primeTtc: f(132000) },
  ];
  const vue = (statut: string, abandonneLe: string | null, aujourdhui: string) =>
    vuePeriodesContratCpt(
      {
        statut,
        abandonneLe,
        dateEffet: "2026-01-01",
        dateEcheance: "2026-12-31",
        actes,
        echeances: [
          { periodeEffet: null, etat: "OUVERTE", montantDu: f(120000), montantRegle: f(20000) },
          { periodeEffet: "2027-01-01", etat: "ANNULEE", montantDu: f(132000), montantRegle: BigInt(0) },
        ],
      },
      aujourdhui
    );

  it("première période depuis le contrat (acte ancien sans fin), puis une par renouvellement", () => {
    expect(periodesDuContratCpt({ dateEffet: "2026-01-01", dateEcheance: "2026-12-31", actes }).map((p) => [p.debut, p.fin, p.cle])).toEqual([
      ["2026-01-01", "2026-12-31", null],
      ["2027-01-01", "2027-12-31", "2027-01-01"],
    ]);
  });

  it("état de chaque période, actes rangés, montants et ristournes à rendre", () => {
    const v = vue("EN_COURS", null, "2026-06-01");
    expect(v.periodes.map((p) => p.etat)).toEqual(["EN_COURS", "A_VENIR"]);
    expect(v.periodes.map((p) => p.actes.map((a) => a.id))).toEqual([["a1", "a2"], ["a3"]]);
    expect(v.periodes[0]).toMatchObject({ du: f(120000), regle: f(20000), abandonne: BigInt(0) });
    expect(v.periodes[1]).toMatchObject({ du: BigInt(0), abandonne: f(132000) });
    expect(v.aRendre).toBe(f(3000));
  });

  it("après une résiliation, la période touchée et les suivantes sont résiliées, les précédentes terminées", () => {
    expect(vue("RESILIE", "2027-03-01", "2027-06-01").periodes.map((p) => p.etat)).toEqual(["TERMINEE", "RESILIEE"]);
  });
});
