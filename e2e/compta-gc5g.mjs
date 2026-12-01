// Gestion Compta, lot GC-5g — AIDE AU RATTACHEMENT SANS RÉFÉRENCE (T13) sur /compta/rattachements. Sur base JETABLE et neuve (voir
// e2e/README.md : `next build` puis `bash e2e/base-jetable.sh`) : ce script ÉCRIT en base et ne se rejoue pas sur la même base.
// Données 100 % synthétiques, 12 000 échéances de volume. Il vérifie :
//  1. T13 de bout en bout : suggestion (le contrat attendu en premier) → choix → proposition PROPOSE (jamais VALIDE) → confirmation du
//     commercial avec le reçu → validation du RFCRH → l'échéance est payée ;
//  2. ne sont pas proposés : montant hors tolérance, échéance soldée, contrat annulé, échéance au-delà des trois en cours ;
//  3. aucune suggestion : message et accès à l'identification manuelle ; liste limitée à 10 avec le total annoncé ;
//  4. rejeu réseau des deux actions par des comptes sans le droit et sans session : refusé, rien écrit ; échéance forgée ou périmée refusée ;
//  5. deux choix simultanés (échéances différentes, même couple, et pendant un rapprochement) : une seule proposition ;
//  6. C-67 (GC-4f) : une ligne de banque qui peut être le crédit d'un chèque non retrouvé n'est jamais suggérée sur l'échéance que ce chèque
//     couvre, son choix forgé est refusé, et une suggestion retenue avant le chèque ne se confirme plus ; cheque saisi APRÈS la proposition :
//     le SERVEUR refuse la confirmation et la validation (rejeu réel), pour une suggestion comme pour une identification manuelle ;
//  7. temps de chargement des suggestions sur le volume (ligne de BANQUE : garde C-67 comprise) ; mobile 390 px ; aucune erreur JavaScript.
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
const PAGE = "/compta/rattachements";

const COMMERCIAL = "compta-commercial@simassurances.test";
const RFCRH = "compta-rfcrh@simassurances.test";
const DIRECTION = "compta-direction@simassurances.test";
const TECHNIQUE = "compta-production@simassurances.test";

const sessions = new Map();
async function contexte(email) {
  let ctx = sessions.get(email);
  if (!ctx) {
    ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
    const connexion = await ctx.newPage();
    await connexion.goto(`${B}/login`);
    await attendreElement(connexion, 'input[name="email"]');
    await connexion.fill('input[name="email"]', email);
    await connexion.fill('input[name="password"]', "password123");
    await Promise.all([connexion.waitForURL((u) => !u.pathname.startsWith("/login")), connexion.click('button[type="submit"]')]);
    await connexion.close();
    sessions.set(email, ctx);
  }
  return ctx;
}
async function ouvrir(email) {
  const ctx = await contexte(email);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await allerA(p, `${B}${PAGE}`, "h1");
  return p;
}

const compter = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].n);
const ligne = (p, reference) => p.locator(`[data-encaissement-ref="${reference}"]`);
const nbRattachements = () => compter(`SELECT count(*) n FROM "CptRattachement"`);
const vivants = (encId) => compter(`SELECT count(*) n FROM "CptRattachement" WHERE "encaissementId" = $1 AND statut IN ('PROPOSE','CONFIRME','VALIDE')`, [encId]);

// ---------------------------------------------------------------------------------------------------------------------
// Jeu d'essai
// ---------------------------------------------------------------------------------------------------------------------
const idDe = async (email) => (await db.query(`SELECT id FROM "User" WHERE email = $1`, [email])).rows[0].id;
const techniqueId = await idDe(TECHNIQUE);
const commercialId = await idDe(COMMERCIAL);
const rfcrhId = await idDe(RFCRH);
await db.query(`INSERT INTO "CptCompte" (id, libelle, type, "majAt") VALUES ('co-wave', 'Wave Business', 'WAVE_BUSINESS', now())`);
await db.query(`INSERT INTO "CptCompte" (id, libelle, type, "majAt") VALUES ('co-bni', 'BNI', 'BANQUE', now()), ('co-caisse', 'Caisse siège', 'CAISSE', now())`);
await db.query(`INSERT INTO "CptProduit" (id, code, libelle, branche, "majAt") VALUES ('pr-1', 'P1', 'Produit 1', 'ACCIDENTS', now())`);
await db.query(`INSERT INTO "CptClient" (id, nom, "majAt") VALUES ('cl-grp', 'Groupe Santé SA', now()), ('cl-issa', 'Traoré Issa', now())`);

