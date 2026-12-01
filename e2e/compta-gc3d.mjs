// Gestion Compta, lot GC-3d — ACTES à l'écran (/compta/production et fiche client), import par l'écran réel.
// Sur base JETABLE et neuve (voir e2e/README.md : `next build` puis `bash e2e/base-jetable.sh`) : ce script ÉCRIT en base et ne se
// rejoue pas sur la même base. Données 100 % synthétiques. Il vérifie :
//  1. un bordereau d'affaires nouvelles puis un bordereau d'actes, importés par l'écran ; bilans ;
//  2. historique des actes de chaque contrat sur Production (types, dates, montants signés, acte d'origine, état des périodes) ;
//  3. le même historique sur la fiche client, avec le montant de ristourne à rendre ;
//  4. les anomalies d'actes dans la liste d'anomalies existante ;
//  5. compte en lecture seule (Direction) : historique lisible, aucune action ;
//  6. mobile 390 px sans défilement horizontal (historiques dépliés), aucune erreur JavaScript.
import { chromium } from "playwright";
import pg from "pg";
import { attendreElement, allerA } from "./attente.mjs";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");

const db = new pg.Client({ connectionString: DB });
await db.connect();
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];

const sessions = new Map();
async function contexte(email, viewport) {
  const cle = `${email}|${viewport?.width ?? ""}`;
  let ctx = sessions.get(cle);
  if (!ctx) {
    ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" }, ...(viewport ? { viewport } : {}) });
    const connexion = await ctx.newPage();
    await connexion.goto(`${B}/login`);
    await connexion.fill('input[name="email"]', email);
    await connexion.fill('input[name="password"]', "password123");
    await Promise.all([connexion.waitForURL((u) => !u.pathname.startsWith("/login")), connexion.click('button[type="submit"]')]);
    await connexion.close();
    sessions.set(cle, ctx);
  }
  return ctx;
}
async function ouvrir(email, chemin = "/compta/production", viewport) {
  const ctx = await contexte(email, viewport);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, "h1");
  return p;
}

const PRODUCTION = "compta-production@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";

const plat = (t) => t.replace(/\s+/g, " ");
const compter = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].n);

await db.query(`INSERT INTO "CptProduit" (id, code, libelle, branche, "majAt") VALUES ('prod-e2e', 'P1', 'Produit un', 'ACCIDENTS', now())`);

const ENTETES = [
  "Numéro de police", "Identifiant de paiement (PaiementID)", "Type de contrat (individuel ou groupe)", "Produit (code ou libellé)",
  "Type d'opération", "Client", "Téléphone du client", "Partenaire apporteur", "Fractionnement", "Date d'effet", "Date d'échéance",
  "Mode de paiement déclaré", "Référence de paiement déclarée", "Date de paiement déclarée", "Prime TTC", "Prime hors taxe",
  "Accessoires", "Taxe", "Commission déclarée", "Frais de gestion déclarés", "Montant payé déclaré",
];
const bordereau = (lignes) =>
  Buffer.from([ENTETES.map((e) => `"${e}"`).join(","), ...lignes.map((v) => ENTETES.map((e) => `"${v[e] ?? ""}"`).join(","))].join("\n"), "utf8");
const ligne = (police, type, effet, echeance, ttc, plus = {}) => ({
  "Numéro de police": police,
  "Produit (code ou libellé)": "P1",
  "Type d'opération": type,
  "Date d'effet": effet,
  "Date d'échéance": echeance,
  "Prime TTC": ttc,
  ...plus,
});

// Années éloignées : les états « à venir » et « en cours » ne dépendent pas du jour où le script est lancé.
const AFFAIRES = bordereau([
  ligne("ACT-E2E-1", "Affaire nouvelle", "01/01/2024", "31/12/2024", "120000", { Client: "Awa Kone", "Téléphone du client": "0700000001", Fractionnement: "Mensuel" }),
  ligne("ACT-E2E-2", "Affaire nouvelle", "01/01/2090", "31/12/2090", "60000", { Client: "Bamba Yao", "Téléphone du client": "0700000002", Fractionnement: "Mensuel" }),
]);
const ACTES = bordereau([
  ligne("ACT-E2E-1", "Retrait", "15/04/2024", "31/12/2024", "-27000"),
  ligne("ACT-E2E-1", "Ristourne", "20/04/2024", "31/12/2024", "-4000"),
  ligne("ACT-E2E-1", "Renouvellement", "01/01/2025", "31/12/2025", "132000"),
  ligne("ACT-E2E-2", "Annulation", "01/05/2090", "31/12/2090", "0"),
  ligne("ACT-E2E-2", "Tranche", "01/06/2090", "31/12/2090", "5000"),
  ligne("ACT-E2E-9", "Avenant d'incorporation", "01/05/2024", "31/12/2024", "1000"),
]);

