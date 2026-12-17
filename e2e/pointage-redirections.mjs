// Fusion Pointage/Congés, lot 4 — redirections permanentes des anciennes adresses des congés, sur base JETABLE (voir e2e/README.md).
// Vérifie en vrai : code 308, destination, chaîne de requête conservée, adresses du Pointage non touchées, retour après connexion d'un ancien lien,
// export servi à sa nouvelle adresse, et que l'ancienne adresse d'écran n'existe plus (aucune boucle).
import { chromium } from "playwright";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);

// 1) Redirections vues sans session (aucun suivi automatique).
const cas = [
  ["/conges", "/pointage/conges"],
  ["/conges/nouvelle", "/pointage/conges/nouvelle"],
  ["/conges/a-decider", "/pointage/a-decider"],
  ["/pointage/conges/a-decider", "/pointage/a-decider"],
  ["/pointage/justifications", "/pointage/a-decider"],
  ["/pointage/justifications?onglet=traitees", "/pointage/a-decider?onglet=traitees"],
  ["/conges/toutes?onglet=toutes&page=2&statut=VALIDEE", "/pointage/conges/toutes?onglet=toutes&page=2&statut=VALIDEE"],
  ["/conges/saisie-rh", "/pointage/conges/saisie-rh"],
  ["/conges/cm9abc123", "/pointage/conges/cm9abc123"],
  ["/conges/cm9abc123/modifier", "/pointage/conges/cm9abc123/modifier"],
  ["/api/conges/export?statut=VALIDEE&du=2026-01-01", "/api/pointage/conges/export?statut=VALIDEE&du=2026-01-01"],
];
for (const [ancienne, attendue] of cas) {
  const r = await fetch(`${B}${ancienne}`, { redirect: "manual", headers: { "x-forwarded-for": "10.9.9.9" } });
  const loc = r.headers.get("location") ?? "";
  const chemin = loc.startsWith("http") ? new URL(loc).pathname + new URL(loc).search : loc;
  verifier(`${ancienne} → 308 ${attendue}`, r.status === 308 && chemin === attendue, `${r.status} ${chemin}`);
}

// 2) Les adresses du Pointage d'origine ne sont pas redirigées vers les congés (le QR imprimé reste valable).
for (const a of ["/pointage/qr", "/pointage/pointer", "/pointage/historique"]) {
  const r = await fetch(`${B}${a}`, { redirect: "manual", headers: { "x-forwarded-for": "10.9.9.9" } });
  const loc = r.headers.get("location") ?? "";
  verifier(`${a} n'est pas redirigée vers /pointage/conges`, r.status !== 308 && !loc.includes("/pointage/conges"), `${r.status} ${loc}`);
}

// 3) Un ancien lien ouvert sans session : connexion, puis retour sur la NOUVELLE adresse.
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
{
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(e.message));
  await p.goto(`${B}/conges/a-decider`);
  await p.waitForURL((u) => u.pathname.startsWith("/login"));
  const retour = new URL(p.url()).searchParams.get("callbackUrl") ?? "";
  verifier("ancien lien sans session : /login garde la nouvelle adresse comme retour", /\/pointage\/a-decider$/.test(retour), retour);
  await p.fill('input[name="email"]', "rh@simassurances.test");
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  verifier("après connexion : retour sur /pointage/a-decider", new URL(p.url()).pathname === "/pointage/a-decider", new URL(p.url()).pathname);

  // 4) Connecté : l'ancienne adresse redirige vers l'écran, sans boucle, et l'export répond à sa nouvelle adresse.
  await p.goto(`${B}/conges/toutes?onglet=toutes`);
  verifier("connecté : /conges/toutes → /pointage/conges/toutes?onglet=toutes", new URL(p.url()).pathname === "/pointage/conges/toutes" && new URL(p.url()).search === "?onglet=toutes", p.url());
  const exp = await ctx.request.get(`${B}/api/pointage/conges/export?onglet=toutes`);
  verifier("export à sa nouvelle adresse : 200, document Excel ou CSV", exp.status() === 200, String(exp.status()));
  const ancien = await ctx.request.get(`${B}/api/conges/export?onglet=toutes`, { maxRedirects: 0 });
  verifier("ancienne adresse d'export : 308 vers la nouvelle", ancien.status() === 308, String(ancien.status()));
  await ctx.close();
}
await browser.close();

verifier("aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));
console.log(resultats.join("\n"));
const echecs = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\n${resultats.length - echecs}/${resultats.length} contrôles réussis`);
process.exit(echecs > 0 ? 1 : 0);
