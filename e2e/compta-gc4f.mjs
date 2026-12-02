// Gestion Compta, lot GC-4f — CHÈQUES ET ESPÈCES, par les écrans réels. Sur base JETABLE et neuve (voir e2e/README.md : `next build`
// puis `bash e2e/base-jetable.sh`) : ce script ÉCRIT en base et ne se rejoue pas sur la même base. Données 100 % synthétiques.
//  1. écran Encaissements : saisie d'un chèque (avec photo) et d'un reçu d'espèces, doublon refusé ;
//  2. boutons grisés avec la raison pour les comptes sans droit ;
//  3. bordereaux de remise et de dépôt ; remise ancienne signalée au contrôle hebdomadaire, délai réglable aux paramètres ;
//  4. import du relevé BNI : la remise est reconnue, aucune prime en double, contrôle mensuel « Concorde » ;
//  5. remise créditée tard : rapprochement à la main ;
//  6. chèque impayé : neutralisé s'il n'est pas rattaché, refusé avec la marche à suivre s'il est rattaché et validé ;
//  7. rejeu de CHAQUE action sans la permission : refusé, rien n'est écrit ; routes de dépôt et de photo ;
//  8. 390 px sans défilement horizontal, aucune erreur JavaScript.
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

const COMPTABLE = "compta-comptable@simassurances.test";
const RFCRH = "compta-rfcrh@simassurances.test";
const COMMERCIAL = "compta-commercial@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";
const ECRAN = "/compta/encaissements";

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
const NON_AUTORISE = "Action non autorisée.";
const propre = (t) => t.replace(/[\s  ]+/g, " ");
/** Empreinte de tout ce que ces actions pourraient écrire. */
const etat = async () =>
  JSON.stringify(
    await un(`SELECT (SELECT count(*) FROM "CptEncaissement") AS e, (SELECT count(*) FROM "CptCheque") AS c, (SELECT count(*) FROM "CptRemise") AS r,
      (SELECT count(*) FROM "CptTransfertInterne") AS t, (SELECT count(*) FROM "CptCheque" WHERE statut = 'IMPAYE') AS i,
      (SELECT coalesce(sum("montantPasUnePrime"),0) FROM "CptEncaissement") AS p, (SELECT valeur FROM "CptParametre" WHERE cle = 'remise.delai_alerte_jours') AS d`),
  );

await db.query(`INSERT INTO "CptCompte" (id, libelle, type, "majAt") VALUES ('co-caisse', 'Caisse siège', 'CAISSE', now()), ('co-bni', 'BNI', 'BANQUE', now())`);

// ---------- 1. Saisie ----------
let p = await ouvrir(COMPTABLE);
const chequeForm = () => p.locator('[data-form-saisie="CHEQUE"]');
const especesForm = () => p.locator('[data-form-saisie="ESPECES"]');
const remiseForm = () => p.locator("[data-form-remise]");
verifier("1. la section « Chèques et espèces » et ses trois formulaires sont là", (await chequeForm().count()) === 1 && (await especesForm().count()) === 1 && (await remiseForm().count()) === 1);
verifier(
  "1. sans chèque, le bordereau est grisé avec la raison",
  (await remiseForm().getByRole("button", { name: "Enregistrer le bordereau" }).isDisabled()) && (await remiseForm().locator("[data-raison]").innerText()).includes("Aucun chèque reçu"),
);

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWMjWwAAAABJRU5ErkJggg==", "base64");
async function saisir(formulaire, { numero, personne, montant, date = AUJOURDHUI, reference = "", photo = null }) {
  const f = formulaire();
  await f.locator('input[name="date"]').fill(date);
  await f.locator('input[name="numero"]').fill(numero);
  await f.locator('input[name="personne"]').fill(personne);
  await f.locator('input[name="montant"]').fill(montant);
  await f.locator('input[name="referenceClient"]').fill(reference);
  if (photo) await f.locator('input[name="photo"]').setInputFiles(photo);
  const requete = await declencherAction(p, () => f.locator('button[type="submit"]').click());
  await f.locator("[data-message-caisse]").waitFor({ timeout: 15000 });
  const message = f.locator("[data-message-caisse]");
  return { requete, statut: await message.getAttribute("data-message-caisse"), texte: propre(await message.innerText()) };
}