async function contrat(id, police, client, echeances, statut = "EN_COURS") {
  await db.query(
    `INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt", fractionnement, statut)
     VALUES ($1,$2,'pr-1','GROUPE',$3,'2026-01-01','2026-12-31',$4,$4,$5,now(),$6,$7)`,
    [id, police, client, echeances.reduce((s, x) => s + x.du, 0), techniqueId, echeances.length > 1 ? "MENSUEL" : "COMPTANT", statut],
  );
  for (const [i, e] of echeances.entries()) {
    const mois = String(i + 1).padStart(2, "0");
    await db.query(
      `INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", "montantDu", "montantRegle", etat, "majAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$7,$8,$9,now())`,
      [`${id}-e${i + 1}`, id, i + 1, `2026-${mois}-01`, `2026-${mois}-28`, `2026-${mois}-05`, e.du, e.regle ?? 0, e.etat ?? "OUVERTE"],
    );
  }
}
async function encaissement(id, reference, montant, payeur, reste = montant, compte = "co-wave") {
  await db.query(
    `INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", "resteARattacher", statut, payeur, "creeParId", "majAt")
     VALUES ($1,$2,$9,$3,'2026-03-10',$4,'ENCAISSEMENT',$5,$6,$7,$8,now())`,
    [id, reference, `T_SANSREF_${id}`, montant, reste, reste === 0 ? "SOLDE" : "A_RATTACHER", payeur, techniqueId, compte],
  );
}

// T13 : contrat groupe de 250 000 ayant reçu 100 000 (par un VRAI rattachement validé, pour que le recalcul à la validation soit juste).
await contrat("t13", "POL-T13", "cl-grp", [{ du: 250000, regle: 100000 }]);
await encaissement("e0", "CPE-2026-000100", 100000, "GROUPE SANTE SA", 0);
await db.query(
  `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "valideParId", "valideAt", "majAt")
   VALUES ('r0','e0','t13-e1',100000,'REFERENCE_EXACTE','PREUVE','VALIDE','Premier versement du groupe',$1,now(),now())`,
  [rfcrhId],
);
// Même montant restant, autre client, numéro de police qui passe AVANT dans l'ordre alphabétique.
await contrat("aaa", "POL-AAA", "cl-issa", [{ du: 150000 }]);
// Pièges : hors tolérance, soldée, contrat annulé, quatrième échéance ouverte.
await contrat("hors", "POL-HORS", "cl-grp", [{ du: 150002 }]);
await contrat("soldee", "POL-SOLDEE", "cl-grp", [{ du: 150000, regle: 150000, etat: "SOLDEE" }]);
await contrat("annule", "POL-ANNULE", "cl-grp", [{ du: 150000 }], "ANNULE");
await contrat("loin", "POL-LOIN", "cl-grp", [{ du: 1000 }, { du: 1000 }, { du: 1000 }, { du: 150000 }]);
await encaissement("e13", "CPE-2026-000013", 150000, "GROUPE SANTE SA");
await encaissement("evide", "CPE-2026-000014", 777, "Yao Brou");
await encaissement("evol", "CPE-2026-000015", 25000, "OUATTARA ZEINAB", 25000, "co-bni");
// C-67 : des chèques non remis, rattachés (en attente) à une échéance, et des lignes du même montant (banque, Wave).
async function cheque(id, numero, montant) {
  await encaissement(id, `CPE-2026-0009${numero.slice(-2)}`, montant, "Société Delta", montant, "co-caisse");
  await db.query(
    `INSERT INTO "CptCheque" (id, "encaissementId", "dateReception", numero, tireur, montant, "creeParId", "majAt") VALUES ($1,$2,'2026-03-01',$3,'Société Delta',$4,$5,now())`,
    [`chq-${id}`, id, numero, montant, techniqueId],
  );
}
async function rattacherCheque(encId, echeanceId, montant) {
  await db.query(
    `INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "confirmeParId", "confirmeAt", "recuReference", "majAt")
     VALUES ($1,$2,$3,$4,'MANUELLE','A_CONFIRMER','CONFIRME','Chèque du client pour sa police',$5,now(),'RECU-CHQ',now())`,
    [`r-${encId}`, encId, echeanceId, montant, commercialId],
  );
}
await contrat("chq", "POL-CHQ", "cl-issa", [{ du: 88000 }, { du: 88000 }]);
await contrat("chqlibre", "POL-LIBRE", "cl-grp", [{ du: 88000 }]);
await contrat("seul", "POL-SEUL", "cl-issa", [{ du: 91000 }]);
await contrat("tard", "POL-TARD", "cl-issa", [{ du: 92000 }]);
await cheque("c88", "9001", 88000);
await rattacherCheque("c88", "chq-e1", 88000);
await cheque("c91", "9002", 91000);
await rattacherCheque("c91", "seul-e1", 91000);
await cheque("c92", "9003", 92000); // pas encore rattaché
await encaissement("eb88", "CPE-2026-000020", 88000, "Société Delta", 88000, "co-bni");
await encaissement("ew88", "CPE-2026-000021", 88000, "Société Delta");
await encaissement("eb91", "CPE-2026-000022", 91000, "Société Delta", 91000, "co-bni");
await encaissement("eb92", "CPE-2026-000023", 92000, "Société Delta", 92000, "co-bni");
await encaissement("eperime", "CPE-2026-000016", 61000, "Inconnu");
await contrat("perime", "POL-PERIME", "cl-issa", [{ du: 61000 }]);
// Courses : chaque encaissement a deux contrats de même montant.
const COURSES = 6;
for (let i = 1; i <= COURSES; i++) {
  await contrat(`ca${i}`, `POL-CA${i}`, "cl-issa", [{ du: 33000 + i * 10 }]);
  await contrat(`cb${i}`, `POL-CB${i}`, "cl-grp", [{ du: 33000 + i * 10 }]);
  await encaissement(`ec${i}`, `CPE-2026-0002${String(i).padStart(2, "0")}`, 33000 + i * 10, "Payeur course");
}
// Volume : 2 000 contrats de 6 échéances (12 000 échéances) ; 400 contrats ont des échéances à 25 000.
await db.query(`INSERT INTO "CptClient" (id, nom, "majAt") SELECT 'cv-' || g, 'Volume Client ' || g, now() FROM generate_series(1, 2000) g`);
await db.query(
  `INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt", fractionnement)
   SELECT 'kv-' || g, 'VOL-' || lpad(g::text, 6, '0'), 'pr-1', 'INDIVIDUEL', 'cv-' || g, '2026-01-01', '2026-12-31', 60000, 60000, $1, now(), 'MENSUEL' FROM generate_series(1, 2000) g`,
  [techniqueId],
);
await db.query(
  `INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", "montantDu", "majAt")
   SELECT 'kv-' || g || '-' || r, 'kv-' || g, r, make_date(2026, r, 1), make_date(2026, r, 28), make_date(2026, r, 5), m, m, m, now()
   FROM generate_series(1, 2000) g, generate_series(1, 6) r, LATERAL (SELECT CASE WHEN g % 5 = 0 THEN 25000 ELSE 100000 + g * 10 + r END AS m) x`,
);
// Un seul client de volume porte le nom du payeur recherché ; son numéro de police le placerait loin dans l'ordre alphabétique.
await db.query(`UPDATE "CptClient" SET nom = 'Ouattara Zeinab' WHERE id = 'cv-1235'`);
await db.query("ANALYZE");
const nbEcheances = await compter(`SELECT count(*) n FROM "CptEcheance"`);
verifier("jeu de volume en place (au moins 10 000 échéances)", nbEcheances >= 10000, `${nbEcheances} échéances`);

