// Gestion Compta, GC-CORR — de bout en bout par les écrans réels. Sur base JETABLE et neuve (voir e2e/README.md : `next build` puis
// `bash e2e/base-jetable.sh`) : ce script ÉCRIT en base et ne se rejoue pas sur la même base. Données 100 % synthétiques.
//  1. écran mobile du commercial (390 px) : numéro du payeur, recherche du contrat par client, identification, confirmation depuis le
//     téléphone, « contrat introuvable » visible de la production sans notification ;
//  2. la production lit le signalement et le marque traité ;
//  3. annulation d'un rattachement validé : boutons, rejeux directs (validateur, confirmateur, sans permission), deux annulations
//     simultanées, effets, taxe « à régulariser », fiche client ;
//  4. chèque validé : annulation par la Direction PUIS impayé par le RFCRH, deux gestes séparés ;
//  5. 390 px : aucun défilement horizontal sur les écrans du commercial ; aucune erreur JavaScript.
import { chromium } from "playwright";
import pg from "pg";
import { allerA, attendreElement, attendreQue, declencherAction, recharger } from "./attente.mjs";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");

const db = new pg.Client({ connectionString: DB });
await db.connect();
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
// Un arrêt brutal ne doit pas cacher les contrôles déjà passés.
process.on("uncaughtException", (e) => {
  console.log(resultats.join("\n"));
  console.error(e);
  process.exit(1);
});

const COMPTABLE = "compta-comptable@simassurances.test";
const PRODUCTION = "compta-production@simassurances.test";
const RFCRH = "compta-rfcrh@simassurances.test";
const COMMERCIAL = "compta-commercial@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";
const ECRAN = "/compta/encaissements";
const RATT = "/compta/rattachements";
const NON_AUTORISE = "Action non autorisée.";
const POLICE_LONGUE = "POL-CORR-2-SANTE-GROUPE-000000000123456";

