import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  CPT_MODULE_KEY,
  CPT_MODULE_LABEL,
  CPT_PERMISSION_MISE_EN_SERVICE,
  CPT_PERMISSION_SOEUR_DG,
  CPT_PERMISSIONS,
  CPT_PERMISSIONS_DG,
  CPT_ROLES_DEPART,
} from "./cptPermissions";

// Synchronisation source unique (cptPermissions.ts) ↔ migration du lot GC-1c ↔ seed, sur le patron de congesPermissions.test.ts.
const RACINE = path.resolve(__dirname, "..");
const sql = readFileSync(path.join(RACINE, "prisma/migrations/20261101110000_compta_permissions_roles/migration.sql"), "utf8");
const seedSeul = readFileSync(path.join(RACINE, "prisma/seed.ts"), "utf8");
// Depuis le lot R, le seed lit modules, permissions et rôles dans rolesCibles.ts : les deux fichiers forment ensemble « le seed ».
const seed = seedSeul + readFileSync(path.join(RACINE, "src/rolesCibles.ts"), "utf8");
const code = sql.replace(/^--.*$/gm, "");
// Permission ajoutée après GC-1c (lecture de la rémunération, Q10) : sa propre migration, la première n'est jamais modifiée.
const sqlLecture = readFileSync(path.join(RACINE, "prisma/migrations/20261129090000_compta_consulter_remuneration/migration.sql"), "utf8");
const codeLecture = sqlLecture.replace(/^--.*$/gm, "");
const LECTURE = "cpt.consulter_remuneration";
const ANNULATION = "cpt.annuler_rattachement";
const sqlAnnulation = readFileSync(path.join(RACINE, "prisma/migrations/20261213100000_compta_annulation_rattachement/migration.sql"), "utf8");
const ANOMALIE = "cpt.traiter_anomalie";
const APRES_GC1C = [LECTURE, ANNULATION, ANOMALIE];
const PERMISSIONS_GC1C = CPT_PERMISSIONS.filter((p) => !APRES_GC1C.includes(p.key));
const DG_GC1C = CPT_PERMISSIONS_DG.filter((k) => !APRES_GC1C.includes(k));
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

