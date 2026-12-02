import { describe, expect, it } from "vitest";

import {
  declarationAProuverCpt,
  ageEnJoursCpt,
  clePalierCpt,
  debutAnneeCpt,
  ecartTechniqueReelCpt,
  dateLimiteAgeCpt,
  jourTexteCpt,
  libelleAgeCpt,
  lundiDeLaSemaineCpt,
  messagePalierCpt,
  messageResumeHebdoCpt,
  permissionsDestinatairesCpt,
  prioritePalierCpt,
  lireFiltresSuiviCpt,
  pageDemandeeCpt,
  palierAtteintCpt,
  planifierPaliersCpt,
  seuilDuPalierCpt,
  type LigneAgeeCpt,
  type SeuilsPaliersCpt,
} from "./cptSuiviHebdo";

const SEUILS: SeuilsPaliersCpt = { relanceJours: 7, alerteJours: 30, escaladeJours: 60 };
const MAINTENANT = new Date("2026-11-24T08:00:00Z");

describe("âge d'une ligne", () => {
  it("compte les jours du calendrier, pas des tranches de 24 heures", () => {
    expect(ageEnJoursCpt("2026-11-24", MAINTENANT)).toBe(0);
    expect(ageEnJoursCpt("2026-11-17", MAINTENANT)).toBe(7);
    expect(ageEnJoursCpt(new Date("2026-10-25T23:59:00Z"), MAINTENANT)).toBe(30);
    expect(ageEnJoursCpt("2026-11-30", MAINTENANT)).toBe(-6);
  });
  it("traverse les fins de mois et d'année", () => {
    expect(ageEnJoursCpt("2025-12-31", new Date("2026-01-02T00:00:00Z"))).toBe(2);
  });
  it("la date limite d'un âge minimum est cohérente avec l'âge", () => {
    for (const jours of [7, 30, 60]) {
      const limite = dateLimiteAgeCpt(MAINTENANT, jours);
      expect(ageEnJoursCpt(limite, MAINTENANT)).toBe(jours);
      expect(ageEnJoursCpt(dateLimiteAgeCpt(MAINTENANT, jours - 1), MAINTENANT)).toBe(jours - 1);
    }
    expect(jourTexteCpt(MAINTENANT)).toBe("2026-11-24");
  });
  it("libellé d'âge", () => {
    expect(libelleAgeCpt(0)).toBe("aujourd'hui");
    expect(libelleAgeCpt(1)).toBe("1 jour");
    expect(libelleAgeCpt(12)).toBe("12 jours");
  });
});

describe("paliers 7 / 30 / 60", () => {
  it("le seuil est inclus et le palier le plus élevé l'emporte", () => {
    expect(palierAtteintCpt(6, SEUILS)).toBeNull();
    expect(palierAtteintCpt(7, SEUILS)).toBe("RELANCE");
    expect(palierAtteintCpt(29, SEUILS)).toBe("RELANCE");
    expect(palierAtteintCpt(30, SEUILS)).toBe("ALERTE");
    expect(palierAtteintCpt(59, SEUILS)).toBe("ALERTE");
    expect(palierAtteintCpt(60, SEUILS)).toBe("ESCALADE");
    expect(palierAtteintCpt(400, SEUILS)).toBe("ESCALADE");
  });
  it("suit les seuils paramétrés", () => {
    const s = { relanceJours: 3, alerteJours: 10, escaladeJours: 20 };
    expect(palierAtteintCpt(3, s)).toBe("RELANCE");
    expect(palierAtteintCpt(20, s)).toBe("ESCALADE");
    expect(seuilDuPalierCpt("ALERTE", s)).toBe(10);
  });
});

