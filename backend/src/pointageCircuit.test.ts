import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PERMISSION_DG_REPLI,
  comptesDuNiveau,
  permissionDuNiveau,
  refusActeurSurDecideur,
  resoudreEtapeResponsableRh,
  responsableUtilisable,
  resoudreNiveauRH,
  type MessagesRefusCircuit,
  type ServiceCollaborateur,
} from "./pointageCircuit";
import { resoudreDecideurJustification, refusDecideur, destinatairesDecideur } from "./justificationPointage";
import { decideurPourStatutConge, refusDecideurConge, destinatairesEtapeConge, resoudreEtapeResponsable as etapeConge } from "./pointageConge";
import { PERMISSION_RH_POINTAGE } from "./pointage-utils";
import { POINTAGE_PERM } from "./pointagePermissions";

const svc = (p: Partial<ServiceCollaborateur> = {}): ServiceCollaborateur => ({ name: "Commercial", responsableId: "resp", responsableActif: true, ...p });
const MESSAGES: MessagesRefusCircuit = { propre: "P", reserveResponsable: "S", reserveRH: "R", reserveDG: "D" };

describe("noyau du circuit — étape responsable", () => {
  it("le responsable actuel décide quand il est actif et n'est pas le demandeur", () => {
    expect(resoudreEtapeResponsableRh("u1", svc())).toEqual({ requise: true, responsableId: "resp" });
  });
  it.each([
    ["SANS_SERVICE", null, "u1"],
    ["SANS_RESPONSABLE", svc({ responsableId: null }), "u1"],
    ["EST_RESPONSABLE", svc({ responsableId: "u1" }), "u1"],
    ["RESPONSABLE_INACTIF", svc({ responsableActif: false }), "u1"],
  ] as const)("raison %s : le responsable ne décide pas", (raison, service, demandeur) => {
    expect(resoudreEtapeResponsableRh(demandeur, service)).toEqual({ requise: false, raison });
  });
  it("le demandeur qui EST le responsable l'emporte sur un responsable désactivé (ordre des raisons)", () => {
    expect(resoudreEtapeResponsableRh("u1", svc({ responsableId: "u1", responsableActif: false }))).toEqual({ requise: false, raison: "EST_RESPONSABLE" });
  });
});

describe("noyau du circuit — niveaux RH / DG / personne", () => {
  it("RH dès qu'un autre compte RH que le demandeur existe", () => {
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: ["u1", "rh2"], comptesDG: ["dg"] })).toBe("RH");
  });
  it("le demandeur seul compte RH : repli sur le DG", () => {
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: ["u1"], comptesDG: ["dg"] })).toBe("DG");
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: [], comptesDG: ["dg"] })).toBe("DG");
  });
  it("ni autre RH ni autre DG : personne", () => {
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: ["u1"], comptesDG: ["u1"] })).toBe("AUCUN");
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: [], comptesDG: [] })).toBe("AUCUN");
  });
  it("comptesDG non fourni (justifications) : le DG est supposé disponible, jamais « personne »", () => {
    expect(resoudreNiveauRH({ demandeurId: "u1", comptesRH: [] })).toBe("DG");
  });
});

describe("noyau du circuit — refus d'un acteur", () => {
  const refus = (decideur: Parameters<typeof refusActeurSurDecideur>[0]["decideur"], acteur: { id: string; rolePermissions: string[] }, demandeurId = "u1") =>
    refusActeurSurDecideur({ decideur, acteur, demandeurId, permissionRH: "p.rh", messages: MESSAGES });

  it("le demandeur ne décide jamais, même avec toutes les permissions et même s'il est le responsable désigné", () => {
    const tout = { id: "u1", rolePermissions: ["p.rh", PERMISSION_DG_REPLI] };
    expect(refus({ type: "RH" }, tout)).toBe("P");
    expect(refus({ type: "DG" }, tout)).toBe("P");
    expect(refus({ type: "RESPONSABLE", responsableId: "u1" }, tout)).toBe("P");
  });
  it("responsable : seul le responsable désigné", () => {
    expect(refus({ type: "RESPONSABLE", responsableId: "resp" }, { id: "resp", rolePermissions: [] })).toBeNull();
    expect(refus({ type: "RESPONSABLE", responsableId: "resp" }, { id: "rh", rolePermissions: ["p.rh"] })).toBe("S");
  });
  it("RH : la permission de l'étape RH lue sur le RÔLE", () => {
    expect(refus({ type: "RH" }, { id: "rh", rolePermissions: ["p.rh"] })).toBeNull();
    expect(refus({ type: "RH" }, { id: "x", rolePermissions: [PERMISSION_DG_REPLI] })).toBe("R");
  });
  it("DG : la permission du repli", () => {
    expect(refus({ type: "DG" }, { id: "dg", rolePermissions: [PERMISSION_DG_REPLI] })).toBeNull();
    expect(refus({ type: "DG" }, { id: "rh", rolePermissions: ["p.rh"] })).toBe("D");
  });
});

describe("noyau du circuit — destinataires", () => {
  it("jamais le demandeur ; le DG n'est prévenu qu'au niveau DG ; personne au niveau AUCUN", () => {
    const base = { demandeurId: "u1", comptesRH: ["u1", "rh"], comptesDG: ["dg", "u1"] };
    expect(comptesDuNiveau({ ...base, niveau: "RH" })).toEqual(["rh"]);
    expect(comptesDuNiveau({ ...base, niveau: "DG" })).toEqual(["dg"]);
    expect(comptesDuNiveau({ ...base, niveau: "AUCUN" })).toEqual([]);
  });
  it("permission du niveau : la permission RH passée en paramètre, ou celle du repli DG", () => {
    expect(permissionDuNiveau("RH", "p.rh")).toBe("p.rh");
    expect(permissionDuNiveau("DG", "p.rh")).toBe(PERMISSION_DG_REPLI);
  });
});

