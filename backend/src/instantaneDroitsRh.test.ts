import { describe, expect, it } from "vitest";
import {
  PERMISSIONS_CANONIQUES,
  cleCanonique,
  comparerInstantanes,
  construireInstantane,
  estPermissionDuPerimetre,
  type LectureDroits,
} from "./instantaneDroitsRh";

function lectureAvant(): LectureDroits {
  return {
    modules: [
      { key: "pointage", label: "Pointage RH", isActive: true },
      { key: "conges", label: "Congés", isActive: true },
      { key: "tresorerie", label: "Trésorerie", isActive: true },
    ],
    permissions: [
      { key: "pointage.pointer", label: "Pointer", moduleKey: "pointage" },
      { key: "pointage.corriger_pointage", label: "Corriger", moduleKey: "pointage" },
      { key: "conges.soumettre", label: "Demander", moduleKey: "conges" },
      { key: "conges.valider_rh", label: "Valider", moduleKey: "conges" },
      { key: "treso.valider_demande", label: "Hors périmètre", moduleKey: "tresorerie" },
    ],
    roles: [
      { name: "RH", estAdmin: false, nbComptesActifs: 2, permissions: ["pointage.corriger_pointage", "conges.valider_rh", "treso.valider_demande"] },
      { name: "Collaborateur", estAdmin: false, nbComptesActifs: 8, permissions: ["pointage.pointer", "conges.soumettre"] },
    ],
    delegations: [
      { donneurId: "u1", beneficiaireId: "u2", permissionKey: "pointage.pointer", estActive: true, revokedAt: null },
      { donneurId: "u1", beneficiaireId: "u3", permissionKey: "treso.effectuer_reglement", estActive: true, revokedAt: null },
    ],
    donnees: [
      { table: "Pointage", lignes: 10, empreinte: "aaa" },
      { table: "DemandeConge", lignes: 0, empreinte: null },
    ],
  };
}

/** L'état attendu après le lot 1 : 4 clés renommées, module `conges` supprimé, mêmes droits. */
function lectureApresFusion(): LectureDroits {
  const l = lectureAvant();
  return {
    ...l,
    modules: l.modules.filter((m) => m.key !== "conges"),
    permissions: l.permissions.map((p) =>
      p.key === "conges.soumettre"
        ? { ...p, key: "pointage.demander_conge", moduleKey: "pointage" }
        : p.key === "conges.valider_rh"
          ? { ...p, key: "pointage.valider_conge", moduleKey: "pointage" }
          : p
    ),
    roles: l.roles.map((r) => ({
      ...r,
      permissions: r.permissions.map((k) => (k === "conges.soumettre" ? "pointage.demander_conge" : k === "conges.valider_rh" ? "pointage.valider_conge" : k)),
    })),
  };
}

const T = "2026-12-17T00:00:00.000Z";

describe("instantané des droits Pointage et Congés", () => {
  it("le périmètre compte 13 permissions (9 Pointage + 4 Congés)", () => {
    expect(PERMISSIONS_CANONIQUES).toHaveLength(13);
    expect(new Set(PERMISSIONS_CANONIQUES).size).toBe(13);
  });

  it("une clé de congé renommée garde sa clé canonique ; les autres clés ne bougent pas", () => {
    expect(cleCanonique("pointage.valider_conge")).toBe("conges.valider_rh");
    expect(cleCanonique("pointage.consulter_conges")).toBe("conges.consulter_tous");
    expect(cleCanonique("pointage.consulter_tous")).toBe("pointage.consulter_tous");
    expect(estPermissionDuPerimetre("pointage.demander_conge")).toBe(true);
    expect(estPermissionDuPerimetre("conges.annuler")).toBe(true);
    expect(estPermissionDuPerimetre("treso.valider_demande")).toBe(false);
  });

  it("l'instantané se limite aux 13 permissions et ne garde que des clés canoniques triées", () => {
    const i = construireInstantane(lectureApresFusion(), T);
    expect(i.permissions.map((p) => p.canonique)).toEqual(["conges.soumettre", "conges.valider_rh", "pointage.corriger_pointage", "pointage.pointer"]);
    expect(i.roles.find((r) => r.name === "RH")?.permissions).toEqual(["conges.valider_rh", "pointage.corriger_pointage"]);
    expect(i.delegations).toHaveLength(1);
    expect(i.modules.map((m) => m.key)).toEqual(["pointage"]);
  });

  it("la fusion attendue (4 clés renommées, module supprimé) n'est PAS une différence", () => {
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(lectureApresFusion(), T));
    expect(r.differences).toEqual([]);
    expect(r.informations).toContain("Modules concernés : conges, pointage → pointage");
    expect(r.informations).toContain("conges.soumettre (conges) → pointage.demander_conge (pointage)");
  });

  it("deux lectures identiques ne donnent ni différence ni information", () => {
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(lectureAvant(), T));
    expect(r).toEqual({ differences: [], informations: [] });
  });

  it("une permission perdue par un rôle est une différence", () => {
    const apres = lectureApresFusion();
    apres.roles[0].permissions = apres.roles[0].permissions.filter((k) => k !== "pointage.valider_conge");
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(apres, T));
    expect(r.differences).toEqual(["Rôle « RH » : permission PERDUE conges.valider_rh"]);
  });

  it("une permission gagnée à tort par un rôle est une différence", () => {
    const apres = lectureApresFusion();
    apres.roles[1].permissions.push("pointage.consulter_conges");
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(apres, T));
    expect(r.differences).toEqual(["Rôle « Collaborateur » : permission GAGNÉE conges.consulter_tous"]);
  });

  it("une délégation modifiée ou révoquée est une différence", () => {
    const apres = lectureApresFusion();
    apres.delegations[0] = { ...apres.delegations[0], estActive: false, revokedAt: new Date(T) };
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(apres, T));
    expect(r.differences).toHaveLength(2);
    expect(r.differences[0]).toContain("Délégation disparue ou modifiée");
  });

  it("une donnée métier touchée (nombre de lignes ou contenu) est une différence", () => {
    const apres = lectureApresFusion();
    apres.donnees[0] = { table: "Pointage", lignes: 10, empreinte: "bbb" };
    apres.donnees[1] = { table: "DemandeConge", lignes: 1, empreinte: "ccc" };
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(apres, T));
    expect(r.differences).toEqual([
      "Table DemandeConge : 0 → 1 ligne(s)",
      "Table Pointage : contenu modifié (empreinte différente, même nombre de lignes)",
    ]);
  });

  it("un rôle supprimé ou ajouté et un changement de nombre de comptes sont des différences", () => {
    const apres = lectureApresFusion();
    apres.roles[1].nbComptesActifs = 7;
    apres.roles.push({ name: "Nouveau", estAdmin: false, nbComptesActifs: 0, permissions: [] });
    const r = comparerInstantanes(construireInstantane(lectureAvant(), T), construireInstantane(apres, T));
    expect(r.differences).toEqual(["Rôle « Collaborateur » : comptes actifs 8 → 7", "Rôle apparu : Nouveau"]);
  });
});
