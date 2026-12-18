// Gestion Compta, GC-10a — Anomalies, de bout en bout. Base JETABLE et neuve (`next build` puis `bash e2e/base-jetable.sh`) : ce script
// ÉCRIT en base et ne se rejoue pas sur la même base. Données 100 % synthétiques (e2e/compta-gc10a-donnees.ts, fonctions réelles).
//  1. écran : chaque double comptage connu et chaque source d'anomalie visibles, avec compteurs et liens ;
//  2. droits : boutons grisés avec la raison, écarts réservés à la rémunération, traitement rejoué sans droit refusé ;
//  3. traiter : motif obligatoire, l'anomalie passe aux « traitées », le même fait ne revient pas, un fait différent revient,
//     deux traitements simultanés : un seul ; anomalie d'import traitée par la production ;
//  4. filtres, export CSV / Excel (mêmes filtres, 401 / 403), 390 px, aucune erreur JavaScript.
import { execSync } from "node:child_process";
import { chromium } from "playwright";
import pg from "pg";
import { allerA, attendreElement, attendreQue, declencherAction, recharger } from "./attente.mjs";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
execSync("npx tsx e2e/compta-gc10a-donnees.ts", { env: { ...process.env, DATABASE_URL: DB.replace(/\?.*$/, "") + "?schema=public" }, stdio: "pipe" });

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
const COMMERCIAL = "compta-commercial@simassurances.test";
const PRODUCTION = "compta-production@simassurances.test";
const COMPTABLE = "compta-comptable@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";
const NON_AUTORISE = "Action non autorisée.";
const ECRAN = "/compta/anomalies";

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
async function ouvrir(email, chemin = ECRAN) {
  const p = await (await contexte(email)).newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, "h1");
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
const total = async (p, type) => {
  const l = p.locator(`[data-compteur-type="${type}"] [data-compteur-total]`);
  return (await l.count()) ? Number(await l.innerText()) : 0;
};
const carte = (p, texte) => p.locator("[data-anomalie]").filter({ hasText: texte }).first();

// ---------- 1. Écran ----------
const rf = await ouvrir(RFCRH);
const attendus = [
  ["DOUBLE_COMPTAGE_COMPTES", 1, "CPE-2026-900001", "même numéro de téléphone"],
  ["REMISE_LIGNE_DOUTEUSE", 1, "appariée à", "mauvaise ligne"],
  ["PIECE_CAISSE_LIGNE_DOUBLE", 1, "reçu n° R-52", "comptée deux fois"],
  ["REMISE_NON_RETROUVEE", 1, "Remise de chèques", "aucune ligne de relevé"],
  ["REFERENCE_MULTIPLE", 1, "T_PARTAGEE0001", "ANO-REF-1, ANO-REF-2"],
  ["TAXE_A_REGULARISER", 1, "ANO-TAXE", "FCFA, mois"],
  ["TAUX_MANQUANT", 1, "ANO-SANSTAUX", "Aucun taux"],
  ["CONTRAT_PAYE_SANS_ENCAISSEMENT", 1, "ANO-REF-1", "aucun encaissement rattaché"],
  ["IMPORT:MONTANT_DIFFERENT_TARIF", 1, "ANO-REF-2", "différente du tarif"],
  ["ECART_REMUNERATION", 1, "ANO-REF-1", "Écart avec les conventions"],
];
for (const [type, nombre, texte, detail] of attendus) {
  await allerA(rf, `${B}${ECRAN}?type=${encodeURIComponent(type)}`, "[data-nombre-anomalies]");
  const n = await rf.locator(`[data-anomalie="${type}"]`).count();
  const t = n ? await carte(rf, texte).innerText().catch(() => "") : "";
  verifier(`1. ${type} visible (${nombre}) avec son détail`, n === nombre && t.includes(detail) && (await total(rf, type)) === nombre, `${n} · ${t.replace(/\s+/g, " ").slice(0, 160)}`);
  verifier(`1. ${type} : lien vers l'objet`, (await rf.locator(`[data-anomalie="${type}"] [data-anomalie-lien]`).count()) > 0);
}
await allerA(rf, `${B}${ECRAN}`, "[data-nombre-anomalies]");
verifier("1. encaissements sans contrat comptés", (await total(rf, "ENCAISSEMENT_SANS_CONTRAT")) >= 5);
await allerA(rf, `${B}${ECRAN}?type=DOUBLE_COMPTAGE_COMPTES`, "[data-nombre-anomalies]");
const lien = rf.locator("[data-anomalie] [data-anomalie-lien]").first();
await allerA(rf, `${B}${await lien.getAttribute("href")}`, "h1");
verifier("1. le lien ouvre l'encaissement filtré", (await rf.locator("body").innerText()).includes("CPE-2026-90000"));