// ---------------------------------------------------------------------------------------------------------------------
// 1. T13 : suggestion → choix
// ---------------------------------------------------------------------------------------------------------------------
let p = await ouvrir(COMMERCIAL);
verifier("le commercial voit « Suggestions » sur chaque encaissement sans proposition", (await p.locator("[data-suggestions-ouvrir]").count()) === (await p.locator("[data-encaissement-ref]").count()));
const avant = await nbRattachements();
const l13 = ligne(p, "CPE-2026-000013");
const requeteSuggestions = await declencherAction(p, () => l13.locator("[data-suggestions-ouvrir]").click());
await l13.locator("[data-suggestion-police]").first().waitFor();
const polices = await l13.locator("[data-suggestion-police]").evaluateAll((els) => els.map((e) => e.getAttribute("data-suggestion-police")));
verifier("T13 : POL-T13 (même nom) en premier, puis POL-AAA (même montant)", JSON.stringify(polices) === JSON.stringify(["POL-T13", "POL-AAA"]), JSON.stringify(polices));
verifier("hors tolérance, échéance soldée, contrat annulé et 4ᵉ échéance ouverte ne sont pas proposés", !polices.some((x) => ["POL-HORS", "POL-SOLDEE", "POL-ANNULE", "POL-LOIN"].includes(x)));
const carte = (await l13.locator('[data-suggestion-police="POL-T13"]').innerText()).replace(/\s+/g, " ");
verifier(
  "la suggestion affiche police, client, échéance, montant, reste dû et « Même nom »",
  ["POL-T13", "Groupe Santé SA", "Échéance 1 du 05/01/2026", "montant 250 000 FCFA", "reste dû 150 000 FCFA", "Même nom"].every((t) => carte.includes(t)),
  carte,
);
verifier("« Même nom » n'apparaît pas sur le contrat d'un autre client", !(await l13.locator('[data-suggestion-police="POL-AAA"]').innerText()).includes("Même nom"));
verifier("afficher les suggestions n'écrit rien", (await nbRattachements()) === avant);

