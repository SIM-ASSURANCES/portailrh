// Gestion Compta, GC-10 10d — Exports, de bout en bout. Base JETABLE et neuve (`next build` puis `bash e2e/base-jetable.sh`).
// Données 100 % synthétiques (e2e/compta-gc10a-donnees.ts, plus une période close fabriquée pour les exports de clôture).
//  1. chaque liste s'exporte en CSV et en Excel ; ses lignes sont recoupées avec la base ;
//  2. les droits de l'écran sont revérifiés par l'adresse elle-même (401, 403, 404, 400) ;
//  3. les filtres de l'écran sont ceux de l'export ; liens sur les écrans ; non comptabilisés ; 390 px ; aucune erreur JavaScript.
import { execSync } from "node:child_process";
import { chromium } from "playwright";
import pg from "pg";
import { allerA, attendreElement } from "./attente.mjs";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
execSync("npx tsx e2e/compta-gc10a-donnees.ts", { env: { ...process.env, DATABASE_URL: DB.replace(/\?.*$/, "") + "?schema=public" }, stdio: "pipe" });

const db = new pg.Client({ connectionString: DB });
await db.connect();
const RFCRH = "compta-rfcrh@simassurances.test";
const COMMERCIAL = "compta-commercial@simassurances.test";
const COMPTABLE = "compta-comptable@simassurances.test";
await db.query(`INSERT INTO "CptConvention" (id, "partenaireId", nature, taux, base, "faitGenerateur", "modeReglement", "dateEffet", "creeParId")
  SELECT 'cv-10d', 'pa-a', 'COMMISSION', 0.1, 'TTC', 'EMISSION', 'AU_PRORATA', '2020-01-01', u.id FROM "User" u WHERE u.email = '${RFCRH}'`);
await db.query(`INSERT INTO "CptPeriode" (id, mois, statut, "clotureeParId", "clotureeAt", "majAt") SELECT 'per-10d', '2020-01-01', 'CLOTUREE', u.id, now() - interval '1 day', now() FROM "User" u WHERE u.email = '${RFCRH}'`).catch(async () => {
  await db.query(`INSERT INTO "CptPeriode" (id, mois, statut, "clotureeParId", "clotureeAt") SELECT 'per-10d', '2020-01-01', 'CLOTUREE', u.id, now() - interval '1 day' FROM "User" u WHERE u.email = '${RFCRH}'`);
});
await db.query(`INSERT INTO "CptPrimeAcquise" (id, "periodeId", "contratId", acquise, "nonAcquise") VALUES ('pr-10d', 'per-10d', 'ct-ANO-REF-1', 600, 511)`);

// Les contrats de ce jeu sont écrits sans index de recherche : on indexe celui qu'on cherche, comme le ferait un import.
await db.query(`INSERT INTO "CptMot" (entite, "entiteId", mot) VALUES ('CONTRAT', 'ct-ANO-TAXE', 'anotaxe'), ('CONTRAT', 'ct-ANO-TAXE', 'ano'), ('CONTRAT', 'ct-ANO-TAXE', 'taxe')`);

const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
process.on("uncaughtException", (e) => {
  console.log(resultats.join("\n"));
  console.error(e);
  process.exit(1);
});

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
async function ouvrir(email, chemin, selecteur = "h1") {
  const p = await (await contexte(email)).newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} ${chemin} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, selecteur);
  return p;
}
const lireAdresse = async (email, chemin) => (await contexte(email)).request.get(`${B}${chemin}`, { maxRedirects: 0 });
/** Enregistrements d'un CSV du portail (séparateur « ; », guillemets doublés), en-tête comprise. */
function enregistrements(texte) {
  const lignes = [];
  let champ = "";
  let ligne = [];
  let dans = false;
  const t = texte.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dans) {
      if (c === '"' && t[i + 1] === '"') (champ += '"'), i++;
      else if (c === '"') dans = false;
      else champ += c;
    } else if (c === '"') dans = true;
    else if (c === ";") ligne.push(champ), (champ = "");
    else if (c === "\n") ligne.push(champ.replace(/\r$/, "")), lignes.push(ligne), (ligne = []), (champ = "");
    else champ += c;
  }
  return lignes;
}
const exporter = async (email, liste, requete = "") => {
  const r = await lireAdresse(email, `/api/compta/export/listes/${liste}?format=csv${requete}`);
  const corps = await r.text();
  return { statut: r.status(), lignes: r.status() === 200 ? enregistrements(corps).slice(1) : [], corps };
};
const sql = async (requete) => Number((await db.query(requete)).rows[0].n);

