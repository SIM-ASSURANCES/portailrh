// Gestion Compta, lot GC-9 — RÉMUNÉRATION DES PARTENAIRES (sans GC-9d). Sur base JETABLE et neuve (voir e2e/README.md : `next build` puis
// `bash e2e/base-jetable.sh`) : ce script ÉCRIT en base et ne se rejoue pas sur la même base. Données 100 % synthétiques.
// Parties : E2E_PARTIES="9e,9f,9h,9g,9t,9q,9v,9r" (défaut : toutes ; les parties suivantes supposent les précédentes).
//   9e : mention « Gestion Compta est la référence » et message des bordereaux, quatre soldes, T6 ter, T6, T6 bis par les écrans ; règlement et affectation,
//        jamais au-delà du net payable (même par rejeu avec un paramètre d'avance),
//        décision « en une fois », refus serveur par rejeu sans permission, deux règlements simultanés, 390 px ;
//   9f : aucune compensation automatique, compensation d'une avance née d'une prime abandonnée (montant et motif contrôlés), refus par rejeu sans
//        permission, deux compensations simultanées, honoraires « à régulariser » après résiliation ;
//   9h : annulations (Q22) : jamais par l'auteur, compensation d'abord, « aucun versement » exigé, deux annulations simultanées,
//        le net payable revient et le RFCRH ressaisit un règlement correct ;
//   9t : alerte d'écart de taux après un import de production par l'écran, jamais en double, lecture réservée ; marquée traitée (C-44),
//        jamais recréée au second import, nouvelle alerte pour un écart différent ; tolérance modifiée à l'écran des paramètres ;
//   9g : relevé par partenaire et par nature, par période (trimestre en cours par défaut, solde d'ouverture, tout l'historique) (écran, mêmes chiffres que la fiche), exports CSV / Excel et PDF recoupés, accès refusés,
//        390 px. Le PDF est relu avec `pdftotext` ;
//   9q : la lecture de la rémunération est réservée (cpt.consulter_remuneration) : rubrique, pages, onglet Conventions, exports,
//        PDF et actions, y compris pour un rôle à qui l'on ne donne que la permission de régler ;
//   9v : trop-versé (Q26, C-42) : double paiement annulé en « versement fait », remboursement par un relevé importé et classé « pas une
//        prime » en le liant, « 100 versés au lieu de 80 » réimputé sur 80 puis 20 remboursés, auteur du règlement et comptes sans droit
//        refusés (rejeu réseau), relevé, carte du contrôle hebdomadaire ;
//   9r : relevé d'un trimestre passé identique (écran, CSV, Excel, PDF) avant et après l'annulation d'une échéance et la résiliation d'un
//        contrat survenues après ce trimestre (C-43).
import { execFileSync, execSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import ExcelJS from "exceljs";
import pg from "pg";
import { allerA, attendreElement, declencherAction, recharger } from "./attente.mjs";

// Année de la numérotation des règlements (`CPR-AAAA-NNNNNN`) : celle du jour, puisque les règlements du script sont datés du jour.
const AN = new Date().toISOString().slice(0, 4);
const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:55497|e2e/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
const PARTIES = (process.env.E2E_PARTIES ?? "9e,9f,9h,9g,9t,9q,9v,9r").split(",");
const partie = (p) => PARTIES.includes(p);

const db = new pg.Client({ connectionString: DB });
await db.connect();
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];