const requeteChoix = await declencherAction(p, () => l13.locator('[data-suggestion-police="POL-T13"] [data-suggestion-choisir]').click());
await attendreQue(async () => (await vivants("e13")) === 1);
const prop = (await db.query(`SELECT * FROM "CptRattachement" WHERE "encaissementId" = 'e13'`)).rows;
verifier(
  "le choix crée UNE proposition : identification manuelle, « à confirmer », PROPOSE, 150 000 sur l'échéance du groupe",
  prop.length === 1 && prop[0].methode === "MANUELLE" && prop[0].niveauPreuve === "A_CONFIRMER" && prop[0].statut === "PROPOSE" && Number(prop[0].montant) === 150000 && prop[0].echeanceId === "t13-e1",
  JSON.stringify(prop.map((r) => [r.methode, r.niveauPreuve, r.statut, r.montant])),
);
verifier(
  "ni confirmée ni validée : auteur de la proposition seul, justification qui cite la suggestion",
  prop[0]?.proposeParId === commercialId && !prop[0].confirmeParId && !prop[0].valideParId && !prop[0].recuReference && /^Suggestion retenue : échéance 1 de la police POL-T13, reste dû 150 000 FCFA .*même nom/.test(prop[0].justification),
  prop[0]?.justification,
);
verifier("rien n'est payé après le choix (RG-01)", (await compter(`SELECT count(*) n FROM "CptEcheance" WHERE id = 't13-e1' AND "montantRegle" = 100000 AND etat = 'OUVERTE'`)) === 1 && (await compter(`SELECT count(*) n FROM "CptEncaissement" WHERE id = 'e13' AND "resteARattacher" = 150000`)) === 1);
verifier("le choix est tracé dans l'audit", (await compter(`SELECT count(*) n FROM "CptAudit" WHERE "entiteId" = $1 AND action = 'identification_manuelle' AND "userId" = $2`, [prop[0]?.id, commercialId])) === 1);
await recharger(p, "h1");
const ligneAConfirmer = p.locator('[data-rattachements-table="confirmer"] tr[data-rattachement-police="POL-T13"]');
verifier("la proposition est dans « À confirmer », pas dans « À valider », et l'encaissement quitte la liste", (await ligneAConfirmer.count()) === 1 && (await p.locator('[data-rattachements-table="valider"] tr[data-rattachement-police="POL-T13"]').count()) === 0 && (await ligne(p, "CPE-2026-000013").count()) === 0);

// 2. Confirmation par le commercial avec le reçu
await ligneAConfirmer.locator('input[type="checkbox"]').check();
verifier("« Confirmer » reste grisé sans reçu", await p.locator("[data-rattachements-bouton-confirmer]").isDisabled());
await p.locator('[data-rattachements-confirmer] input[name="recu"]').fill("REÇU-T13");
const requeteConfirmation = await declencherAction(p, () => p.locator("[data-rattachements-bouton-confirmer]").click());
verifier("le commercial confirme avec le reçu", await attendreQue(async () => (await compter(`SELECT count(*) n FROM "CptRattachement" WHERE "encaissementId" = 'e13' AND statut = 'CONFIRME' AND "recuReference" = 'REÇU-T13'`)) === 1));
await p.close();

// 3. Validation par le RFCRH
p = await ouvrir(RFCRH);
verifier("le RFCRH ne voit pas « Suggestions » (il n'identifie pas)", (await p.locator("[data-suggestions-ouvrir]").count()) === 0 && (await p.locator("[data-encaissement-ref]").count()) > 0);
await p.locator('[data-rattachements-table="valider"] tr[data-rattachement-police="POL-T13"] input[type="checkbox"]').check();
const requeteValidation = await declencherAction(p, () => p.locator("[data-rattachements-bouton-valider]").click());
verifier(
  "T13 : après validation, l'échéance est payée (250 000, soldée) et l'encaissement soldé",
  await attendreQue(async () => (await compter(`SELECT count(*) n FROM "CptEcheance" WHERE id = 't13-e1' AND "montantRegle" = 250000 AND etat = 'SOLDEE'`)) === 1 && (await compter(`SELECT count(*) n FROM "CptEncaissement" WHERE id = 'e13' AND statut = 'SOLDE' AND "resteARattacher" = 0`)) === 1),
);
await p.close();

// ---------------------------------------------------------------------------------------------------------------------
// 4. Aucune suggestion, limite d'affichage, suggestion périmée
// ---------------------------------------------------------------------------------------------------------------------
p = await ouvrir(COMMERCIAL);
const lv = ligne(p, "CPE-2026-000014");
await declencherAction(p, () => lv.locator("[data-suggestions-ouvrir]").click());
await lv.locator("[data-suggestions-aucune]").waitFor();
verifier("aucune suggestion : un message clair", (await lv.locator("[data-suggestions-aucune]").innerText()).includes("Aucune suggestion"));
await lv.locator("[data-suggestions-identifier]").click();
verifier("… et l'accès à l'identification manuelle existante", (await lv.locator("[data-identifier-formulaire]").count()) === 1 && (await lv.locator("[data-suggestions-panneau]").count()) === 0);

const lvol = ligne(p, "CPE-2026-000015");
await declencherAction(p, () => lvol.locator("[data-suggestions-ouvrir]").click());
await lvol.locator("[data-suggestion-police]").first().waitFor();
const totalTexte = await lvol.locator("[data-suggestions-total]").innerText();
verifier("400 contrats au même montant : 10 affichés, le total est annoncé", (await lvol.locator("[data-suggestion-police]").count()) === 10 && totalTexte.includes("400 contrats correspondent") && totalTexte.includes("les 10 premiers"), totalTexte);
const premiere = (await lvol.locator("[data-suggestion-police]").first().innerText()).replace(/\s+/g, " ");
verifier("le contrat au nom du payeur passe en premier parmi 400 (VOL-001235)", premiere.includes("VOL-001235") && premiere.includes("Même nom"), premiere);

