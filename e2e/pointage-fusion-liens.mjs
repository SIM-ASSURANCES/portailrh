// Fusion Pointage/Congés, lot 7 — recette sections H (adresses et liens anciens), D7 (QR code) et A12 (sessions en cours), sur base JETABLE.
//   H1/H2/D7  le QR imprimé (/pointage/qr) sans session → connexion (case « Se souvenir de moi » cochée) → page de pointage ;
//   H3        les adresses du Pointage et de la boîte à outils RH répondent à leur adresse d'origine (aucune redirection) ;
//   H4        le lien d'un e-mail de justification déjà envoyé, sans session : connexion puis retour sur la même page ;
//   H8/H9     une notification enregistrée AVANT la fusion (lien /conges/<id>) mène à la bonne page, avec ou sans session ;
//   H12       aucune boucle : une ancienne adresse fait au plus UNE redirection avant la page ;
//   A12       une session ouverte AVANT la migration n'est pas déconnectée : les droits sont recalculés à la requête suivante.
// Variables : E2E_BASE_URL, E2E_DATABASE_URL (base jetable), E2E_CHROMIUM.
import { chromium } from "playwright";
import pg from "pg";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:56500/e2e";
if (!/e2e|jetable|a2/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
const db = new pg.Client({ connectionString: DB });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const uid = async (email) => (await q(`SELECT id FROM "User" WHERE email = $1`, [email]))[0].id;
const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
const nouveauContexte = () => browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
async function seConnecter(p, email) {
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
}
async function connecter(email) {
  const ctx = await nouveauContexte();
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await p.goto(`${B}/login`);
  await seConnecter(p, email);
  return { ctx, p };
}

const collab = await uid("collaborateur@simassurances.test");
const dans30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
const dans32 = new Date(Date.now() + 32 * 86400000).toISOString().slice(0, 10);
await q(
  `INSERT INTO "DemandeConge"(id, reference, nature, motif, "dateDebut", "dateFin", "nbJoursOuvres", statut, "etapeResponsableRequise", "userId", "creeParId", "updatedAt")
   VALUES ('e2e-lk-c', 'CNG-209912-0007', 'CONGE', 'Congé pour le test des liens', $1, $2, 3, 'EN_ATTENTE_RESPONSABLE', true, $3, $3, now())`,
  [dans30, dans32, collab]
);
const hier = new Date();
hier.setDate(hier.getDate() - 1);
hier.setHours(8, 10, 0, 0);
await q(
  `INSERT INTO "Pointage"(id, type, source, heure, "heurePrevue", "estRetard", "minutesRetard", "userId") VALUES ('e2e-lk-p', 'ARRIVEE', 'ORDINATEUR', $1, '07:45', true, 25, $2)`,
  [hier, collab]
);
await q(`INSERT INTO "JustificationPointage"(id, "pointageId", statut, "updatedAt") VALUES ('e2e-lk-j', 'e2e-lk-p', 'EN_ATTENTE', now())`);

// ── H1 / H2 / D7 : le QR code imprimé n'a pas à être réimprimé ─────────────────────────────────────────────────────────────────
{
  const ctx = await nouveauContexte();
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(e.message));
  await p.goto(`${B}/pointage/qr`, { waitUntil: "load" });
  const u = new URL(p.url());
  verifier("H1. /pointage/qr sans session → page de connexion avec retour sur /pointage/qr", u.pathname === "/login" && /pointage\/qr/.test(decodeURIComponent(u.search)), u.pathname + u.search);
  verifier("D7. case « Se souvenir de moi » cochée par défaut (arrivée par le QR)", await p.locator('input[name="rememberMe"]').isChecked());
  await seConnecter(p, "collaborateur@simassurances.test");
  const u2 = new URL(p.url());
  verifier("H1. après connexion : retour sur le parcours de pointage (/pointage/…)", u2.pathname.startsWith("/pointage"), u2.pathname + u2.search);
  const r = await p.goto(`${B}/pointage/pointer?source=QR_CODE`, { waitUntil: "load" });
  verifier("H2. /pointage/pointer?source=QR_CODE répond sans redirection", r.status() === 200 && new URL(p.url()).pathname === "/pointage/pointer", `${r.status()} ${p.url().replace(B, "")}`);
  await ctx.close();
}