describe("planification des paliers (idempotence et premier passage)", () => {
  const ligne = (id: string, age: number, objet: LigneAgeeCpt["objet"] = "ENCAISSEMENT"): LigneAgeeCpt => ({ objet, id, age });

  it("envoie le palier atteint, une seule fois", () => {
    const premier = planifierPaliersCpt([ligne("a", 8)], new Set(), SEUILS, false);
    expect(premier.aEnvoyer).toEqual([{ objet: "ENCAISSEMENT", id: "a", palier: "RELANCE" }]);
    expect(premier.silencieux).toEqual([]);
    // Le même jour, ou le lendemain : le palier est réservé, rien ne repart.
    const reserves = new Set([clePalierCpt("ENCAISSEMENT", "a", "RELANCE")]);
    expect(planifierPaliersCpt([ligne("a", 8)], reserves, SEUILS, false)).toEqual({ aEnvoyer: [], silencieux: [] });
    expect(planifierPaliersCpt([ligne("a", 20)], reserves, SEUILS, false)).toEqual({ aEnvoyer: [], silencieux: [] });
  });

  it("à 30 puis 60 jours, chaque palier part une fois", () => {
    let reserves = new Set([clePalierCpt("CONTRAT", "c", "RELANCE")]);
    const alerte = planifierPaliersCpt([ligne("c", 30, "CONTRAT")], reserves, SEUILS, false);
    expect(alerte.aEnvoyer).toEqual([{ objet: "CONTRAT", id: "c", palier: "ALERTE" }]);
    reserves = new Set([...reserves, clePalierCpt("CONTRAT", "c", "ALERTE")]);
    const escalade = planifierPaliersCpt([ligne("c", 60, "CONTRAT")], reserves, SEUILS, false);
    expect(escalade.aEnvoyer).toEqual([{ objet: "CONTRAT", id: "c", palier: "ESCALADE" }]);
  });

  it("une ligne qui franchit plusieurs paliers d'un coup ne reçoit que le plus élevé", () => {
    const plan = planifierPaliersCpt([ligne("x", 45)], new Set(), SEUILS, false);
    expect(plan.aEnvoyer).toEqual([{ objet: "ENCAISSEMENT", id: "x", palier: "ALERTE" }]);
    expect(plan.silencieux).toEqual([{ objet: "ENCAISSEMENT", id: "x", palier: "RELANCE" }]);
  });

  it("au premier passage, tout est réservé sans aucun envoi", () => {
    const plan = planifierPaliersCpt([ligne("a", 8), ligne("b", 45), ligne("c", 90), ligne("d", 2)], new Set(), SEUILS, true);
    expect(plan.aEnvoyer).toEqual([]);
    expect(plan.silencieux.map((r) => `${r.id}:${r.palier}`).sort()).toEqual(["a:RELANCE", "b:ALERTE", "b:RELANCE", "c:ALERTE", "c:ESCALADE", "c:RELANCE"]);
  });

  it("une ligne trop récente ne réserve rien", () => {
    expect(planifierPaliersCpt([ligne("a", 6)], new Set(), SEUILS, false)).toEqual({ aEnvoyer: [], silencieux: [] });
  });

  it("un encaissement et un contrat de même identifiant ne se confondent pas", () => {
    const reserves = new Set([clePalierCpt("ENCAISSEMENT", "z", "RELANCE")]);
    const plan = planifierPaliersCpt([ligne("z", 8, "CONTRAT")], reserves, SEUILS, false);
    expect(plan.aEnvoyer).toEqual([{ objet: "CONTRAT", id: "z", palier: "RELANCE" }]);
  });
});

describe("filtres GET", () => {
  const connus = { comptesIds: ["co-1", "co-2"], partenairesIds: ["pa-1"] };
  it("ignore tout ce qui est invalide, sans lever d'erreur", () => {
    const f = lireFiltresSuiviCpt({ du: "2026-02-30", au: "pas une date", compte: "inconnu", partenaire: "inconnu", branche: "AUTO" }, connus);
    expect(f).toEqual({ du: null, au: null, compteId: null, partenaireId: null, branche: null });
  });
  it("retient les valeurs valides", () => {
    const f = lireFiltresSuiviCpt({ du: "2026-01-01", au: "2026-03-31", compte: "co-2", partenaire: "pa-1", branche: "SANTE" }, connus);
    expect(f).toEqual({ du: "2026-01-01", au: "2026-03-31", compteId: "co-2", partenaireId: "pa-1", branche: "SANTE" });
  });
  it("page demandée : entier d'au moins 1", () => {
    expect(pageDemandeeCpt(undefined)).toBe(1);
    expect(pageDemandeeCpt("0")).toBe(1);
    expect(pageDemandeeCpt("-3")).toBe(1);
    expect(pageDemandeeCpt("abc")).toBe(1);
    expect(pageDemandeeCpt("3")).toBe(3);
    expect(pageDemandeeCpt("2.9")).toBe(2);
  });
});