async function importerParEcran(nom, contenu) {
  const p = await ouvrir(PRODUCTION);
  await attendreElement(p, "input[data-import-production-fichier]");
  await p.locator("input[data-import-production-fichier]").setInputFiles({ name: nom, mimeType: "text/csv", buffer: contenu });
  await p.getByText("déposé, pas encore importé").waitFor({ timeout: 15000 });
  await p.locator("[data-import-production-lancer]").click();
  await p.locator("[data-import-production-bilan]").waitFor({ timeout: 60000 });
  const texteBilan = plat(await p.locator("[data-import-production-bilan]").innerText());
  await p.close();
  return texteBilan;
}

// ---------- 1. Les deux imports ----------
const bilan1 = await importerParEcran("affaires.csv", AFFAIRES);
verifier("1. affaires nouvelles : 2 contrats créés", /2 contrat\(s\) créé\(s\)/.test(bilan1), bilan1);
const bilan2 = await importerParEcran("actes.csv", ACTES);
verifier("1. actes : 4 enregistrés, 1 non appliqué (tranche après annulation), 1 ligne rejetée (police inconnue)", /4 acte\(s\) enregistré\(s\)/.test(bilan2) && /1 acte\(s\) non appliqué\(s\)/.test(bilan2) && /1 ligne\(s\) rejetée\(s\)/.test(bilan2), bilan2);
verifier("1. échéances abandonnées : 8 (retrait) + 7 (annulation)", /15 échéance\(s\) abandonnée\(s\)/.test(bilan2), bilan2);
verifier("1. en base : aucun contrat créé pour la police inconnue", (await compter(`SELECT count(*)::int AS n FROM "CptContrat"`)) === 2);

// ---------- 2. Historique sur Production ----------
let p = await ouvrir(PRODUCTION);
const bloc1 = p.locator('[data-actes-contrat="ACT-E2E-1"]');
verifier("2. ACT-E2E-1 : résumé « 4 actes, 2 périodes »", /4 actes, 2 périodes/.test(await bloc1.locator("summary").innerText()));
await bloc1.locator("summary").click();
await bloc1.locator("[data-periode]").first().waitFor();
const h1 = plat(await bloc1.innerText());
verifier("2. les quatre types d'actes avec leurs dates", (await bloc1.locator("[data-acte]").evaluateAll((els) => els.map((e) => `${e.dataset.acte}|${e.dataset.acteDate}`).join())) === "AFFAIRE_NOUVELLE|2024-01-01,RETRAIT|2024-04-15,RISTOURNE|2024-04-20,RENOUVELLEMENT|2025-01-01", h1);
verifier("2. montants signés : -27 000 et -4 000", /-27\s?000 FCFA TTC/.test(h1) && /-4\s?000 FCFA TTC/.test(h1), h1);
verifier("2. acte d'origine : le retrait vient de l'affaire nouvelle, la ristourne du retrait", /acte d'origine : Affaire nouvelle du 01\/01\/2024/.test(h1) && /acte d'origine : Retrait du 15\/04\/2024/.test(h1), h1);
verifier("2. deux périodes terminées, la première avec ses échéances abandonnées (80 000)", (await bloc1.locator('[data-etat-periode="TERMINEE"]').count()) === 2 && /abandonnées 80\s?000/.test(h1), h1);
verifier("2. ristourne : 4 000 à rendre au client", /Ristournes à rendre au client : 4\s?000 FCFA/.test(plat(await bloc1.locator("[data-ristourne-a-rendre]").innerText())));
const bloc2 = p.locator('[data-actes-contrat="ACT-E2E-2"]');
await bloc2.locator("summary").click();
await bloc2.locator("[data-periode]").first().waitFor();
verifier("2. ACT-E2E-2 : période résiliée, annulation listée, aucune ristourne", (await bloc2.locator('[data-etat-periode="RESILIEE"]').count()) === 1 && (await bloc2.locator('[data-acte="ANNULATION"]').count()) === 1 && (await bloc2.locator("[data-ristourne-a-rendre]").count()) === 0);
verifier("2. la tranche non appliquée n'est pas dans l'historique", (await bloc2.locator('[data-acte="TRANCHE"]').count()) === 0);
verifier("2. le contrat résilié est affiché comme tel", /Résilié/.test(await p.locator('[data-contrat-police="ACT-E2E-2"]').innerText()));