const sessions = new Map();
async function connecter(ctx, email) {
  const p = await ctx.newPage();
  await p.goto(`${B}/login`);
  await attendreElement(p, 'input[name="email"]');
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  await p.close();
}
async function contexte(email) {
  let ctx = sessions.get(email);
  if (!ctx) {
    ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
    await connecter(ctx, email);
    sessions.set(email, ctx);
  }
  return ctx;
}
async function ouvrir(email, chemin = ECRAN) {
  const ctx = await contexte(email);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`, "h1");
  return p;
}
/** Rejoue une Server Action capturée avec la session d'un autre compte, en modifiant éventuellement ses arguments. */
async function rejouer(email, req, modifier = null) {
  const ctx = await contexte(email);
  const corps = modifier ? modifier(JSON.parse(req.postData())) : JSON.parse(req.postData());
  const rep = await ctx.request.post(req.url(), {
    headers: { "next-action": req.headers()["next-action"], "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: B },
    data: JSON.stringify(corps),
  });
  return rep.text();
}
const sql = async (requete, params = []) => (await db.query(requete, params)).rows;
const un = async (requete, params = []) => (await sql(requete, params))[0];
const compter = async (requete, params = []) => Number((await un(requete, params)).n);
const jourAvant = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const AUJOURDHUI = jourAvant(0);
const propre = (t) => t.replace(/[\s  ]+/g, " ");

// ---------- Données ----------
const idDe = async (email) => (await un(`SELECT id FROM "User" WHERE email = $1`, [email])).id;
const comId = await idDe(COMMERCIAL);
const rfId = await idDe(RFCRH);
await db.query(`INSERT INTO "CptCompte" (id, libelle, type, "majAt") VALUES ('co-caisse', 'Caisse siège', 'CAISSE', now()), ('co-bni', 'BNI', 'BANQUE', now())`);
await db.query(`INSERT INTO "CptProduit" (id, code, libelle, branche, "majAt") VALUES ('pr-corr', 'CORR', 'Santé groupe', 'ACCIDENTS', now())`);
await db.query(`INSERT INTO "CptTauxTca" (id, branche, taux, "dateEffet", "creeParId") VALUES ('tx-corr', 'ACCIDENTS', 0.0725, '2025-01-01', $1)`, [rfId]);
await db.query(`INSERT INTO "CptClient" (id, nom, "majAt") VALUES ('cl-corr', 'Konan Awa', now())`);
async function contrat(id, police, montant, mots) {
  const taxe = Math.round(montant * 0.07);
  await db.query(
    `INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt")
     VALUES ($1, $2, 'pr-corr', 'INDIVIDUEL', 'cl-corr', '2026-01-01', '2026-12-31', $3, $3, $4, now())`,
    [id, police, montant, rfId],
  );
  await db.query(
    `INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", taxe, "montantDu", "majAt")
     VALUES ($1, $2, 1, '2026-01-01', '2026-12-31', '2026-01-05', $3, $4, $5, $3, now())`,
    [`ec-${id}`, id, montant, montant - taxe, taxe],
  );
  for (const mot of mots) await db.query(`INSERT INTO "CptMot" (entite, "entiteId", mot) VALUES ('CONTRAT', $1, $2)`, [id, mot]);
}
await contrat("ct1", "POL-CORR-1", 100000, ["konan", "awa", "pol", "corr"]);
await contrat("ct2", POLICE_LONGUE, 20000, ["groupe"]);
async function encaissement(id, reference, montant, payeur, telephone = null, referenceClient = null) {
  await db.query(
    `INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", statut, "resteARattacher", payeur, telephone, "referenceClient", "creeParId", "majAt")
     VALUES ($1, $2::text, 'co-bni', $2::text, '2026-03-10', $3::numeric, 'ENCAISSEMENT', 'A_RATTACHER', $3::numeric, $4, $5, $6, $7, now())`,
    [id, reference, montant, payeur, telephone, referenceClient, rfId],
  );
}
const REF_LONGUE = "BNI-D-REFERENCE-TRES-LONGUE-0000000000000000001";
await encaissement("enA", "BNI-A", 100000, "KONAN AWA", "0707070707");
await encaissement("enB", "BNI-B", 55000, "TRAORE MOUSSA", "0505050505");
await encaissement("enC", "BNI-C", 1234, "PAYEUR REF", null, "pol-corr-1");
await encaissement("enD", REF_LONGUE, 20000, "SOCIETEAUNOMEXTREMEMENTLONGPOURUNECRANDETELEPHONE");
await db.query(
  `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "majAt")
   VALUES ('raD', 'enD', 'ec-ct2', 20000, 'MONTANT_DATE', 'DEDUCTION', 'PROPOSE', 'Montant et date concordants', now())`,
);

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
await connecter(mobile, COMMERCIAL);
/** Page trop large, zone défilante contenant un tableau, ou tableau qui sort de l'écran. */
const debordements = (page) =>
  page.evaluate(() => ({
    page: document.documentElement.scrollWidth - window.innerWidth,
    zones: [...document.querySelectorAll("body *")].filter((e) => ["auto", "scroll"].includes(getComputedStyle(e).overflowX) && e.querySelector("table") && e.scrollWidth - e.clientWidth > 1).length,
    tables: [...document.querySelectorAll("table")].filter((t) => t.getBoundingClientRect().right > window.innerWidth + 1).length,
  }));
const sansDefilement = (d) => d.page <= 1 && d.zones === 0 && d.tables === 0;

// ---------- 1. Commercial au téléphone ----------
const m = await mobile.newPage();
m.on("pageerror", (e) => erreursJs.push(`mobile : ${e.message}`));
await allerA(m, `${B}${RATT}`, "[data-sans-proposition]");
const carte = (ref) => m.locator(`[data-encaissement-ref="${ref}"]`);
verifier("1. numéro du payeur affiché (et « non indiqué » sinon)", (await carte("BNI-A").locator("[data-numero-payeur]").innerText()).includes("0707070707") && (await carte("BNI-C").locator("[data-numero-payeur]").innerText()).includes("non indiqué"));
await carte("BNI-A").locator("[data-identifier-ouvrir]").click();
const recherche = carte("BNI-A").locator("[data-recherche-contrat]");
await recherche.locator('input[name="rechercheContrat"]').fill("zzzintrouvable");
await declencherAction(m, () => recherche.locator("[data-recherche-contrat-lancer]").click());
await recherche.locator("[data-recherche-contrat-aucun]").waitFor({ timeout: 15000 });
verifier("1. recherche sans résultat : le dit", true);
await recherche.locator('input[name="rechercheContrat"]').fill("konan");
const reqRecherche = await declencherAction(m, () => recherche.locator("[data-recherche-contrat-lancer]").click());
await recherche.locator('[data-contrat-trouve="POL-CORR-1"]').waitFor({ timeout: 15000 });
const trouve = propre(await recherche.locator('[data-contrat-trouve="POL-CORR-1"]').innerText());
verifier("1. recherche par le nom du client : contrat, produit et reste dû", trouve.includes("Santé groupe") && trouve.includes("reste dû 100 000 FCFA"), trouve);
let d = await debordements(m);
verifier("1. formulaire et résultats ouverts : aucun défilement horizontal", sansDefilement(d), JSON.stringify(d));
await recherche.locator('[data-contrat-trouve="POL-CORR-1"] [data-contrat-choisir]').click();
const formI = carte("BNI-A").locator("[data-identifier-formulaire]");
verifier("1. « Choisir » remplit la police et l'échéance", (await formI.locator('input[name="police"]').inputValue()) === "POL-CORR-1" && (await formI.locator('input[name="rang"]').inputValue()) === "1");
await formI.locator('input[name="recu"]').fill("RECU-A");
await formI.locator('input[name="justification"]').fill("Reçu présenté par le client au guichet");
await declencherAction(m, () => formI.locator("[data-identifier-envoyer]").click());
verifier("1. identification enregistrée avec sa justification, à valider", await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptRattachement" WHERE "encaissementId" = 'enA' AND statut = 'CONFIRME' AND justification LIKE 'Reçu présenté%'`)) === 1));