// ---------- 1. Chaque liste ----------
const LISTES = [
  ["encaissements", `SELECT count(*) AS n FROM "CptEncaissement"`],
  ["sans-proposition", `SELECT count(*) AS n FROM "CptEncaissement" e WHERE "typeFlux" = 'ENCAISSEMENT' AND statut = 'A_RATTACHER' AND "resteARattacher" > 0 AND NOT EXISTS (SELECT 1 FROM "CptRattachement" r WHERE r."encaissementId" = e.id AND r.statut IN ('PROPOSE','CONFIRME'))`],
  ["rattachements", `SELECT count(*) AS n FROM "CptRattachement"`],
  ["contrats", `SELECT count(*) AS n FROM "CptContrat"`],
  ["controle-encaissements", null],
  ["controle-contrats", null],
  ["controle-releves", null],
  ["clients", `SELECT count(*) AS n FROM "CptClient"`],
  ["previsions", null],
  ["tca-suivi", null],
  ["partenaires", `SELECT count(*) * 3 AS n FROM "CptPartenaire" WHERE id = 'pa-a'`],
  ["referentiel-partenaires", `SELECT count(*) AS n FROM "CptPartenaire"`],
  ["referentiel-produits", `SELECT count(*) AS n FROM "CptProduit"`],
  ["referentiel-comptes", `SELECT count(*) AS n FROM "CptCompte"`],
  ["referentiel-taux", `SELECT count(*) AS n FROM "CptTauxTca"`],
  ["referentiel-conventions", `SELECT count(*) AS n FROM "CptConvention"`],
  ["prime-acquise", `SELECT count(*) AS n FROM "CptPrimeAcquise"`, "&mois=2020-01"],
  ["changements-cloture", null, "&mois=2020-01"],
  ["non-comptabilises-encaissements", `SELECT count(*) AS n FROM "CptEncaissement" WHERE "pieceOdoo" IS NULL AND "typeFlux" <> 'TEST'`],
  ["non-comptabilises-reglements", `SELECT count(*) AS n FROM "CptReglementPartenaire" WHERE "pieceOdoo" IS NULL`],
  ["non-comptabilises-quittances", `SELECT count(*) AS n FROM "CptDeclarationTca" WHERE statut = 'PAYEE' AND "pieceOdoo" IS NULL`],
];
for (const [liste, requete, filtre = ""] of LISTES) {
  const csv = await exporter(RFCRH, liste, filtre);
  // La RFCRH n'a pas le droit de préparer les écritures dans tous les jeux de rôles : sinon on prend le comptable.
  const attendu = requete ? await sql(requete) : null;
  verifier(`1. ${liste} : CSV${attendu === null ? "" : ` (${attendu} ligne(s))`}`, csv.statut === 200 && (attendu === null || csv.lignes.length === attendu), `${csv.statut} · ${csv.lignes.length} ${csv.statut === 200 ? "" : csv.corps.slice(0, 120)}`);
  const xlsx = await lireAdresse(RFCRH, `/api/compta/export/listes/${liste}?format=xlsx${filtre}`);
  verifier(`1. ${liste} : Excel`, xlsx.status() === 200 && (await xlsx.body()).subarray(0, 2).toString() === "PK", String(xlsx.status()));
}

// ---------- 2. Droits ----------
const anonyme = await browser.newContext();
let sans401 = [];
let sans403 = [];
for (const [liste] of LISTES) {
  const a = (await anonyme.request.get(`${B}/api/compta/export/listes/${liste}?format=csv`, { maxRedirects: 0 })).status();
  if (a !== 401) sans401.push(`${liste}:${a}`);
  const c = (await lireAdresse("collaborateur@simassurances.test", `/api/compta/export/listes/${liste}?format=csv`)).status();
  if (c !== 403) sans403.push(`${liste}:${c}`);
}
verifier("2. sans session : 401 sur toutes les listes", sans401.length === 0, sans401.join(","));
verifier("2. sans droit : 403 sur toutes les listes", sans403.length === 0, sans403.join(","));
for (const liste of ["partenaires", "referentiel-conventions", "non-comptabilises-encaissements", "non-comptabilises-reglements"]) {
  verifier(`2. commercial refusé sur ${liste}`, (await exporter(COMMERCIAL, liste)).statut === 403);
}
verifier("2. comptable : encaissements et quittances sans pièce", (await exporter(COMPTABLE, "non-comptabilises-encaissements")).statut === 200 && (await exporter(COMPTABLE, "non-comptabilises-quittances")).statut === 200);
verifier("2. comptable sans lecture de la rémunération : règlements refusés", (await exporter(COMPTABLE, "non-comptabilises-reglements")).statut === 403);
verifier("2. liste inconnue : 404", (await exporter(RFCRH, "inconnue")).statut === 404 && (await exporter(RFCRH, "toString")).statut === 404);
verifier("2. format inconnu : 400", (await lireAdresse(RFCRH, "/api/compta/export/listes/clients?format=pdf")).status() === 400);