describe("destinataires et messages des paliers", () => {
  it("relance : ceux qui traitent la ligne ; alerte : le RFCRH ; escalade : la direction", () => {
    expect(permissionsDestinatairesCpt("ENCAISSEMENT", "RELANCE")).toEqual(["cpt.confirmer_rattachement", "cpt.identifier_encaissement"]);
    expect(permissionsDestinatairesCpt("CONTRAT", "RELANCE")).toEqual(["cpt.importer_production", "cpt.saisir_contrat"]);
    for (const objet of ["ENCAISSEMENT", "CONTRAT"] as const) {
      expect(permissionsDestinatairesCpt(objet, "ALERTE")).toEqual(["cpt.valider_rattachement"]);
      expect(permissionsDestinatairesCpt(objet, "ESCALADE")).toEqual(["cpt.trancher_litige"]);
    }
    expect(prioritePalierCpt("RELANCE")).toBe("INFO");
    expect(prioritePalierCpt("ESCALADE")).toBe("IMPORTANT");
  });

  it("message groupé : seuil, pluriel, cinq références au plus", () => {
    const un = messagePalierCpt({ objet: "ENCAISSEMENT", palier: "RELANCE", seuils: SEUILS, references: ["CPE-2026-000001"] });
    expect(un.titre).toBe("Relance : 1 encaissement sans contrat depuis 7 jours ou plus");
    expect(un.message).toBe("Références : CPE-2026-000001. Ouvrez le contrôle hebdomadaire pour traiter cette ligne.");
    const sept = messagePalierCpt({ objet: "CONTRAT", palier: "ESCALADE", seuils: SEUILS, references: ["P1", "P2", "P3", "P4", "P5", "P6", "P7"] });
    expect(sept.titre).toBe("Escalade : 7 contrats déclarés payés sans encaissement depuis 60 jours ou plus");
    expect(sept.message).toBe("Polices : P1, P2, P3, P4, P5 et 2 autres. Ouvrez le contrôle hebdomadaire pour traiter ces lignes.");
    expect(messagePalierCpt({ objet: "CONTRAT", palier: "ALERTE", seuils: { relanceJours: 3, alerteJours: 10, escaladeJours: 20 }, references: ["P1"] }).titre).toContain("depuis 10 jours ou plus");
  });

  it("le message ne contient aucun nom de personne : seulement des références", () => {
    const m = messagePalierCpt({ objet: "ENCAISSEMENT", palier: "ALERTE", seuils: SEUILS, references: ["CPE-2026-000009"] });
    expect(`${m.titre} ${m.message}`).not.toMatch(/Kouassi|Awa|Yao/);
  });

  it("résumé du lundi : rien à signaler = aucun message", () => {
    expect(messageResumeHebdoCpt({ objet: "ENCAISSEMENT", total: 0, relance: 0, alerte: 0, seuils: SEUILS })).toBeNull();
    const m = messageResumeHebdoCpt({ objet: "CONTRAT", total: 4, relance: 3, alerte: 1, seuils: SEUILS });
    expect(m?.titre).toBe("Contrôle de la semaine : 4 contrats déclarés payés sans encaissement");
    expect(m?.message).toBe("4 contrats déclarés payés sans encaissement à traiter, dont 3 depuis 7 jours ou plus et 1 depuis 30 jours ou plus.");
  });

  it("lundi de la semaine", () => {
    expect(lundiDeLaSemaineCpt("2027-03-01")).toBe("2027-03-01"); // lundi
    expect(lundiDeLaSemaineCpt("2027-03-03")).toBe("2027-03-01"); // mercredi
    expect(lundiDeLaSemaineCpt("2027-03-07")).toBe("2027-03-01"); // dimanche
    expect(lundiDeLaSemaineCpt("2027-03-08")).toBe("2027-03-08");
    expect(lundiDeLaSemaineCpt("2027-01-01")).toBe("2026-12-28"); // chevauche l'année
  });
});