const s1 = await saisir(chequeForm, { numero: "7001", personne: "Société Alpha", montant: "100 000", date: jourAvant(20), reference: "POL-CHQ-1", photo: { name: "cheque.png", mimeType: "image/png", buffer: PNG } });
verifier("1. chèque saisi avec sa photo", s1.statut === "success" && s1.texte.includes("à rattacher"), s1.texte);
const chq1 = await un(`SELECT c.id, c.statut, c."pieceId", e.id AS "encId", e.statut AS "statutEnc", e."referenceReleve", e."referenceClient", e.montant::float AS montant FROM "CptCheque" c JOIN "CptEncaissement" e ON e.id = c."encaissementId" WHERE c.numero = '7001'`);
verifier("1. en base : chèque reçu, photo liée, encaissement à rattacher CHQ-7001", chq1?.statut === "RECU" && !!chq1.pieceId && chq1.statutEnc === "A_RATTACHER" && chq1.referenceReleve === "CHQ-7001" && chq1.referenceClient === "POL-CHQ-1" && chq1.montant === 100000, JSON.stringify(chq1));
await saisir(chequeForm, { numero: "7002", personne: "Société Bêta", montant: "150000", date: jourAvant(20) });
await saisir(chequeForm, { numero: "7003", personne: "Société Gamma", montant: "80 000", date: jourAvant(20) });
const sEsp = await saisir(especesForm, { numero: "R-88", personne: "Koné Awa", montant: "45 000" });
verifier("1. reçu d'espèces saisi (ESP-R-88, sans chèque)", sEsp.statut === "success" && (await compter(`SELECT count(*)::int AS n FROM "CptEncaissement" WHERE "referenceReleve" = 'ESP-R-88' AND "typeSource" = 'ESPECES'`)) === 1 && (await compter(`SELECT count(*)::int AS n FROM "CptCheque"`)) === 3, sEsp.texte);
const avantDoublon = await etat();
const sDouble = await saisir(chequeForm, { numero: "70 01", personne: "Autre", montant: "1" });
verifier("1. doublon refusé avec un message clair, rien d'écrit", sDouble.statut === "error" && sDouble.texte.includes("Le chèque n° 7001 est déjà enregistré") && (await etat()) === avantDoublon, sDouble.texte);
await recharger(p, "[data-form-remise]");
verifier("1. les 3 chèques figurent dans « reçus, non remis » et dans la liste des encaissements", (await p.locator('[data-cheques-recus] [data-cheque-statut="RECU"]').count()) === 3 && (await p.locator('[data-encaissement-flux="ENCAISSEMENT"]').count()) === 4);
const lienPhoto = await p.locator('[data-cheque="7001"] [data-photo-cheque]').getAttribute("href");
const repPhoto = await (await contexte(COMPTABLE)).request.get(`${B}${lienPhoto}`);
verifier("1. la photo se consulte (image/png)", repPhoto.status() === 200 && repPhoto.headers()["content-type"] === "image/png");

// ---------- 2. Comptes sans droit : grisé avec la raison ----------
for (const [email, nom] of [[DIRECTION, "Direction"], [COMMERCIAL, "Commercial"], [RFCRH, "RFCRH"]]) {
  const q = await ouvrir(email);
  const boutons = [
    q.locator('[data-form-saisie="CHEQUE"] button[type="submit"]'),
    q.locator('[data-form-saisie="ESPECES"] button[type="submit"]'),
    q.locator('[data-form-remise] button[type="submit"]'),
  ];
  const grises = (await Promise.all(boutons.map((b) => b.isDisabled()))).every(Boolean);
  const raisons = (await q.locator("[data-caisse] form [data-raison]").allInnerTexts()).filter((t) => t.includes("réservées aux comptes qui importent"));
  verifier(`2. ${nom} : saisie et bordereau visibles, grisés, avec la raison`, grises && raisons.length === 3, `${grises} / ${raisons.length}`);
  await q.close();
}

