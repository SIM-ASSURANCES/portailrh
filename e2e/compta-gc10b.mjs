// Gestion Compta, GC-10 10b — Clôture mensuelle, de bout en bout. Base JETABLE et neuve (`next build` puis `bash e2e/base-jetable.sh`) :
// ce script ÉCRIT en base et ne se rejoue pas sur la même base. Données 100 % synthétiques (e2e/compta-gc10b-donnees.ts).
//  1. écran : contrôles bloquants ouverts, bouton grisé avec la raison, lecture seule sans le droit ;
//  2. serveur : contrôle apparu après l'affichage refusé au clic, rejeu sans droit refusé ;
//  3. clôture : période, tâches, photo prime acquise, audit ;
//  4. verrou en base ;
//  5 à 7. flux tardifs (fichier de données) ; 8. rapport des changements, dates d'origine, 390 px.
import { execSync } from "node:child_process";
import { chromium } from "playwright";
import pg from "pg";
import { allerA, attendreElement, attendreQue, declencherAction, recharger } from "./attente.mjs";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
const donnees = (etape) => execSync(`npx tsx e2e/compta-gc10b-donnees.ts ${etape}`, { env: { ...process.env, DATABASE_URL: DB.replace(/\?.*$/, "") + "?schema=public" } }).toString().trim();

const iso = (d) => d.toISOString().slice(0, 10);
const aujourdhui = iso(new Date());
const finM = iso(new Date(Date.parse(`${aujourdhui.slice(0, 7)}-01T00:00:00.000Z`) - 86_400_000));
const M = `${finM.slice(0, 7)}-01`;
const courant = `${aujourdhui.slice(0, 7)}-01`;

donnees("avant");

const db = new pg.Client({ connectionString: DB });
await db.connect();
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
process.on("uncaughtException", (e) => {
  console.log(resultats.join("\n"));
  console.error(e);
  process.exit(1);
});

const RFCRH = "compta-rfcrh@simassurances.test";
const ECRAN = "/compta/cloture";
const NON_AUTORISE = "Action non autorisée.";

