// Gestion Compta, GC-10 10c — Tableaux de bord, de bout en bout. Base JETABLE et neuve (`next build` puis `bash e2e/base-jetable.sh`).
// Données 100 % synthétiques (e2e/compta-gc10a-donnees.ts, fonctions réelles, plus une convention de commission).
//  1. chaque profil voit exactement ses cartes ; la rémunération n'est même pas envoyée à qui ne la lit pas ;
//  2. chaque chiffre est recoupé avec la base ou avec l'écran de son module ;
//  3. filtre de période ; graphiques sans <title> ; 390 px ; aucune erreur JavaScript.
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
await db.query(
  `INSERT INTO "CptConvention" (id, "partenaireId", nature, taux, base, "faitGenerateur", "modeReglement", "dateEffet", "creeParId")
   SELECT 'cv-10c', 'pa-a', 'COMMISSION', 0.1, 'TTC', 'EMISSION', 'AU_PRORATA', '2020-01-01', u.id FROM "User" u WHERE u.email = 'compta-rfcrh@simassurances.test'`,
);
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
process.on("uncaughtException", (e) => {
  console.log(resultats.join("\n"));
  console.error(e);
  process.exit(1);
});
const ECRAN = "/compta/tableaux-de-bord";
const RFCRH = "compta-rfcrh@simassurances.test";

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
async function ouvrir(email, chemin = ECRAN, selecteur = "[data-periode]") {
  const p = await (await contexte(email)).newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, selecteur);
  return p;
}
const nombre = (t) => Number(String(t).replace(/[^\d,-]/g, "").replace(",", "."));
const chiffre = async (p, cle) => nombre(await p.locator(`[data-chiffre="${cle}"]`).innerText());
const sql = async (requete, params = []) => Number((await db.query(requete, params)).rows[0].n ?? 0);

const aujourdhui = new Date().toISOString().slice(0, 10);
const debut = `${aujourdhui.slice(0, 4)}-01-01`;
const COMMUNES = ["CANAL", "RATTACHEMENT", "PARTENAIRE", "CREANCES", "TAXE", "ECART", "COMMERCIAL", "PRODUCTION", "ANOMALIES", "CLOTURE"];
const TOUTES = ["CANAL", "RATTACHEMENT", "PARTENAIRE", "CREANCES", "TAXE", "REMUNERATION", "ECART", "COMMERCIAL", "PRODUCTION", "ANOMALIES", "CLOTURE"];

// ---------- 1. Profils ----------
for (const [nom, email, attendues] of [
  ["Production", "compta-production@simassurances.test", COMMUNES],
  ["Commercial", "compta-commercial@simassurances.test", COMMUNES],
  ["Comptable", "compta-comptable@simassurances.test", COMMUNES],
  ["RFCRH", RFCRH, TOUTES],
  ["Direction", "compta-direction@simassurances.test", TOUTES],
  ["DG", "dg@simassurances.test", TOUTES],
]) {
  const p = await ouvrir(email);
  const vues = await p.locator("[data-carte]").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-carte")));
  verifier(`1. ${nom} : exactement ses cartes`, JSON.stringify(vues) === JSON.stringify(attendues), vues.join(","));
  const html = await (await (await contexte(email)).request.get(`${B}${ECRAN}`)).text();
  const envoyee = html.includes('data-carte="REMUNERATION"') || html.includes("data-nature=");
  verifier(`1. ${nom} : rémunération ${attendues.includes("REMUNERATION") ? "envoyée" : "jamais envoyée"} par le serveur`, envoyee === attendues.includes("REMUNERATION"));
}
const intrus = await ouvrir("collaborateur@simassurances.test", ECRAN, "h1");
verifier("1. sans accès au module : redirigé", !intrus.url().includes(ECRAN), intrus.url());

// ---------- 2. Chiffres ----------
const rf = await ouvrir(RFCRH);
const encPeriode = `e."typeFlux" = 'ENCAISSEMENT' AND e."dateValeur" BETWEEN '${debut}' AND '${aujourdhui}'`;
const recu = await sql(`SELECT sum(montant) AS n FROM "CptEncaissement" e WHERE ${encPeriode}`);
const prouve = await sql(
  `SELECT sum(r.montant) AS n FROM "CptRattachement" r JOIN "CptEncaissement" e ON e.id = r."encaissementId" WHERE r.statut = 'VALIDE' AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r.id) AND ${encPeriode}`,
);
const barres = (carte) => rf.locator(`[data-carte="${carte}"] [data-barre]`).evaluateAll((ls) => ls.reduce((s, l) => s + Number(l.getAttribute("data-valeur")), 0) / 100);
verifier("2. reçu = somme des crédits de la période", (await chiffre(rf, "recu")) === recu && recu > 0, `${await chiffre(rf, "recu")} / ${recu}`);
verifier("2. les barres par canal font le total reçu", (await barres("CANAL")) === recu);
verifier("2. rattaché = rattachements validés non annulés", (await chiffre(rf, "rattache")) === prouve && prouve > 0, `${await chiffre(rf, "rattache")} / ${prouve}`);
verifier("2. reste à rattacher = somme des restes", (await chiffre(rf, "reste")) === (await sql(`SELECT sum("resteARattacher") AS n FROM "CptEncaissement" e WHERE ${encPeriode}`)));
verifier("2. par partenaire et vente directe = encaissé prouvé", (await barres("PARTENAIRE")) === prouve, `${await barres("PARTENAIRE")} / ${prouve}`);
const resteDu = await sql(`SELECT sum(ec."montantDu" - ec."montantRegle") AS n FROM "CptEcheance" ec JOIN "CptContrat" c ON c.id = ec."contratId" WHERE ec.etat = 'OUVERTE' AND c.statut <> 'ANNULE'`);
verifier("2. créances : reste dû = échéances ouvertes", (await chiffre(rf, "reste-du")) === resteDu, `${await chiffre(rf, "reste-du")} / ${resteDu}`);
const mois = `${aujourdhui.slice(0, 7)}-01`;
const taxes = (await db.query(`SELECT to_char("moisDeclaration", 'YYYY-MM-DD') AS mois, sum(montant)::numeric AS n FROM "CptLigneTaxe" GROUP BY 1`)).rows;
let taxeJuste = taxes.length > 0;
for (const t of taxes) taxeJuste &&= Number(await rf.locator(`[data-taxe-mois="${t.mois}"]`).getAttribute("data-imputee")) / 100 === Number(t.n);
verifier("2. taxe imputée par mois = lignes de taxe", taxeJuste, JSON.stringify(taxes));
verifier("2. production : contrats enregistrés = base", (await chiffre(rf, "contrats-saisis")) === (await sql(`SELECT count(*) AS n FROM "CptContrat"`)));
verifier("2. écart = prime émise − encaissé prouvé", (await chiffre(rf, "ecart")) === (await chiffre(rf, "prime-emise")) - (await chiffre(rf, "encaisse-prouve")));
const confirmes = await sql(`SELECT count(*) AS n FROM "CptRattachement" r JOIN "User" u ON u.id = r."confirmeParId" WHERE u.email = 'compta-commercial@simassurances.test'`);
const ligneCommercial = rf.locator('[data-commercial="Compta Commercial Test"]');
verifier("2. activité du commercial = ses confirmations", Number(await ligneCommercial.getAttribute("data-confirmes")) === confirmes && confirmes > 0, `${confirmes}`);