// ---------- 3. Bordereaux ----------
async function bordereau({ type, pieces, date, numero = "" }) {
  const f = remiseForm();
  await f.locator('select[name="typeRemise"]').selectOption(type);
  for (const nom of pieces) await f.locator(`input[data-piece-remise*="${nom}"]`).check();
  await f.locator('select[name="remiseBanque"]').selectOption("co-bni");
  await f.locator('input[name="dateRemise"]').fill(date);
  await f.locator('input[name="numeroBordereau"]').fill(numero);
  const total = propre(await f.locator("[data-total-remise]").innerText());
  const requete = await declencherAction(p, () => f.getByRole("button", { name: "Enregistrer le bordereau" }).click());
  await f.locator("[data-message-caisse]").waitFor({ timeout: 15000 });
  const message = f.locator("[data-message-caisse]");
  return { requete, total, statut: await message.getAttribute("data-message-caisse"), texte: propre(await message.innerText()) };
}
const r1 = await bordereau({ type: "CHEQUES", pieces: ["n° 7001", "n° 7002"], date: jourAvant(12), numero: "BORD-1" });
verifier("3. remise de 2 chèques : total affiché 250 000, enregistrée, en attente du relevé", r1.statut === "success" && r1.total.includes("2 pièce(s) · total 250 000") && r1.texte.includes("reconnue à l'import"), `${r1.total} | ${r1.texte}`);
await attendreQue(async () => (await p.locator("[data-cheques-recus] [data-cheque]").count()) === 1);
const r2 = await bordereau({ type: "CHEQUES", pieces: ["n° 7003"], date: jourAvant(15) });
verifier("3. seconde remise (80 000)", r2.statut === "success", r2.texte);
const d1 = await bordereau({ type: "ESPECES", pieces: ["Reçu n° R-88"], date: AUJOURDHUI });
verifier("3. dépôt d'espèces (45 000)", d1.statut === "success", d1.texte);
await recharger(p, "[data-form-remise]");
verifier(
  "3. écran : 3 remises ouvertes (2 non retrouvées, 1 en attente), 3 chèques remis, aucun reçu",
  (await p.locator('[data-remises-ouvertes="3"]').count()) === 1 && (await p.locator('[data-remises-ouvertes] [data-remise-etat="NON_RETROUVEE"]').count()) === 2 && (await p.locator('[data-remises-ouvertes] [data-remise-etat="EN_ATTENTE"]').count()) === 1 && (await p.locator('[data-cheques-remis="3"]').count()) === 1 && (await p.locator('[data-cheques-recus="0"]').count()) === 1,
);

let q = await ouvrir(RFCRH, "/compta/controle");
verifier("3. contrôle hebdomadaire : les 2 remises de plus de 7 jours sont signalées, pas le dépôt du jour", (await q.locator('[data-remises-non-retrouvees="2"]').count()) === 1 && (await q.locator("[data-remise-signalee]").count()) === 2);
await q.close();
q = await ouvrir(RFCRH, "/compta/parametres");
await q.locator('input[name="delaiRemise"]').fill("13");
const reqDelai = await declencherAction(q, () => q.locator("[data-form-delai-remise] button").click());
await attendreQue(async () => (await un(`SELECT valeur FROM "CptParametre" WHERE cle = 'remise.delai_alerte_jours'`)).valeur === "13");
await allerA(q, `${B}/compta/controle`, "[data-remises-non-retrouvees]");
verifier("3. délai porté à 13 jours : une seule remise signalée", (await q.locator('[data-remises-non-retrouvees="1"]').count()) === 1);
await allerA(q, `${B}/compta/parametres`, "[data-form-delai-remise]");
await q.locator('input[name="delaiRemise"]').fill("7");
await declencherAction(q, () => q.locator("[data-form-delai-remise] button").click());
verifier("3. délai remis à 7 jours, audité", (await un(`SELECT valeur FROM "CptParametre" WHERE cle = 'remise.delai_alerte_jours'`)).valeur === "7" && (await compter(`SELECT count(*)::int AS n FROM "CptAudit" WHERE entite = 'CptParametre' AND "entiteId" = 'remise.delai_alerte_jours'`)) === 2);
await q.close();