describe("écart technique / réel (GC-6c)", () => {
  it("début d'année", () => {
    expect(debutAnneeCpt(new Date("2026-11-24T08:00:00Z"))).toBe("2026-01-01");
    expect(debutAnneeCpt(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01-01");
  });
  it("écart = technique − réel, au centime, positif quand la production déclare plus que les relevés", () => {
    const e = ecartTechniqueReelCpt({ depuis: "2026-01-01", nbContrats: 5, technique: "50000", reel: "2500.5" });
    expect(e).toEqual({ depuis: "2026-01-01", nbContrats: 5, technique: "50000.00", reel: "2500.50", ecart: "47499.50" });
  });
  it("aucune donnée : écart nul ; réel supérieur au technique : écart négatif", () => {
    expect(ecartTechniqueReelCpt({ depuis: "2026-01-01", nbContrats: 0, technique: null, reel: null }).ecart).toBe("0.00");
    expect(ecartTechniqueReelCpt({ depuis: "2026-01-01", nbContrats: 1, technique: "100", reel: "130" }).ecart).toBe("-30.00");
  });
});

describe("C-82 — date et référence d'un contrat « déclaré payé sans encaissement » quand un acte les porte", () => {
  const d = (t: string) => new Date(`${t}T00:00:00.000Z`);
  const contrat = { datePaiementDeclaree: d("2026-01-10"), referencePaiementDeclaree: "REF-CONTRAT", creeAt: d("2026-01-15") };

  it("contrat seul non prouvé : ses propres date et référence (inchangé)", () => {
    expect(declarationAProuverCpt({ ...contrat, declarationContrat: true, actes: [] })).toEqual({ date: d("2026-01-10"), dateParDefaut: false, reference: "REF-CONTRAT" });
    expect(declarationAProuverCpt({ ...contrat, datePaiementDeclaree: null, declarationContrat: true, actes: [] })).toEqual({ date: d("2026-01-15"), dateParDefaut: true, reference: "REF-CONTRAT" });
  });

  it("acte seul non prouvé (le contrat l'est) : la date et la référence de la ligne de l'acte", () => {
    const r = declarationAProuverCpt({ ...contrat, declarationContrat: false, actes: [{ datePaiementDeclaree: d("2026-06-02"), referencePaiementDeclaree: "REF-ACTE" }] });
    expect(r).toEqual({ date: d("2026-06-02"), dateParDefaut: false, reference: "REF-ACTE" });
  });

  it("les deux : la plus ancienne déclaration non prouvée", () => {
    const actes = [{ datePaiementDeclaree: d("2026-06-02"), referencePaiementDeclaree: "REF-ACTE" }];
    expect(declarationAProuverCpt({ ...contrat, declarationContrat: true, actes }).reference).toBe("REF-CONTRAT");
    expect(declarationAProuverCpt({ ...contrat, datePaiementDeclaree: d("2026-07-01"), declarationContrat: true, actes }).reference).toBe("REF-ACTE");
  });

  it("acte sans date ni référence enregistrées : lecture d'avant (celle du contrat)", () => {
    expect(declarationAProuverCpt({ ...contrat, declarationContrat: false, actes: [{ datePaiementDeclaree: null, referencePaiementDeclaree: null }] })).toEqual({ date: d("2026-01-10"), dateParDefaut: false, reference: "REF-CONTRAT" });
  });
});