const lp = ligne(p, "CPE-2026-000016");
await declencherAction(p, () => lp.locator("[data-suggestions-ouvrir]").click());
await lp.locator("[data-suggestion-police]").first().waitFor();
// L'échéance est soldée par ailleurs pendant que le panneau est ouvert.
await db.query(`UPDATE "CptEcheance" SET "montantRegle" = "montantDu", etat = 'SOLDEE' WHERE id = 'perime-e1'`);
await declencherAction(p, () => lp.locator("[data-suggestion-choisir]").first().click());
await lp.locator("[data-suggestions-choix-erreur]").waitFor();
verifier("échéance soldée entre-temps : le choix est refusé avec un message, rien n'est écrit", (await lp.locator("[data-suggestions-choix-erreur]").innerText()).includes("ne fait plus partie des suggestions") && (await vivants("eperime")) === 0);
await p.close();

// ---------------------------------------------------------------------------------------------------------------------
// 5. Rejeu réseau des deux actions
// ---------------------------------------------------------------------------------------------------------------------
const entetes = (requete) => {
  const h = requete.headers();
  return Object.fromEntries(["next-action", "next-router-state-tree", "accept", "content-type", "next-url"].filter((k) => h[k]).map((k) => [k, h[k]]));
};
const succes = (r) => r.corps.includes('"status":"success"');
async function rejouer(ctx, modele, args) {
  const r = await ctx.request.post(`${B}${PAGE}`, { headers: { ...entetes(modele), origin: B }, data: JSON.stringify(args), maxRedirects: 0 });
  return { statut: r.status(), corps: await r.text() };
}
const commercial = await contexte(COMMERCIAL);

// Témoin : le rejeu fonctionne bien quand le droit est là (sinon les refus ci-dessous ne prouveraient rien).
const temoin = await rejouer(commercial, requeteSuggestions, ["ec1"]);
verifier("témoin : rejeu autorisé des suggestions par le commercial", temoin.statut === 200 && temoin.corps.includes("POL-CA1") && temoin.corps.includes("POL-CB1"), `${temoin.statut}`);

const avantRejeux = await nbRattachements();
for (const email of [RFCRH, DIRECTION, TECHNIQUE]) {
  const ctx = await contexte(email);
  const choix = await rejouer(ctx, requeteChoix, ["ec1", "ca1-e1"]);
  verifier(`création rejouée par ${email.split("@")[0]} : refusée`, choix.corps.includes("Action non autorisée."), `${choix.statut}`);
  const lecture = await rejouer(ctx, requeteSuggestions, ["ec1"]);
  verifier(`suggestions rejouées par ${email.split("@")[0]} : refusées, aucun contrat dans la réponse`, lecture.corps.includes("Action non autorisée.") && !lecture.corps.includes("POL-CA1"), `${lecture.statut}`);
}
const anonyme = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
const sansSession = await rejouer(anonyme, requeteChoix, ["ec1", "ca1-e1"]);
verifier("création rejouée sans session : rien de créé", sansSession.statut !== 200 || !sansSession.corps.includes('"success"'), `${sansSession.statut}`);
await anonyme.close();
const forge = await rejouer(commercial, requeteChoix, ["ec1", "hors-e1"]);
verifier("échéance forgée (montant différent) : refusée même au commercial", forge.corps.includes("ne fait plus partie des suggestions"), `${forge.statut}`);
const deja = await rejouer(commercial, requeteChoix, ["e13", "aaa-e1"]);
verifier("encaissement déjà soldé : refusé", deja.corps.includes("attend plus de rattachement"), `${deja.statut}`);
verifier("aucun de ces rejeux n'a rien écrit", (await nbRattachements()) === avantRejeux);