// ---------- 4. Relevé BNI contenant la remise ----------
q = await ouvrir(RFCRH, "/compta/parametres");
await q.locator('[data-format-releve-type="RELEVE_BANQUE"] [data-format-releve-creer]').click();
await q.locator('[data-format-releve-type="RELEVE_BANQUE"]').getByText("Format enregistré").waitFor({ timeout: 15000 });
await q.close();
const primes = () => un(`SELECT count(*)::int AS n, coalesce(sum(montant),0)::float AS total FROM "CptEncaissement" WHERE "typeFlux" = 'ENCAISSEMENT'`);
const avantReleve = await primes();
async function importerBni(nom, lignes) {
  await p.locator("[data-import-releve-compte]").selectOption("co-bni");
  await p.locator("input[data-import-releve-fichier]").setInputFiles({ name: nom, mimeType: "text/csv", buffer: Buffer.from(["Date de valeur,Référence,Libellé,Débit,Crédit", ...lignes].join("\n"), "utf8") });
  await p.getByText("déposé, pas encore importé").waitFor({ timeout: 15000 });
  await p.locator("[data-import-releve-lancer]").click();
  await p.locator("[data-import-releve-bilan], [data-import-releve-erreur]").first().waitFor({ timeout: 60000 });
  return propre(await p.locator("[data-import-releve-bilan], [data-import-releve-erreur]").first().innerText());
}
await recharger(p, "[data-form-remise]");
// La remise de 80 000 (il y a 15 jours) n'est créditée que 6 jours plus tard : hors de la fenêtre de 3 jours.
const bilan = await importerBni("bni.csv", [`${jourAvant(11)},BNI-REM-1,REMISE CHEQUES BORD-1,,250000`, `${jourAvant(9)},BNI-REM-2,REMISE CHEQUE,,80000`, `${jourAvant(10)},BNI-CLI-1,VIREMENT CLIENT,,60000`]);
verifier("4. import : un virement interne reconnu (la remise dans la fenêtre)", bilan.includes("1 virement(s) interne(s) reconnu(s)"), bilan);
const apresReleve = await primes();
verifier("4. la remise reconnue n'ajoute aucune prime : seuls le client et le crédit tardif sont « à traiter »", apresReleve.n - avantReleve.n === 2 && apresReleve.total - avantReleve.total === 140000, `${avantReleve.total} → ${apresReleve.total}`);
await recharger(p, "[data-form-remise]");
verifier("4. contrôle mensuel : toutes les lignes concordent", (await p.locator("[data-controle-ligne]").count()) >= 1 && (await p.locator('[data-controle-coherent="non"]').count()) === 0);
verifier("4. la remise BORD-1 est « retrouvée »", (await p.locator('[data-remises-retrouvees="1"]').count()) === 1);

// ---------- 5. Rapprochement à la main ----------
const tardive = p.locator('[data-remises-ouvertes] [data-remise-etat="NON_RETROUVEE"]');
verifier("5. la remise créditée tard reste signalée, avec la ligne proposée", (await tardive.count()) === 1 && (await tardive.locator("[data-candidate]").count()) === 1);
for (const [email, nom] of [[RFCRH, "RFCRH"], [DIRECTION, "Direction"]]) {
  const x = await ouvrir(email);
  verifier(`5. ${nom} : rapprochement visible mais grisé avec la raison`, (await x.locator("[data-rapprocher]").first().isDisabled()) && (await x.locator("[data-candidate] [data-raison]").first().innerText()).includes("réservées"));
  await x.close();
}
const reqRapprocher = await declencherAction(p, () => tardive.locator("[data-rapprocher]").click());
await attendreQue(async () => (await compter(`SELECT count(*)::int AS n FROM "CptTransfertInterne"`)) === 2);
await recharger(p, "[data-form-remise]");
verifier("5. rapprochée : 2 transferts, la ligne tardive n'est plus une prime, contrôle mensuel juste", (await compter(`SELECT count(*)::int AS n FROM "CptEncaissement" WHERE "referenceReleve" = 'BNI-REM-2' AND "typeFlux" = 'VIREMENT_INTERNE_ENTRANT'`)) === 1 && (await p.locator('[data-controle-coherent="non"]').count()) === 0 && (await p.locator('[data-remises-ouvertes="1"]').count()) === 1);