describe("les deux moteurs rendent le même décideur pour la même situation (une seule chaîne)", () => {
  const cas: Array<[string, ServiceCollaborateur | null, string[], string[]]> = [
    ["service normal", svc(), ["rh1"], ["dg"]],
    ["sans service", null, ["rh1"], ["dg"]],
    ["sans responsable", svc({ responsableId: null }), ["rh1"], ["dg"]],
    ["responsable inactif", svc({ responsableActif: false }), ["rh1"], ["dg"]],
    ["demandeur responsable, un autre RH", svc({ responsableId: "u1" }), ["rh1"], ["dg"]],
    ["demandeur responsable et seul RH", svc({ responsableId: "u1" }), ["u1"], ["dg"]],
    ["demandeur responsable, aucun RH", svc({ responsableId: "u1" }), [], ["dg"]],
  ];
  it.each(cas)("%s", (_nom, service, rh, dg) => {
    const justif = resoudreDecideurJustification({ collaborateurId: "u1", service, comptesRH: rh });
    const conge = decideurPourStatutConge("EN_ATTENTE_RESPONSABLE", { demandeurId: "u1", service, comptesRH: rh, comptesDG: dg });
    expect(conge?.type).toBe(justif.type);
    if (justif.type === "RESPONSABLE") expect(conge).toEqual({ type: "RESPONSABLE", responsableId: justif.responsableId });
    expect(etapeConge({ demandeurId: "u1", service, comptesRH: rh, comptesDG: dg })).toEqual(resoudreEtapeResponsableRh("u1", service));
  });

  it("chaque moteur garde SES messages et sa permission RH, avec la même règle de refus", () => {
    const acteurRH = { id: "rh1", rolePermissions: [PERMISSION_RH_POINTAGE] };
    const acteurCongeRH = { id: "rh1", rolePermissions: [POINTAGE_PERM.validerConge] };
    // Une justification se décide avec pointage.corriger_pointage, un congé avec pointage.valider_conge : deux permissions (D3).
    expect(refusDecideur({ type: "RH", raison: "SANS_SERVICE" }, acteurRH, "u1")).toBeNull();
    expect(refusDecideur({ type: "RH", raison: "SANS_SERVICE" }, acteurCongeRH, "u1")).toBe("Cette justification est décidée par la RH.");
    expect(refusDecideurConge({ type: "RH", repli: false }, acteurCongeRH, "u1")).toBeNull();
    expect(refusDecideurConge({ type: "RH", repli: false }, acteurRH, "u1")).toBe("Cette demande est décidée par la RH.");
  });

  it("destinataires : même logique de niveau, forme propre à chaque moteur", () => {
    expect(destinatairesDecideur({ type: "DG", raison: "SANS_SERVICE" }, "u1")).toEqual({ type: "PERMISSION", permission: PERMISSION_DG_REPLI, exclureUserId: "u1" });
    expect(destinatairesDecideur({ type: "RH", raison: "SANS_SERVICE" }, "u1")).toEqual({ type: "PERMISSION", permission: PERMISSION_RH_POINTAGE, exclureUserId: "u1" });
    expect(destinatairesEtapeConge("EN_ATTENTE_RH", { demandeurId: "u1", service: null, comptesRH: ["u1", "rh"], comptesDG: ["dg"] })).toEqual(["rh"]);
  });
});

describe("indépendance : le noyau ne dépend d'aucun autre module", () => {
  it("aucun import, une seule référence littérale à Trésorerie (le repli DG, décision D4)", () => {
    // Code seul : les commentaires citent la permission pour l'expliquer.
    const source = readFileSync(path.join(__dirname, "pointageCircuit.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(source.match(/^import /gm)).toBeNull();
    const references = source.match(/["'`]treso\.[a-z_]+["'`]/g) ?? [];
    expect(references).toEqual(['"treso.decider_dg"']);
  });
  it("la permission du repli est la même pour les justifications et les congés (une seule constante)", async () => {
    const j = await import("./justificationPointage");
    const c = await import("./pointageConge");
    expect(j.PERMISSION_DG_JUSTIFICATION).toBe(PERMISSION_DG_REPLI);
    expect(c.PERMISSION_DG_CONGE).toBe(PERMISSION_DG_REPLI);
  });
});

describe("responsableUtilisable : actif ET permission pointage.decider_equipe sur le rôle", () => {
  const avecDroit = { permissions: [{ permissionId: "p" }] };
  it("décide seulement s'il est actif et porte la permission", () => {
    expect(responsableUtilisable({ isActive: true, role: avecDroit })).toBe(true);
    expect(responsableUtilisable({ isActive: false, role: avecDroit })).toBe(false);
    expect(responsableUtilisable({ isActive: true, role: { permissions: [] } })).toBe(false);
    expect(responsableUtilisable(null)).toBe(false);
  });

  it("un responsable sans le droit ne décide pas : la justification revient à la RH, et il est refusé", () => {
    const service = { name: "Commercial", responsableId: "resp", responsableActif: responsableUtilisable({ isActive: true, role: { permissions: [] } }) };
    const decideur = resoudreDecideurJustification({ collaborateurId: "collab", service, comptesRH: ["rh"] });
    expect(decideur.type).toBe("RH");
    expect(refusDecideur(decideur, { id: "resp", rolePermissions: [] }, "collab")).not.toBeNull();
    expect(destinatairesDecideur(decideur, "collab")).toMatchObject({ type: "PERMISSION" });
  });
});
