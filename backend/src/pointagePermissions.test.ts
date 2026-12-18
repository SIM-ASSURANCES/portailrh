import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PERMISSIONS_DECISION_NON_DELEGABLES } from "./circuitDemande";
import {
  CLE_CONGE_ORIGINE_VERS_ACTUELLE,
  MODULE_POINTAGE_KEY,
  PERMISSIONS_CONGES,
  PERMISSIONS_POINTAGE_NON_DELEGABLES,
  PERMISSIONS_RESPONSABLE,
  POINTAGE_PERM,
  permissionsCongePourCles,
} from "./pointagePermissions";
import { MODULES_CATALOGUE, PERMISSIONS_CATALOGUE, ROLES_CIBLES } from "./rolesCibles";

const lire = (relatif: string) => readFileSync(path.resolve(__dirname, relatif), "utf8");
const migrationHistorique = lire("../prisma/migrations/20261030090000_conges_permissions_absence/migration.sql");
const migrationFusion = lire("../prisma/migrations/20261217090000_fusion_conges_dans_pointage/migration.sql");
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** Le code de la migration, sans ses commentaires (le retour arrière y est documenté, jamais exécuté). */
const codeFusion = migrationFusion.replace(/^--.*$/gm, "");

describe("Pointage (Congés compris) — source unique et migrations synchronisées", () => {
  it("la migration historique crée toujours les 4 permissions sous leur ANCIENNE clé, avec le même libellé", () => {
    for (const p of PERMISSIONS_CONGES) {
      expect(migrationHistorique, `permission absente ou libellé différent : ${p.ancienneCle}`).toContain(`${q(p.ancienneCle)}, ${q(p.label)}, ${q("conges")}`);
    }
  });

  it("chaque couple (ancienne permission, permission sœur) figure dans la migration historique", () => {
    const attendus = PERMISSIONS_CONGES.flatMap((p) => p.soeurs.map((s) => `(${q(p.ancienneCle)}, ${q(s)})`));
    for (const couple of attendus) expect(migrationHistorique, `couple absent : ${couple}`).toContain(couple);
    const dansLaMigration = [...migrationHistorique.matchAll(/\('(conges\.[a-z_]+)', '((?:pointage|treso)\.[a-z_]+)'\)/g)];
    expect(dansLaMigration).toHaveLength(attendus.length);
  });

  it("la migration de fusion renomme exactement les 4 clés d'origine vers les clés actuelles", () => {
    for (const p of PERMISSIONS_CONGES) {
      expect(codeFusion, `renommage absent : ${p.ancienneCle} → ${p.key}`).toContain(`(${q(p.ancienneCle)}, ${q(p.key)})`);
    }
    const renommages = [...codeFusion.matchAll(/\('(conges\.[a-z_]+)', '(pointage\.[a-z_]+)'\)/g)];
    expect(renommages).toHaveLength(PERMISSIONS_CONGES.length);
    expect(CLE_CONGE_ORIGINE_VERS_ACTUELLE).toEqual(Object.fromEntries(PERMISSIONS_CONGES.map((p) => [p.ancienneCle, p.key])));
  });

  it("la migration de fusion ne touche ni aux rôles, ni aux délégations, ni aux données métier, et reste par identifiant", () => {
    expect(codeFusion).not.toMatch(/"RolePermission"|"PermissionDelegation"|"Role"/);
    expect(codeFusion).not.toMatch(/"Pointage"|"JustificationPointage"|"CorrectionPointage"|"Absence"|"PlageAbsenceAutorisee"|"JourFerie"|"DemandeConge"|"ParametrageHoraire"/);
    expect(codeFusion).not.toMatch(/\bTRUNCATE\b/i);
    expect(codeFusion).toMatch(/RAISE EXCEPTION/); // garde : les deux clés ne fusionnent jamais en silence
    expect(codeFusion).toMatch(/DELETE FROM "Module"[^;]*NOT EXISTS/); // le module vidé seulement
  });

  it("la migration de fusion ne touche que les tables Module et Permission", () => {
    const tablesTouchees = new Set([...codeFusion.matchAll(/(?:UPDATE|INSERT INTO|DELETE FROM)\s+"(\w+)"/g)].map((m) => m[1]));
    expect([...tablesTouchees].sort()).toEqual(["Module", "Permission"]);
  });

  it("les 16 permissions sont toutes sous le module `pointage` ; plus aucun module `conges`", () => {
    expect(MODULES_CATALOGUE.map((m) => m.key)).not.toContain("conges");
    const duModule = PERMISSIONS_CATALOGUE.filter((p) => p.moduleKey === MODULE_POINTAGE_KEY).map((p) => p.key);
    expect(new Set(duModule)).toEqual(new Set(Object.values(POINTAGE_PERM)));
    expect(duModule).toHaveLength(16);
    expect(PERMISSIONS_CATALOGUE.filter((p) => p.key.startsWith("conges."))).toEqual([]);
  });

  it("les clés de congés renommées ont le préfixe du module et un nom distinct des permissions de pointage", () => {
    expect(PERMISSIONS_CONGES.map((p) => p.key)).toEqual([
      "pointage.demander_conge",
      "pointage.valider_conge",
      "pointage.annuler_conge",
      "pointage.consulter_conges",
    ]);
    expect(new Set(Object.values(POINTAGE_PERM)).size).toBe(16);
  });

  it("aucune permission de congé n'est délégable (décision D5), ni la purge du Pointage", () => {
    expect([...PERMISSIONS_POINTAGE_NON_DELEGABLES].sort()).toEqual(
      [POINTAGE_PERM.reinitialiser, ...PERMISSIONS_CONGES.map((p) => p.key), ...PERMISSIONS_RESPONSABLE.map((p) => p.key)].sort()
    );
    for (const cle of PERMISSIONS_POINTAGE_NON_DELEGABLES) {
      expect(PERMISSIONS_DECISION_NON_DELEGABLES, `délégable par effet de bord : ${cle}`).toContain(cle);
    }
  });

  it("responsable de service : la migration crée les 2 permissions (mêmes libellés) pour tous les rôles, comme le seed", () => {
    const sql = lire("../prisma/migrations/20261218090000_pointage_permissions_responsable/migration.sql").replace(/^--.*$/gm, "");
    for (const p of PERMISSIONS_RESPONSABLE) {
      expect(sql, p.key).toContain(`${q(p.key)}, ${q(p.label)}`);
      for (const r of ROLES_CIBLES) expect(r.permissions, `${r.name} : ${p.key}`).toContain(p.key);
    }
    expect(sql).toMatch(/CROSS JOIN "Permission"/);
    const tables = new Set([...sql.matchAll(/(?:UPDATE|INSERT INTO|DELETE FROM)\s+"(\w+)"/g)].map((m) => m[1]));
    expect([...tables].sort()).toEqual(["Permission", "RolePermission"]);
  });

  it("un rôle estAdmin ne reçoit que le droit de demande ; le DG ne reçoit jamais la validation RH", () => {
    expect(permissionsCongePourCles(["pointage.pointer", "pointage.corriger_pointage", "treso.decider_dg"], true)).toEqual([POINTAGE_PERM.demanderConge]);
    const dg = permissionsCongePourCles(["treso.decider_dg", "pointage.consulter_tous"]);
    expect(dg).toEqual([POINTAGE_PERM.demanderConge, POINTAGE_PERM.consulterConges]);
    expect(dg).not.toContain(POINTAGE_PERM.validerConge);
    expect(permissionsCongePourCles(["pointage.corriger_pointage"]).sort()).toEqual(
      [POINTAGE_PERM.annulerConge, POINTAGE_PERM.consulterConges, POINTAGE_PERM.validerConge].sort()
    );
  });

  it("la migration historique ne garde ni solde, ni type, ni permission d'absence, ni date d'embauche", () => {
    const code = migrationHistorique.replace(/^--.*$/gm, "");
    expect(code).not.toMatch(/TypeConge|SoldeConge|AjustementSolde|PieceJointeConge|TypePermission|DemandePermission|ObservationAbsence|dateEmbauche/);
    expect(code).not.toContain("absences.");
  });

  it("aucune attribution par nom de rôle dans les migrations de Congés", () => {
    for (const sql of [migrationHistorique, migrationFusion]) {
      expect(sql).not.toMatch(/"Role"[^;]*"name"/);
      expect(sql).not.toMatch(/r\."name"/);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Garde-fou : aucune clé de congé d'origine dans le code, et aucune clé `pointage.*` inventée (faute de frappe).
// ---------------------------------------------------------------------------------------------------------------------------

function fichiers(dossier: string, sortie: string[] = []): string[] {
  for (const nom of readdirSync(dossier)) {
    if (["node_modules", "generated", ".next", "migrations"].includes(nom)) continue;
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) fichiers(chemin, sortie);
    else if (/\.(ts|tsx)$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}

/** Fichiers qui citent VOLONTAIREMENT les clés d'origine : la source des permissions, l'instantané des droits et leurs tests. */
const CITENT_LES_ANCIENNES_CLES = new Set(["pointagePermissions.ts", "pointagePermissions.test.ts", "instantaneDroitsRh.ts", "instantaneDroitsRh.test.ts"]);

/** Clés `pointage.*` entre guillemets qui ne sont pas des permissions (clé d'un marqueur unique, `clotureInitiale.ts`). */
const NON_PERMISSIONS = new Set(["pointage.cloture_initiale"]);

describe("Pointage (Congés compris) — clés de permission dans le code", () => {
  const racine = path.resolve(__dirname, "../..");
  const sources = [...fichiers(path.join(racine, "backend/src")), ...fichiers(path.join(racine, "backend/prisma")), ...fichiers(path.join(racine, "frontend/src"))].filter(
    (f) => !CITENT_LES_ANCIENNES_CLES.has(path.basename(f))
  );
  const clesValides = new Set<string>(Object.values(POINTAGE_PERM));

  it("le contrôle porte sur un nombre vraisemblable de fichiers", () => {
    expect(sources.length).toBeGreaterThan(300);
  });

  it("aucune clé littérale `conges.*` : les permissions de congés ont été renommées", () => {
    const fautes: string[] = [];
    for (const f of sources) {
      const texte = readFileSync(f, "utf8");
      for (const m of texte.matchAll(/["'`](conges\.[a-z_]+)["'`]/g)) fautes.push(`${path.relative(racine, f)} : ${m[1]}`);
    }
    expect(fautes).toEqual([]);
  });

  it("toute clé littérale `pointage.*` entre guillemets existe dans le catalogue (pas de faute de frappe)", () => {
    const fautes: string[] = [];
    for (const f of sources) {
      const texte = readFileSync(f, "utf8");
      for (const m of texte.matchAll(/["'`](pointage\.[a-z_]+)["'`]/g)) {
        if (!clesValides.has(m[1]) && !NON_PERMISSIONS.has(m[1])) fautes.push(`${path.relative(racine, f)} : ${m[1]}`);
      }
    }
    expect(fautes).toEqual([]);
  });

  it("la permission des jours fériés existe et c'est elle que vérifie l'écran du calendrier (ancienne dette soldée)", () => {
    expect(clesValides.has("pointage.gerer_jours_feries")).toBe(true);
    const actions = readFileSync(path.join(racine, "frontend/src/app/(dashboard)/pointage/rh/calendrier/actions.ts"), "utf8");
    expect(actions).toContain("POINTAGE_PERM.gererJoursFeries");
  });
});