// ---------- 6. Impayé ----------
verifier("6. comptable : « Chèque impayé » grisé avec la raison", (await p.locator('[data-impaye="7002"] [data-impaye-ouvrir]').isDisabled()) && (await p.locator('[data-impaye="7002"] [data-raison]').innerText()).includes("pas une prime"));
const rf = await ouvrir(RFCRH);
const bloc = rf.locator('[data-impaye="7002"]');
await bloc.locator("[data-impaye-ouvrir]").click();
await bloc.locator('input[name="motifImpaye"]').fill("court");
verifier("6. motif trop court : confirmation grisée", await bloc.locator("[data-impaye-confirmer]").isDisabled());
await bloc.locator('input[name="motifImpaye"]').fill("Provision insuffisante au compte du tireur");
const nbAvant = await compter(`SELECT count(*)::int AS n FROM "CptEncaissement"`);
const reqImpaye = await declencherAction(rf, () => bloc.locator("[data-impaye-confirmer]").click());
await attendreQue(async () => (await un(`SELECT statut FROM "CptCheque" WHERE numero = '7002'`)).statut === "IMPAYE");
const imp = await un(`SELECT c.statut, c."motifImpaye", e.statut AS "statutEnc", e."montantPasUnePrime"::float AS pup, e."resteARattacher"::float AS reste, e."motifPasUnePrime" FROM "CptCheque" c JOIN "CptEncaissement" e ON e.id = c."encaissementId" WHERE c.numero = '7002'`);
verifier("6. impayé non rattaché : neutralisé « pas une prime » avec le motif, rien supprimé", imp.statut === "IMPAYE" && imp.statutEnc === "SOLDE" && imp.pup === 150000 && imp.reste === 0 && imp.motifPasUnePrime.includes("impayé") && (await compter(`SELECT count(*)::int AS n FROM "CptEncaissement"`)) === nbAvant, JSON.stringify(imp));
await recharger(rf, "[data-form-remise]");
verifier("6. le chèque passe dans la liste des impayés avec son motif", (await rf.locator('[data-cheques-impayes="1"] [data-cheque="7002"]').innerText()).includes("Provision insuffisante"));

// Chèque 7001 : rattaché et validé (écrit en base par deux comptes différents, comme le circuit GC-5).
const rfId = (await un(`SELECT id FROM "User" WHERE email = $1`, [RFCRH])).id;
const comId = (await un(`SELECT id FROM "User" WHERE email = $1`, [COMMERCIAL])).id;
await db.query(`INSERT INTO "CptProduit" (id, code, libelle, branche, "majAt") VALUES ('pr-e2e', 'PE2E', 'Produit e2e', 'ACCIDENTS', now())`);
await db.query(`INSERT INTO "CptClient" (id, nom, "majAt") VALUES ('cl-e2e', 'Client e2e', now())`);
await db.query(`INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt") VALUES ('ct-e2e', 'POL-CHQ-1', 'pr-e2e', 'INDIVIDUEL', 'cl-e2e', '2026-01-01', '2026-12-31', 100000, 100000, $1, now())`, [rfId]);
await db.query(`INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", "montantDu", "montantRegle", etat, "majAt") VALUES ('ec-e2e', 'ct-e2e', 1, '2026-01-01', '2026-12-31', '2026-01-05', 100000, 100000, 100000, 0, 'OUVERTE', now())`);
await db.query(
  `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "confirmeParId", "confirmeAt", "recuReference", "valideParId", "valideAt", "majAt")
   VALUES ('ra-e2e', $1, 'ec-e2e', 100000, 'MANUELLE', 'A_CONFIRMER', 'VALIDE', 'Chèque du client pour sa police', $2, now(), 'RECU-1', $3, now(), now())`,
  [chq1.encId, comId, rfId],
);
await db.query(`UPDATE "CptEncaissement" SET statut = 'SOLDE', "resteARattacher" = 0 WHERE id = $1`, [chq1.encId]);
await db.query(`UPDATE "CptEcheance" SET "montantRegle" = 100000, etat = 'SOLDEE' WHERE id = 'ec-e2e'`);
await recharger(rf, "[data-form-remise]");
const raisonRattache = await rf.locator('[data-impaye="7001"] [data-raison]').innerText();
verifier("6. chèque rattaché et validé : bouton grisé qui dit quoi faire", (await rf.locator('[data-impaye="7001"] [data-impaye-ouvrir]').isDisabled()) && raisonRattache.includes("faites d'abord annuler ce rattachement"), raisonRattache);
const avantForce = await etat();
const repForce = await rejouer(RFCRH, reqImpaye, (args) => [chq1.id, args[1], args[2]]);
verifier("6. forcé par rejeu : refusé avec la même phrase, rien n'est défait", repForce.includes("rattachement validé") && (await etat()) === avantForce && (await un(`SELECT statut FROM "CptRattachement" WHERE id = 'ra-e2e'`)).statut === "VALIDE");

