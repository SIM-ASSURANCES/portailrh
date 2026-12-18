// Fusion Pointage/Congés, lot 2 — permission `pointage.gerer_jours_feries` (calendrier des jours fériés), sur base JETABLE (voir e2e/README.md).
// RH (qui la porte) ajoute puis supprime un jour férié par l'écran ; un compte qui voit l'écran sans la permission le trouve en lecture seule
// (boutons grisés, bandeau) et, même en forçant les boutons, le serveur refuse et rien n'est écrit.
import { chromium } from "playwright";
import pg from "pg";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");

const db = new pg.Client({ connectionString: DB });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];

async function connecter(email) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(`${B}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  return { ctx, p };
}
const nbFeries = async (libelle) => (await q(`SELECT count(*)::int n FROM "JourFerie" WHERE libelle = $1`, [libelle]))[0].n;

// 1) La permission existe, sous le module pointage, et ses porteurs sont RH et DG (jamais Admin).
const porteurs = (await q(
  `SELECT r.name FROM "RolePermission" rp JOIN "Permission" p ON p.id = rp."permissionId" JOIN "Role" r ON r.id = rp."roleId"
   WHERE p.key = 'pointage.gerer_jours_feries' ORDER BY r.name`
)).map((r) => r.name);
verifier("1. la permission est donnée à RH et DG seulement", JSON.stringify(porteurs) === JSON.stringify(["DG", "RH"]), porteurs.join(", "));
const module_ = (await q(`SELECT m.key FROM "Permission" p JOIN "Module" m ON m.id = p."moduleId" WHERE p.key = 'pointage.gerer_jours_feries'`))[0]?.key;
verifier("2. elle appartient au module pointage", module_ === "pointage", String(module_));

const LIBELLE = "Férié de test e2e";
const demain = new Date(Date.now() + 86400000 * 40).toISOString().slice(0, 10);

// 2) RH ajoute, puis supprime, un jour férié par l'écran.
{
  const { ctx, p } = await connecter("rh@simassurances.test");
  await p.goto(`${B}/pointage/rh/calendrier`, { waitUntil: "load" });
  verifier("3. RH : aucun bandeau de lecture seule", (await p.locator("[data-jours-feries-lecture-seule]").count()) === 0);
  await p.fill('input[type="date"]', demain);
  await p.fill('input[placeholder="Ex: Tabaski"]', LIBELLE);
  verifier("4. RH : le bouton Ajouter est actif", await p.getByRole("button", { name: "Ajouter" }).isEnabled());
  await p.getByRole("button", { name: "Ajouter" }).click();
  // L'écran recharge la page après l'ajout : on attend l'écriture en base plutôt que le toast.
  for (let i = 0; i < 40 && (await nbFeries(LIBELLE)) === 0; i++) await new Promise((r) => setTimeout(r, 250));
  verifier("5. RH : le jour férié est enregistré en base", (await nbFeries(LIBELLE)) === 1);
  await p.goto(`${B}/pointage/rh/calendrier`, { waitUntil: "load" });
  verifier("6. RH : il apparaît dans la liste", (await p.getByText(LIBELLE).count()) >= 1);
  await p.locator("li", { hasText: LIBELLE }).locator('button[title="Supprimer ce jour férié"]').click();
  await p.locator('[data-sonner-toast][data-type="success"]').first().waitFor();
  verifier("7. RH : la suppression retire le jour férié de la base", (await nbFeries(LIBELLE)) === 0);
  await ctx.close();
}

// 3) Un compte qui voit l'écran SANS la permission : lecture seule, et le serveur refuse même si on force les boutons.
{
  await q(`INSERT INTO "Role"(id, name, description, "estAdmin", "peutEtreBeneficiaireDelegation", "peutRecevoirFeedback") VALUES ('e2e-role-lecture', 'Lecture RH e2e', 'test', false, false, true)`);
  await q(
    `INSERT INTO "RolePermission"("roleId", "permissionId") SELECT 'e2e-role-lecture', id FROM "Permission" WHERE key IN ('pointage.voir_dashboard_rh', 'pointage.pointer')`
  );
  await q(`UPDATE "User" SET "roleId" = 'e2e-role-lecture' WHERE email = 'collaborateur@simassurances.test'`);
  const { ctx, p } = await connecter("collaborateur@simassurances.test");
  await p.goto(`${B}/pointage/rh/calendrier`, { waitUntil: "load" });
  verifier("8. sans la permission : bandeau de lecture seule", (await p.locator("[data-jours-feries-lecture-seule]").count()) === 1);
  verifier("9. sans la permission : Ajouter et Générer sont grisés", !(await p.getByRole("button", { name: "Ajouter" }).isEnabled()) && !(await p.getByRole("button", { name: /Générer/ }).isEnabled()));
  // Forçage côté navigateur : on retire `disabled` et on soumet ; le serveur doit refuser.
  await p.fill('input[type="date"]', demain);
  await p.fill('input[placeholder="Ex: Tabaski"]', LIBELLE);
  await p.evaluate(() => document.querySelectorAll("button[disabled]").forEach((b) => b.removeAttribute("disabled")));
  await p.getByRole("button", { name: "Ajouter" }).click();
  await p.locator('[data-sonner-toast][data-type="error"]').first().waitFor({ timeout: 10000 });
  verifier("10. appel forcé : le serveur refuse (toast d'erreur)", true);
  verifier("11. appel forcé : rien n'est écrit en base", (await nbFeries(LIBELLE)) === 0);
  await ctx.close();
}

const nbKo = resultats.filter((r) => r.startsWith("KO")).length;
verifier("aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));
console.log(resultats.join("\n"));
const total = resultats.length;
const echecs = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\n${total - echecs}/${total} contrôles réussis`);
await db.end();
await browser.close();
process.exit(echecs > 0 || nbKo > 0 ? 1 : 0);