await recharger(m, "[data-sans-proposition]");
await carte("BNI-B").locator("[data-contrat-absent-ouvrir]").click();
const formA = carte("BNI-B").locator("[data-contrat-absent-formulaire]");
await formA.locator('input[name="justification"]').fill("Reçu présenté : contrat jamais saisi");
verifier("1. signalement grisé sans produit, client ni partenaire", await formA.locator("[data-contrat-absent-envoyer]").isDisabled());
await formA.locator('select[name="produit"]').selectOption("CORR");
await formA.locator('input[name="client"]').fill("Traoré Moussa");
await formA.locator('input[name="partenaire"]').fill("Courtier Nord");
d = await debordements(m);
verifier("1. formulaire « contrat introuvable » : aucun défilement horizontal", sansDefilement(d), JSON.stringify(d));
const anomalies = () => compter(`SELECT count(*)::int AS n FROM "CptAnomalie" WHERE type = 'CONTRAT_A_CREER'`);
const notifications = () => compter(`SELECT count(*)::int AS n FROM "Notification"`);
const notifsAvant = await notifications();
const reqSignal = await declencherAction(m, () => formA.locator("[data-contrat-absent-envoyer]").click());
verifier("1. signalement enregistré", await attendreQue(async () => (await anomalies()) === 1));
verifier("1. aucune notification, aucun contrat, aucun rattachement créé", (await notifications()) === notifsAvant && (await compter(`SELECT count(*)::int AS n FROM "CptContrat"`)) === 2 && (await compter(`SELECT count(*)::int AS n FROM "CptRattachement" WHERE "encaissementId" = 'enB'`)) === 0);
await recharger(m, "[data-sans-proposition]");
verifier("1. la carte dit « signalé à créer » et le bouton disparaît", (await carte("BNI-B").locator("[data-contrat-signale]").count()) === 1 && (await carte("BNI-B").locator("[data-contrat-absent-ouvrir]").count()) === 0);
sessions.set(COMMERCIAL, mobile);
const rejSignal = await rejouer(COMMERCIAL, reqSignal);
verifier("1. même signalement rejoué : refusé (déjà signalé)", rejSignal.includes("déjà signalé") && (await anomalies()) === 1, rejSignal.slice(-200));
const surC = await rejouer(COMMERCIAL, reqSignal, (a) => [{ ...a[0], encaissementId: "enC" }]);
verifier("1. référence client désignant un contrat existant : signalement refusé", surC.includes("contrat existant POL-CORR-1") && (await anomalies()) === 1, surC.slice(-200));
for (const [email, nom] of [[DIRECTION, "Direction"], [COMPTABLE, "Comptable"], [PRODUCTION, "Production"]]) {
  verifier(`1. signalement rejoué par ${nom} : refusé`, (await rejouer(email, reqSignal, (a) => [{ ...a[0], encaissementId: "enC" }])).includes(NON_AUTORISE) && (await anomalies()) === 1);
  verifier(`1. recherche de contrat rejouée par ${nom} : refusée`, (await rejouer(email, reqRecherche)).includes(NON_AUTORISE));
}