// ---------- 2. Droits ----------
const refusCommercial = await (await contexte(COMMERCIAL)).request.get(`${B}${ECRAN}`, { maxRedirects: 0 });
verifier("2. commercial : l'écran Anomalies est refusé (sans `cpt.traiter_anomalie`)", refusCommercial.status() === 307 && (refusCommercial.headers()["location"] ?? "").includes("acces_refuse_compta"));
// La Direction voit l'écran (supervision) sans pouvoir traiter : c'est le compte « sans droit » de cette vérification.
const com = await ouvrir(DIRECTION);
await allerA(com, `${B}${ECRAN}?type=DOUBLE_COMPTAGE_COMPTES`, "[data-nombre-anomalies]");
verifier("2. direction : « Marquer traitée » grisé avec la raison", (await com.locator("[data-anomalie-traiter]").first().isDisabled()) && (await com.locator("[data-anomalie-blocage]").first().innerText()).includes("traiter les anomalies"));

// ---------- 3. Traitement ----------
await allerA(rf, `${B}${ECRAN}?type=REFERENCE_MULTIPLE`, "[data-nombre-anomalies]");
const c = carte(rf, "T_PARTAGEE0001");
await c.locator("[data-anomalie-traiter]").click();
await c.locator('input[name="motif"]').fill("court");
verifier("3. motif trop court : confirmation grisée", await c.locator("[data-anomalie-confirmer]").isDisabled());
await c.locator('input[name="motif"]').fill("Paiement groupé constaté avec le client");
const req = await declencherAction(rf, () => c.locator("[data-anomalie-confirmer]").click());
verifier("3. traité par le RFCRH, tracé", await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptTraitementAnomalie" WHERE type = 'REFERENCE_MULTIPLE'`)) === 1 && (await compter(`SELECT count(*)::int AS n FROM "CptAudit" WHERE action = 'traitement_anomalie'`)) === 1));
await recharger(rf, "[data-nombre-anomalies]");
verifier("3. le même fait ne revient pas", (await rf.locator("[data-anomalie]").count()) === 0);
await allerA(rf, `${B}${ECRAN}?etat=TRAITEE&type=REFERENCE_MULTIPLE`, "[data-nombre-anomalies]");
verifier("3. listé aux « traitées » avec motif, auteur et date", (await rf.locator("[data-anomalie-traitement]").innerText()).includes("Paiement groupé") && (await rf.locator("[data-anomalie-traitement]").innerText()).includes("RFCRH"));
await db.query(
  `INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "referencePaiementDeclaree", "creeParId", "majAt")
   SELECT 'ct-ref3', 'ANO-REF-3', 'pr-a', 'INDIVIDUEL', 'cl-a', '2026-01-01', '2027-12-31', 10, 10, 'T_PARTAGEE0001', u.id, now() FROM "User" u WHERE u.email = $1`,
  [COMPTABLE],
);
await allerA(rf, `${B}${ECRAN}?type=REFERENCE_MULTIPLE`, "[data-nombre-anomalies]");
verifier("3. un fait différent (un contrat de plus) revient", (await rf.locator("[data-anomalie]").count()) === 1 && (await rf.locator("[data-anomalie]").innerText()).includes("ANO-REF-3"));
const nouvelleCle = await rf.locator("[data-anomalie]").getAttribute("data-anomalie-cle");
const avant = await compter(`SELECT count(*)::int AS n FROM "CptTraitementAnomalie"`);
for (const [email, nom] of [[COMMERCIAL, "Commercial"], [COMPTABLE, "Comptable"], [DIRECTION, "Direction"], ["dg@simassurances.test", "DG"]]) {
  verifier(`3. traitement rejoué par ${nom} : refusé`, (await rejouer(email, req, ["REFERENCE_MULTIPLE", nouvelleCle, "Rejeu sans aucun droit"])).includes(NON_AUTORISE));
}
verifier("3. clé inventée : rien d'enregistré", (await rejouer(RFCRH, req, ["REFERENCE_MULTIPLE", "ref:INVENTEE:A,B", "Clé fabriquée à la main"])).includes("plus détecté") && (await compter(`SELECT count(*)::int AS n FROM "CptTraitementAnomalie"`)) === avant);
const doubles = await Promise.all([1, 2].map(() => rejouer(RFCRH, req, ["REFERENCE_MULTIPLE", nouvelleCle, "Deux traitements en même temps"])));
verifier("3. deux traitements simultanés : un seul passe", doubles.filter((t) => t.includes('"status":"success"')).length === 1 && (await compter(`SELECT count(*)::int AS n FROM "CptTraitementAnomalie"`)) === avant + 1, doubles.map((t) => t.slice(-140)).join(" | "));
let sqlRefuse = "";
await db.query(`DELETE FROM "CptTraitementAnomalie"`).catch((e) => (sqlRefuse = e.message));
verifier("3. base : un traitement ne se supprime pas", sqlRefuse.includes("CPT_IMMUABLE"), sqlRefuse);
// Anomalie d'import : le droit de la production, pas celui des détections.
const prod = await ouvrir(PRODUCTION, `${ECRAN}?type=${encodeURIComponent("IMPORT:MONTANT_DIFFERENT_TARIF")}`);
const ci = prod.locator("[data-anomalie]").first();
await ci.locator("[data-anomalie-traiter]").click();
await ci.locator('input[name="motif"]').fill("Tarif confirmé par la production");
const reqImport = await declencherAction(prod, () => ci.locator("[data-anomalie-confirmer]").click());
verifier("3. anomalie d'import traitée par la production avec son motif", await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptAnomalie" WHERE id = 'an-prod' AND statut = 'TRAITEE' AND resolution = 'Tarif confirmé par la production'`)) === 1));
await db.query(`INSERT INTO "CptAnomalie" (id, type, "objetEntite", "objetId", detail) VALUES ('an-prod2', 'MONTANT_DIFFERENT_TARIF', 'CONTRAT', 'ct-ANO-REF-1', '{"message":"Autre écart de tarif."}')`);
verifier("3. anomalie d'import rejouée par le commercial : refusée", (await rejouer(COMMERCIAL, reqImport, ["IMPORT:MONTANT_DIFFERENT_TARIF", "an-prod2", "Rejeu sans droit de production"])).includes(NON_AUTORISE));
verifier("3. écart rejoué par la Direction (lit sans gérer les conventions) : refusé", (await rejouer(DIRECTION, req, ["ECART_REMUNERATION", "al-ecart", "Rejeu sans droit sur les écarts"])).includes(NON_AUTORISE));

// ---------- 4. Filtres, export, mobile ----------
await allerA(rf, `${B}${ECRAN}?compte=co-wave`, "[data-nombre-anomalies]");
const typesWave = await rf.locator("[data-compteur-type]").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-compteur-type")));
verifier("4. filtre compte : seuls les faits de ce compte", typesWave.every((t) => ["DOUBLE_COMPTAGE_COMPTES", "ENCAISSEMENT_SANS_CONTRAT"].includes(t)), typesWave.join(","));
await allerA(rf, `${B}${ECRAN}?du=2099-01-01`, "[data-nombre-anomalies]");
verifier("4. filtre période : rien dans le futur", (await rf.locator("[data-anomalie]").count()) === 0);
const rfCtx = await contexte(RFCRH);
const csv = await rfCtx.request.get(`${B}/api/compta/export/anomalies?format=csv&type=TAXE_A_REGULARISER`);
const texteCsv = await csv.text();
verifier("4. export CSV : les mêmes filtres que l'écran", csv.status() === 200 && texteCsv.includes("ANO-TAXE") && !texteCsv.includes("ANO-REF"), `${csv.status()} ${texteCsv.slice(0, 120)}`);
const xlsx = await rfCtx.request.get(`${B}/api/compta/export/anomalies?format=xlsx`);
verifier("4. export Excel", xlsx.status() === 200 && (await xlsx.body()).subarray(0, 2).toString() === "PK");
const exportCom = await (await contexte(COMMERCIAL)).request.get(`${B}/api/compta/export/anomalies?format=csv`);
verifier("4. export sans lecture de la rémunération : aucun écart", exportCom.status() === 200 && !(await exportCom.text()).includes("Écart avec les conventions"));
verifier("4. export RFCRH : les écarts y sont", (await (await rfCtx.request.get(`${B}/api/compta/export/anomalies?format=csv`)).text()).includes("Écart avec les conventions"));
const anonyme = await browser.newContext();
const sansSession = await anonyme.request.get(`${B}/api/compta/export/anomalies?format=csv`, { maxRedirects: 0 });
verifier("4. export sans session : 401", sansSession.status() === 401, String(sansSession.status()));
const autre = await (await contexte("collaborateur@simassurances.test")).request.get(`${B}/api/compta/export/anomalies?format=csv`, { maxRedirects: 0 });
verifier("4. export sans droit : 403", autre.status() === 403, String(autre.status()));
const mobile = await ouvrir(RFCRH);
await mobile.setViewportSize({ width: 390, height: 844 });
for (const q of ["", "?type=PIECE_CAISSE_LIGNE_DOUBLE", "?etat=TRAITEE"]) {
  await allerA(mobile, `${B}${ECRAN}${q}`, "[data-nombre-anomalies]");
  const debord = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  verifier(`4. 390 px sans défilement horizontal ${q || "(tout)"}`, debord <= 0, `${debord}px`);
}
verifier("4. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" ; "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-10a (anomalies) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko ? 1 : 0);