const sessions = new Map();
async function contexte(email) {
  let ctx = sessions.get(email);
  if (!ctx) {
    ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
    const p = await ctx.newPage();
    await p.goto(`${B}/login`);
    await attendreElement(p, 'input[name="email"]');
    await p.fill('input[name="email"]', email);
    await p.fill('input[name="password"]', "password123");
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
    await p.close();
    sessions.set(email, ctx);
  }
  return ctx;
}
async function ouvrir(email, chemin = ECRAN, selecteur = "h1") {
  const p = await (await contexte(email)).newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, selecteur);
  return p;
}
async function rejouer(email, req, args) {
  const rep = await (await contexte(email)).request.post(req.url(), {
    headers: { "next-action": req.headers()["next-action"], "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: B },
    data: JSON.stringify(args),
  });
  return rep.text();
}
const compter = async (requete, params = []) => Number((await db.query(requete, params)).rows[0].n);
const periodes = () => compter(`SELECT count(*)::int AS n FROM "CptPeriode" WHERE statut = 'CLOTUREE'`);
const tache = async (p, code) => p.locator(`[data-tache="${code}"]`).evaluate((e) => ({ etat: e.getAttribute("data-etat"), reste: Number(e.getAttribute("data-reste")) }));

// ---------- 1. Écran avant déblocage ----------
const rf = await ouvrir(RFCRH, ECRAN, "[data-cloture-prochaine]");
verifier("1. le mois proposé est le mois précédent", (await rf.locator("[data-cloture-prochaine]").getAttribute("data-mois")) === M);
const sans = await tache(rf, "ENCAISSEMENTS_SANS_STATUT_FINAL");
const taxe = await tache(rf, "TAXE_NON_DECLAREE");
verifier("1. deux contrôles bloquants ouverts avec leur reste", sans.etat === "A_FAIRE" && sans.reste === 1 && taxe.etat === "A_FAIRE" && taxe.reste >= 1, JSON.stringify({ sans, taxe }));
verifier("1. bouton grisé avec la raison", (await rf.locator("[data-cloturer]").isDisabled()) && (await rf.locator("[data-cloture-impossible]").innerText()).includes("contrôle(s) bloquant(s)"));
const refusCloture = await (await contexte("compta-comptable@simassurances.test")).request.get(`${B}${ECRAN}`, { maxRedirects: 0 });
verifier("1. sans le droit de clôturer : l'écran est refusé", refusCloture.status() === 307 && (refusCloture.headers()["location"] ?? "").includes("acces_refuse_compta"));
const intrus = await ouvrir("collaborateur@simassurances.test");
verifier("1. sans accès au module : redirigé", !intrus.url().includes(ECRAN), intrus.url());

// ---------- 2. Serveur ----------
donnees("debloquer");
await recharger(rf, "[data-cloture-prochaine]");
verifier("2. contrôles levés : bouton actif", !(await rf.locator("[data-cloturer]").isDisabled()), (await rf.locator("[data-cloture-prochaine]").innerText()).replace(/\s+/g, " ").slice(0, 400));
await db.query(
  `INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", "resteARattacher", "creeParId", "majAt")
   SELECT 'enc-surprise', 'CPE-2026-999990', 'co-bni', 'SURPRISE', $1, 700, 'ENCAISSEMENT', 700, u.id, now() FROM "User" u WHERE u.email = $2`,
  [M, RFCRH],
);
await rf.locator("[data-cloturer]").click();
const req = await declencherAction(rf, () => rf.locator("[data-confirmer-cloture]").click());
verifier("2. contrôle apparu après l'affichage : refusé par le serveur", (await (await req.response()).text()).includes("bloquant") && (await periodes()) === 0);
await db.query(`DELETE FROM "CptEncaissement" WHERE id = 'enc-surprise'`);
for (const email of ["compta-comptable@simassurances.test", "compta-commercial@simassurances.test", "compta-production@simassurances.test", "compta-direction@simassurances.test", "dg@simassurances.test"]) {
  verifier(`2. clôture rejouée par ${email.split("@")[0]} : refusée`, (await rejouer(email, req, [M])).includes(NON_AUTORISE) && (await periodes()) === 0);
}
verifier("2. mois en cours refusé même avec le droit", (await rejouer(RFCRH, req, [courant])).includes('"status":"error"') && (await periodes()) === 0);

// ---------- 3. Clôture ----------
await recharger(rf, "[data-cloture-prochaine]");
await rf.locator("[data-cloturer]").click();
await declencherAction(rf, () => rf.locator("[data-confirmer-cloture]").click());
verifier("3. période clôturée", await attendreQue(async () => (await periodes()) === 1));
verifier("3. les dix tâches gardées avec leur état", (await compter(`SELECT count(*)::int AS n FROM "CptTacheCloture"`)) === 10);
verifier("3. clôture tracée", (await compter(`SELECT count(*)::int AS n FROM "CptAudit" WHERE entite = 'CptPeriode' AND action = 'cloture'`)) === 1);
const photo = (await db.query(`SELECT p.acquise::text, p."nonAcquise"::text, c."primeNetteHt"::text AS prime, (c."dateEcheance" - c."dateEffet" + 1) AS duree, ($1::date - c."dateEffet" + 1) AS courus FROM "CptPrimeAcquise" p JOIN "CptContrat" c ON c.id = p."contratId" WHERE c."numPolice" = 'CLO-1'`, [finM])).rows[0];
const attendue = photo ? Math.round((Number(photo.prime) * 100 * photo.courus) / photo.duree) / 100 : NaN;
verifier("3. photo : prorata au jour, acquise + non acquise = prime", !!photo && Math.abs(Number(photo.acquise) - attendue) < 0.005 && Math.abs(Number(photo.acquise) + Number(photo.nonAcquise) - Number(photo.prime)) < 0.005, JSON.stringify(photo));
verifier("3. rejeu de la même clôture : refusé", (await rejouer(RFCRH, req, [M])).includes("déjà clôturé") && (await periodes()) === 1);
await recharger(rf, "[data-cloture-prochaine]");
verifier("3. mois suivant : pas terminé, bouton grisé", (await rf.locator("[data-cloture-prochaine]").getAttribute("data-mois")) === courant && (await rf.locator("[data-cloturer]").isDisabled()) && (await rf.locator("[data-cloture-impossible]").innerText()).includes("n'est pas terminé"));
verifier("3. historique affiché", (await rf.locator(`[data-periode-close="${M}"]`).count()) === 1);
await allerA(rf, `${B}${ECRAN}?mois=${M.slice(0, 7)}`, "[data-prime-acquise]");
verifier("3. photo à l'écran avec la mention « méthode provisoire (Q8) »", (await rf.locator("[data-methode-provisoire]").innerText()).includes("Q8") && Number(await rf.locator('[data-prime-police="CLO-1"]').getAttribute("data-acquise")) === Number(photo?.acquise));

// ---------- 4. Verrou en base ----------
const refuse = async (nom, requete, params = []) => {
  let message = "";
  await db.query(requete, params).catch((e) => (message = e.message));
  verifier(`4. base : ${nom}`, message.includes("CPT_"), message || "accepté !");
};
const insertion = `INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", "resteARattacher", "creeParId", "majAt")
   SELECT $1, $2, 'co-bni', $1, $3, 700, 'ENCAISSEMENT', 700, u.id, now() FROM "User" u WHERE u.email = 'compta-rfcrh@simassurances.test'`;
await refuse("encaissement daté du mois clôturé refusé", insertion, ["clos-1", "CPE-2026-999991", finM]);
await refuse("encaissement daté d'un mois antérieur refusé", insertion, ["clos-2", "CPE-2020-999992", "2020-05-04"]);
await refuse("tâche de clôture non modifiable", `UPDATE "CptTacheCloture" SET reste = 99`);
await refuse("photo de la prime non modifiable", `UPDATE "CptPrimeAcquise" SET acquise = 0`);
await refuse("échéance abandonnée dans le mois clôturé refusée", `UPDATE "CptEcheance" SET etat = 'ANNULEE', "abandonneeLe" = $1 WHERE id = (SELECT id FROM "CptEcheance" WHERE etat = 'OUVERTE' LIMIT 1)`, [finM]);

// ---------- 5 à 7. Flux tardifs ----------
resultats.push(...donnees("apres").split("\n"));

// ---------- 8. Écrans après les flux tardifs ----------
await allerA(rf, `${B}${ECRAN}?mois=${M.slice(0, 7)}`, "[data-cloture-changements]");
for (const code of ["LIGNES_TARDIVES", "ACTES_DECALES", "CONTRATS", "VALIDATIONS", "TAXE"]) {
  verifier(`8. changements depuis la clôture : ${code}`, Number((await rf.locator(`[data-rubrique="${code}"]`).getAttribute("data-total", { timeout: 3000 }).catch(() => 0)) ?? 0) >= 1);
}
const origine = `${M.slice(0, 7)}-20`.split("-").reverse().join("/");
await allerA(rf, `${B}/compta/encaissements`, "h1");
verifier("8. encaissements : date d'origine affichée", (await rf.locator("main").innerText()).includes(`origine ${origine}`));
const prodActes = await ouvrir("compta-production@simassurances.test", "/compta/production?q=CLO-RET");
await prodActes.locator("details > summary").first().click().catch(() => {});
verifier("8. historique des actes : date d'effet d'origine affichée", (await prodActes.locator("[data-acte-date-origine]").count()) >= 1);
await prodActes.close();
const mobile = await ouvrir(RFCRH, ECRAN, "[data-cloture-prochaine]");
await mobile.setViewportSize({ width: 390, height: 844 });
for (const q of ["", `?mois=${M.slice(0, 7)}`]) {
  await allerA(mobile, `${B}${ECRAN}${q}`, "[data-cloture-prochaine]");
  const debord = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  verifier(`8. 390 px sans défilement horizontal ${q || "(accueil)"}`, debord <= 0, `${debord}px`);
}
verifier("8. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" ; "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-10b (clôture) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko ? 1 : 0);