// Confirmation d'une proposition depuis le téléphone (« À confirmer » en cartes).
const ligneD = m.locator('[data-rattachements-table="confirmer"] [data-rattachement-id="raD"]');
verifier("1. « À confirmer » en cartes : chaque valeur sous son titre", (await ligneD.locator('td[data-label="Contrat"]').count()) === 1 && (await ligneD.locator('td[data-label="Montant"]').isVisible()));
await ligneD.locator('input[type="checkbox"]').check();
await m.locator('[data-rattachements-confirmer] input[name="recu"]').fill("RECU-D");
if (process.env.E2E_CAPTURES) await m.screenshot({ path: `${process.env.E2E_CAPTURES}/corr-mobile-rattachements.png`, fullPage: true });
await declencherAction(m, () => m.locator("[data-rattachements-bouton-confirmer]").click());
verifier("1. confirmation depuis le téléphone", await attendreQue(async () => (await un(`SELECT statut FROM "CptRattachement" WHERE id = 'raD'`)).statut === "CONFIRME"));

// ---------- 2. La production lit le signalement ----------
const q = await ouvrir(PRODUCTION, "/compta/controle");
const texteACreer = propre(await q.locator("[data-contrats-a-creer]").innerText());
verifier("2. contrôle hebdomadaire : « Contrats à créer » avec produit, client, partenaire", (await q.locator('[data-contrats-a-creer="1"]').count()) === 1 && ["Santé groupe", "Traoré Moussa", "Courtier Nord"].every((t) => texteACreer.includes(t)), texteACreer);
await allerA(q, `${B}/compta/production`, "[data-production-anomalies]");
const zone = q.locator("[data-production-anomalies]");
const texteZone = propre(await zone.innerText());
verifier("2. anomalies à traiter de la production : le contrat à créer y figure", texteZone.includes("Contrat à créer") && texteZone.includes("Traoré Moussa"), texteZone.slice(0, 300));
await zone.locator('tbody input[type="checkbox"]').first().check();
await declencherAction(q, () => zone.getByRole("button", { name: /traité/i }).click());
verifier("2. marquée traitée par la production", await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptAnomalie" WHERE type = 'CONTRAT_A_CREER' AND statut = 'A_TRAITER'`)) === 0));
await allerA(q, `${B}/compta/controle`, "h1");
verifier("2. la liste « Contrats à créer » est vide", (await q.locator('[data-contrats-a-creer="0"]').count()) === 1);
await q.close();

// ---------- 3. Annulation d'un rattachement validé ----------
const rf = await ouvrir(RFCRH, RATT);
const valider = async (id) => {
  await recharger(rf, `[data-rattachement-id="${id}"]`);
  await rf.locator(`[data-rattachements-table="valider"] [data-rattachement-id="${id}"] input[type="checkbox"]`).check();
  await declencherAction(rf, () => rf.locator("[data-rattachements-bouton-valider]").click());
  return attendreQue(async () => (await un(`SELECT statut FROM "CptRattachement" WHERE id = $1`, [id])).statut === "VALIDE");
};
const raA = (await un(`SELECT id FROM "CptRattachement" WHERE "encaissementId" = 'enA'`)).id;
const valideA = await valider(raA);
const valideD = await valider("raD");
verifier("3. les deux rattachements confirmés sont validés par le RFCRH", valideA && valideD);
await recharger(rf, "[data-rattachements-valides]");
verifier("3. RFCRH sans la permission : aucun bouton d'annulation", (await rf.locator("[data-annuler-ouvrir]").count()) === 0);
await allerA(m, `${B}${RATT}`, "[data-rattachements-valides]");
verifier("3. commercial : aucun bouton d'annulation", (await m.locator("[data-annuler-ouvrir]").count()) === 0);
const dir = await ouvrir(DIRECTION, RATT);
const carteValide = (page, police) => page.locator(`[data-rattachements-valides] [data-rattachement-valide][data-police="${police}"]`).first();
const cA = carteValide(dir, "POL-CORR-1");
await cA.locator("[data-annuler-ouvrir]").click();
await cA.locator('input[name="motif"]').fill("court");
verifier("3. motif trop court : confirmation grisée", await cA.locator("[data-annuler-confirmer]").isDisabled());
await cA.locator('input[name="motif"]').fill("Mauvais contrat choisi à l'identification");
const empreinte = async () =>
  JSON.stringify(await un(`SELECT (SELECT count(*) FROM "CptAnnulationRattachement") AS a, (SELECT sum("montantRegle") FROM "CptEcheance") AS r, (SELECT sum("resteARattacher") FROM "CptEncaissement") AS e, (SELECT count(*) FROM "CptLigneTaxe") AS t`));
const lignesTaxeA = async () => JSON.stringify(await sql(`SELECT * FROM "CptLigneTaxe" WHERE "rattachementId" = $1 ORDER BY id`, [raA]));
const taxeA = await lignesTaxeA();
const reqAnnuler = await declencherAction(dir, () => cA.locator("[data-annuler-confirmer]").click());
verifier("3. annulation par la Direction", await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptAnnulationRattachement" WHERE "rattachementId" = $1`, [raA])) === 1));
const apres = await un(`SELECT e.etat, e."montantRegle"::float AS regle, x.statut, x."resteARattacher"::float AS reste FROM "CptRattachement" r JOIN "CptEcheance" e ON e.id = r."echeanceId" JOIN "CptEncaissement" x ON x.id = r."encaissementId" WHERE r.id = $1`, [raA]);
verifier("3. échéance de nouveau due, montant à rattacher", apres.etat === "OUVERTE" && apres.regle === 0 && apres.statut === "A_RATTACHER" && apres.reste === 100000, JSON.stringify(apres));
verifier("3. taxe inchangée", taxeA !== "[]" && taxeA === (await lignesTaxeA()), taxeA.slice(0, 120));
await recharger(dir, "[data-rattachements-annules]");
verifier("3. listé « annulé » avec le motif et la taxe à régulariser", (await dir.locator("[data-rattachements-annules] [data-annulation]").innerText()).includes("Mauvais contrat") && (await dir.locator("[data-rattachements-annules] [data-taxe-a-regulariser]").count()) === 1);
await allerA(dir, `${B}/compta/tca`, "h1");
verifier("3. écran Taxe : ligne « à régulariser »", (await dir.locator("[data-ligne-a-regulariser]").count()) === 1);
// GC-10 (C-97) : la déclaration du mois concerné avertit, avec le montant et le lien vers les lignes, sans bloquer.
const ligneTaxeA = await un(`SELECT to_char("moisDeclaration", 'YYYY-MM') AS mois, montant::float AS montant FROM "CptLigneTaxe" WHERE "rattachementId" = $1`, [raA]);
await allerA(dir, `${B}/compta/tca?mois=${ligneTaxeA.mois}`, "[data-declaration]");
const avert = dir.locator("[data-declaration] [data-avertissement-taxe-a-regulariser]");
verifier("3. déclaration du mois : avertissement avec le montant en jeu", (await avert.count()) === 1 && propre(await avert.innerText()).includes(propre(ligneTaxeA.montant.toLocaleString("fr-FR"))), await avert.innerText().catch(() => "absent"));
verifier("3. avertissement : lien vers les lignes", (await avert.locator("[data-lien-lignes-a-regulariser]").getAttribute("href")) === "#taxe-a-regulariser" && (await dir.locator("#taxe-a-regulariser [data-ligne-a-regulariser]").count()) === 1);
await allerA(dir, `${B}/compta/tca?mois=2025-01`, "[data-declaration]");
verifier("3. un mois non concerné : aucun avertissement", (await dir.locator("[data-avertissement-taxe-a-regulariser]").count()) === 0);
await allerA(dir, `${B}/compta/clients/cl-corr`, "h1");
verifier("3. fiche client : le paiement annulé est listé à part", (await dir.locator("[data-paiements-annules]").count()) === 1);

// Rejeux directs sur le second rattachement validé.
const surD = (a) => ["raD", ...a.slice(1)];
const avantRejeux = await empreinte();
for (const [email, nom] of [[RFCRH, "RFCRH (validateur, sans permission)"], [COMMERCIAL, "Commercial (sans permission)"], [COMPTABLE, "Comptable"], [PRODUCTION, "Production"], ["dg@simassurances.test", "DG (permission retirée, C-96)"]]) {
  verifier(`3. annulation rejouée par ${nom} : refusée`, (await rejouer(email, reqAnnuler, surD)).includes(NON_AUTORISE));
}
const donner = (email) => db.query(`INSERT INTO "RolePermission" ("roleId", "permissionId") SELECT u."roleId", p.id FROM "User" u, "Permission" p WHERE u.email = $1 AND p.key = 'cpt.annuler_rattachement'`, [email]);
const retirer = (email) => db.query(`DELETE FROM "RolePermission" rp USING "User" u, "Permission" p WHERE u.email = $1 AND rp."roleId" = u."roleId" AND rp."permissionId" = p.id AND p.key = 'cpt.annuler_rattachement'`, [email]);
// Le confirmateur de raD est le commercial, son validateur le RFCRH : avec la permission, tous deux restent refusés.
await donner(RFCRH);
await donner(COMMERCIAL);
const parValideur = await rejouer(RFCRH, reqAnnuler, surD);
const parConfirmeur = await rejouer(COMMERCIAL, reqAnnuler, surD);
verifier("3. AVEC la permission, le validateur reste refusé", parValideur.includes("Vous avez validé"), parValideur.slice(-200));
verifier("3. AVEC la permission, le confirmateur reste refusé", parConfirmeur.includes("Vous avez confirmé"), parConfirmeur.slice(-200));
await allerA(rf, `${B}${RATT}`, "[data-rattachements-valides]");
const cRf = carteValide(rf, POLICE_LONGUE);
verifier("3. écran du validateur : bouton grisé avec la raison", (await cRf.locator("[data-annuler-ouvrir]").isDisabled()) && (await cRf.locator("[data-annuler-blocage]").innerText()).includes("validé"));
await retirer(RFCRH);
await retirer(COMMERCIAL);
verifier("3. aucun de ces rejeux n'a rien écrit", (await empreinte()) === avantRejeux);
// La réponse porte aussi la page rafraîchie : seul le résultat de l'action est lu.
const resultatDe = (t) => (t.match(/"status":"[a-z]+","message":"[^"]*"/) ?? [t.slice(-300)])[0];
const doubles = (await Promise.all([rejouer(DIRECTION, reqAnnuler, surD), rejouer(DIRECTION, reqAnnuler, surD)])).map(resultatDe);
verifier(
  "3. deux annulations simultanées : une seule passe",
  doubles.filter((t) => t.includes('"status":"success"')).length === 1 && doubles.filter((t) => t.includes("déjà annulé")).length === 1 && (await compter(`SELECT count(*)::int AS n FROM "CptAnnulationRattachement" WHERE "rattachementId" = 'raD'`)) === 1,
  doubles.join(" | "),
);

// ---------- 4. Chèque validé : annulation PUIS impayé ----------
const p = await ouvrir(COMPTABLE);
const chequeForm = p.locator('[data-form-saisie="CHEQUE"]');
await chequeForm.locator('input[name="date"]').fill(jourAvant(5));
await chequeForm.locator('input[name="numero"]').fill("9001");
await chequeForm.locator('input[name="personne"]').fill("Société Alpha");
await chequeForm.locator('input[name="montant"]').fill("40 000");
await declencherAction(p, () => chequeForm.locator('button[type="submit"]').click());
await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptCheque" WHERE numero = '9001'`)) === 1);
await recharger(p, "[data-form-remise]");
const remise = p.locator("[data-form-remise]");
await remise.locator('select[name="typeRemise"]').selectOption("CHEQUES");
await remise.locator('input[data-piece-remise*="n° 9001"]').check();
await remise.locator('select[name="remiseBanque"]').selectOption("co-bni");
await remise.locator('input[name="dateRemise"]').fill(AUJOURDHUI);
await declencherAction(p, () => remise.getByRole("button", { name: "Enregistrer le bordereau" }).click());
verifier("4. chèque saisi et remis", await attendreQue(async () => (await un(`SELECT statut FROM "CptCheque" WHERE numero = '9001'`)).statut === "REMIS_EN_BANQUE"));
// Le relevé de la banque porte la remise : sans lui le chèque ne se valide pas (C-60).
const param = await ouvrir(RFCRH, "/compta/parametres");
await param.locator('[data-format-releve-type="RELEVE_BANQUE"] [data-format-releve-creer]').click();
await param.locator('[data-format-releve-type="RELEVE_BANQUE"]').getByText("Format enregistré").waitFor({ timeout: 15000 });
await param.close();
await recharger(p, "[data-form-remise]");
await p.locator("[data-import-releve-compte]").selectOption("co-bni");
await p.locator("input[data-import-releve-fichier]").setInputFiles({ name: "bni.csv", mimeType: "text/csv", buffer: Buffer.from(["Date de valeur,Référence,Libellé,Débit,Crédit", `${AUJOURDHUI},BNI-REM-9,REMISE CHEQUE,,40000`].join("\n"), "utf8") });
await p.getByText("déposé, pas encore importé").waitFor({ timeout: 15000 });
await p.locator("[data-import-releve-lancer]").click();
await p.locator("[data-import-releve-bilan], [data-import-releve-erreur]").first().waitFor({ timeout: 60000 });
const encChq = (await un(`SELECT "encaissementId" AS id FROM "CptCheque" WHERE numero = '9001'`)).id;
await contrat("ct3", "POL-CORR-CHQ", 40000, ["cheque"]);
// Rattachement validé écrit en base par deux comptes différents, comme le circuit GC-5 (couvert par compta-gc4f-caisse).
await db.query(
  `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "confirmeParId", "confirmeAt", "recuReference", "valideParId", "valideAt", "majAt")
   VALUES ('raChq', $1, 'ec-ct3', 40000, 'MANUELLE', 'A_CONFIRMER', 'VALIDE', 'Chèque du client pour sa police', $2, now(), 'RECU-CHQ', $3, now(), now())`,
  [encChq, comId, rfId],
);
await db.query(`UPDATE "CptEncaissement" SET statut = 'SOLDE', "resteARattacher" = 0 WHERE id = $1`, [encChq]);
await db.query(`UPDATE "CptEcheance" SET "montantRegle" = 40000, etat = 'SOLDEE' WHERE id = 'ec-ct3'`);
await allerA(rf, `${B}${ECRAN}`, "[data-form-remise]");
const bloc = rf.locator('[data-impaye="9001"]');
verifier("4. avant annulation : « Chèque impayé » grisé, il dit de faire annuler", (await bloc.locator("[data-impaye-ouvrir]").isDisabled()) && (await bloc.locator("[data-raison]").innerText()).includes("faites d'abord annuler"));
await allerA(dir, `${B}${RATT}`, "[data-rattachements-valides]");
const cChq = carteValide(dir, "POL-CORR-CHQ");
verifier("4. la carte validée nomme le chèque", (await cChq.innerText()).includes("chèque n° 9001"));
await cChq.locator("[data-annuler-ouvrir]").click();
await cChq.locator('input[name="motif"]').fill("Chèque revenu impayé de la banque");
await declencherAction(dir, () => cChq.locator("[data-annuler-confirmer]").click());
const annuleChq = await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptAnnulationRattachement" WHERE "rattachementId" = 'raChq'`)) === 1);
verifier("4. annulé par la Direction : le chèque n'est PAS marqué impayé pour autant", annuleChq && (await un(`SELECT statut FROM "CptCheque" WHERE numero = '9001'`)).statut === "REMIS_EN_BANQUE");
await recharger(rf, "[data-form-remise]");
await bloc.locator("[data-impaye-ouvrir]").click();
await bloc.locator('input[name="motifImpaye"]').fill("Provision insuffisante au compte du tireur");
await declencherAction(rf, () => bloc.locator("[data-impaye-confirmer]").click());
await attendreQue(async () => (await un(`SELECT statut FROM "CptCheque" WHERE numero = '9001'`)).statut === "IMPAYE");
const fin = await un(`SELECT c.statut, e."montantPasUnePrime"::float AS pup, e.statut AS "statutEnc", x.etat FROM "CptCheque" c JOIN "CptEncaissement" e ON e.id = c."encaissementId", "CptEcheance" x WHERE c.numero = '9001' AND x.id = 'ec-ct3'`);
verifier("4. puis impayé par le RFCRH : neutralisé « pas une prime », échéance due", fin.statut === "IMPAYE" && fin.pup === 40000 && fin.statutEnc === "SOLDE" && fin.etat === "OUVERTE", JSON.stringify(fin));

// ---------- 5. 390 px : tous les écrans du commercial ----------
// Une proposition « à confirmer » et un signalement restent à l'écran.
await db.query(
  `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "majAt")
   VALUES ('raE', 'enC', 'ec-ct1', 1234, 'MONTANT_DATE', 'DEDUCTION', 'PROPOSE', 'Montant et date concordants', now())`,
);
for (const chemin of [RATT, "/compta/controle", ECRAN, "/compta/clients", "/compta/clients/cl-corr", "/compta/creances", "/compta/creances?vue=echeances", "/compta/previsions", "/compta/tca", "/compta/tca/etat", "/compta/tca/suivi", "/compta/referentiels"]) {
  await allerA(m, `${B}${chemin}`, "h1");
  if (chemin !== "/compta/referentiels") await m.waitForFunction(() => [...document.querySelectorAll("[data-table-cartes] tbody td")].every((td) => td.colSpan > 1) || !!document.querySelector("[data-table-cartes] td[data-label]"));
  d = await debordements(m);
  verifier(`5. 390 px ${chemin} : aucun défilement horizontal`, sansDefilement(d), JSON.stringify(d));
  if (process.env.E2E_CAPTURES) await m.screenshot({ path: `${process.env.E2E_CAPTURES}/corr-mobile-${chemin.split("/").slice(2).join("-").replace(/\W/g, "-")}.png`, fullPage: true });
}
await allerA(m, `${B}${RATT}`, "[data-rattachements-table]");
await m.setViewportSize({ width: 1280, height: 800 });
verifier("5. grand écran : le tableau reste un tableau", (await m.evaluate(() => getComputedStyle(document.querySelector("[data-table-cartes] table")).display)) === "table");
verifier("5. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-CORR : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko === 0 ? 0 : 1);