// ---------- 4. Anomalies d'actes dans la liste existante ----------
for (const [type, libelle] of [
  ["ACTE_SANS_CONTRAT", "Acte sur une police inconnue"],
  ["ACTE_INCOHERENT", "Acte incohérent, non appliqué"],
  ["RISTOURNE_A_RENDRE", "Ristourne à rendre au client"],
]) {
  const l = p.locator(`[data-anomalie-type="${type}"]`);
  verifier(`4. anomalie « ${libelle} » listée`, (await l.count()) === 1 && (await l.innerText()).includes(libelle));
}
await p.close();

// ---------- 3. Fiche client ----------
const idClient = (await db.query(`SELECT "clientId" FROM "CptContrat" WHERE "numPolice" = 'ACT-E2E-1'`)).rows[0].clientId;
p = await ouvrir(PRODUCTION, `/compta/clients/${idClient}`);
const contratFiche = p.locator('[data-contrat="ACT-E2E-1"]');
verifier("3. fiche client : historique avec 2 périodes et 4 actes", (await contratFiche.locator("[data-periode]").count()) === 2 && (await contratFiche.locator("[data-acte]").count()) === 4);
verifier("3. fiche client : ristourne à rendre", (await contratFiche.locator("[data-ristourne-a-rendre]").count()) === 1);
verifier("3. fiche client : échéances abandonnées montrées annulées et remplacements ajoutés (12 + 8 + 12)", (await contratFiche.locator("[data-echeance]").count()) === 32 && (await contratFiche.locator('[data-echeance][data-etat="ANNULEE"]').count()) === 8);
// Reste dû : 4 mensualités d'origine (40 000) + 53 000 de remplacements + 132 000 de renouvellement.
verifier("3. fiche client : reste dû 225 000", /225\s?000/.test(plat(await p.locator("[data-totaux-client]").innerText())), plat(await p.locator("[data-totaux-client]").innerText()));
await p.close();

// ---------- 5. Lecture seule ----------
p = await ouvrir(DIRECTION);
verifier("5. Direction : ni formulaire d'import, ni case, ni bouton de traitement", (await p.locator("[data-import-production-cpt]").count()) === 0 && (await p.locator("[data-anomalie-case]").count()) === 0 && (await p.locator("[data-anomalies-traiter]").count()) === 0);
await p.locator('[data-actes-contrat="ACT-E2E-1"] summary').click();
verifier("5. Direction : l'historique est lisible", (await p.locator('[data-actes-contrat="ACT-E2E-1"] [data-acte]').count()) === 4);
verifier("5. aucun bouton ni champ dans un historique d'actes", (await p.locator("[data-historique-actes] button, [data-historique-actes] input").count()) === 0);
await p.close();
const depot = await (await contexte(DIRECTION)).request.post(`${B}/api/compta/import/upload`, { multipart: { file: { name: "x.csv", mimeType: "text/csv", buffer: ACTES } } });
verifier("5. Direction : la route de dépôt répond 403", depot.status() === 403, `statut ${depot.status()}`);

// ---------- 6. Mobile ----------
const MOBILE = { width: 390, height: 844 };
const debordement = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
p = await ouvrir(PRODUCTION, "/compta/production", MOBILE);
await p.locator('[data-actes-contrat="ACT-E2E-1"] summary').click();
await p.locator('[data-actes-contrat="ACT-E2E-1"] [data-periode]').first().waitFor();
verifier("6. 390 px, Production avec un historique déplié : aucun défilement horizontal de la page", (await debordement(p)) <= 1, `débordement ${await debordement(p)} px`);
const largeur = await p.locator('[data-actes-contrat="ACT-E2E-1"] [data-historique-actes]').evaluate((e) => e.getBoundingClientRect().width);
verifier("6. 390 px : l'historique déplié tient dans la largeur de l'écran", largeur <= 390, `${Math.round(largeur)} px`);
if (process.env.E2E_CAPTURES) await p.screenshot({ path: `${process.env.E2E_CAPTURES}/gc3d-production-390.png`, fullPage: true });
await p.close();
p = await ouvrir(PRODUCTION, `/compta/clients/${idClient}`, MOBILE);
verifier("6. 390 px, fiche client : aucun défilement horizontal de la page", (await debordement(p)) <= 1, `débordement ${await debordement(p)} px`);
if (process.env.E2E_CAPTURES) await p.screenshot({ path: `${process.env.E2E_CAPTURES}/gc3d-fiche-390.png`, fullPage: true });
await p.close();
if (process.env.E2E_CAPTURES) {
  p = await ouvrir(PRODUCTION);
  await p.locator('[data-actes-contrat="ACT-E2E-1"] summary').click();
  await p.screenshot({ path: `${process.env.E2E_CAPTURES}/gc3d-production.png`, fullPage: true });
  await p.close();
}

verifier("6. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-3d (actes à l'écran) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko === 0 ? 0 : 1);