// ---------- 6 bis. Rattachements : un chèque non retrouvé se confirme mais ne se valide pas ----------
async function contratEtRattachement(code, montant, encaissementId) {
  await db.query(`INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt") VALUES ($1, $2, 'pr-e2e', 'INDIVIDUEL', 'cl-e2e', '2026-01-01', '2026-12-31', $3, $3, $4, now())`, [`ct-${code}`, `POL-${code}`, montant, rfId]);
  await db.query(`INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", "montantDu", "montantRegle", etat, "majAt") VALUES ($1, $2, 1, '2026-01-01', '2026-12-31', '2026-01-05', $3, $3, $3, 0, 'OUVERTE', now())`, [`ec-${code}`, `ct-${code}`, montant]);
  await db.query(
    `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "confirmeParId", "confirmeAt", "recuReference", "majAt")
     VALUES ($1, $2, $3, $4, 'MANUELLE', 'A_CONFIRMER', 'CONFIRME', 'Paiement du client pour sa police', $5, now(), 'RECU-BIS', now())`,
    [`ra-${code}`, encaissementId, `ec-${code}`, montant, comId],
  );
}
await recharger(p, "[data-form-remise]");
await saisir(chequeForm, { numero: "7004", personne: "Société Delta", montant: "5 000" });
await contratEtRattachement("bis", 5000, (await un(`SELECT "encaissementId" AS id FROM "CptCheque" WHERE numero = '7004'`)).id);
await allerA(rf, `${B}/compta/rattachements`, "h1");
const ligneBis = rf.locator('[data-rattachements-table="valider"] [data-rattachement-id="ra-bis"]');
await ligneBis.locator('input[type="checkbox"]').check();
verifier(
  "6 bis. « Valider » grisé avec la raison pour un chèque non remis",
  (await rf.locator("[data-rattachements-bouton-valider]").isDisabled()) && (await ligneBis.locator("[data-rattachement-blocage]").innerText()).includes("bordereau") && (await rf.locator("[data-rattachements-raison]").innerText()).includes("POL-bis"),
);
await rf.locator('[data-rattachements-valider] input[name="motif"]').fill("Rejet possible");
verifier("6 bis. le rejet reste possible", !(await rf.locator("[data-rattachements-bouton-rejeter]").isDisabled()));
// Espèces (C-98) : la même règle. Le dépôt d'ESP-R-88 n'est pas encore sur un relevé : « Valider » grisé ; une fois le relevé importé, validé.
await contratEtRattachement("ter", 45000, (await un(`SELECT id FROM "CptEncaissement" WHERE "referenceReleve" = 'ESP-R-88'`)).id);
await recharger(rf, '[data-rattachement-id="ra-ter"]');
const ligneTer = rf.locator('[data-rattachements-table="valider"] [data-rattachement-id="ra-ter"]');
await ligneTer.locator('input[type="checkbox"]').check();
verifier("6 bis. espèces non retrouvées : « Valider » grisé avec la raison", (await rf.locator("[data-rattachements-bouton-valider]").isDisabled()) && (await ligneTer.locator("[data-rattachement-blocage]").innerText()).includes("dépôt"));
await recharger(p, "[data-form-remise]");
const bilanEsp = await importerBni("bni-esp.csv", [`${AUJOURDHUI},BNI-ESP-88,DEPOT ESPECES,,45000`]);
verifier("6 bis. relevé du dépôt importé et reconnu", bilanEsp.includes("1 virement(s) interne(s) reconnu(s)"), bilanEsp);
await recharger(rf, '[data-rattachement-id="ra-ter"]');
await rf.locator('[data-rattachement-id="ra-ter"] input[type="checkbox"]').check();
const reqValider = await declencherAction(rf, () => rf.locator("[data-rattachements-bouton-valider]").click());
verifier("6 bis. espèces : validées une fois le dépôt retrouvé", await attendreQue(async () => (await un(`SELECT statut FROM "CptRattachement" WHERE id = 'ra-ter'`)).statut === "VALIDE"));
const repValider = await rejouer(RFCRH, reqValider, () => [["ra-bis"]]);
verifier("6 bis. validation du chèque forcée par rejeu : refusée par le serveur", repValider.includes("bordereau") && (await un(`SELECT statut FROM "CptRattachement" WHERE id = 'ra-bis'`)).statut === "CONFIRME", repValider.slice(-200));

