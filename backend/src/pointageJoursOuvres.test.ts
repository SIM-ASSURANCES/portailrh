import { describe, expect, it } from "vitest";
import { estJourNonOuvre } from "./pointageJoursOuvres";
import { estJourNonOuvre as depuisPointageUtils } from "./pointage-utils";
import { decompterJours, estJourOuvre, formatJourCivil, parseJourCivil } from "./pointageCongeCalcul";

// Fusion Pointage/Congés, lot 2.2 : « jour ouvré » n'a qu'UNE règle. Le Pointage la lit sur des `Date`, les Congés sur des jours civils
// `AAAA-MM-JJ` ; ce test prouve que les deux entrées donnent le même verdict pour chaque jour d'une année entière, avec ou sans férié.

const local = (a: number, m: number, j: number) => new Date(a, m - 1, j);

describe("une seule règle de jour non ouvré", () => {
  it("pointage-utils réexporte la règle du noyau (même fonction)", () => {
    expect(depuisPointageUtils).toBe(estJourNonOuvre);
  });

  it("samedi et dimanche ne sont jamais ouvrés, du lundi au vendredi ils le sont sans férié", () => {
    expect(estJourNonOuvre(local(2026, 12, 19))).toBe(true); // samedi
    expect(estJourNonOuvre(local(2026, 12, 20))).toBe(true); // dimanche
    for (const j of [14, 15, 16, 17, 18]) expect(estJourNonOuvre(local(2026, 12, j))).toBe(false);
  });

  it("un jour férié en semaine est non ouvré ; un férié un week-end ne change rien ; un autre jour n'est pas touché", () => {
    const feries = [local(2026, 12, 25), local(2026, 12, 19)];
    expect(estJourNonOuvre(local(2026, 12, 25), feries)).toBe(true); // vendredi férié
    expect(estJourNonOuvre(local(2026, 12, 24), feries)).toBe(false);
    expect(estJourNonOuvre(local(2026, 12, 19), feries)).toBe(true); // samedi férié
  });

  it("la comparaison se fait sur le jour calendaire, jamais sur l'heure (bord de journée)", () => {
    const ferie = [new Date(2026, 11, 25, 0, 0, 0, 0)];
    expect(estJourNonOuvre(new Date(2026, 11, 25, 23, 59, 59, 999), ferie)).toBe(true);
    expect(estJourNonOuvre(new Date(2026, 11, 24, 23, 59, 59, 999), ferie)).toBe(false);
    expect(estJourNonOuvre(new Date(2026, 11, 26, 0, 0, 0, 0), ferie)).toBe(true); // samedi
  });

  it("les deux entrées (Date et jour civil) donnent le même verdict pour chacun des 366 jours de 2028, avec des fériés", () => {
    const feriesCivils = ["2028-01-01", "2028-04-17", "2028-05-01", "2028-08-07", "2028-12-25", "2028-02-29"];
    const feriesDates = feriesCivils.map((j) => parseJourCivil(j)!);
    let comptes = 0;
    for (let d = new Date(2028, 0, 1); d.getFullYear() === 2028; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      const civil = formatJourCivil(d);
      expect(estJourOuvre(civil, feriesCivils), civil).toBe(!estJourNonOuvre(d, feriesDates));
      comptes++;
    }
    expect(comptes).toBe(366);
  });

  it("le décompte des jours ouvrés d'une période de congé suit la même règle (week-end et férié exclus)", () => {
    // Du lundi 21 au lundi 28 décembre 2026, Noël (vendredi 25) férié : 21, 22, 23, 24, 28 = 5 jours ouvrés.
    const d = decompterJours({ debut: "2026-12-21", fin: "2026-12-28", joursFeries: ["2026-12-25"] });
    expect(d.nbJoursOuvres).toBe(5);
    expect(d.joursFeriesInclus).toEqual(["2026-12-25"]);
  });
});