// ---------------------------------------------------------------------------------------------------------------------
// 5 bis. C-67 : les gardes de GC-4f s'appliquent aux suggestions
// ---------------------------------------------------------------------------------------------------------------------
p = await ouvrir(COMMERCIAL);
const panneau = async (reference) => {
  const l = ligne(p, reference);
  await declencherAction(p, () => l.locator("[data-suggestions-ouvrir]").click());
  await l.locator("[data-suggestions-total], [data-suggestions-aucune]").first().waitFor();
  const suggestions = await l
    .locator("[data-suggestion-police]")
    .evaluateAll((els) => els.map((e) => `${e.getAttribute("data-suggestion-police")}:${/Échéance (\d+)/.exec(e.innerText)?.[1]}`));
  return { l, suggestions: suggestions.sort(), texte: (await l.innerText()).replace(/\s+/g, " ") };
};
const banque = await panneau("CPE-2026-000020");
verifier(
  "C-67 : la ligne de banque n'est pas suggérée sur l'échéance couverte par le chèque (échéance 2 et autre contrat proposés)",
  JSON.stringify(banque.suggestions) === JSON.stringify(["POL-CHQ:2", "POL-LIBRE:1"]),
  JSON.stringify(banque.suggestions),
);
verifier("C-67 : la raison de l'échéance écartée est affichée", banque.texte.includes("Échéance écartée des suggestions") && banque.texte.includes("chèque n° 9001"));
const wave = await panneau("CPE-2026-000021");
verifier(
  "témoin : une ligne Wave du même montant garde l'échéance 1 (la garde ne vise que la banque)",
  JSON.stringify(wave.suggestions) === JSON.stringify(["POL-CHQ:1", "POL-LIBRE:1"]) && !wave.texte.includes("écartée"),
  JSON.stringify(wave.suggestions),
);
const seule = await panneau("CPE-2026-000022");
verifier(
  "C-67 : seule échéance couverte : aucune suggestion, avec la raison et l'identification manuelle",
  seule.suggestions.length === 0 && seule.texte.includes("chèque n° 9002") && (await seule.l.locator("[data-suggestions-identifier]").count()) === 1,
);
const forceC67 = await rejouer(commercial, requeteChoix, ["eb88", "chq-e1"]);
verifier("C-67 : choix forgé sur l'échéance couverte : refusé par le serveur, avec la raison du chèque", forceC67.corps.includes("chèque n° 9001") && forceC67.corps.includes("deux fois") && (await vivants("eb88")) === 0, `${forceC67.statut}`);
// La suggestion est retenue AVANT que le chèque soit rattaché : la proposition existe, sa confirmation est ensuite refusée.
const tard = await rejouer(commercial, requeteChoix, ["eb92", "tard-e1"]);
verifier("C-67 : sans chèque rattaché, la suggestion se retient", tard.corps.includes('"status":"success"') && (await vivants("eb92")) === 1);
await rattacherCheque("c92", "tard-e1", 92000);
await recharger(p, "h1");
const ligneTard = p.locator('[data-rattachements-table="confirmer"] tr[data-rattachement-police="POL-TARD"]');
await ligneTard.locator('input[type="checkbox"]').check();
await p.locator('[data-rattachements-confirmer] input[name="recu"]').fill("REÇU-C67");
verifier(
  "C-67 : le chèque arrivé ensuite grise la confirmation de la suggestion, avec la raison",
  (await p.locator("[data-rattachements-bouton-confirmer]").isDisabled()) && (await ligneTard.locator("[data-rattachement-blocage]").innerText()).includes("chèque n° 9003"),
);
verifier("C-67 : la proposition reste PROPOSE", (await compter(`SELECT count(*) n FROM "CptRattachement" WHERE "encaissementId" = 'eb92' AND statut = 'PROPOSE'`)) === 1);
await p.close();

// ---------------------------------------------------------------------------------------------------------------------
// 5 ter. C-67 aux deux étapes, côté SERVEUR : la ligne de banque est proposée sur une échéance, PUIS le chèque est saisi dessus
// ---------------------------------------------------------------------------------------------------------------------
for (const n of [93, 94, 95, 96, 97]) {
  await contrat(`s${n}`, `POL-S${n}`, "cl-issa", [{ du: n * 1000 }]);
  await encaissement(`eb${n}`, `CPE-2026-0000${n}`, n * 1000, "Société Delta", n * 1000, "co-bni");
}
const rfcrh = await contexte(RFCRH);
const idDuRattachement = async (encId) => (await db.query(`SELECT id FROM "CptRattachement" WHERE "encaissementId" = $1`, [encId])).rows[0]?.id;
const etatDe = async (encId) => (await db.query(`SELECT statut, methode, "confirmeParId", "valideParId" FROM "CptRattachement" WHERE "encaissementId" = $1`, [encId])).rows;
const confirmer = async (encId) => rejouer(commercial, requeteConfirmation, [[await idDuRattachement(encId)], "REÇU-C67-S", ""]);
const valider = async (encId) => rejouer(rfcrh, requeteValidation, [[await idDuRattachement(encId)]]);

// Identification manuelle réelle par l'écran (eb95), AVANT le chèque ; sa requête sert ensuite au rejeu sur eb96.
p = await ouvrir(COMMERCIAL);
const l95 = ligne(p, "CPE-2026-000095");
await l95.locator("[data-identifier-ouvrir]").click();
const f95 = l95.locator("[data-identifier-formulaire]");
await f95.locator('input[name="police"]').fill("POL-S95");
await f95.locator('input[name="recu"]').fill("REÇU-S95");
await f95.locator('input[name="justification"]').fill("Le client a présenté son reçu bancaire");
const requeteManuelle = await declencherAction(p, () => f95.locator("[data-identifier-envoyer]").click());
verifier("avant le chèque : identification manuelle acceptée (confirmée dans le même geste)", await attendreQue(async () => (await etatDe("eb95"))[0]?.statut === "CONFIRME"));
await p.close();
// Suggestions retenues avant le chèque : eb93 reste proposée, eb94 est confirmée, eb97 (témoin, jamais de chèque) est proposée.
for (const n of [93, 94, 97]) await rejouer(commercial, requeteChoix, [`eb${n}`, `s${n}-e1`]);
const temoinConfirmation = await confirmer("eb97");
const confirmation94 = await confirmer("eb94");
verifier(
  "témoins sans chèque : le rejeu de la confirmation passe (eb94, eb97)",
  succes(temoinConfirmation) && succes(confirmation94) && (await etatDe("eb97"))[0]?.statut === "CONFIRME" && (await etatDe("eb94"))[0]?.statut === "CONFIRME" && (await etatDe("eb93"))[0]?.statut === "PROPOSE",
);
// Les chèques arrivent ensuite sur les échéances proposées.
for (const n of [93, 94, 95, 96]) {
  await cheque(`c${n}`, `90${n - 80}`, n * 1000);
  await rattacherCheque(`c${n}`, `s${n}-e1`, n * 1000);
}
const refusChequeNumero = (r, numero) => !succes(r) && r.corps.includes(`chèque n° ${numero}`) && r.corps.includes("deux fois");