const sessions = new Map();
async function contexte(email) {
  let ctx = sessions.get(email);
  if (!ctx) {
    ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
    const connexion = await ctx.newPage();
    await connexion.goto(`${B}/login`);
    await connexion.fill('input[name="email"]', email);
    await connexion.fill('input[name="password"]', "password123");
    await Promise.all([connexion.waitForURL((u) => !u.pathname.startsWith("/login")), connexion.click('button[type="submit"]')]);
    await connexion.close();
    sessions.set(email, ctx);
  }
  return ctx;
}
async function ouvrir(email, chemin, taille) {
  const ctx = await contexte(email);
  const p = await ctx.newPage();
  if (taille) await p.setViewportSize(taille);
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${chemin}`);
  return p;
}
const RFCRH = "compta-rfcrh@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";
const COMMERCIAL = "compta-commercial@simassurances.test";
const COLLABORATEUR = "collaborateur@simassurances.test";
const PRODUCTION = "compta-production@simassurances.test";
const COMPTABLE = "compta-comptable@simassurances.test";
const R1 = "Gestion Compta est la référence pour les honoraires et la rémunération des partenaires.";
const BORDEREAUX = "Bordereaux des partenaires : en attente des modèles de fichiers";

const sql = async (texte, valeurs = []) => (await db.query(texte, valeurs)).rows;
const un = async (texte, valeurs = []) => (await sql(texte, valeurs))[0];
const compter = async (table, where = "TRUE", valeurs = []) => Number((await un(`SELECT count(*)::int AS n FROM "${table}" WHERE ${where}`, valeurs)).n);
const nombre = (texte) => Number((texte ?? "").replace(/[^\d,-]/g, "").replace(",", "."));
const idPartenaire = async (nom) => (await un(`SELECT id FROM "CptPartenaire" WHERE nom = $1`, [nom])).id;
const donnees = (phase) => execSync(`npx tsx e2e/compta-gc9-donnees.ts ${phase}`, { env: { ...process.env, DATABASE_URL: DB.replace(/\?.*$/, "") + "?schema=public" }, stdio: "pipe" });
/** Rejoue côté serveur une action capturée avec la session d'un compte (la réponse, texte brut). */
async function rejouer(email, req, modifier = null) {
  const ctx = await contexte(email);
  const corps = modifier ? modifier(JSON.parse(req.postData())) : JSON.parse(req.postData());
  const rep = await ctx.request.post(req.url(), { headers: { "next-action": req.headers()["next-action"], "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: B }, data: JSON.stringify(corps) });
  return rep.text();
}
async function cliquerEtCapturer(page, locator) {
  return declencherAction(page, () => locator.click());
}
const carte = async (p, nature, cle) => nombre(await p.locator(`[data-carte-solde="${nature}"] [data-montant="${cle}"]`).innerText());
/** Payé de chaque ligne en base (règlements + compensations), et lignes payées au-delà de leur dû. */
const lignesPayees = (partenaire) =>
  sql(
    `SELECT l.id, e.rang, c."numPolice", l.nature, l.du::float AS du,
       (coalesce((SELECT sum(montant) FROM "CptAffectationReglement" a WHERE a."ligneRemunerationId" = l.id
                    AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."reglementId" = a."reglementId")),0)
        + coalesce((SELECT sum(montant) FROM "CptAffectationCompensation" a WHERE a."ligneRemunerationId" = l.id
                    AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."compensationId" = a."compensationId")),0))::float AS paye
     FROM "CptLigneRemuneration" l JOIN "CptEcheance" e ON e.id = l."echeanceId" JOIN "CptContrat" c ON c.id = l."contratId"
     WHERE l."partenaireBeneficiaireId" = $1 ORDER BY c."numPolice", l.nature, e.rang`,
    [partenaire]
  );

async function remplirReglement(p, { nature, montant, reference = "VIR-E2E", motif = "", mode = "VIREMENT", derogation = "" }) {
  const f = p.locator("[data-form-reglement]");
  await f.locator('select[name="nature"]').selectOption(nature);
  await f.locator('input[name="montant"]').fill(String(montant));
  await f.locator('select[name="mode"]').selectOption(mode);
  await f.locator('input[name="referenceReglement"]').fill(reference);
  await f.locator('select[name="modeDerogation"]').selectOption(derogation);
  if (motif) await f.locator('textarea[name="motif"]').fill(motif);
  return f.locator('button[type="submit"]');
}

donnees("base");

// =====================================================================================================================
// 9e — règlements et affectations
// =====================================================================================================================
let reqReglement = null;
let reqCompensation = null;
let reqAnnulation = null;
if (partie("9e")) {
  const idTer = await idPartenaire("Courtier T6ter");
  const liste = await ouvrir(RFCRH, "/compta/partenaires");
  verifier("9e. liste : mention de référence visible, texte exact", (await liste.locator("[data-reference-compta]").innerText()).includes(R1));
  verifier("9e. liste : « Bordereaux des partenaires : en attente des modèles de fichiers »", (await liste.locator("[data-bordereaux-en-attente]").innerText()).trim() === BORDEREAUX);
  const rangee = (nom) => liste.locator(`[data-partenaire="${nom}"]`);
  verifier("9e. liste : T6 ter, commission nette à verser 3 000, reste dû 12 000", nombre(await rangee("Courtier T6ter").locator('[data-solde="COMMISSION"] [data-net]').innerText()) === 3000 && nombre(await rangee("Courtier T6ter").locator('[data-solde="COMMISSION"] [data-reste-du]').innerText()) === 12000);
  verifier("9e. liste : quatrième solde, la créance du courtier client (50 000), séparée de sa commission (28 050)", nombre(await rangee("Courtier T6").locator("[data-creance]").innerText()) === 50000 && nombre(await rangee("Courtier T6").locator('[data-solde="COMMISSION"] [data-net]').innerText()) === 28050);
  verifier("9e. la rubrique « Partenaires » est dans la barre latérale", (await liste.locator('aside a[href="/compta/partenaires"]').count()) > 0);
  await liste.close();

  // ---------- T6 ter ----------
  const p = await ouvrir(RFCRH, `/compta/partenaires/${idTer}`);
  verifier("9e. fiche : mention de référence et message des bordereaux", (await p.locator("[data-reference-compta]").innerText()).includes(R1) && (await p.locator("[data-bordereaux-en-attente]").count()) === 1);
  verifier("9e. T6 ter avant règlement : dû 12 000, payable 3 000, net 3 000, payé 0", (await carte(p, "COMMISSION", "du")) === 12000 && (await carte(p, "COMMISSION", "payable")) === 3000 && (await carte(p, "COMMISSION", "reste-payable")) === 3000 && (await carte(p, "COMMISSION", "paye")) === 0);
  verifier("9e. détail : 12 échéances de commission, 1 000 chacune", (await p.locator("[data-ligne]").count()) === 12 && nombre(await p.locator('[data-ligne="POL-T6TER-12"] [data-montant="du"]').innerText()) === 1000);

  // Au-delà du net payable : toujours refusé, rien n'est écrit.
  await cliquerEtCapturer(p, await remplirReglement(p, { nature: "COMMISSION", montant: 3001 }));
  verifier("9e. 3 001 : refusé avec le payable (3 000), aucune case « avance » à l'écran, rien n'est écrit", (await p.locator('input[name="accepterAvance"]').count()) === 0 && /payable aujourd'hui \(3\s000 FCFA\)/.test(await p.locator("[data-message-reglement]").innerText()) && (await compter("CptReglementPartenaire")) === 0 && (await compter("CptLigneRemuneration")) === 0);

  reqReglement = await cliquerEtCapturer(p, await remplirReglement(p, { nature: "COMMISSION", montant: "3 000", reference: "VIR-T6TER-1" }));
  const r1 = await un(`SELECT reference, montant::float AS montant, "montantAvance"::float AS avance, nature FROM "CptReglementPartenaire"`);
  verifier("9e. règlement de 3 000 : CPR-AAAA-000001, nature commission, sans avance", r1?.reference === `CPR-${AN}-000001` && r1.montant === 3000 && r1.avance === 0 && r1.nature === "COMMISSION", JSON.stringify(r1));
  const lignes = await lignesPayees(idTer);
  verifier("9e. affecté aux trois échéances les plus anciennes (1 000 chacune) ; les 12 lignes du contrat sont figées", lignes.length === 12 && lignes.filter((l) => l.paye === 1000).map((l) => l.rang).join(",") === "1,2,3" && lignes.every((l) => l.du === 1000));
  verifier("9e. audit : le règlement est tracé avec ses affectations", (await compter("CptAudit", `entite = 'CptReglementPartenaire' AND action = 'reglement_partenaire'`)) === 1);
  await recharger(p);
  verifier("9e. T6 ter après règlement : reste payable 0, reste dû 9 000, payé 3 000, avance 0", (await carte(p, "COMMISSION", "reste-payable")) === 0 && (await carte(p, "COMMISSION", "reste-du")) === 9000 && (await carte(p, "COMMISSION", "paye")) === 3000 && (await carte(p, "COMMISSION", "avance")) === 0);
  verifier("9e. l'historique montre le règlement", (await p.locator(`[data-reglement="CPR-${AN}-000001"]`).count()) === 1);

  // Rejeu réseau avec les anciens paramètres d'avance : le serveur ne les lit plus.
  const avecAvance = (corps) => [{ ...corps[0], montant: "5000", accepterAvance: "true", motif: "Avance demandée par rejeu réseau" }];
  const repAvance = await rejouer(RFCRH, reqReglement, avecAvance);
  verifier("9e. rejeu du RFCRH avec un paramètre d'avance : refusé au-delà du net payable, rien d'écrit", /dépasse le payable/.test(repAvance) && (await compter("CptReglementPartenaire")) === 1, repAvance.replace(/\s+/g, " ").slice(0, 200));

  // Refus serveur sans la permission.
  for (const compte of [DIRECTION, COMMERCIAL]) {
    const rep = await rejouer(compte, reqReglement);
    verifier(`9e. rejeu direct du règlement sans cpt.regler_partenaire (${compte.split("@")[0]}) : refusé`, /Action non autoris/.test(rep) && (await compter("CptReglementPartenaire")) === 1, rep.slice(0, 120));
  }
  const d = await ouvrir(DIRECTION, `/compta/partenaires/${idTer}`);
  const boutonDirection = d.locator('[data-form-reglement] button[type="submit"]');
  verifier("9e. Direction : bouton visible mais grisé avec la raison", (await boutonDirection.isDisabled()) && /ne permet pas de régler/.test(await d.locator("[data-form-reglement]").innerText()));
  await d.close();

  // Deux règlements simultanés : la 4ᵉ mensualité rend 1 000 payables, un seul des deux passe.
  donnees("mois4");
  const simultane = (corps) => [{ ...corps[0], montant: "1000", referenceReglement: "VIR-SIMULTANE" }];
  const [a, b] = await Promise.all([rejouer(RFCRH, reqReglement, simultane), rejouer(RFCRH, reqReglement, simultane)]);
  const nbSimultanes = await compter("CptReglementPartenaire", `"referenceReglement" = 'VIR-SIMULTANE'`);
  const apresSimultanes = await lignesPayees(idTer);
  verifier("9e. deux règlements simultanés de 1 000 : un seul enregistré, l'autre refusé", nbSimultanes === 1 && /dépasse le payable/.test(a + b), `${nbSimultanes} — ${(a + b).replace(/\s+/g, " ").slice(0, 200)}`);
  verifier("9e. aucun montant affecté deux fois : payé total 4 000, aucune ligne au-delà de son dû", apresSimultanes.reduce((s, l) => s + l.paye, 0) === 4000 && apresSimultanes.every((l) => l.paye <= l.du));
  verifier("9e. numérotation sans trou : CPR-AAAA-000002 pour le règlement accepté", (await compter("CptReglementPartenaire", `reference = 'CPR-${AN}-000002'`)) === 1);

  // Décision « en une fois » sur le contrat.
  await recharger(p);
  const fd = p.locator("[data-form-decision]");
  await fd.locator('select[name="contratId"]').selectOption({ label: "POL-T6TER" });
  await fd.locator('select[name="nature"]').selectOption("COMMISSION");
  await fd.locator('select[name="mode"]').selectOption("EN_UNE_FOIS");
  await fd.locator('textarea[name="motif"]').fill("Accord écrit du directeur : solde en une fois");
  const reqDecision = await cliquerEtCapturer(p, fd.locator('button[type="submit"]'));
  await recharger(p);
  verifier("9e. décision « en une fois » : tout le reste dû devient payable (8 000), motif tracé", (await carte(p, "COMMISSION", "reste-payable")) === 8000 && (await compter("CptDecisionModeRemuneration", `mode = 'EN_UNE_FOIS' AND motif LIKE 'Accord écrit%'`)) === 1 && (await compter("CptAudit", `action = 'decision_mode_remuneration'`)) === 1);
  const repDecision = await rejouer(DIRECTION, reqDecision);
  verifier("9e. rejeu direct de la décision sans cpt.regler_partenaire : refusé", /Action non autoris/.test(repDecision) && (await compter("CptDecisionModeRemuneration")) === 1, repDecision.slice(0, 120));

  // Règlement avec le choix « au prorata » pour CE règlement : retour au plafond de la part encaissée (0).
  await cliquerEtCapturer(p, await remplirReglement(p, { nature: "COMMISSION", montant: 100, derogation: "AU_PRORATA", motif: "Retour au prorata pour ce versement" }));
  verifier("9e. choix « au prorata » sur un règlement : plafonné à la part encaissée (rien à payer), refusé", /payable aujourd'hui \(0 FCFA\)/.test(await p.locator("[data-message-reglement]").innerText()) && (await compter("CptReglementPartenaire")) === 2);
  await p.close();

  // ---------- T6 : deux soldes distincts ----------
  const idCourtier = await idPartenaire("Courtier T6");
  const idGestionnaire = await idPartenaire("Gestionnaire T6");
  const g = await ouvrir(RFCRH, `/compta/partenaires/${idGestionnaire}`);
  const honorairesAvant = await carte(g, "HONORAIRES", "reste-payable");
  const c = await ouvrir(RFCRH, `/compta/partenaires/${idCourtier}`);
  await cliquerEtCapturer(c, await remplirReglement(c, { nature: "COMMISSION", montant: 28050, reference: "VIR-T6" }));
  await recharger(c);
  await recharger(g);
  verifier("9e. T6 : commission du courtier réglée (28 050), ses honoraires restent à 0", (await carte(c, "COMMISSION", "reste-payable")) === 0 && (await carte(c, "COMMISSION", "paye")) === 28050 && (await carte(c, "HONORAIRES", "du")) === 0);
  verifier("9e. T6 : les honoraires du gestionnaire (10 000) ne bougent pas, il n'a aucune commission", honorairesAvant === 10000 && (await carte(g, "HONORAIRES", "reste-payable")) === 10000 && (await carte(g, "COMMISSION", "du")) === 0);
  verifier("9e. T6 : la créance du courtier (50 000) n'est pas compensée par son règlement", nombre(await c.locator('[data-carte-creance] [data-montant="creance"]').innerText()) === 50000);
  await c.close();
  await g.close();

  // ---------- T6 bis ----------
  const idNovelia = await idPartenaire("NOVELIA");
  const n = await ouvrir(RFCRH, `/compta/partenaires/${idNovelia}`);
  const h = (police, col) => n.locator(`[data-honoraire="${police}"] [data-${col}]`).innerText().then(nombre);
  verifier("9e. T6 bis : contrat SIM exigible 8 000 « sur primes non encaissées », avec le reste dû du client", (await h("POL-BIS-SIM", "exigible")) === 8000 && (await h("POL-BIS-SIM", "non-encaissees")) === 8000 && (await h("POL-BIS-SIM", "encaissees")) === 0 && (await h("POL-BIS-SIM", "reste-client")) === 100000);
  verifier("9e. T6 bis : rien d'exigible sur le contrat NOVELIA", (await h("POL-BIS-NOV", "exigible")) === 0 && (await h("POL-BIS-NOV", "non-encaissees")) === 0);
  donnees("t6bis");
  await recharger(n);
  verifier("9e. T6 bis : à l'encaissement, les deux passent « sur primes encaissées » (8 000 chacun)", (await h("POL-BIS-SIM", "encaissees")) === 8000 && (await h("POL-BIS-SIM", "non-encaissees")) === 0 && (await h("POL-BIS-NOV", "encaissees")) === 8000);
  await n.close();

  const m = await ouvrir(RFCRH, `/compta/partenaires/${idTer}`, { width: 390, height: 844 });
  verifier("9e. 390 px : fiche sans défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
  const ml = await ouvrir(RFCRH, "/compta/partenaires", { width: 390, height: 844 });
  verifier("9e. 390 px : liste sans défilement horizontal de la page", await ml.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await ml.close();
  const refuse = await (await contexte(COLLABORATEUR)).request.get(`${B}/compta/partenaires`, { maxRedirects: 0 });
  verifier("9e. sans cpt.consulter : redirigé", refuse.status() >= 300 && refuse.status() < 400, `${refuse.status()}`);
}

// =====================================================================================================================
// 9f — compensation
// =====================================================================================================================
const lignesCompensation = () =>
  sql(`SELECT l.nature, a.montant::float AS montant FROM "CptAffectationCompensation" a JOIN "CptLigneRemuneration" l ON l.id = a."ligneRemunerationId" ORDER BY a.montant, l.nature`);
if (partie("9f")) {
  const idCab = await idPartenaire("Cabinet Compensation");
  const p = await ouvrir(RFCRH, `/compta/partenaires/${idCab}`);
  const bouton = p.locator('[data-form-compensation] button[type="submit"]');
  verifier("9f. sans avance : bouton « Compenser » grisé avec la raison", (await bouton.isDisabled()) && /Rien à compenser/.test(await p.locator("[data-raison-compensation]").innerText()));
  verifier("9f. avant : commission payable 0 (prime non encaissée), honoraires à verser 7 000", (await carte(p, "COMMISSION", "reste-payable")) === 0 && (await carte(p, "HONORAIRES", "reste-payable")) === 7000);

  // Une avance ne naît plus que d'une prime abandonnée : honoraires versés, puis le contrat jamais encaissé est résilié.
  await cliquerEtCapturer(p, await remplirReglement(p, { nature: "HONORAIRES", montant: 7000, reference: "VIR-CAB-HON" }));
  donnees("resilier");
  donnees("cab-encaisse");
  await recharger(p);
  verifier("9f. après résiliation : avance d'honoraires 2 000 (prime abandonnée), commission à verser 10 000", (await carte(p, "HONORAIRES", "avance")) === 2000 && (await carte(p, "COMMISSION", "reste-payable")) === 10000);
  verifier("9f. aucune compensation automatique", (await compter("CptCompensation")) === 0);

  const remplir = async (montant, motif, source = "HONORAIRES", cible = "COMMISSION") => {
    const f = p.locator("[data-form-compensation]");
    await f.locator('select[name="natureSource"]').selectOption(source);
    await f.locator('select[name="natureCible"]').selectOption(cible);
    await f.locator('input[name="montant"]').fill(String(montant));
    await f.locator('textarea[name="motif"]').fill(motif);
    return f.locator('button[type="submit"]');
  };
  await cliquerEtCapturer(p, await remplir(2001, "Compensation convenue avec le cabinet"));
  verifier("9f. au-delà de l'avance disponible : refusée, rien n'est écrit", /avance disponible en honoraires de gestion \(2\s000 FCFA\)/.test(await p.locator("[data-message-compensation]").innerText()) && (await compter("CptCompensation")) === 0, await p.locator("[data-message-compensation]").innerText());
  await cliquerEtCapturer(p, await remplir(1000, "trop bref"));
  verifier("9f. motif de moins de 10 caractères : refusée par le serveur", /motif est obligatoire/.test(await p.locator("[data-message-compensation]").innerText()) && (await compter("CptCompensation")) === 0);
  const reqComp = await cliquerEtCapturer(p, await remplir(1000, "Compensation convenue avec le cabinet"));
  reqCompensation = reqComp;
  await recharger(p);
  verifier("9f. compensation de 1 000 : avance d'honoraires 1 000, commission à verser 9 000", (await carte(p, "HONORAIRES", "avance")) === 1000 && (await carte(p, "COMMISSION", "reste-payable")) === 9000);
  const mouvements = await lignesCompensation();
  verifier("9f. en base : −1 000 sur les honoraires, +1 000 sur la commission, audit avec motif", JSON.stringify(mouvements) === JSON.stringify([{ nature: "HONORAIRES", montant: -1000 }, { nature: "COMMISSION", montant: 1000 }]) && (await compter("CptAudit", `action = 'compensation' AND motif = 'Compensation convenue avec le cabinet'`)) === 1, JSON.stringify(mouvements));
  verifier("9f. l'historique des compensations l'affiche", (await p.locator("[data-compensation-faite]").count()) === 1);

  for (const compte of [DIRECTION, COMMERCIAL]) {
    const rep = await rejouer(compte, reqComp);
    verifier(`9f. rejeu direct de la compensation sans cpt.compenser (${compte.split("@")[0]}) : refusé`, /Action non autoris/.test(rep) && (await compter("CptCompensation")) === 1, rep.slice(0, 120));
  }
  const d = await ouvrir(DIRECTION, `/compta/partenaires/${idCab}`);
  verifier("9f. Direction : bouton grisé avec la raison", (await d.locator('[data-form-compensation] button[type="submit"]').isDisabled()) && /ne permet pas de compenser/.test(await d.locator("[data-raison-compensation]").innerText()));
  await d.close();

  const [a, b] = await Promise.all([rejouer(RFCRH, reqComp), rejouer(RFCRH, reqComp)]);
  const apres = await lignesPayees(idCab);
  verifier("9f. deux compensations simultanées de 1 000 (avance restante 1 000) : une seule passe", (await compter("CptCompensation")) === 2 && /avance disponible/.test(a + b), (a + b).replace(/\s+/g, " ").slice(0, 200));
  verifier("9f. aucune avance reprise deux fois : total payé inchangé (7 000), aucune ligne négative ni au-delà de son dû", apres.reduce((s, l) => s + l.paye, 0) === 7000 && apres.every((l) => l.paye >= 0), JSON.stringify(apres.map((l) => l.paye)));

  await recharger(p);
  verifier("9f. résiliation d'un contrat jamais encaissé : ses honoraires (2 000) sont « à régulariser »", /À régulariser 2\s000/.test(await p.locator('[data-honoraire="POL-CAB-RESIL"] [data-a-regulariser]').innerText()) && (await p.locator("[data-honoraire]").first().getAttribute("data-honoraire")) === "POL-CAB-RESIL");
  await p.close();
  const m = await ouvrir(RFCRH, `/compta/partenaires/${idCab}`, { width: 390, height: 844 });
  verifier("9f. 390 px : pas de défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
}

// =====================================================================================================================
// 9h — annulation d'un règlement ou d'une compensation (Q22, C-38)
// =====================================================================================================================
if (partie("9h")) {
  const idCab = await idPartenaire("Cabinet Compensation");
  const reglement = await un(`SELECT id, reference FROM "CptReglementPartenaire" WHERE "referenceReglement" = 'VIR-CAB-HON'`);
  const ligneReglement = (p, ref) => p.locator(`[data-reglement="${ref}"]`);
  const auteur = await ouvrir(RFCRH, `/compta/partenaires/${idCab}`);
  verifier("9h. RFCRH, auteur : « Annuler » grisé avec la raison, sur le règlement et les deux compensations", (await ligneReglement(auteur, reglement.reference).locator("[data-bouton-annuler]").isDisabled()) && /Annulez d'abord|Vous avez saisi/.test(await ligneReglement(auteur, reglement.reference).locator("[data-raison-annulation]").innerText()) && (await auteur.locator("[data-compensation-faite] [data-bouton-annuler]:disabled").count()) === 2 && (await auteur.locator('[data-compensation-faite] [data-raison-annulation]').allInnerTexts()).every((t) => /Vous avez saisi cette opération/.test(t)));
  await auteur.close();

  const d = await ouvrir(DIRECTION, `/compta/partenaires/${idCab}`);
  verifier("9h. Direction : règlement grisé tant qu'une compensation active reprend ses montants", (await ligneReglement(d, reglement.reference).locator("[data-bouton-annuler]").isDisabled()) && /^Annulez d'abord la compensation du/.test((await ligneReglement(d, reglement.reference).locator("[data-raison-annulation]").innerText()).trim()), await ligneReglement(d, reglement.reference).locator("[data-raison-annulation]").innerText());

  async function annuler(conteneur, motif, versement = null) {
    const ouvrirBouton = conteneur.locator("[data-bouton-annuler]");
    if ((await ouvrirBouton.count()) > 0) await ouvrirBouton.click();
    const f = conteneur.locator("[data-form-annulation]");
    await f.locator('textarea[name="motif"]').fill(motif);
    if (versement) await f.locator(`input[name="versement"][value="${versement}"]`).check();
    return cliquerEtCapturer(d, f.locator('button[type="submit"]'));
  }
  const premiere = d.locator("[data-compensation-faite]").first();
  await annuler(premiere, "erreur");
  verifier("9h. motif de moins de 10 caractères : refusé par le serveur, rien d'écrit", /motif est obligatoire/.test(await premiere.locator("[data-message-annulation]").innerText()) && (await compter("CptAnnulationRemuneration")) === 0);
  verifier("9h. compensation : pas de choix sur le versement (aucun argent ne circule)", (await premiere.locator('input[name="versement"]').count()) === 0);
  reqAnnulation = await annuler(premiere, "Compensation saisie à tort");
  await recharger(d);
  verifier("9h. première compensation annulée : mention à l'écran, annulation en base", (await compter("CptAnnulationRemuneration", `"compensationId" IS NOT NULL`)) === 1 && (await d.locator("[data-compensation-faite] [data-annule]").count()) === 1);
  verifier("9h. le règlement reste grisé tant que l'autre compensation est active", await ligneReglement(d, reglement.reference).locator("[data-bouton-annuler]").isDisabled());

  const restante = await un(`SELECT c.id FROM "CptCompensation" c WHERE NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."compensationId" = c.id)`);
  const surRestante = (corps) => [{ ...corps[0], operationId: restante.id }];
  const [a, b] = await Promise.all([rejouer(DIRECTION, reqAnnulation, surRestante), rejouer(DIRECTION, reqAnnulation, surRestante)]);
  verifier("9h. deux annulations simultanées de la même compensation : une seule passe", (await compter("CptAnnulationRemuneration", `"compensationId" = $1`, [restante.id])) === 1 && /déjà annulée/.test(a + b), (a + b).replace(/\s+/g, " ").slice(0, 200));

  await recharger(d);
  const rangee = ligneReglement(d, reglement.reference);
  verifier("9h. les compensations annulées, le règlement devient annulable par la Direction", !(await rangee.locator("[data-bouton-annuler]").isDisabled()));
  await annuler(rangee, "Montant saisi par erreur");
  verifier("9h. sans choisir si le versement a été fait (aucun choix coché d'avance) : refusé, rien d'écrit", /aucun des deux cas n'est choisi d'avance/.test(await rangee.locator("[data-message-annulation]").innerText()) && (await rangee.locator('input[name="versement"]').count()) === 2 && (await compter("CptAnnulationRemuneration", `"reglementId" IS NOT NULL`)) === 0);
  await annuler(rangee, "Montant saisi par erreur", "AUCUN");
  verifier("9h. « aucun versement » : aucune créance trop-versé", (await compter("CptTropVerse")) === 0);
  await recharger(d);
  const annulation = await un(`SELECT "sansVersement" AS v, motif, date::text AS date FROM "CptAnnulationRemuneration" WHERE "reglementId" = $1`, [reglement.id]);
  verifier("9h. règlement annulé : datée du jour, case enregistrée, audit des deux types", annulation?.v === true && annulation.date === new Date().toISOString().slice(0, 10) && (await compter("CptAudit", `action = 'annulation_reglement_partenaire'`)) === 1 && (await compter("CptAudit", `action = 'annulation_compensation'`)) === 2, JSON.stringify(annulation));
  verifier("9h. le net payable revient : honoraires payé 0, à verser 5 000, plus d'avance ; commission payé 0", (await carte(d, "HONORAIRES", "paye")) === 0 && (await carte(d, "HONORAIRES", "reste-payable")) === 5000 && (await carte(d, "HONORAIRES", "avance")) === 0 && (await carte(d, "COMMISSION", "paye")) === 0);
  verifier("9h. l'historique garde le règlement, marqué « Annulé »", (await ligneReglement(d, reglement.reference).locator("[data-annule]").count()) === 1);
  await d.close();

  const rf = await ouvrir(RFCRH, `/compta/partenaires/${idCab}`);
  await cliquerEtCapturer(rf, await remplirReglement(rf, { nature: "HONORAIRES", montant: 5000, reference: "VIR-CAB-OK" }));
  await recharger(rf);
  const nouveau = await un(`SELECT id, reference FROM "CptReglementPartenaire" WHERE "referenceReglement" = 'VIR-CAB-OK'`);
  verifier("9h. le RFCRH ressaisit un règlement correct sur les mêmes lignes : accepté", !!nouveau && (await carte(rf, "HONORAIRES", "paye")) === 5000 && (await carte(rf, "HONORAIRES", "reste-payable")) === 0);
  verifier("9h. RFCRH : son nouveau règlement a « Annuler » grisé (il en est l'auteur)", (await ligneReglement(rf, nouveau.reference).locator("[data-bouton-annuler]").isDisabled()) && /Vous avez saisi cette opération/.test(await ligneReglement(rf, nouveau.reference).locator("[data-raison-annulation]").innerText()));
  const avant = await compter("CptAnnulationRemuneration");
  const rep = await rejouer(RFCRH, reqAnnulation, () => [{ type: "REGLEMENT", operationId: nouveau.id, motif: "Je corrige ma propre saisie", versement: "AUCUN" }]);
  verifier("9h. rejeu direct du RFCRH sur son propre règlement : refusé, rien d'écrit", /une autre personne doit l'annuler/.test(rep) && (await compter("CptAnnulationRemuneration")) === avant, rep.replace(/\s+/g, " ").slice(0, 200));
  await rf.close();
  const m = await ouvrir(DIRECTION, `/compta/partenaires/${idCab}`, { width: 390, height: 844 });
  verifier("9h. 390 px : fiche avec annulations sans défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
}

// =====================================================================================================================
// 9g — relevés par partenaire et par nature
// =====================================================================================================================
if (partie("9g")) {
  const idCab = await idPartenaire("Cabinet Compensation");
  const idNovelia = await idPartenaire("NOVELIA");
  const total = async (p, cle) => nombre(await p.locator(`[data-total="${cle}"]`).innerText());
  const soldePeriode = async (p, cle) => nombre(await p.locator(`[data-solde-periode="${cle}"]`).innerText());
  // Trimestre civil du jour, calculé ici indépendamment de l'application.
  const jourJ = new Date().toISOString().slice(0, 10);
  const moisDebut = Math.floor((Number(jourJ.slice(5, 7)) - 1) / 3) * 3 + 1;
  const debut = `${jourJ.slice(0, 4)}-${String(moisDebut).padStart(2, "0")}-01`;
  const fin = new Date(Date.UTC(Number(jourJ.slice(0, 4)), moisDebut + 2, 0)).toISOString().slice(0, 10);
  const fr = (iso) => iso.split("-").reverse().join("/");
  const libelleTrimestre = `Du ${fr(debut)} au ${fr(fin)}`;
  /** Solde d'ouverture recalculé en SQL : dû des échéances prévues avant la période − versements actifs et annulations datés avant. */
  const ouvertureSql = async (partenaire, nature, depuis = debut) =>
    // Prime abandonnée (contrat annulé ou résilié) : seule la part encaissée de l'échéance reste due (C-31).
    Number((await un(`SELECT coalesce(sum(CASE WHEN c.statut IN ('ANNULE','RESILIE') OR e.etat = 'ANNULEE' THEN round(l.du * least(e."montantRegle", e."montantDu") / nullif(e."montantDu", 0)) ELSE l.du END),0)::float AS s FROM "CptLigneRemuneration" l JOIN "CptEcheance" e ON e.id = l."echeanceId" JOIN "CptContrat" c ON c.id = l."contratId" WHERE l."partenaireBeneficiaireId" = $1 AND l.nature = $2 AND e."datePrevue" < $3`, [partenaire, nature, depuis])).s) -
    Number((await un(`SELECT coalesce(sum(g.montant),0)::float AS s FROM "CptReglementPartenaire" g WHERE g."partenaireId" = $1 AND g.nature = $2 AND g.date < $3 AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."reglementId" = g.id)`, [partenaire, nature, depuis])).s);
  const sommeMouvements = async (p) => (await p.locator("[data-montant-mouvement]").allInnerTexts()).reduce((s, t) => s + nombre(t), 0);

  const fiche = await ouvrir(RFCRH, `/compta/partenaires/${idCab}?nature=COMMISSION`);
  const ficheCommission = { du: await carte(fiche, "COMMISSION", "du"), paye: await carte(fiche, "COMMISSION", "paye"), avance: await carte(fiche, "COMMISSION", "avance") };
  await Promise.all([fiche.waitForURL(/\/releve/), fiche.locator("[data-lien-releve]").click()]);
  await attendreElement(fiche);
  const r = fiche;
  verifier("9g. depuis la fiche : le relevé de commission, avec la mention de référence", /nature=COMMISSION/.test(r.url()) && (await r.locator("[data-reference-compta]").innerText()).includes(R1));
  verifier("9g. mêmes chiffres que la fiche (dû, payé, avance)", (await total(r, "du")) === ficheCommission.du && (await total(r, "paye")) === ficheCommission.paye && (await total(r, "avance")) === ficheCommission.avance, JSON.stringify(ficheCommission));
  const types = async (p) => (await p.locator("[data-releve-mouvements] [data-mouvement]").evaluateAll((els) => els.map((e) => e.getAttribute("data-mouvement")))).join(",");
  verifier("9g. commission du cabinet : deux imputations et leurs deux annulations ; leur somme est le payé (0)", (await types(r)) === "COMPENSATION,COMPENSATION,ANNULATION,ANNULATION" && (await sommeMouvements(r)) === (await total(r, "paye")) && (await total(r, "paye")) === 0, await types(r));
  const payeSql = Number((await un(`SELECT coalesce(sum(montant),0)::float AS s FROM "CptReglementPartenaire" g WHERE "partenaireId" = $1 AND nature = 'HONORAIRES' AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."reglementId" = g.id)`, [idCab])).s);
  await allerA(r, `${B}/compta/partenaires/${idCab}/releve?nature=HONORAIRES`);
  verifier("9g. par défaut : le trimestre civil en cours", (await r.locator("[data-libelle-periode]").innerText()).trim() === libelleTrimestre, libelleTrimestre);
  const periodeCab = { ouverture: await soldePeriode(r, "ouverture"), du: await soldePeriode(r, "du-periode"), verse: await soldePeriode(r, "verse-periode"), cloture: await soldePeriode(r, "cloture") };
  verifier("9g. solde d'ouverture juste (recalcul SQL : 5 000), clôture = ouverture + dû − versements = 0", periodeCab.ouverture === (await ouvertureSql(idCab, "HONORAIRES")) && periodeCab.ouverture === 5000 && periodeCab.cloture === periodeCab.ouverture + periodeCab.du - periodeCab.verse && periodeCab.cloture === 0, JSON.stringify(periodeCab));
  verifier("9g. les échéances de janvier sont dans le solde d'ouverture, pas dans la liste du trimestre", (await r.locator("[data-releve-ligne]").count()) === 0);
  verifier("9g. honoraires du cabinet : règlement, reprises, trois annulations, règlement ressaisi ; payé 5 000 recoupé par SQL", (await types(r)) === "REGLEMENT,COMPENSATION,COMPENSATION,ANNULATION,ANNULATION,ANNULATION,REGLEMENT" && (await total(r, "paye")) === payeSql && payeSql === 5000 && (await sommeMouvements(r)) === 5000, await types(r));
  verifier("9g. l'annulation du règlement est nommée avec son numéro et son motif", new RegExp(`Annulation CPR-${AN}-`).test(await r.locator("[data-releve-mouvements]").innerText()) && /Montant saisi par erreur/.test(await r.locator("[data-releve-mouvements]").innerText()));
  await r.close();

  const idTer = await idPartenaire("Courtier T6ter");
  // Les 12 mensualités du jeu d'essai sont de 2026 : après 2026 le trimestre en cours n'en contient aucune, le contrôle vise alors le dernier
  // trimestre de 2026 (période demandée dans l'adresse), pour ne pas devenir vide.
  const surEnCours = AN === "2026";
  const [depuisTer, jusquaTer] = surEnCours ? [debut, fin] : ["2026-10-01", "2026-12-31"];
  const tTrimestre = await ouvrir(DIRECTION, `/compta/partenaires/${idTer}/releve?nature=COMMISSION${surEnCours ? "" : `&du=${depuisTer}&au=${jusquaTer}`}`);
  const lignesTrimestre = Number((await un(`SELECT count(*)::int AS n FROM "CptLigneRemuneration" l JOIN "CptEcheance" e ON e.id = l."echeanceId" WHERE l."partenaireBeneficiaireId" = $1 AND e."datePrevue" BETWEEN $2 AND $3`, [idTer, depuisTer, jusquaTer])).n);
  verifier("9g. T6 ter, un trimestre (celui en cours en 2026) : ses échéances seulement, ouverture recoupée en SQL", (await tTrimestre.locator("[data-releve-ligne]").count()) === lignesTrimestre && lignesTrimestre > 0 && lignesTrimestre < 12 && (await soldePeriode(tTrimestre, "ouverture")) === (await ouvertureSql(idTer, "COMMISSION", depuisTer)), `${lignesTrimestre} échéances`);
  await Promise.all([tTrimestre.waitForURL(/periode=tout/), tTrimestre.locator("[data-tout-historique]").click()]);
  await attendreElement(tTrimestre);
  verifier("9g. « Tout l'historique » : ouverture 0, clôture = reste dû à ce jour", (await soldePeriode(tTrimestre, "ouverture")) === 0 && (await soldePeriode(tTrimestre, "cloture")) === (await total(tTrimestre, "reste-du")));
  await tTrimestre.close();
  const t = await ouvrir(DIRECTION, `/compta/partenaires/${idTer}/releve?nature=COMMISSION&periode=tout`);
  const attendu = await un(`SELECT coalesce(sum(montant),0)::float AS s, count(*)::int AS n FROM "CptReglementPartenaire" WHERE "partenaireId" = $1`, [idTer]);
  verifier("9g. la Direction consulte le relevé T6 ter : 12 échéances, payé = les règlements, dû 12 000", (await t.locator("[data-releve-ligne]").count()) === 12 && (await total(t, "du")) === 12000 && (await total(t, "paye")) === attendu.s && (await t.locator('[data-mouvement="REGLEMENT"]').count()) === attendu.n, JSON.stringify(attendu));
  await t.close();

  const n = await ouvrir(RFCRH, `/compta/partenaires/${idNovelia}/releve?nature=HONORAIRES&periode=tout`);
  verifier("9g. relevé d'honoraires : colonnes encaissées / non encaissées (16 000 encaissées après T6 bis)", (await total(n, "encaissees")) === 16000 && (await total(n, "non-encaissees")) === 0);
  const ecranDu = await total(n, "du");
  await n.close();

  // Exports : mêmes lignes que l'écran, accès contrôlé.
  const ctx = await contexte(RFCRH);
  const url = (id, nature, format, periode = "&periode=tout") => `${B}/api/compta/export/remuneration?partenaire=${id}&nature=${nature}&format=${format}${periode}`;
  const trimestriel = await ctx.request.get(url(idCab, "HONORAIRES", "csv", ""));
  const lt = (await trimestriel.text()).replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(";"));
  const col = (l, titre) => l[lt[0].indexOf(titre)];
  verifier("9g. CSV par défaut : même trimestre que l'écran (ouverture 5 000, clôture 0, nom du fichier daté)", lt[1][0] === "Solde d'ouverture" && Number(col(lt[1], "Solde (FCFA)").replace(",", ".")) === 5000 && lt.at(-1)[0] === "Solde de clôture" && Number(col(lt.at(-1), "Solde (FCFA)").replace(",", ".")) === 0 && trimestriel.headers()["content-disposition"].includes(`${debut}-au-${fin}`), JSON.stringify([lt[1], lt.at(-1)]));
  const csv = await ctx.request.get(url(idCab, "COMMISSION", "csv"));
  const lignesCsv = (await csv.text()).replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(";"));
  const colonne = (titre) => lignesCsv[0].indexOf(titre);
  const sections = lignesCsv.slice(1).map((l) => l[0]);
  verifier("9g. export CSV : échéance, deux compensations, deux annulations et un total", csv.status() === 200 && sections.join(",") === "Solde d'ouverture,Échéance,Compensation,Compensation,Annulation,Annulation,Total de la période,Solde de clôture", sections.join(","));
  const totalCsv = lignesCsv.at(-2);
  verifier("9g. CSV : total payé 0 = somme des mouvements ; une annulation reste négative", Number(totalCsv[colonne("Payé (FCFA)")].replace(",", ".")) === 0 && Number(totalCsv[colonne("Mouvement (FCFA)")].replace(",", ".")) === 0 && lignesCsv.some((l) => l[colonne("Mouvement (FCFA)")] === "-1000,00"));
  const csvH = await (await ctx.request.get(url(idNovelia, "HONORAIRES", "csv"))).text();
  const lh = csvH.replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(";"));
  verifier("9g. CSV honoraires : total dû = écran, colonne « Sur primes encaissées » = 16000", Number(lh.at(-2)[lh[0].indexOf("Dû (FCFA)")].replace(",", ".")) === ecranDu && Number(lh.at(-2)[lh[0].indexOf("Sur primes encaissées (FCFA)")].replace(",", ".")) === 16000);
  const xlsx = await ctx.request.get(url(idCab, "HONORAIRES", "xlsx"));
  const octets = await xlsx.body();
  verifier("9g. export Excel : 200 et fichier xlsx valide (PK)", xlsx.status() === 200 && octets[0] === 0x50 && octets[1] === 0x4b);

  const pdf = await ctx.request.get(`${B}/api/compta/partenaires/${idCab}/releve?nature=HONORAIRES`);
  const corps = await pdf.body();
  const dossier = mkdtempSync(join(tmpdir(), "gc9-pdf-"));
  writeFileSync(join(dossier, "releve.pdf"), corps);
  const texte = execFileSync("pdftotext", ["-enc", "UTF-8", "-layout", join(dossier, "releve.pdf"), "-"]).toString("utf8");
  rmSync(dossier, { recursive: true, force: true });
  verifier("9g. PDF : en-tête, partenaire, nature, compensation, annulation et payé 5 000", pdf.status() === 200 && corps.subarray(0, 4).toString() === "%PDF" && /RELEVÉ PARTENAIRE/.test(texte) && /Cabinet Compensation/.test(texte) && /Compensation/.test(texte) && texte.includes(libelleTrimestre) && /Solde d.ouverture/.test(texte) && /Solde de clôture/.test(texte) && /Annulation/.test(texte) && new RegExp(`CPR-${AN}-\\d{6}`).test(texte) && /5 000 FCFA/.test(texte), texte.slice(0, 300).replace(/\s+/g, " "));

  const anonyme = await browser.newContext();
  verifier("9g. sans session : export 401, PDF 401", (await anonyme.request.get(url(idCab, "COMMISSION", "csv"), { maxRedirects: 0 })).status() === 401 && (await anonyme.request.get(`${B}/api/compta/partenaires/${idCab}/releve?nature=COMMISSION`, { maxRedirects: 0 })).status() === 401);
  const sansDroit = await contexte(COLLABORATEUR);
  const e403 = (await sansDroit.request.get(url(idCab, "COMMISSION", "csv"), { maxRedirects: 0 })).status();
  const p403 = (await sansDroit.request.get(`${B}/api/compta/partenaires/${idCab}/releve?nature=COMMISSION`, { maxRedirects: 0 })).status();
  verifier("9g. sans cpt.consulter : export et PDF refusés (403)", e403 === 403 && p403 === 403, `${e403} / ${p403}`);
  verifier("9g. nature absente : 400 ; partenaire inconnu : 404", (await ctx.request.get(url(idCab, "X", "csv"))).status() === 400 && (await ctx.request.get(url("inconnu", "COMMISSION", "csv"))).status() === 404 && (await ctx.request.get(`${B}/api/compta/partenaires/inconnu/releve?nature=COMMISSION`)).status() === 404);

  const m = await ouvrir(RFCRH, `/compta/partenaires/${idNovelia}/releve?nature=HONORAIRES`, { width: 390, height: 844 });
  verifier("9g. 390 px : relevé sans défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
}

// =====================================================================================================================
// 9t — alerte d'écart de taux après un import de production (Q19, C-39)
// =====================================================================================================================
if (partie("9t")) {
  const ENTETES = ["Numéro de police", "Identifiant de paiement (PaiementID)", "Type de contrat (individuel ou groupe)", "Produit (code ou libellé)", "Type d'opération", "Client", "Téléphone du client", "Partenaire apporteur", "Fractionnement", "Date d'effet", "Date d'échéance", "Mode de paiement déclaré", "Référence de paiement déclarée", "Date de paiement déclarée", "Prime TTC", "Prime hors taxe", "Accessoires", "Taxe", "Commission déclarée", "Frais de gestion déclarés", "Montant payé déclaré"];
  const ligneCsvBordereau = (v) => ENTETES.map((e) => `"${v[e] ?? ""}"`).join(",");
  const police = (numPolice, extra) => ligneCsvBordereau({ "Numéro de police": numPolice, "Produit (code ou libellé)": "ALERTE", Client: `Client ${numPolice}`, "Partenaire apporteur": "Courtier Alerte", Fractionnement: "Comptant", "Date d'effet": "01/03/2026", "Date d'échéance": "28/02/2027", "Prime TTC": "100000", ...extra });
  const lignesBordereau = [
    police("POL-ALERTE-1", { "Commission déclarée": "15000", "Frais de gestion déclarés": "2000" }),
    police("POL-ALERTE-2", { "Commission déclarée": "10000" }),
  ];
  const bordereau = (lignes) => Buffer.from([ENTETES.map((e) => `"${e}"`).join(","), ...lignes].join("\n"), "utf8");
  async function importer(nom, contenu) {
    const p = await ouvrir(PRODUCTION, "/compta/production");
    await p.locator("input[data-import-production-fichier]").setInputFiles({ name: nom, mimeType: "text/csv", buffer: contenu });
    await p.getByText("déposé, pas encore importé").waitFor({ timeout: 15000 });
    await p.locator("[data-import-production-lancer]").click();
    await p.locator("[data-import-production-bilan]").waitFor({ timeout: 60000 });
    const bilan = await p.locator("[data-import-production-bilan]").innerText();
    await p.close();
    return bilan;
  }
  const ecarts = () => sql(`SELECT "objetId", detail FROM "CptAlerteControle" WHERE objet = 'ECART_REMUNERATION'`);

  const bilan = await importer("bordereau-alerte.csv", bordereau(lignesBordereau));
  const apres = await ecarts();
  verifier("9t. import par l'écran : les montants du bordereau sont enregistrés avec les contrats", (await compter("CptContrat", `"numPolice" = 'POL-ALERTE-1' AND "commissionDeclaree" = 15000 AND "gestionDeclaree" = 2000`)) === 1, bilan.replace(/\s+/g, " "));
  verifier("9t. une seule alerte : commission 15 000 contre 10 000 (+5 000) ; conforme et sans convention : aucune", apres.length === 1 && apres[0].detail.numPolice === "POL-ALERTE-1" && apres[0].detail.nature === "COMMISSION" && Number(apres[0].detail.declare) === 15000 && Number(apres[0].detail.attendu) === 10000 && Number(apres[0].detail.ecart) === 5000, JSON.stringify(apres.map((a) => a.detail)));
  verifier("9t. contrats importés avant (sans montant) : aucune valeur inventée", (await compter("CptContrat", `"numPolice" NOT LIKE 'POL-ALERTE%' AND ("commissionDeclaree" IS NOT NULL OR "gestionDeclaree" IS NOT NULL)`)) === 0);

  await importer("bordereau-alerte-2.csv", bordereau([...lignesBordereau, police("POL-ALERTE-3", {})]));
  verifier("9t. second import des mêmes polices : aucune alerte en double", (await ecarts()).length === 1 && (await compter("CptImport", `type = 'PRODUCTION'`)) === 2);

  const c = await ouvrir(RFCRH, "/compta/controle");
  const rangee = c.locator('[data-ecart="POL-ALERTE-1-COMMISSION"]');
  verifier("9t. contrôle hebdomadaire (RFCRH) : l'écart de 5 000 est affiché", (await rangee.count()) === 1 && nombre(await rangee.locator("[data-montant-ecart]").innerText()) === 5000 && (await c.locator("[data-ecart]").count()) === 1);
  await c.close();
  for (const compte of [PRODUCTION, COMMERCIAL, COMPTABLE]) {
    const p = await ouvrir(compte, "/compta/controle");
    await p.locator("[data-filtres-controle]").waitFor();
    verifier(`9t. ${compte.split("@")[0]} : contrôle hebdomadaire lisible, sans la liste des écarts ni ses montants`, (await p.locator("[data-ecarts-remuneration]").count()) === 0 && !(await p.content()).includes("POL-ALERTE-1-COMMISSION"));
    await p.close();
  }
  // ---------- Marquer traitée (C-44) ----------
  const lister = async (compte) => {
    const p = await ouvrir(compte, "/compta/controle");
    await p.locator("[data-ecarts-remuneration]").waitFor();
    return p;
  };
  const dir = await lister(DIRECTION);
  verifier("9t. Direction (sans cpt.gerer_conventions) : « Marquer traitée » visible et grisé avec la raison", (await dir.locator('[data-ecart="POL-ALERTE-1-COMMISSION"] [data-traiter-ecart]').isDisabled()) && /ne permet pas de gérer les conventions/.test(await dir.locator('[data-ecart="POL-ALERTE-1-COMMISSION"]').innerText()));
  await dir.close();

  const rf = await lister(RFCRH);
  const aTraiter = rf.locator('[data-ecart="POL-ALERTE-1-COMMISSION"]');
  await aTraiter.locator("[data-traiter-ecart]").click();
  await aTraiter.locator('textarea[name="motif"]').fill("ok");
  await declencherAction(rf, () => aTraiter.locator('button[type="submit"]').click());
  verifier("9t. motif de moins de 10 caractères : refusé par le serveur", /motif est obligatoire/.test(await aTraiter.locator("[data-message-ecart]").innerText()) && (await compter("CptAlerteControle", `"traiteeAt" IS NOT NULL`)) === 0);
  await aTraiter.locator('textarea[name="motif"]').fill("Taux exceptionnel convenu avec le courtier");
  const reqTraiter = await declencherAction(rf, () => aTraiter.locator('button[type="submit"]').click());
  await recharger(rf);
  const traitee = await un(`SELECT a."traiteeAt" IS NOT NULL AS datee, a."motifTraitement" AS motif, u.email FROM "CptAlerteControle" a JOIN "User" u ON u.id = a."traiteeParId" WHERE a.objet = 'ECART_REMUNERATION'`);
  verifier("9t. traitée : motif, auteur et date en base, audit", traitee?.datee && traitee.motif === "Taux exceptionnel convenu avec le courtier" && traitee.email === RFCRH && (await compter("CptAudit", `action = 'traitement_ecart_remuneration'`)) === 1, JSON.stringify(traitee));
  verifier("9t. elle sort de la liste « à traiter » mais reste consultable avec son motif", (await rf.locator("[data-ecart]").count()) === 0 && (await rf.locator("[data-aucun-ecart]").count()) === 1 && (await rf.locator('[data-ecart-traite="POL-ALERTE-1-COMMISSION"]').count()) === 1 && /Taux exceptionnel convenu/.test((await rf.locator('[data-ecart-traite="POL-ALERTE-1-COMMISSION"]').textContent()) ?? ""));
  await rf.close();
  const repDeux = await rejouer(RFCRH, reqTraiter);
  verifier("9t. une alerte traitée ne se traite pas deux fois", /déjà traitée/.test(repDeux), repDeux.slice(0, 160));
  for (const compte of [DIRECTION, COMMERCIAL, PRODUCTION, COMPTABLE]) {
    const rep = await rejouer(compte, reqTraiter);
    verifier(`9t. rejeu direct de « marquer traitée » par ${compte.split("@")[0]} : refusé`, /Action non autoris/.test(rep) && (await compter("CptAudit", `action = 'traitement_ecart_remuneration'`)) === 1, rep.slice(0, 120));
  }

  // Second import du même écart : jamais recréée.
  await importer("bordereau-alerte-3.csv", bordereau([...lignesBordereau, police("POL-ALERTE-4", { "Commission déclarée": "10000" })]));
  verifier("9t. nouvel import au même écart : l'alerte traitée ne réapparaît pas", (await ecarts()).length === 1 && (await compter("CptAlerteControle", `objet = 'ECART_REMUNERATION' AND "traiteeAt" IS NULL`)) === 0);

  // Un écart DIFFÉRENT (convention plus précise à 12 %) : nouvelles alertes.
  await sql(`INSERT INTO "CptConvention" (id,"partenaireId","produitCode",nature,taux,base,"faitGenerateur","modeReglement","apporteurId","dateEffet","creeParId")
             SELECT 'cv-alerte-12', p.id, 'ALERTE', 'COMMISSION', 0.12, 'TTC', 'EMISSION', 'AU_PRORATA', p.id, '2020-01-01', u.id FROM "CptPartenaire" p, "User" u WHERE p.nom = 'Courtier Alerte' AND u.email = $1`, [RFCRH]);
  await importer("bordereau-alerte-4.csv", bordereau([...lignesBordereau, police("POL-ALERTE-5", {})]));
  const nouveaux = await sql(`SELECT detail->>'numPolice' AS police, (detail->>'ecart')::float AS ecart FROM "CptAlerteControle" WHERE objet = 'ECART_REMUNERATION' AND "traiteeAt" IS NULL ORDER BY 1`);
  verifier("9t. écart différent : nouvelle alerte pour le même contrat (+3 000), et −2 000 pour le contrat devenu non conforme", JSON.stringify(nouveaux) === JSON.stringify([{ police: "POL-ALERTE-1", ecart: 3000 }, { police: "POL-ALERTE-2", ecart: -2000 }]) && (await ecarts()).length === 3, JSON.stringify(nouveaux));

  // ---------- Tolérance, à l'écran des paramètres ----------
  const enregistrerTolerance = async (valeur) => {
    const p = await ouvrir(RFCRH, "/compta/parametres");
    await p.locator('[data-form-tolerance] input[name="tolerance"]').fill(valeur);
    const req = await declencherAction(p, () => p.locator('[data-form-tolerance] button[type="submit"]').click());
    const erreur = (await p.locator("[data-message-tolerance]").count()) ? await p.locator("[data-message-tolerance]").innerText() : "";
    await p.close();
    return { req, erreur };
  };
  const valeurTolerance = async () => (await un(`SELECT valeur FROM "CptParametre" WHERE cle = 'remuneration.tolerance_ecart_fcfa'`)).valeur;
  const refusee = await enregistrerTolerance("-5");
  verifier("9t. tolérance négative : refusée avec le message du paramètre", /n'est pas un montant/.test(refusee.erreur) && (await valeurTolerance()) === "0", refusee.erreur);
  const acceptee = await enregistrerTolerance("2 500");
  verifier("9t. tolérance de 2 500 enregistrée, avec auteur et audit", (await valeurTolerance()) === "2500" && (await compter("CptParametre", `cle = 'remuneration.tolerance_ecart_fcfa' AND "majParId" IS NOT NULL`)) === 1 && (await compter("CptAudit", `action = 'modification_parametre'`)) === 1);
  for (const compte of [DIRECTION, COMMERCIAL, PRODUCTION]) {
    const rep = await rejouer(compte, acceptee.req, () => ["999"]);
    verifier(`9t. rejeu direct de la tolérance par ${compte.split("@")[0]} : refusé`, /Action non autoris/.test(rep) && (await valeurTolerance()) === "2500", rep.slice(0, 120));
  }
  const lecture = await ouvrir(DIRECTION, "/compta/parametres");
  verifier("9t. Direction : tolérance lisible, champ et bouton grisés", (await lecture.locator('[data-form-tolerance] input[name="tolerance"]').isDisabled()) && (await lecture.locator('[data-form-tolerance] button[type="submit"]').isDisabled()) && (await lecture.locator('[data-form-tolerance] input[name="tolerance"]').inputValue()) === "2500");
  await lecture.close();
  const apresTolerance = await lister(RFCRH);
  verifier("9t. le petit écart (−2 000) disparaît de la liste à traiter, le gros (+3 000) reste ; rien n'est effacé", (await apresTolerance.locator('[data-ecart="POL-ALERTE-2-COMMISSION"]').count()) === 0 && (await apresTolerance.locator('[data-ecart="POL-ALERTE-1-COMMISSION"]').count()) === 1 && (await apresTolerance.locator('[data-ecart-sous-tolerance="POL-ALERTE-2-COMMISSION"]').count()) === 1 && (await ecarts()).length === 3);
  await apresTolerance.close();
  // À l'import, un écart sous la tolérance ne crée plus rien (12 500 déclarés contre 12 000).
  await importer("bordereau-alerte-5.csv", bordereau([police("POL-ALERTE-6", { "Commission déclarée": "12500" })]));
  verifier("9t. import : un écart de 500, sous la tolérance, ne crée aucune alerte", (await ecarts()).length === 3 && (await compter("CptContrat", `"numPolice" = 'POL-ALERTE-6'`)) === 1);

  const m = await ouvrir(RFCRH, "/compta/controle", { width: 390, height: 844 });
  verifier("9t. 390 px : contrôle hebdomadaire sans défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
  const mp = await ouvrir(RFCRH, "/compta/parametres", { width: 390, height: 844 });
  verifier("9t. 390 px : paramètres sans défilement horizontal de la page", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mp.close();
}

// =====================================================================================================================
// 9q — lecture de la rémunération réservée (Q10, C-36)
// =====================================================================================================================
if (partie("9q")) {
  const idCab = await idPartenaire("Cabinet Compensation");
  const chemins = ["/compta/partenaires", `/compta/partenaires/${idCab}`, `/compta/partenaires/${idCab}/releve?nature=HONORAIRES`];
  const exports9q = [
    `/api/compta/export/remuneration?partenaire=${idCab}&nature=COMMISSION&format=csv`,
    `/api/compta/export/remuneration?partenaire=${idCab}&nature=HONORAIRES&format=xlsx`,
    `/api/compta/partenaires/${idCab}/releve?nature=HONORAIRES`,
  ];
  const fermes = async (compte) => {
    const ctx = await contexte(compte);
    const pages = [];
    for (const c of chemins) {
      const rep = await ctx.request.get(`${B}${c}`, { maxRedirects: 0 });
      const texte = await rep.text();
      // Une redirection de Next arrive soit en 307, soit dans le flux de la page (NEXT_REDIRECT) ; aucun montant ne sort.
      pages.push((rep.status() >= 300 && rep.status() < 400) || (/NEXT_REDIRECT/.test(texte) && !/data-carte-solde|data-liste-partenaires|data-releve-ligne/.test(texte)) ? "fermée" : `ouverte (${rep.status()})`);
    }
    const codes = [];
    for (const e of exports9q) codes.push((await ctx.request.get(`${B}${e}`, { maxRedirects: 0 })).status());
    return { ok: pages.every((x) => x === "fermée") && codes.every((x) => x === 403), detail: `${pages.join(", ")} / ${codes.join(", ")}` };
  };
  const compterOperations = async () => `${await compter("CptReglementPartenaire")}/${await compter("CptCompensation")}/${await compter("CptDecisionModeRemuneration")}/${await compter("CptAnnulationRemuneration")}`;
  const operationsAvant = await compterOperations();

  for (const compte of [PRODUCTION, COMMERCIAL, COMPTABLE]) {
    const nom = compte.split("@")[0];
    const p = await ouvrir(compte, "/compta/referentiels?onglet=conventions");
    await p.locator("h1").waitFor();
    verifier(`9q. ${nom} : rubrique « Partenaires » absente de la barre latérale`, (await p.locator('aside a[href="/compta/partenaires"]').count()) === 0 && (await p.locator('aside a[href="/compta/referentiels"]').count()) > 0);
    verifier(`9q. ${nom} : onglet Conventions absent, même demandé par l'adresse`, (await p.locator('a[href^="/compta/referentiels?onglet=conventions"]').count()) === 0 && (await p.locator('[data-referentiel="conventions"]').count()) === 0 && (await p.locator('[data-referentiel="partenaires"]').count()) > 0);
    await p.close();
    const f = await fermes(compte);
    verifier(`9q. ${nom} : pages fermées, exports et PDF 403`, f.ok, f.detail);
    const reponses = [await rejouer(compte, reqReglement), await rejouer(compte, reqCompensation), await rejouer(compte, reqAnnulation)];
    verifier(`9q. ${nom} : rejeu du règlement, de la compensation et d'une annulation : « Action non autorisée », rien d'écrit`, reponses.every((r) => /Action non autoris/.test(r)) && (await compterOperations()) === operationsAvant);
  }

  // Une permission d'écriture n'implique pas la lecture : le rôle Comptable reçoit seulement « régler un partenaire ».
  const lien = `FROM "Role" r, "Permission" p WHERE r.name = 'Compta – Comptable' AND p.key = 'cpt.regler_partenaire'`;
  await sql(`INSERT INTO "RolePermission" ("roleId","permissionId") SELECT r.id, p.id ${lien}`);
  const f = await fermes(COMPTABLE);
  const rejeu = await rejouer(COMPTABLE, reqReglement);
  verifier("9q. avec cpt.regler_partenaire mais sans la lecture : pages et exports fermés, action refusée", f.ok && /Action non autoris/.test(rejeu) && (await compterOperations()) === operationsAvant, f.detail);
  await sql(`DELETE FROM "RolePermission" WHERE ("roleId","permissionId") IN (SELECT r.id, p.id ${lien})`);

  for (const compte of [RFCRH, DIRECTION]) {
    const p = await ouvrir(compte, "/compta/referentiels?onglet=conventions");
    await p.locator("h1").waitFor();
    verifier(`9q. ${compte.split("@")[0]} : rubrique « Partenaires » et onglet Conventions présents`, (await p.locator('aside a[href="/compta/partenaires"]').count()) > 0 && (await p.locator('[data-referentiel="conventions"]').count()) > 0);
    await p.close();
  }
}