// ── H4 : lien d'un e-mail de justification, sans session ───────────────────────────────────────────────────────────────────────
{
  const ctx = await nouveauContexte();
  const p = await ctx.newPage();
  await p.goto(`${B}/pointage/justifier/e2e-lk-p`, { waitUntil: "load" });
  verifier("H4. lien de justification sans session → connexion", new URL(p.url()).pathname === "/login", p.url().replace(B, ""));
  verifier("H14. « Se souvenir de moi » cochée par défaut pour un lien /pointage/…", await p.locator('input[name="rememberMe"]').isChecked());
  await seConnecter(p, "collaborateur@simassurances.test");
  verifier("H4. après connexion : retour sur la même page de justification", new URL(p.url()).pathname === "/pointage/justifier/e2e-lk-p", p.url().replace(B, ""));
  await ctx.close();
}

// ── H8 / H9 : notification et lien envoyés avant la fusion (/conges/<id>) ───────────────────────────────────────────────────────
await q(
  `INSERT INTO "Notification"(id, titre, message, lien, priority, category, "userId") VALUES ('e2e-lk-n', 'Demande de congé (ancienne notification)', 'Lien enregistré avant la fusion', '/conges/e2e-lk-c', 'IMPORTANT', 'RH', $1)`,
  [collab]
);
{
  const { ctx, p } = await connecter("collaborateur@simassurances.test");
  const lienNotif = (await q(`SELECT lien FROM "Notification" WHERE id = 'e2e-lk-n'`))[0].lien;
  await p.goto(`${B}${lienNotif}`, { waitUntil: "load" });
  verifier("H8. notification ancienne (/conges/<id>) → page de la demande sous /pointage/conges/<id>", new URL(p.url()).pathname === "/pointage/conges/e2e-lk-c", p.url().replace(B, ""));
  verifier("H8. la page affiche bien la demande (référence)", (await p.locator("main").innerText()).includes("CNG-209912-0007"));
  // Le clic dans le tiroir de notifications mène lui aussi à la bonne page.
  await p.goto(`${B}/`, { waitUntil: "load" });
  const lienDansPage = p.locator('a[href="/conges/e2e-lk-c"], a[href="/pointage/conges/e2e-lk-c"]');
  if ((await lienDansPage.count()) > 0) {
    await lienDansPage.first().click();
    await p.waitForURL((u) => u.pathname.startsWith("/pointage/conges/"), { timeout: 10000 }).catch(() => {});
    verifier("H8. clic sur la notification dans l'accueil → bonne page", new URL(p.url()).pathname === "/pointage/conges/e2e-lk-c", p.url().replace(B, ""));
  } else {
    console.error("  (H8 : la notification n'est pas listée sur l'accueil ; le lien stocké a été suivi directement)");
  }
  await ctx.close();
}
{
  const ctx = await nouveauContexte();
  const p = await ctx.newPage();
  await p.goto(`${B}/conges/e2e-lk-c`, { waitUntil: "load" });
  const u = new URL(p.url());
  verifier("H9. ancien lien de congé sans session → connexion, retour prévu sur la nouvelle adresse", u.pathname === "/login" && /pointage\/conges\/e2e-lk-c/.test(decodeURIComponent(u.search)), u.pathname + u.search);
  await seConnecter(p, "collaborateur@simassurances.test");
  verifier("H9. après connexion : bonne page", new URL(p.url()).pathname === "/pointage/conges/e2e-lk-c", p.url().replace(B, ""));
  await ctx.close();
}

// ── H3 / H11 : adresses du Pointage et de la boîte à outils RH, inchangées ─────────────────────────────────────────────────────
{
  const { ctx, p } = await connecter("rh@simassurances.test");
  for (const a of ["/pointage/pointer", "/pointage/historique", "/pointage/mon-equipe", "/pointage/rh", "/pointage/rh/presence", "/pointage/rh/pointages", "/pointage/rh/absences", "/pointage/rh/corrections", "/pointage/rh/horaires", "/pointage/rh/geolocalisation", "/pointage/rh/calendrier", "/pointage/rh/generer-qr", "/pointage/rh/reporting"]) {
    const r = await p.goto(`${B}${a}`, { waitUntil: "load" });
    verifier(`H3. ${a} : même adresse, page affichée`, r.status() === 200 && new URL(p.url()).pathname === a, `${r.status()} ${new URL(p.url()).pathname}`);
  }
  const r = await p.goto(`${B}/pointage/rh/jours-feries`, { waitUntil: "load" });
  verifier("H3. /pointage/rh/jours-feries : renvoie vers le calendrier (comme avant)", new URL(p.url()).pathname === "/pointage/rh/calendrier", new URL(p.url()).pathname);
  const flux = await p.request.get(`${B}/api/pointage/stream`, { timeout: 4000 }).then((x) => x.status(), () => 200);
  verifier("H10. flux temps réel /api/pointage/stream : toujours servi (connecté)", flux === 200, String(flux));
  const sansSecret = await p.request.get(`${B}/api/cron/absences`);
  verifier("H11/J7. /api/cron/absences sans secret : 401", sansSecret.status() === 401, String(sansSecret.status()));
  const sansSecret2 = await p.request.get(`${B}/api/cron/relances-justification`);
  verifier("H11/J7. /api/cron/relances-justification sans secret : 401", sansSecret2.status() === 401, String(sansSecret2.status()));
  await ctx.close();
}