const c93 = await confirmer("eb93");
const e93 = await etatDe("eb93");
verifier("C-67 étape 1 (suggestion) : le SERVEUR refuse la confirmation, rien n'est écrit", refusChequeNumero(c93, "9013") && e93.length === 1 && e93[0].statut === "PROPOSE" && !e93[0].confirmeParId, `${c93.statut} ${JSON.stringify(e93)}`);
const v94 = await valider("eb94");
const e94 = await etatDe("eb94");
verifier("C-67 étape 2 (suggestion confirmée avant le chèque) : le SERVEUR refuse la validation", refusChequeNumero(v94, "9014") && e94[0].statut === "CONFIRME" && !e94[0].valideParId, `${v94.statut} ${JSON.stringify(e94)}`);
const v95 = await valider("eb95");
const e95 = await etatDe("eb95");
verifier("C-67 étape 2 (identification manuelle faite avant le chèque) : le SERVEUR refuse la validation", refusChequeNumero(v95, "9015") && e95[0].methode === "MANUELLE" && e95[0].statut === "CONFIRME" && !e95[0].valideParId, `${v95.statut} ${JSON.stringify(e95)}`);
const saisie = { ...JSON.parse(requeteManuelle.postData())[0], encaissementId: "eb96", numPolice: "POL-S96" };
const m96 = await rejouer(commercial, requeteManuelle, [saisie]);
verifier("C-67 étape 1 (identification manuelle après le chèque) : refusée par le SERVEUR, rien de créé", refusChequeNumero(m96, "9016") && (await vivants("eb96")) === 0, `${m96.statut}`);
const temoinValidation = await valider("eb97");
verifier("témoin : le même rejeu de validation passe sur la ligne sans chèque", succes(temoinValidation) && (await etatDe("eb97"))[0]?.statut === "VALIDE", `${temoinValidation.statut}`);
verifier(
  "aucune des échéances couvertes n'est payée par la ligne de banque",
  (await compter(`SELECT count(*) n FROM "CptEcheance" WHERE id IN ('s93-e1','s94-e1','s95-e1','s96-e1') AND "montantRegle" = 0 AND etat = 'OUVERTE'`)) === 4,
);

// ---------------------------------------------------------------------------------------------------------------------
// 6. Deux choix simultanés
// ---------------------------------------------------------------------------------------------------------------------
let uneSeule = 0;
const details = [];
for (let i = 1; i <= 4; i++) {
  const [a, b] = await Promise.all([rejouer(commercial, requeteChoix, [`ec${i}`, `ca${i}-e1`]), rejouer(commercial, requeteChoix, [`ec${i}`, `cb${i}-e1`])]);
  const n = await vivants(`ec${i}`);
  if (n === 1 && Number(succes(a)) + Number(succes(b)) === 1 && (succes(a) ? b : a).corps.includes("déjà une proposition")) uneSeule++;
  else details.push(`ec${i}: ${n} proposition(s)`);
}
verifier("deux choix simultanés d'échéances différentes (4 courses) : une seule proposition, l'autre est refusée avec sa raison", uneSeule === 4, details.join(" | "));
const [m1, m2] = await Promise.all([rejouer(commercial, requeteChoix, ["ec5", "ca5-e1"]), rejouer(commercial, requeteChoix, ["ec5", "ca5-e1"])]);
verifier("double envoi simultané de la même suggestion : une seule proposition", (await vivants("ec5")) === 1 && Number(succes(m1)) + Number(succes(m2)) === 1);

// Un choix pendant un rapprochement du moteur (qui viserait le même encaissement) : jamais deux propositions en concurrence.
p = await ouvrir(COMMERCIAL);
await db.query(`UPDATE "CptContrat" SET "referencePaiementDeclaree" = 'T_SANSREF_ec6' WHERE id = 'ca6'`);
const boutonMoteur = p.locator("[data-rapprochement-lancer]");
const course = rejouer(commercial, requeteChoix, ["ec6", "cb6-e1"]);
await declencherAction(p, () => boutonMoteur.click());
const choixCourse = await course;
const lignesEc6 = (await db.query(`SELECT methode FROM "CptRattachement" WHERE "encaissementId" = 'ec6' AND statut IN ('PROPOSE','CONFIRME')`)).rows.map((r) => r.methode);
verifier(
  "choix pendant un rapprochement : un seul des deux propose sur cet encaissement",
  lignesEc6.length === 1 && (succes(choixCourse) ? lignesEc6[0] === "MANUELLE" : lignesEc6[0] === "REFERENCE_EXACTE"),
  `${JSON.stringify(lignesEc6)} ; choix ${succes(choixCourse) ? "passé" : "refusé"}`,
);
await p.close();