describe("Gestion Compta — migration synchronisée avec cptPermissions.ts", () => {
  it("le module `compta` est créé avec son libellé", () => {
    expect(sql).toContain(`${q(CPT_MODULE_KEY)}, ${q(CPT_MODULE_LABEL)}`);
  });

  it("chaque permission (clé, libellé) figure dans la migration, et il n'y en a pas d'autre", () => {
    for (const p of PERMISSIONS_GC1C) expect(sql, `absente ou libellé différent : ${p.key}`).toContain(`${q(p.key)}, ${q(p.label)}`);
    const inserees = [...code.matchAll(/\('perm-cpt-[a-z-]+', '(cpt\.[a-z_]+)'/g)].map((m) => m[1]);
    expect(inserees.sort()).toEqual(PERMISSIONS_GC1C.map((p) => p.key as string).sort());
  });

  it("la mise en service est rattachée au module technique `systeme`, pas au module `compta`", () => {
    expect(sql).toContain(`${q(CPT_PERMISSION_MISE_EN_SERVICE.key)}, ${q(CPT_PERMISSION_MISE_EN_SERVICE.label)}`);
    expect(code).toMatch(/FROM "Module" m\s+WHERE m\."key" = 'systeme'/);
  });

  it("les 5 rôles de départ sont créés, sans droit d'administration ni délégation", () => {
    for (const r of CPT_ROLES_DEPART) expect(sql, r.name).toContain(`${q(r.name)}, ${q(r.description)}, false, false, true`);
    const crees = [...code.matchAll(/\('role-compta-\d', '([^']+)'/g)].map((m) => m[1]);
    expect(crees).toEqual(CPT_ROLES_DEPART.map((r) => r.name));
  });

  it("chaque couple (rôle, permission) figure dans la migration, exactement", () => {
    const attendus = CPT_ROLES_DEPART.flatMap((r) => r.permissions.filter((k) => !APRES_GC1C.includes(k)).map((k) => `(${q(r.name)}, ${q(k)})`));
    for (const couple of attendus) expect(sql, `couple absent : ${couple}`).toContain(couple);
    const dansLaMigration = [...code.matchAll(/\('(Compta – [^']+)', '(cpt\.[a-z_]+)'\)/g)];
    expect(dansLaMigration).toHaveLength(attendus.length);
  });

  it("le DG superviseur reçoit consulter, trancher_litige et mise en service — par permission sœur, jamais par nom de rôle", () => {
    expect([...CPT_PERMISSIONS_DG].sort()).toEqual(["cpt.consulter", "cpt.consulter_remuneration", "cpt.mettre_en_service", "cpt.trancher_litige"]);
    expect(CPT_PERMISSION_SOEUR_DG).toBe("systeme.reinitialiser");
    for (const k of DG_GC1C) expect(sql, k).toContain(`(${q(k)}, ${q(CPT_PERMISSION_SOEUR_DG)})`);
    const couplesDG = [...code.matchAll(/\('(cpt\.[a-z_]+)', 'systeme\.reinitialiser'\)/g)];
    expect(couplesDG).toHaveLength(DG_GC1C.length);
    expect(code).not.toMatch(/"Role"[^;]*"name" = 'DG'/);
    expect(code).not.toMatch(/r\."name" = 'DG'/);
  });

  it("le DG ne reçoit AUCUNE permission de saisie ni de décision comptable", () => {
    for (const k of CPT_PERMISSIONS.map((p) => p.key as string)) {
      if ((CPT_PERMISSIONS_DG as readonly string[]).includes(k)) continue;
      expect(sql, `le DG ne doit pas recevoir ${k}`).not.toContain(`(${q(k)}, ${q(CPT_PERMISSION_SOEUR_DG)})`);
    }
  });

  it("la migration touche les seuls objets du module : aucun rôle existant n'est modifié ni supprimé", () => {
    expect(code).not.toMatch(/\b(UPDATE|DELETE)\b/);
    expect(code).not.toMatch(/Encaissements|"Role"[^;]*'(Finance|RH|Collaborateur|Assistant Finance|Admin)'/);
  });

  it("la migration est rejouable : toute insertion porte un ON CONFLICT, aucun CREATE", () => {
    const insertions = code.match(/^INSERT INTO/gm) ?? [];
    const conflits = code.match(/ON CONFLICT/g) ?? [];
    expect(insertions.length).toBeGreaterThan(0);
    expect(conflits).toHaveLength(insertions.length);
    expect(code).not.toMatch(/^(CREATE|ALTER|DROP) /m);
  });
});

describe("Gestion Compta — seed synchronisé avec la même source", () => {
  it("le seed lit la source unique au lieu de dupliquer les permissions", () => {
    for (const nom of ["CPT_PERMISSIONS", "CPT_PERMISSIONS_DG", "CPT_ROLES_DEPART", "CPT_PERMISSION_MISE_EN_SERVICE", "CPT_PARAMETRES"]) {
      expect(seed, nom).toContain(nom);
    }
    expect(seed).not.toMatch(/"cpt\.[a-z_]+"/);
  });

  it("le seed ne crée les comptes de test qu'hors production et refuse un module mis en service", () => {
    expect(seed).toContain("prisma.cptMiseEnService.count()");
    const i = seed.indexOf("CPT_ROLES_DEPART.map((r, i) => ({ ...r.compteTest");
    expect(i).toBeGreaterThan(-1);
    expect(seed.slice(i - 200, i)).toContain('process.env.NODE_ENV === "production"');
  });

  it("le seed vide les tables Cpt* avant les comptes (clés étrangères vers User)", () => {
    const iUser = seed.indexOf("await prisma.user.deleteMany()");
    for (const t of ["cptAudit", "cptPieceJointe", "cptPeriode", "cptSequence", "cptParametre"]) {
      const i = seed.indexOf(`await prisma.${t}.deleteMany()`);
      expect(i, t).toBeGreaterThan(-1);
      expect(i, t).toBeLessThan(iUser);
    }
  });
});

describe("Gestion Compta — lecture de la rémunération (migration 20261129090000)", () => {
  it("crée la permission avec le libellé du code, dans le module compta", () => {
    const p = CPT_PERMISSIONS.find((x) => x.key === LECTURE)!;
    expect(sqlLecture).toContain(`${q(p.key)}, ${q(p.label)}`);
    expect(codeLecture).toContain(`WHERE m."key" = 'compta'`);
  });

  it("la donne par permission sœur (régler un partenaire, trancher un litige), jamais par nom de rôle", () => {
    const soeurs = [...codeLecture.matchAll(/\('cpt\.consulter_remuneration', '(cpt\.[a-z_]+)'\)/g)].map((m) => m[1]);
    expect(soeurs.sort()).toEqual(["cpt.regler_partenaire", "cpt.trancher_litige"]);
    expect(codeLecture).not.toMatch(/"Role"/);
  });

  it("les rôles du seed qui la portent sont exactement ceux que les permissions sœurs désignent", () => {
    const avecLecture = CPT_ROLES_DEPART.filter((r) => r.permissions.includes(LECTURE)).map((r) => r.name);
    const parSoeur = CPT_ROLES_DEPART.filter((r) => r.permissions.includes("cpt.regler_partenaire") || r.permissions.includes("cpt.trancher_litige")).map((r) => r.name);
    expect(avecLecture).toEqual(parSoeur);
    expect(avecLecture).toEqual(["Compta – RFCRH", "Compta – Direction"]);
    expect(CPT_PERMISSIONS_DG).toContain(LECTURE);
  });

  it("est rejouable et ne modifie ni ne supprime rien", () => {
    expect(codeLecture).not.toMatch(/\b(UPDATE|DELETE|CREATE)\b/);
    expect(codeLecture.match(/ON CONFLICT/g)).toHaveLength(codeLecture.match(/^INSERT INTO/gm)!.length);
  });
});

describe("Gestion Compta — annulation d'un rattachement validé (migration 20261213100000, C-83)", () => {
  const code = sqlAnnulation.replace(/^--.*$/gm, "");
  it("crée la permission avec le libellé du code, dans le module compta", () => {
    const p = CPT_PERMISSIONS.find((x) => x.key === ANNULATION)!;
    expect(code).toContain(`${q(p.key)}, ${q(p.label)}`);
    expect(code).toContain(`WHERE m."key" = 'compta'`);
  });

  it("la donne par permission sœur (trancher un litige), jamais par nom de rôle ; les rôles du seed concordent", () => {
    expect(code).toContain(`(${q(ANNULATION)}, 'cpt.trancher_litige')`);
    expect(code).not.toMatch(/"Role"/);
    const parSoeur = CPT_ROLES_DEPART.filter((r) => r.permissions.includes("cpt.trancher_litige")).map((r) => r.name);
    expect(CPT_ROLES_DEPART.filter((r) => r.permissions.includes(ANNULATION)).map((r) => r.name)).toEqual(parSoeur);
  });

  it("GC-10 : la migration des suites de GC-CORR la retire au DG seul (permission sœur systeme.reinitialiser), sans nommer de rôle", () => {
    const suites = readFileSync(path.join(RACINE, "prisma/migrations/20261214090000_compta_suites_corr/migration.sql"), "utf8").replace(/^--.*$/gm, "");
    expect(CPT_PERMISSIONS_DG).not.toContain(ANNULATION);
    expect(suites).toContain(`p."key" = ${q(ANNULATION)}`);
    expect(suites).toContain(`sp."key" = ${q(CPT_PERMISSION_SOEUR_DG)}`);
    expect(suites).not.toContain('"Role" ');
    expect(suites.match(/DELETE FROM/g)).toHaveLength(1);
  });
});

describe("Gestion Compta — traiter une anomalie détectée (migration 20261215090000, GC-10)", () => {
  const code = readFileSync(path.join(RACINE, "prisma/migrations/20261215090000_compta_anomalies/migration.sql"), "utf8").replace(/^--.*$/gm, "");

  it("crée la permission avec le libellé du code et la donne par permission sœur (clôturer un mois), jamais par nom de rôle", () => {
    const p = CPT_PERMISSIONS.find((x) => x.key === ANOMALIE)!;
    expect(code).toContain(`${q(p.key)}, ${q(p.label)}`);
    expect(code).toContain(`(${q(ANOMALIE)}, 'cpt.cloturer_periode')`);
    expect(code).not.toContain('"Role" ');
    const parSoeur = CPT_ROLES_DEPART.filter((r) => r.permissions.includes("cpt.cloturer_periode")).map((r) => r.name);
    // Production la reçoit par la migration suivante (sœur `cpt.saisir_contrat`) : voir le test juste en dessous.
    expect(CPT_ROLES_DEPART.filter((r) => r.permissions.includes(ANOMALIE)).map((r) => r.name)).toEqual(["Compta – Production", ...parSoeur]);
    expect(CPT_PERMISSIONS_DG).not.toContain(ANOMALIE);
  });

  it("la production la reçoit par permission sœur (saisir un contrat), migration 20261215120000", () => {
    const sql2 = readFileSync(path.join(RACINE, "prisma/migrations/20261215120000_compta_anomalies_production/migration.sql"), "utf8").replace(/^--.*$/gm, "");
    expect(sql2).toContain(`(${q(ANOMALIE)}, 'cpt.saisir_contrat')`);
    expect(sql2).not.toContain('"Role" ');
    expect(CPT_ROLES_DEPART.filter((r) => r.permissions.includes("cpt.saisir_contrat")).map((r) => r.name)).toEqual(["Compta – Production"]);
  });
});