// =====================================================================================================================
// 9v — trop-versé : versement parti par erreur (Q26, C-42)
// =====================================================================================================================
if (partie("9v")) {
  donnees("trop-verse");
  const idDouble = await idPartenaire("Courtier Double");
  const idQv = await idPartenaire("Courtier Quatrevingt");
  const RFCRH2 = "compta-rfcrh2@simassurances.test";
  // Second Responsable Finances (base jetable) : seul un autre porteur de cpt.regler_partenaire peut réimputer.
  await sql(`INSERT INTO "User" (id, "fullName", email, "passwordHash", "roleId", "serviceId", "isActive", "updatedAt")
             SELECT 'u-rfcrh2', 'Compta RFCRH Bis', $1, "passwordHash", "roleId", "serviceId", true, now() FROM "User" WHERE email = $2`, [RFCRH2, RFCRH]);

  const regler = async (idP, montant, reference) => {
    const p = await ouvrir(RFCRH, `/compta/partenaires/${idP}`);
    await cliquerEtCapturer(p, await remplirReglement(p, { nature: "COMMISSION", montant, reference }));
    await p.close();
    return (await un(`SELECT id, reference FROM "CptReglementPartenaire" WHERE "partenaireId" = $1 ORDER BY "creeAt" DESC LIMIT 1`, [idP]));
  };
  const annulerEnVersementFait = async (idP, reglement, motif) => {
    const d = await ouvrir(DIRECTION, `/compta/partenaires/${idP}`);
    const rangee = d.locator(`[data-reglement="${reglement.reference}"]`);
    await rangee.locator("[data-bouton-annuler]").click();
    const f = rangee.locator("[data-form-annulation]");
    await f.locator('textarea[name="motif"]').fill(motif);
    await f.locator('input[name="versement"][value="EFFECTUE"]').check();
    const req = await cliquerEtCapturer(d, f.locator('button[type="submit"]'));
    await recharger(d);
    return { d, req };
  };
  const creanceDe = async (reglementId) =>
    un(`SELECT t.id, t.montant::float AS montant, a."versementEffectue" AS fait, a."sansVersement" AS aucun,
          coalesce((SELECT sum(montant) FROM "CptRecuperationTropVerse" r WHERE r."tropVerseId" = t.id),0)::float AS recupere
        FROM "CptTropVerse" t JOIN "CptAnnulationRemuneration" a ON a.id = t."annulationId" WHERE a."reglementId" = $1`, [reglementId]);
  const reste = async (p, ref) => nombre(await p.locator(`[data-creance-trop-verse="${ref}"] [data-reste-creance]`).innerText());
  const carteControle = async (compte) => {
    const p = await ouvrir(compte, "/compta/controle");
    await p.locator("[data-indicateurs-hebdo]").waitFor();
    const n = await p.locator('[data-indicateur="trop-verse"]').count();
    const texte = n ? await p.locator('[data-indicateur="trop-verse"]').innerText() : "";
    await p.close();
    return { n, texte };
  };

  // ---------- Double paiement ----------
  const premier = await regler(idDouble, 100, "VIR-DOUBLE");
  const second = await regler(idDouble, 100, "VIR-DOUBLE");
  verifier("9v. double paiement : deux règlements de 100 avec la même référence", premier.reference !== second.reference && (await compter("CptReglementPartenaire", `"partenaireId" = $1`, [idDouble])) === 2);
  const { d } = await annulerEnVersementFait(idDouble, second, "Virement exécuté deux fois par erreur");
  const c1 = await creanceDe(second.id);
  verifier("9v. « versement fait » : annulation et créance de 100 créées ensemble, audit des deux", c1?.montant === 100 && c1.fait === true && c1.aucun === false && (await compter("CptAudit", `action = 'creance_trop_verse' AND "entiteId" = $1`, [c1.id])) === 1 && (await compter("CptAudit", `action = 'annulation_reglement_partenaire' AND apres->>'versementEffectue' = 'true'`)) === 1, JSON.stringify(c1));
  verifier("9v. fiche : bloc « Trop-versé à récupérer », origine 100, reste 100", (await d.locator("[data-trop-verse]").count()) === 1 && nombre(await d.locator(`[data-creance-trop-verse="${second.reference}"] [data-montant-origine]`).innerText()) === 100 && (await reste(d, second.reference)) === 100 && nombre(await d.locator("[data-total-trop-verse]").innerText()) === 100);
  verifier("9v. aucune retenue : le net à verser reste celui des règles (100), le payé redescend à 100", (await carte(d, "COMMISSION", "reste-payable")) === 100 && (await carte(d, "COMMISSION", "paye")) === 100);
  verifier("9v. Direction : réimputation grisée (pas la permission de régler)", (await d.locator(`[data-form-reimputation="${second.reference}"] button[type="submit"]`).isDisabled()));
  await d.close();
  const carte1 = await carteControle(RFCRH);
  verifier("9v. contrôle hebdomadaire : carte « Trop-versé » à 100 FCFA, une créance ouverte", carte1.n === 1 && /100 FCFA/.test(carte1.texte) && /1 créance\(s\) ouverte/.test(carte1.texte), carte1.texte);
  verifier("9v. carte absente sans la lecture de la rémunération (production)", (await carteControle(PRODUCTION)).n === 0);

  // ---------- Remboursement par la banque : relevé importé par l'écran, puis « pas une prime » lié ----------
  const pf = await ouvrir(RFCRH, "/compta/parametres");
  await pf.locator('[data-format-releve-type="RELEVE_BANQUE"] [data-format-releve-creer]').click();
  await pf.locator('[data-format-releve-type="RELEVE_BANQUE"]').getByText("Format enregistré").waitFor({ timeout: 15000 });
  await pf.close();
  const compteBanque = (await un(`SELECT id FROM "CptCompte" WHERE libelle = 'Banque E2E'`)).id;
  const aujourdhuiIso = new Date().toISOString().slice(0, 10);
  const releveBanque = Buffer.from(["Date de valeur,Référence,Libellé,Débit,Crédit", `2026-03-20,REMB-DOUBLE,VIREMENT COURTIER DOUBLE,,100`, `${aujourdhuiIso},REMB-QV,VIREMENT COURTIER QUATREVINGT,,30`, `${aujourdhuiIso},REMB-AUTRE,VIREMENT SOCIETE MERE,,5`].join("\n"), "utf8");
  const pi = await ouvrir(COMPTABLE, "/compta/encaissements");
  await pi.locator("[data-import-releve-compte]").selectOption(compteBanque);
  await pi.locator("input[data-import-releve-fichier]").setInputFiles({ name: "remboursements.csv", mimeType: "text/csv", buffer: releveBanque });
  await pi.getByText("déposé, pas encore importé").waitFor({ timeout: 15000 });
  await pi.locator("[data-import-releve-lancer]").click();
  await pi.locator("[data-import-releve-bilan]").waitFor({ timeout: 60000 });
  await pi.close();
  const enc = async (ref) => un(`SELECT id, reference, "montantPasUnePrime"::float AS pup, "resteARattacher"::float AS reste, statut FROM "CptEncaissement" WHERE "referenceReleve" = $1`, [ref]);
  verifier("9v. les deux virements du courtier arrivent par un relevé importé", (await enc("REMB-DOUBLE"))?.reste === 100 && (await enc("REMB-QV"))?.reste === 30);

  /** Classe « pas une prime » en liant à une créance, depuis l'écran Rattachements ; rend la requête et le message d'erreur. */
  async function rembourser(referenceReleve, creanceId, montant, motif) {
    const e = await enc(referenceReleve);
    const p = await ouvrir(RFCRH, "/compta/rattachements");
    const bloc = p.locator(`[data-encaissement-ref="${e.reference}"]`);
    await bloc.locator("[data-pas-une-prime-ouvrir]").click();
    const f = bloc.locator("[data-pas-une-prime-formulaire]");
    await f.locator('input[name="montant"]').fill(String(montant));
    await f.locator('input[name="motif"]').fill(motif);
    await f.locator('select[name="tropVerse"]').selectOption(creanceId);
    const req = await cliquerEtCapturer(p, f.locator("[data-pas-une-prime-envoyer]"));
    const erreur = (await p.locator("[data-sans-proposition-erreur]").count()) ? await p.locator("[data-sans-proposition-erreur]").innerText() : "";
    await p.close();
    return { req, erreur };
  }
  const nbRecuperations = () => compter("CptRecuperationTropVerse");
  /** Ouvre la liaison d'un virement à une créance sans l'envoyer ; rend ce que l'écran montre du payeur. */
  async function controlePayeur(referenceReleve, creanceId) {
    const e = await enc(referenceReleve);
    const p = await ouvrir(RFCRH, "/compta/rattachements");
    const bloc = p.locator(`[data-encaissement-ref="${e.reference}"]`);
    await bloc.locator("[data-pas-une-prime-ouvrir]").click();
    await bloc.locator('select[name="tropVerse"]').selectOption(creanceId);
    const c = bloc.locator("[data-controle-payeur]");
    await c.waitFor();
    const r = {
      payeur: await c.locator("[data-payeur-virement]").innerText(),
      partenaire: await c.locator("[data-partenaire-creance]").innerText(),
      dates: await c.locator("[data-dates-remboursement]").innerText(),
      avertissement: (await c.locator("[data-avertissement-payeur]").count()) ? await c.locator("[data-avertissement-payeur]").innerText() : "",
      bouton: await bloc.locator("[data-pas-une-prime-envoyer]").count(),
    };
    await p.close();
    return r;
  }
  const proche = await controlePayeur("REMB-DOUBLE", c1.id);
  verifier("9v. liaison : payeur (libellé) à côté du partenaire, noms proches sans avertissement, date de valeur et date du classement dites", proche.payeur === "VIREMENT COURTIER DOUBLE" && proche.partenaire === "Courtier Double" && proche.avertissement === "" && /20\/03\/2026/.test(proche.dates) && /datée d.aujourd.hui/.test(proche.dates), JSON.stringify(proche));
  const different = await controlePayeur("REMB-AUTRE", c1.id);
  verifier("9v. liaison : noms différents, avertissement sans blocage", /ne ressemble pas au nom du partenaire/.test(different.avertissement) && different.bouton === 1, JSON.stringify(different));
  const ctxPasse = await contexte(RFCRH);
  const relevePasse = async () => (await ctxPasse.request.get(`${B}/api/compta/export/remuneration?partenaire=${idDouble}&nature=COMMISSION&format=csv&du=2026-01-01&au=2026-03-31`)).text();
  const passeAvant = await relevePasse();
  const r1 = await rembourser("REMB-DOUBLE", c1.id, 100, "Le courtier a rendu le second virement");
  const passeApres = await relevePasse();
  verifier("9v. relevé d'un trimestre passé (celui du virement) identique avant et après le classement fait aujourd'hui", passeAvant.includes("Solde de clôture") && passeAvant === passeApres, `${passeAvant.length} / ${passeApres.length}`);
  const toutApresRemboursement = await (await ctxPasse.request.get(`${B}/api/compta/export/remuneration?partenaire=${idDouble}&nature=COMMISSION&format=csv&periode=tout`)).text();
  verifier("9v. tout l'historique : la récupération cite la date de valeur du virement", toutApresRemboursement.includes("virement du 20/03/2026 (date de valeur)"), toutApresRemboursement.split("\n").find((l) => /remboursement/i.test(l)) ?? "");
  const e1 = await enc("REMB-DOUBLE");
  verifier("9v. remboursement : 100 classés « pas une prime » ET liés à la créance, audit, créance soldée", r1.erreur === "" && e1.pup === 100 && e1.reste === 0 && e1.statut === "SOLDE" && (await creanceDe(second.id)).recupere === 100 && (await compter("CptAudit", `action = 'remboursement_trop_verse'`)) === 1 && (await compter("CptAudit", `action = 'pas_une_prime' AND "entiteId" = $1`, [e1.id])) === 1, r1.erreur);
  verifier("9v. aucun rattachement à une échéance n'a été créé pour ce virement", (await compter("CptRattachement", `"encaissementId" = $1`, [e1.id])) === 0);
  for (const compte of [DIRECTION, COMMERCIAL, COMPTABLE]) {
    const rep = await rejouer(compte, r1.req);
    verifier(`9v. rejeu direct du remboursement sans cpt.classer_pas_une_prime (${compte.split("@")[0]}) : refusé`, /Action non autoris/.test(rep) && (await nbRecuperations()) === 1, rep.slice(0, 120));
  }
  // La permission de classer ne suffit pas pour lier une créance : la lecture de la rémunération est exigée.
  const lienClasser = `FROM "Role" r, "Permission" p WHERE r.name = 'Compta – Comptable' AND p.key = 'cpt.classer_pas_une_prime'`;
  await sql(`INSERT INTO "RolePermission" ("roleId","permissionId") SELECT r.id, p.id ${lienClasser}`);
  const repSansLecture = await rejouer(COMPTABLE, r1.req);
  await sql(`DELETE FROM "RolePermission" WHERE ("roleId","permissionId") IN (SELECT r.id, p.id ${lienClasser})`);
  verifier("9v. avec cpt.classer_pas_une_prime mais sans la lecture de la rémunération : refusé", /Action non autoris/.test(repSansLecture) && (await nbRecuperations()) === 1, repSansLecture.slice(0, 120));

  // ---------- « 100 versés au lieu de 80 » ----------
  const troisieme = await regler(idQv, 100, "VIR-QV-100");
  donnees("tv-resilier");
  const { d: d2 } = await annulerEnVersementFait(idQv, troisieme, "100 versés alors que 20 portaient sur un contrat résilié");
  const c2 = await creanceDe(troisieme.id);
  verifier("9v. 100 au lieu de 80 : créance de 100, net payable du courtier 80", c2?.montant === 100 && (await carte(d2, "COMMISSION", "reste-payable")) === 80 && (await carte(d2, "COMMISSION", "paye")) === 0);
  await d2.close();

  const auteur = await ouvrir(RFCRH, `/compta/partenaires/${idQv}`);
  const formAuteur = auteur.locator(`[data-form-reimputation="${troisieme.reference}"]`);
  verifier("9v. auteur du règlement d'origine : réimputation grisée avec la raison", (await formAuteur.locator('button[type="submit"]').isDisabled()) && /Vous avez saisi le règlement d'origine/.test(await formAuteur.locator("[data-raison-reimputation]").innerText()));
  await auteur.close();

  const p2 = await ouvrir(RFCRH2, `/compta/partenaires/${idQv}`);
  const remplirReimputation = async (montant, motif) => {
    const f = p2.locator(`[data-form-reimputation="${troisieme.reference}"]`);
    await f.locator('select[name="nature"]').selectOption("COMMISSION");
    await f.locator('input[name="montant"]').fill(String(montant));
    await f.locator('textarea[name="motif"]').fill(motif);
    return f.locator('button[type="submit"]');
  };
  const reqReimputation = await cliquerEtCapturer(p2, await remplirReimputation(81, "Part réellement due au courtier"));
  verifier("9v. réimputer 81 : refusé au-delà du net payable (80), rien d'écrit", /net payable aujourd'hui dans cette nature \(80 FCFA\)/.test(await p2.locator("[data-message-reimputation]").innerText()) && (await nbRecuperations()) === 1, await p2.locator("[data-message-reimputation]").innerText());
  const a80 = (corps) => [{ ...corps[0], montant: "80" }];
  const repAuteur = await rejouer(RFCRH, reqReimputation, a80);
  verifier("9v. rejeu direct par l'auteur du règlement d'origine : refusé, rien d'écrit", /une autre personne doit réimputer/.test(repAuteur) && (await nbRecuperations()) === 1, repAuteur.replace(/\s+/g, " ").slice(0, 200));
  for (const compte of [DIRECTION, COMMERCIAL]) {
    const rep = await rejouer(compte, reqReimputation, a80);
    verifier(`9v. rejeu direct de la réimputation sans cpt.regler_partenaire (${compte.split("@")[0]}) : refusé`, /Action non autoris/.test(rep) && (await nbRecuperations()) === 1, rep.slice(0, 120));
  }
  const reglementsAvant = await compter("CptReglementPartenaire");
  const [sa, sb] = await Promise.all([rejouer(RFCRH2, reqReimputation, a80), rejouer(RFCRH2, reqReimputation, a80)]);
  verifier("9v. deux réimputations simultanées de 80 : une seule passe", (await compter("CptRecuperationTropVerse", `type = 'REIMPUTATION'`)) === 1 && /Réimputation enregistrée/.test(sa + sb) && /dépasse/.test(sa + sb), (sa + sb).replace(/\s+/g, " ").slice(0, 300));
  const lignesQv = await lignesPayees(idQv);
  const reimputees = Number((await un(`SELECT coalesce(sum(montant),0)::float AS s FROM "CptAffectationReimputation"`)).s);
  await recharger(p2);
  verifier("9v. réimputation : 80 imputés sans argent (aucun règlement créé), payé 80, net payable 0, reste de la créance 20", reimputees === 80 && (await compter("CptReglementPartenaire")) === reglementsAvant && (await carte(p2, "COMMISSION", "paye")) === 80 && (await carte(p2, "COMMISSION", "reste-payable")) === 0 && (await reste(p2, troisieme.reference)) === 20 && (await compter("CptAudit", `action = 'reimputation_trop_verse'`)) === 1, JSON.stringify(lignesQv));
  await p2.close();

  const trop = await rembourser("REMB-QV", c2.id, 30, "Solde rendu par le courtier");
  verifier("9v. remboursement de 30 sur un reste de 20 : refusé, rien classé, rien lié", /dépasse ce qu'il reste à récupérer sur cette créance \(20 FCFA\)/.test(trop.erreur) && (await enc("REMB-QV")).pup === 0 && (await creanceDe(troisieme.id)).recupere === 80, trop.erreur);
  const r2 = await rembourser("REMB-QV", c2.id, 20, "Solde rendu par le courtier");
  const e2 = await enc("REMB-QV");
  verifier("9v. puis 20 remboursés : créance soldée ; 10 de l'encaissement restent à rattacher", r2.erreur === "" && e2.pup === 20 && e2.reste === 10 && (await creanceDe(troisieme.id)).recupere === 100, JSON.stringify(e2));
  const carte2 = await carteControle(RFCRH);
  verifier("9v. contrôle hebdomadaire : plus rien à récupérer", /(^|\D)0 FCFA/.test(carte2.texte) && /0 créance\(s\) ouverte/.test(carte2.texte), carte2.texte);

  const fin = await ouvrir(DIRECTION, `/compta/partenaires/${idQv}`);
  const types = await fin.locator(`[data-creance-trop-verse="${troisieme.reference}"] [data-recuperation]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-recuperation")));
  verifier("9v. fiche : les deux récupérations sous la créance, reste 0", types.join(",") === "REIMPUTATION,REMBOURSEMENT" && (await reste(fin, troisieme.reference)) === 0 && (await fin.locator(`[data-form-reimputation="${troisieme.reference}"]`).count()) === 0, types.join(","));
  await fin.close();

  const rv = await ouvrir(RFCRH, `/compta/partenaires/${idQv}/releve?nature=COMMISSION&periode=tout`);
  const mouvTv = await rv.locator("[data-mouvement-trop-verse]").evaluateAll((els) => els.map((e) => e.getAttribute("data-mouvement-trop-verse")));
  const mouv = await rv.locator("[data-releve-mouvements] [data-mouvement]").evaluateAll((els) => els.map((e) => e.getAttribute("data-mouvement")));
  verifier("9v. relevé : créance et récupérations à leurs dates ; la réimputation est aussi un versement", mouvTv.join(",") === "CREANCE,REIMPUTATION,REMBOURSEMENT" && mouv.join(",") === "REGLEMENT,ANNULATION,REIMPUTATION" && nombre(await rv.locator("[data-trop-cloture]").innerText()) === 0, `${mouvTv} / ${mouv}`);
  await rv.close();
  const ctxRf = await contexte(RFCRH);
  const csvTv = await (await ctxRf.request.get(`${B}/api/compta/export/remuneration?partenaire=${idQv}&nature=COMMISSION&format=csv&periode=tout`)).text();
  verifier("9v. export CSV : les lignes du trop-versé", /Trop-versé : créance trop-versé/.test(csvTv) && /Trop-versé : réimputation sur ce qui lui est dû/.test(csvTv) && /Trop-versé : remboursement par la banque/.test(csvTv) && /Trop-versé : reste à récupérer/.test(csvTv));
  const pdfTv = await (await ctxRf.request.get(`${B}/api/compta/partenaires/${idDouble}/releve?nature=COMMISSION&periode=tout`)).body();
  const dossierTv = mkdtempSync(join(tmpdir(), "gc9-tv-"));
  writeFileSync(join(dossierTv, "releve.pdf"), pdfTv);
  const texteTv = execFileSync("pdftotext", ["-enc", "UTF-8", "-layout", join(dossierTv, "releve.pdf"), "-"]).toString("utf8");
  rmSync(dossierTv, { recursive: true, force: true });
  verifier("9v. PDF : la créance et son remboursement", /Trop-versé à récupérer/.test(texteTv) && /Créance trop-versé/.test(texteTv) && /Remboursement par la banque/.test(texteTv), texteTv.slice(-400).replace(/\s+/g, " "));

  const m = await ouvrir(RFCRH, `/compta/partenaires/${idQv}`, { width: 390, height: 844 });
  verifier("9v. 390 px : fiche avec trop-versé sans défilement horizontal de la page", await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.close();
}

// =====================================================================================================================
// 9r — relevé reproductible d'une période passée (Q24, C-43). Suppose 9v (courtier « Double » : POL-D1 réglé, POL-D2 rien de versé).
// =====================================================================================================================
if (partie("9r")) {
  const idDouble = await idPartenaire("Courtier Double");
  const T1 = "du=2026-01-01&au=2026-03-31";
  const ctx = await contexte(RFCRH);
  /** Les quatre sorties du relevé de commission pour une période : texte de l'écran, CSV, cellules Excel, texte du PDF. */
  async function sorties(periode) {
    const p = await ouvrir(RFCRH, `/compta/partenaires/${idDouble}/releve?nature=COMMISSION&${periode}`);
    const ecran = (await p.locator("main").innerText()).replace(/\s+/g, " ");
    const chiffres = {
      cloture: nombre(await p.locator('[data-solde-periode="cloture"]').innerText()),
      duPeriode: nombre(await p.locator('[data-solde-periode="du-periode"]').innerText()),
      du: nombre(await p.locator('[data-total="du"]').innerText()),
      situation: (await p.locator("[data-libelle-situation]").innerText()).trim(),
    };
    await p.close();
    const url = (f) => `${B}/api/compta/export/remuneration?partenaire=${idDouble}&nature=COMMISSION&format=${f}&${periode}`;
    const csv = await (await ctx.request.get(url("csv"))).text();
    const classeur = new ExcelJS.Workbook();
    await classeur.xlsx.load(await (await ctx.request.get(url("xlsx"))).body());
    const cellules = [];
    classeur.worksheets[0].eachRow((r) => cellules.push(JSON.stringify(r.values)));
    const pdf = await (await ctx.request.get(`${B}/api/compta/partenaires/${idDouble}/releve?nature=COMMISSION&${periode}`)).body();
    const dossier = mkdtempSync(join(tmpdir(), "gc9-r-"));
    writeFileSync(join(dossier, "r.pdf"), pdf);
    const textePdf = execFileSync("pdftotext", ["-enc", "UTF-8", "-layout", join(dossier, "r.pdf"), "-"]).toString("utf8");
    rmSync(dossier, { recursive: true, force: true });
    return { ecran, csv, excel: cellules.join("\n"), pdf: textePdf, chiffres };
  }
  const avant = await sorties(T1);
  const toutAvant = await sorties("periode=tout");
  verifier("9r. T1 2026 avant : dû de la période 200, « Situation au 31/03/2026 »", avant.chiffres.duPeriode === 200 && avant.chiffres.situation.startsWith("Situation au 31/03/2026"), JSON.stringify(avant.chiffres));

  // Annulation d'échéance (POL-D2) et résiliation (POL-D1) survenues APRÈS le trimestre : la base les date d'aujourd'hui.
  await sql(`UPDATE "CptEcheance" SET etat = 'ANNULEE' WHERE "contratId" = (SELECT id FROM "CptContrat" WHERE "numPolice" = 'POL-D2')`);
  await sql(`UPDATE "CptContrat" SET statut = 'RESILIE' WHERE "numPolice" = 'POL-D1'`);
  verifier("9r. la base a daté les deux abandons du jour", (await compter("CptEcheance", `"abandonneeLe" = (now() AT TIME ZONE 'UTC')::date`)) >= 1 && (await compter("CptContrat", `"numPolice" = 'POL-D1' AND "abandonneLe" = (now() AT TIME ZONE 'UTC')::date`)) === 1);
  const apres = await sorties(T1);
  const toutApres = await sorties("periode=tout");
  for (const [cle, nom] of [["ecran", "écran"], ["csv", "CSV"], ["excel", "Excel"], ["pdf", "PDF"]]) {
    verifier(`9r. T1 2026, ${nom} : identique avant et après les abandons postérieurs`, avant[cle] === apres[cle] && avant[cle].length > 100, `${avant[cle].length} / ${apres[cle].length}`);
  }
  verifier("9r. la situation du jour, elle, change : dû de 200 à 0 sur tout l'historique", toutAvant.chiffres.du === 200 && toutApres.chiffres.du === 0 && toutApres.chiffres.situation.startsWith("Situation à ce jour"), `${toutAvant.chiffres.du} → ${toutApres.chiffres.du}`);
}

verifier("aucune erreur JavaScript", erreursJs.length === 0, erreursJs.slice(0, 3).join(" | "));
await browser.close();
await db.end();
console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-9 : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
process.exit(ko === 0 ? 0 : 1);
