// Fusion Pointage/Congés, lot 5 — file « À décider » unifiée, menu fusionné, jours de congé dans « Mon historique », sur base JETABLE (voir e2e/README.md).
// responsable-commercial@ a à la fois une justification de retard et une demande de congé à décider : UNE entrée de menu « À décider » (compteur = somme),
// deux sections, aucune branche « Congés », anciennes adresses redirigées ; une section vide est masquée ; un compte sans décision n'a ni entrée ni accès.
import { chromium } from "playwright";
import pg from "pg";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
const db = new pg.Client({ connectionString: DB });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const uid = async (email) => (await q(`SELECT id FROM "User" WHERE email = $1`, [email]))[0].id;

const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
async function connecter(email) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(e.message));
  await p.goto(`${B}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  return { ctx, p };
}

const collab = await uid("collaborateur@simassurances.test");

// ── Données : une justification SOUMISE et un congé en attente du responsable, tous deux pour le service Commercial ──
const hier = new Date();
hier.setDate(hier.getDate() - 1);
hier.setHours(8, 10, 0, 0);
await q(
  `INSERT INTO "Pointage"(id, type, source, heure, "heurePrevue", "estRetard", "minutesRetard", "userId")
   VALUES ('e2e-ad-p', 'ARRIVEE', 'ORDINATEUR', $1, '07:45', true, 25, $2)`,
  [hier, collab]
);
await q(
  `INSERT INTO "JustificationPointage"(id, "pointageId", statut, motif, "soumiseAt", "updatedAt") VALUES ('e2e-ad-j', 'e2e-ad-p', 'SOUMISE', 'Embouteillage sur le pont', now(), now())`
);
const dans30 = new Date(Date.now() + 30 * 86400000);
const dansLong = new Date(Date.now() + 32 * 86400000);
await q(
  `INSERT INTO "DemandeConge"(id, reference, nature, motif, "dateDebut", "dateFin", "nbJoursOuvres", statut, "etapeResponsableRequise", "userId", "creeParId", "updatedAt")
   VALUES ('e2e-ad-c', 'CNG-209912-0001', 'CONGE', 'Congé annuel e2e', $1, $2, 3, 'EN_ATTENTE_RESPONSABLE', true, $3, $3, now())`,
  [dans30.toISOString().slice(0, 10), dansLong.toISOString().slice(0, 10), collab]
);

// ── 1) Le responsable : une entrée de menu, compteur 2, deux sections ────────────────────────────────────────────
{
  const { ctx, p } = await connecter("responsable-commercial@simassurances.test");
  await p.goto(`${B}/pointage/a-decider`, { waitUntil: "load" });
  const entrees = p.locator('aside nav a[href="/pointage/a-decider"]');
  verifier("1. une seule entrée « À décider » dans le menu", (await entrees.count()) === 1, String(await entrees.count()));
  const texteEntree = (await entrees.first().innerText()).replace(/\s+/g, " ");
  verifier("2. son compteur est la somme justifications + congés (2)", /(^|\D)2(\D|$)/.test(texteEntree), texteEntree);
  verifier("3. plus d'entrée « Justifications » ni de file de congés séparée", (await p.locator('aside nav a[href="/pointage/justifications"], aside nav a[href="/pointage/conges/a-decider"]').count()) === 0);
  const branches = (await p.locator("aside nav").innerText()).split("\n").map((l) => l.trim());
  verifier("4. aucune branche « Congés » : une seule branche Pointage", !branches.includes("Congés") && branches.some((l) => /Pointage/.test(l)), branches.slice(0, 25).join(" | "));
  verifier("5. section Justifications présente avec la justification", (await p.locator('[data-section="justifications"]').count()) === 1 && (await p.getByText("Embouteillage sur le pont").count()) === 1);
  verifier("6. section Congés présente avec la demande, lien vers son détail", (await p.locator('[data-section="conges"] a[href="/pointage/conges/e2e-ad-c"]').count()) === 1);

  // Anciennes adresses : redirigées vers la file unifiée.
  await p.goto(`${B}/pointage/justifications`, { waitUntil: "load" });
  verifier("7. /pointage/justifications → /pointage/a-decider", new URL(p.url()).pathname === "/pointage/a-decider", p.url());
  await p.goto(`${B}/pointage/conges/a-decider`, { waitUntil: "load" });
  verifier("8. /pointage/conges/a-decider → /pointage/a-decider", new URL(p.url()).pathname === "/pointage/a-decider", p.url());

  // Décider la justification : la section se vide donc disparaît, le compteur passe à 1, la section Congés reste.
  await p.getByRole("button", { name: "Accepter" }).first().click();
  await p.locator('[data-sonner-toast][data-type="success"]').first().waitFor();
  await p.goto(`${B}/pointage/a-decider`, { waitUntil: "load" });
  verifier("9. justification décidée : section Justifications masquée, section Congés conservée", (await p.locator('[data-section="justifications"]').count()) === 0 && (await p.locator('[data-section="conges"]').count()) === 1);
  const apres = (await p.locator('aside nav a[href="/pointage/a-decider"]').first().innerText()).replace(/\s+/g, " ");
  verifier("10. le compteur passe à 1", /(^|\D)1(\D|$)/.test(apres) && !/(^|\D)2(\D|$)/.test(apres), apres);
  await p.goto(`${B}/pointage/a-decider?onglet=traitees`, { waitUntil: "load" });
  verifier("11. onglet « Justifications traitées » : la décision y figure, pas la section Congés", (await p.getByText("Embouteillage sur le pont").count()) === 1 && (await p.locator('[data-section="conges"]').count()) === 0);
  await ctx.close();
}

// ── 2) Un collaborateur sans décision : ni entrée de menu, ni accès ──────────────────────────────────────────────
{
  const { ctx, p } = await connecter("collaborateur@simassurances.test");
  await p.goto(`${B}/pointage/historique`, { waitUntil: "load" });
  verifier("12. collaborateur : aucune entrée « À décider »", (await p.locator('aside nav a[href="/pointage/a-decider"]').count()) === 0);
  await p.goto(`${B}/pointage/a-decider`, { waitUntil: "load" });
  verifier("13. collaborateur : accès refusé à la file", !new URL(p.url()).pathname.startsWith("/pointage/a-decider"), p.url());

  // ── 3) « Mon historique » : jours de congé en lecture seule, mêmes états que ailleurs ──
  const lundi = new Date();
  lundi.setHours(0, 0, 0, 0);
  lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7) - 14); // lundi d'il y a deux semaines
  const jours = Array.from({ length: 7 }, (_, i) => new Date(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() + i)); // lundi → dimanche
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await q(
    `INSERT INTO "DemandeConge"(id, reference, nature, motif, "dateDebut", "dateFin", "nbJoursOuvres", statut, "etapeResponsableRequise", "userId", "creeParId", "updatedAt")
     VALUES ('e2e-ad-v', 'CNG-209911-0001', 'CONGE', 'Congé validé e2e', $1, $2, 5, 'VALIDEE', false, $3, $3, now())`,
    [iso(jours[0]), iso(jours[6]), collab]
  );
  for (const [i, d] of jours.entries()) {
    await q(
      `INSERT INTO "PlageAbsenceAutorisee"(id, date, "heureDebut", "heureFin", source, "userId", "demandeCongeId", provisoire) VALUES ($1, $2, '00:00', '23:59', 'CONGE', $3, 'e2e-ad-v', false)`,
      [`e2e-ad-pl-${i}`, d, collab]
    );
  }
  await p.goto(`${B}/pointage/historique?du=${iso(jours[0])}&au=${iso(jours[6])}`, { waitUntil: "load" });
  const section = p.locator('[data-section="conges"]');
  verifier("14. Mon historique : section « Mes congés » présente", (await section.count()) === 1);
  verifier("15. 5 jours ouvrés en congé (week-end exclu)", (await section.locator("[data-jours-conge]").getAttribute("data-jours-conge")) === "5", await section.innerText().then((t) => t.replace(/\s+/g, " ").slice(0, 160)));
  verifier("16. état « En congé » et lien vers la demande", (await section.getByText("En congé", { exact: true }).count()) === 1 && (await section.locator('a[href="/pointage/conges/e2e-ad-v"]').count()) === 1);
  await ctx.close();
}

verifier("aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));
console.log(resultats.join("\n"));
const echecs = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\n${resultats.length - echecs}/${resultats.length} contrôles réussis`);
await db.end();
await browser.close();
process.exit(echecs > 0 ? 1 : 0);