const natures = await rf.locator("[data-nature]").evaluateAll((ls) => Object.fromEntries(ls.map((l) => [l.getAttribute("data-nature"), [Number(l.getAttribute("data-net")) / 100, Number(l.getAttribute("data-reste-du")) / 100]])));
const partenaires = await ouvrir(RFCRH, "/compta/partenaires", "h1");
const cellules = await partenaires.locator('[data-solde="COMMISSION"]').evaluateAll((ls) => ls.map((l) => [l.querySelector("[data-net]").textContent, l.querySelector("[data-reste-du]").textContent]));
const somme = cellules.reduce((s, [a, b]) => [s[0] + nombre(a), s[1] + nombre(b)], [0, 0]);
verifier("2. dû aux partenaires = somme de l'écran Partenaires", natures.COMMISSION?.[0] === somme[0] && natures.COMMISSION?.[1] === somme[1] && somme[1] > 0, `${JSON.stringify(natures.COMMISSION)} / ${JSON.stringify(somme)}`);

const types = await rf.locator("[data-anomalie-type]").evaluateAll((ls) => ls.map((l) => [l.getAttribute("data-anomalie-type"), Number(l.getAttribute("data-total"))]));
const anomalies = await ouvrir(RFCRH, `/compta/anomalies?du=${debut}&au=${aujourdhui}`, "[data-nombre-anomalies]");
const ecranAnomalies = await anomalies.locator("[data-compteur-type]").evaluateAll((ls) => ls.map((l) => [l.getAttribute("data-compteur-type"), Number(l.querySelector("[data-compteur-total]").textContent)]));
const trie = (l) => JSON.stringify([...l].filter((x) => x[1] > 0).sort((a, b) => a[0].localeCompare(b[0])));
verifier("2. anomalies = compteurs de l'écran Anomalies", types.length > 0 && trie(types) === trie(ecranAnomalies), `${trie(types).slice(0, 200)} / ${trie(ecranAnomalies).slice(0, 200)}`);
const cloture = await ouvrir(RFCRH, "/compta/cloture", "[data-cloture-prochaine]");
const bloquantes = await cloture.locator('[data-tache][data-etat="A_FAIRE"]').filter({ hasText: "Bloquant" }).count();
verifier("2. clôture : contrôles bloquants = écran Clôture", (await chiffre(rf, "bloquantes")) === bloquantes, `${bloquantes}`);

// ---------- 3. Période, graphiques, mobile ----------
await allerA(rf, `${B}${ECRAN}?du=2099-01-01&au=2099-01-31`, "[data-periode]");
verifier("3. période sans fait : tout à zéro", (await chiffre(rf, "recu")) === 0 && (await chiffre(rf, "rattache")) === 0 && (await rf.locator("[data-anomalie-type]").count()) === 0 && (await chiffre(rf, "contrats-saisis")) === 0);
verifier("3. la situation à ce jour ne dépend pas de la période", (await chiffre(rf, "reste-du")) === resteDu);
await allerA(rf, `${B}${ECRAN}?du=${mois}&au=${aujourdhui}`, "[data-periode]");
verifier("3. filtre gardé dans le formulaire", (await rf.locator("[data-periode]").getAttribute("data-du")) === mois);
await allerA(rf, `${B}${ECRAN}`, "[data-periode]");
verifier("3. graphiques SVG sans <title>", (await rf.locator("[data-carte] svg").count()) > 0 && (await rf.locator("[data-carte] svg title").count()) === 0);
await rf.setViewportSize({ width: 390, height: 844 });
await allerA(rf, `${B}${ECRAN}`, "[data-periode]");
const debord = await rf.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
verifier("3. 390 px sans défilement horizontal", debord <= 0, `${debord}px`);
verifier("3. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" ; "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-10c (tableaux de bord) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko ? 1 : 0);