// ---------- 3. Filtres, écrans ----------
const wave = await exporter(RFCRH, "encaissements", "&compte=co-wave&flux=ENCAISSEMENT");
const attenduWave = await sql(`SELECT count(*) AS n FROM "CptEncaissement" WHERE "compteId" = 'co-wave' AND "typeFlux" = 'ENCAISSEMENT'`);
verifier("3. encaissements : filtre compte et nature appliqués", wave.lignes.length === attenduWave && attenduWave > 0 && wave.lignes.every((l) => l[1] === "Wave Business"), `${wave.lignes.length}/${attenduWave}`);
const enc = await ouvrir(RFCRH, "/compta/encaissements?compte=co-wave&flux=ENCAISSEMENT");
const lien = await enc.locator('[data-export-liste="encaissements"] [data-export-csv]').getAttribute("href");
verifier("3. le lien de l'écran porte ses filtres", lien.includes("compte=co-wave") && lien.includes("flux=ENCAISSEMENT"), lien);
const ref = await exporter(RFCRH, "contrats", "&q=taxe");
verifier("3. contrats : recherche de l'écran appliquée", ref.lignes.length === 1 && ref.lignes[0][0] === "ANO-TAXE", `${ref.lignes.length}`);
const controle = await ouvrir(RFCRH, "/compta/controle?compte=co-wave");
const lienControle = await controle.locator('[data-export-liste="controle-encaissements"] [data-export-csv]').getAttribute("href");
const duControle = enregistrements(await (await lireAdresse(RFCRH, lienControle)).text()).slice(1);
verifier("3. contrôle hebdomadaire : l'export suit le filtre de l'écran", duControle.length > 0 && duControle.every((l) => l[1] === "Wave Business"), `${duControle.length}`);

const anomalies = await ouvrir(RFCRH, "/compta/anomalies", "[data-nombre-anomalies]");
const totalEcran = await anomalies.locator("[data-compteur-type] [data-compteur-total]").evaluateAll((ls) => ls.reduce((s, l) => s + Number(l.textContent), 0));
const exportAnomalies = enregistrements(await (await lireAdresse(RFCRH, "/api/compta/export/anomalies?format=csv")).text()).slice(1);
verifier("3. anomalies en flux : autant de lignes qu'à l'écran", totalEcran > 0 && exportAnomalies.length === totalEcran, `${exportAnomalies.length}/${totalEcran}`);

for (const [chemin, liste, compte] of [
  ["/compta/rattachements", "sans-proposition"], ["/compta/production", "contrats", "compta-production@simassurances.test"], ["/compta/clients", "clients"], ["/compta/previsions", "previsions"],
  ["/compta/tca/suivi", "tca-suivi"], ["/compta/partenaires", "partenaires"], ["/compta/referentiels", "referentiel-partenaires"], ["/compta/cloture?mois=2020-01", "prime-acquise"],
]) {
  const p = await ouvrir(compte ?? RFCRH, chemin);
  verifier(`3. ${chemin} : lien d'export présent`, (await p.locator(`[data-export-liste="${liste}"] [data-export-xlsx]`).count()) === 1);
  await p.setViewportSize({ width: 390, height: 844 });
  await allerA(p, `${B}${chemin}`, "h1");
  const debord = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  verifier(`3. ${chemin} : 390 px sans défilement horizontal`, debord <= 0, `${debord}px`);
  await p.close();
}
const conventionsCom = await ouvrir(COMMERCIAL, "/compta/referentiels?onglet=conventions");
verifier("3. commercial : aucun lien vers les conventions", (await conventionsCom.locator('[data-export-liste="referentiel-conventions"]').count()) === 0);

const odoo = await ouvrir(COMPTABLE, "/compta/odoo");
const nbEnc = Number(await odoo.locator('[data-non-comptabilises="encaissements"]').getAttribute("data-total"));
verifier("3. non comptabilisés : total = base", nbEnc === (await sql(`SELECT count(*) AS n FROM "CptEncaissement" WHERE "pieceOdoo" IS NULL AND "typeFlux" <> 'TEST'`)) && nbEnc > 0, `${nbEnc}`);
verifier("3. comptable : règlements réservés, non affichés", (await odoo.locator("[data-reglements-reserves]").count()) === 1 && (await odoo.locator('[data-non-comptabilises="reglements"]').count()) === 0);
await odoo.setViewportSize({ width: 390, height: 844 });
await allerA(odoo, `${B}/compta/odoo`, "h1");
verifier("3. non comptabilisés : 390 px", (await odoo.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
const comm = await ouvrir(COMMERCIAL, "/compta/odoo");
verifier("3. sans droit de préparer les écritures : redirigé", !comm.url().includes("/compta/odoo"), comm.url());
verifier("3. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" ; "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-10d (exports) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko ? 1 : 0);