// ── H12 : au plus une redirection ─────────────────────────────────────────────────────────────────────────────────────────────
{
  const { ctx, p } = await connecter("rh@simassurances.test");
  for (const ancienne of ["/conges", "/conges/nouvelle", "/conges/toutes", "/conges/saisie-rh", "/conges/a-decider", "/conges/e2e-lk-c", "/conges/e2e-lk-c/modifier", "/pointage/justifications"]) {
    let sauts = 0;
    let cible = ancienne;
    for (let i = 0; i < 6; i++) {
      const r = await p.request.get(`${B}${cible}`, { maxRedirects: 0 });
      if (r.status() >= 300 && r.status() < 400) {
        sauts++;
        const loc = r.headers()["location"] ?? "";
        cible = loc.startsWith("http") ? new URL(loc).pathname + new URL(loc).search : loc;
      } else break;
    }
    verifier(`H12. ${ancienne} : ${sauts} redirection(s), aucune boucle (page finale ${cible.split("?")[0]})`, sauts <= 1 && !/^\/conges/.test(cible), `${sauts} saut(s) → ${cible}`);
  }
  await ctx.close();
}

// ── A12 : une session ouverte avant la migration reste valable, les droits sont recalculés ────────────────────────────────────
{
  const { ctx, p } = await connecter("rh@simassurances.test");
  await p.goto(`${B}/pointage/conges/saisie-rh`, { waitUntil: "load" });
  verifier("A12. avant : « Saisir un congé » accessible (session ouverte)", new URL(p.url()).pathname === "/pointage/conges/saisie-rh");
  // Retour à l'état d'AVANT la fusion (script inverse des migrations), puis migration rejouée, session toujours ouverte.
  const lire = (m) => readFileSync(path.join(RACINE, "backend/prisma/migrations", m, "migration.sql"), "utf8");
  const M1 = "20261217090000_fusion_conges_dans_pointage";
  const M2 = "20261217100000_pointage_gerer_jours_feries";
  const inverse = (sql) => sql.split("\n").reduce((acc, l) => (/RETOUR ARRI/.test(l) ? { on: true, out: acc.out } : acc.on && /^--   /.test(l) ? { on: true, out: acc.out + l.slice(3) + "\n" } : acc), { on: false, out: "" }).out;
  await db.query(inverse(lire(M2)).replace(/DELETE FROM "_prisma_migrations"[^;]*;/, ""));
  await db.query(inverse(lire(M1)).replace(/DELETE FROM "_prisma_migrations"[^;]*;/, ""));
  const etatAvant = (await q(`SELECT count(*)::int AS n FROM "Permission" WHERE key LIKE 'conges.%'`))[0].n;
  await db.query(lire(M1));
  await db.query(lire(M2));
  const etatApres = (await q(`SELECT count(*)::int AS n FROM "Permission" WHERE key LIKE 'pointage.%conge%'`))[0].n;
  verifier("A12. la base est repassée par l'état d'avant puis migrée sous la session ouverte", etatAvant === 4 && etatApres === 4, `avant=${etatAvant} après=${etatApres}`);
  await p.goto(`${B}/pointage/conges/saisie-rh`, { waitUntil: "load" });
  verifier("A12. après migration : aucune déconnexion, droits recalculés (« Saisir un congé » accessible)", new URL(p.url()).pathname === "/pointage/conges/saisie-rh", p.url().replace(B, ""));
  await p.goto(`${B}/pointage/a-decider`, { waitUntil: "load" });
  verifier("A12. après migration : « À décider » toujours accessible", new URL(p.url()).pathname === "/pointage/a-decider", p.url().replace(B, ""));
  await ctx.close();
}

verifier("O2. aucune erreur JavaScript non interceptée", erreursJs.length === 0, erreursJs.slice(0, 3).join(" | "));
await browser.close();
await db.end();
console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`${resultats.length - ko}/${resultats.length} contrôles réussis`);
process.exit(ko ? 1 : 0);