// ---------- 7. Rejeu sans permission ----------
const avantRejeux = await etat();
const nouvelleSaisie = (args) => [{ ...args[0], genre: "CHEQUE", numero: "REJEU-1", pieceId: null }];
for (const [email, nom] of [[DIRECTION, "Direction"], [COMMERCIAL, "Commercial"], [RFCRH, "RFCRH"]]) {
  verifier(`7. saisie rejouée par ${nom} : refusée`, (await rejouer(email, s1.requete, nouvelleSaisie)).includes(NON_AUTORISE));
  verifier(`7. bordereau rejoué par ${nom} : refusé`, (await rejouer(email, r1.requete)).includes(NON_AUTORISE));
  verifier(`7. rapprochement rejoué par ${nom} : refusé`, (await rejouer(email, reqRapprocher)).includes(NON_AUTORISE));
}
for (const [email, nom] of [[COMPTABLE, "Comptable"], [DIRECTION, "Direction"], [COMMERCIAL, "Commercial"]]) {
  verifier(`7. impayé rejoué par ${nom} : refusé`, (await rejouer(email, reqImpaye)).includes(NON_AUTORISE));
}
const repDelai = await rejouer(COMPTABLE, reqDelai);
verifier("7. délai des remises rejoué par le comptable : refusé", !repDelai.includes("Délai enregistré") && /non autoris|réservé/i.test(repDelai), repDelai.slice(-200));
verifier("7. aucun rejeu n'a rien écrit", (await etat()) === avantRejeux, `${avantRejeux} / ${await etat()}`);
const temoin = await rejouer(COMPTABLE, s1.requete, nouvelleSaisie);
verifier("7. témoin : le même rejeu avec le bon compte passe (le rejeu est bien réel)", temoin.includes("success") && (await compter(`SELECT count(*)::int AS n FROM "CptCheque" WHERE numero = 'REJEU-1'`)) === 1, temoin.slice(-200));
for (const [email, nom] of [[DIRECTION, "Direction"], [RFCRH, "RFCRH"]]) {
  const rep = await (await contexte(email)).request.post(`${B}/api/compta/cheques/upload`, { multipart: { file: { name: "x.png", mimeType: "image/png", buffer: PNG } } });
  verifier(`7. dépôt de photo par ${nom} : 403`, rep.status() === 403, String(rep.status()));
}
const mauvaisType = await (await contexte(COMPTABLE)).request.post(`${B}/api/compta/cheques/upload`, { multipart: { file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("pas une image") } } });
verifier("7. un faux fichier image est refusé d'après son contenu (400)", mauvaisType.status() === 400);
const anonyme = await browser.newContext();
const repAnonyme = await anonyme.request.get(`${B}${lienPhoto}`, { maxRedirects: 0 });
verifier("7. photo sans session : jamais servie", repAnonyme.status() !== 200, String(repAnonyme.status()));
await anonyme.close();

// ---------- 8. Mobile et erreurs ----------
const ctxMobile = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
await connecter(ctxMobile, RFCRH);
const m = await ctxMobile.newPage();
m.on("pageerror", (e) => erreursJs.push(`mobile : ${e.message}`));
for (const chemin of [ECRAN, "/compta/controle", "/compta/parametres"]) {
  await allerA(m, `${B}${chemin}`, "h1");
  const debord = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  verifier(`8. 390 px ${chemin} : aucun défilement horizontal de la page`, debord <= 1, `débordement ${debord} px`);
  if (process.env.E2E_CAPTURES) await m.screenshot({ path: `${process.env.E2E_CAPTURES}/gc4f-mobile-${chemin.split("/").pop()}.png`, fullPage: true });
}
if (process.env.E2E_CAPTURES) {
  await allerA(rf, `${B}${ECRAN}`, "[data-form-remise]");
  await rf.locator("[data-caisse]").screenshot({ path: `${process.env.E2E_CAPTURES}/gc4f-caisse.png` });
}
await ctxMobile.close();
verifier("8. aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));

console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-4f (chèques et espèces) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
await browser.close();
await db.end();
process.exit(ko === 0 ? 0 : 1);