// ---------------------------------------------------------------------------------------------------------------------
// 7. Temps de chargement des suggestions sur le volume (cas le plus lourd : 400 contrats au même montant)
// ---------------------------------------------------------------------------------------------------------------------
// Le rapprochement ci-dessus a proposé des contrats à l'encaissement de volume : on le rend à la liste « sans proposition ».
await db.query(`UPDATE "CptRattachement" SET statut = 'REJETE', "rejeteParId" = $1, "rejeteAt" = now(), "motifRejet" = 'Remise à plat pour la mesure' WHERE "encaissementId" = 'evol' AND statut = 'PROPOSE'`, [rfcrhId]);
const apresMoteur = await nbRattachements();
const serveur = [];
for (let i = 0; i < 7; i++) {
  const t = Date.now();
  const r = await rejouer(commercial, requeteSuggestions, ["evol"]);
  serveur.push(Date.now() - t);
  if (!r.corps.includes("VOL-")) verifier("mesure : la réponse contient des suggestions", false, r.corps.slice(0, 200));
}
p = await ouvrir(COMMERCIAL);
const ecran = [];
for (let i = 0; i < 5; i++) {
  const l = ligne(p, "CPE-2026-000015");
  const t = Date.now();
  await l.locator("[data-suggestions-ouvrir]").click();
  await l.locator("[data-suggestion-police]").first().waitFor();
  ecran.push(Date.now() - t);
  await l.locator("[data-suggestions-ouvrir]").click(); // referme
  await l.locator("[data-suggestions-panneau]").waitFor({ state: "detached" });
}
await p.close();
const mediane = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ouvertes = await compter(`SELECT count(*) n FROM "CptEcheance" WHERE etat = 'OUVERTE'`);
console.log(`MESURE : ${nbEcheances} échéances (${ouvertes} ouvertes), 400 contrats au montant cherché.`);
console.log(`MESURE : action serveur (aller-retour HTTP) médiane ${mediane(serveur)} ms, valeurs ${serveur.join(", ")} ms.`);
console.log(`MESURE : du clic à l'affichage médiane ${mediane(ecran)} ms, valeurs ${ecran.join(", ")} ms.`);
verifier("suggestions affichées en moins de 2 secondes sur le volume (médiane)", mediane(ecran) < 2000, `${mediane(ecran)} ms`);
verifier("les mesures n'ont rien écrit", (await nbRattachements()) === apresMoteur);

// ---------------------------------------------------------------------------------------------------------------------
// 8. Téléphone (390 px)
// ---------------------------------------------------------------------------------------------------------------------
const ctxMobile = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" }, viewport: { width: 390, height: 844 } });
const cx = await ctxMobile.newPage();
cx.on("pageerror", (e) => erreursJs.push(`mobile : ${e.message}`));
await cx.goto(`${B}/login`);
await attendreElement(cx, 'input[name="email"]');
await cx.fill('input[name="email"]', COMMERCIAL);
await cx.fill('input[name="password"]', "password123");
await Promise.all([cx.waitForURL((u) => !u.pathname.startsWith("/login")), cx.click('button[type="submit"]')]);
await allerA(cx, `${B}${PAGE}`, "h1");
const sansDefilement = () => cx.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const lm = ligne(cx, "CPE-2026-000015");
await lm.locator("[data-suggestions-ouvrir]").click();
await lm.locator("[data-suggestion-police]").first().waitFor();
verifier("390 px : suggestions affichées sans défilement horizontal de la page", await sansDefilement());
const dansLEcran = await lm.locator("[data-suggestion-choisir], [data-suggestion-police], [data-suggestions-identifier]").evaluateAll((els) => els.every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1; }));
verifier("390 px : chaque carte et chaque bouton « Retenir » tient dans l'écran", dansLEcran);
if (process.env.E2E_CAPTURES) await lm.screenshot({ path: `${process.env.E2E_CAPTURES}/gc5g-suggestions-390.png` });
const policeMobile = await lm.locator("[data-suggestion-police]").first().getAttribute("data-suggestion-police");
await declencherAction(cx, () => lm.locator("[data-suggestion-choisir]").first().click());
verifier("390 px : le commercial retient une suggestion au téléphone (proposition PROPOSE)", await attendreQue(async () => (await compter(`SELECT count(*) n FROM "CptRattachement" WHERE "encaissementId" = 'evol' AND statut = 'PROPOSE' AND methode = 'MANUELLE'`)) === 1), policeMobile ?? "");
await recharger(cx, "h1");
verifier("390 px : la page reste sans défilement horizontal avec la proposition à confirmer", await sansDefilement());
await ctxMobile.close();

verifier("aucune erreur JavaScript", erreursJs.length === 0, erreursJs.join(" | "));

console.log(resultats.join("\n"));
await browser.close();
await db.end();
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`\nGC-5g : ${resultats.length - ko} / ${resultats.length} contrôles réussis.`);
if (ko > 0) process.exit(1);
