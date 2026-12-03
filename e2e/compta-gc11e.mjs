// Gestion Compta, GC-11 11e — REMISE À ZÉRO ET MISE EN SERVICE. Vérification sur base JETABLE et neuve (e2e/README.md :
// `next build` puis `bash e2e/base-jetable.sh`), SANS passer par les écrans : données insérées en SQL, route de sauvegarde et Server
// Action rejouées directement avec la session d'un compte. Ce script met le module en service : il ne se rejoue pas sur la même base.
//  1. quelques lignes dans CHAQUE table de faits, et dans les référentiels ;
//  2. droits : sans session, sans `cpt.mettre_en_service`, phrase inexacte, sauvegarde absente ou périmée : rien n'est effacé ;
//  3. remise à zéro puis mise en service (une transaction) : tables de faits vides, référentiels identiques, fichiers supprimés ;
//  4. ensuite, suppression et TRUNCATE refusés en SQL direct ;
//  5. seconde mise en service refusée.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import pg from "pg";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FRONTEND = path.join(RACINE, "frontend");
const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:55497/e2e";
if (!/localhost:\d+\/e2e/.test(DB)) throw new Error("E2E_DATABASE_URL doit viser la base jetable « e2e ».");

const db = new pg.Client({ connectionString: DB });
await db.connect();
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const n = async (table, ou = "") => Number((await q(`SELECT count(*) AS n FROM "${table}" ${ou}`))[0].n);

const FAITS = [
  "CptPrimeAcquise", "CptTacheCloture", "CptPeriode", "CptTraitementAnomalie", "CptPaireDoublon", "CptAffectationReimputation",
  "CptRecuperationTropVerse", "CptTropVerse", "CptAnnulationRemuneration", "CptAffectationCompensation", "CptCompensation",
  "CptAffectationReglement", "CptReglementPartenaire", "CptDecisionModeRemuneration", "CptLigneRemuneration", "CptCreditTaxe",
  "CptLigneTaxe", "CptDeclarationTca", "CptPromesse", "CptRelance", "CptAlerteControle", "CptAnnulationRattachement", "CptRattachement",
  "CptRemiseLigne", "CptRemise", "CptCheque", "CptTransfertInterne", "CptEncaissement", "CptReleve", "CptEcheance", "CptActeAttente",
  "CptActe", "CptContrat", "CptAnomalie", "CptImport", "CptPieceJointe", "CptSequence", "CptAudit",
];
const REFERENTIELS = ["CptPartenaire", "CptClient", "CptProduit", "CptTauxTca", "CptConvention", "CptCompte", "CptFormatImport", "CptParametre"];
const photoReferentiels = async () => {
  const p = {};
  for (const t of REFERENTIELS) p[t] = (await q(`SELECT to_jsonb(t)::text AS l FROM "${t}" t ORDER BY 1`)).map((r) => r.l).join("\n");
  p.motsReferentiels = (await q(`SELECT entite || '|' || "entiteId" || '|' || mot AS l FROM "CptMot" WHERE entite <> 'CONTRAT' ORDER BY 1`)).map((r) => r.l).join("\n");
  return p;
};

// ---------- 1. Jeu d'essai (triggers et clés étrangères désactivés le temps de l'insertion seulement) ----------
const userId = (await q(`SELECT id FROM "User" WHERE email = 'compta-rfcrh@simassurances.test'`))[0].id;
const FICHIER = "11111111-2222-4333-8444-555555555555.pdf";
mkdirSync(path.join(FRONTEND, "uploads"), { recursive: true });
writeFileSync(path.join(FRONTEND, "uploads", FICHIER), "%PDF-1.4\n%%EOF\n");

async function inserer(table, ligne) {
  const cles = Object.keys(ligne);
  await db.query(`INSERT INTO "${table}" (${cles.map((c) => `"${c}"`).join(", ")}) VALUES (${cles.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(ligne));
}
const J = "2026-03-05";
const T = "2026-03-05T10:00:00Z";
const MOIS = "2026-03-01";
const par = { creeParId: userId };

await db.query("SET session_replication_role = replica");
// Référentiels
await inserer("CptPartenaire", { id: "pa-1", nom: "Courtier Essai", estApporteur: true, majAt: T });
await inserer("CptClient", { id: "cl-1", nom: "Client Essai", majAt: T });
await inserer("CptProduit", { id: "pr-1", code: "GC11", libelle: "Produit essai", branche: "ACCIDENTS", majAt: T });
await inserer("CptTauxTca", { id: "tx-1", branche: "ACCIDENTS", produitCode: "GC11", taux: "0.0725", dateEffet: "2026-01-01", ...par });
await inserer("CptCompte", { id: "co-1", libelle: "Wave essai", type: "WAVE_BUSINESS", majAt: T });
await inserer("CptCompte", { id: "co-2", libelle: "Caisse essai", type: "CAISSE", majAt: T });
await inserer("CptConvention", { id: "cv-1", partenaireId: "pa-1", nature: "COMMISSION", taux: "0.1", base: "PRIME_NETTE", faitGenerateur: "EMISSION", modeReglement: "AU_PRORATA", dateEffet: "2026-01-01", ...par });
await db.query(`INSERT INTO "CptParametre" (cle, valeur) VALUES ('gc11.essai', '1') ON CONFLICT DO NOTHING`);
await inserer("CptMot", { entite: "CLIENT", entiteId: "cl-1", mot: "client" });
await inserer("CptMot", { entite: "CONTRAT", entiteId: "ct-1", mot: "pol" });
// Faits
await inserer("CptPieceJointe", { id: "pj-1", url: FICHIER, mime: "application/pdf", taille: 15, sha256: "a".repeat(64), deposeeParId: userId });
await inserer("CptImport", { id: "im-1", type: "PRODUCTION", fichierId: "pj-1", empreinte: "e1", ...par });
await inserer("CptAnomalie", { id: "an-1", type: "X", objetEntite: "CptContrat", objetId: "ct-1" });
await inserer("CptContrat", { id: "ct-1", numPolice: "POL-GC11", produitId: "pr-1", natureContrat: "INDIVIDUEL", clientId: "cl-1", dateEffet: "2026-01-01", dateEcheance: "2026-12-31", primeNetteHt: 1000, primeTtc: 1000, ...par, majAt: T });
await inserer("CptActe", { id: "ac-1", contratId: "ct-1", type: "AFFAIRE_NOUVELLE", date: J, ...par });
await inserer("CptActeAttente", { id: "aa-1", contratId: "ct-1", type: "ANNULATION", dateEffet: "2027-01-01", saisie: "{}", importId: "im-1", ...par });
await inserer("CptEcheance", { id: "ec-1", contratId: "ct-1", rang: 1, periodeDebut: "2026-01-01", periodeFin: "2026-12-31", datePrevue: J, primeTtc: 1000, primeHt: 1000, montantDu: 1000, majAt: T });
await inserer("CptReleve", { id: "re-1", importId: "im-1", compteId: "co-1", periode: MOIS, nbLignes: 1, totalCredits: 1000 });
for (const [id, ref] of [["en-1", "CPE-2026-000001"], ["en-2", "CPE-2026-000002"]]) {
  await inserer("CptEncaissement", { id, reference: ref, compteId: "co-1", referenceReleve: ref, dateValeur: J, montant: 1000, typeFlux: "ENCAISSEMENT", statut: "A_RATTACHER", resteARattacher: 1000, ...par, majAt: T });
}
await inserer("CptPaireDoublon", { encaissementAId: "en-1", encaissementBId: "en-2", motif: "essai" });
await inserer("CptTransfertInterne", { id: "tr-1", encaissementSortantId: "en-1", encaissementEntrantId: "en-2", compteSourceId: "co-1", compteCibleId: "co-2", ...par });
await inserer("CptCheque", { id: "ch-1", dateReception: J, numero: "123", tireur: "Essai", montant: 500, ...par, majAt: T });
await inserer("CptRemise", { id: "rm-1", type: "CHEQUES", date: J, compteCaisseId: "co-2", compteBanqueId: "co-1", total: 500, sortieId: "en-1", ...par });
await inserer("CptRemiseLigne", { id: "rl-1", remiseId: "rm-1", encaissementId: "en-2" });
await inserer("CptRattachement", { id: "ra-1", encaissementId: "en-1", echeanceId: "ec-1", montant: 100, methode: "MANUELLE", niveauPreuve: "A_CONFIRMER", justification: "essai", majAt: T });
await inserer("CptAnnulationRattachement", { id: "ar-1", rattachementId: "ra-1", date: J, motif: "annulation d'essai", ...par });
await inserer("CptAlerteControle", { id: "al-1", objet: "ENCAISSEMENT", objetId: "en-1", palier: "RELANCE" });
await inserer("CptRelance", { id: "rc-1", clientId: "cl-1", canal: "SMS", faiteLe: J, ...par });
await inserer("CptPromesse", { id: "ps-1", clientId: "cl-1", montant: 100, datePromise: J, ...par });
await inserer("CptDeclarationTca", { id: "dc-1", reference: "CPD-2026-01", mois: MOIS, montantDu: 10, montantDejaPaye: 0, montantAPayer: 10, nbLignes: 1, declareParId: userId });
await inserer("CptLigneTaxe", { id: "lt-1", origine: "AVANCE", moisDeclaration: MOIS, encaissementId: "en-1", base: 100, taux: "0.0725", montant: 7, ...par });
await inserer("CptCreditTaxe", { id: "cr-1", origine: "TROP_PAYE", declarationId: "dc-1", montant: 5 });
await inserer("CptLigneRemuneration", { id: "lr-1", contratId: "ct-1", echeanceId: "ec-1", partenaireBeneficiaireId: "pa-1", nature: "COMMISSION", conventionId: "cv-1", du: 100, ...par });
await inserer("CptDecisionModeRemuneration", { id: "dm-1", contratId: "ct-1", partenaireId: "pa-1", nature: "COMMISSION", mode: "EN_UNE_FOIS", motif: "décision d'essai", ...par });
await inserer("CptReglementPartenaire", { id: "rg-1", reference: "CPR-2026-000001", partenaireId: "pa-1", nature: "COMMISSION", montant: 10, date: J, mode: "VIREMENT", referenceReglement: "V1", ...par });
await inserer("CptAffectationReglement", { id: "af-1", reglementId: "rg-1", ligneRemunerationId: "lr-1", montant: 10 });
await inserer("CptCompensation", { id: "cm-1", partenaireId: "pa-1", natureSource: "COMMISSION", natureCible: "HONORAIRES", montant: 1, motif: "compensation d'essai", valideeParId: userId });
await inserer("CptAffectationCompensation", { id: "ax-1", compensationId: "cm-1", ligneRemunerationId: "lr-1", montant: 1 });
await inserer("CptAnnulationRemuneration", { id: "an-r1", reglementId: "rg-1", date: J, motif: "annulation d'essai", sansVersement: false, versementEffectue: true, ...par });
await inserer("CptTropVerse", { id: "tv-1", partenaireId: "pa-1", annulationId: "an-r1", montant: 10, date: J, ...par });
await inserer("CptRecuperationTropVerse", { id: "rv-1", tropVerseId: "tv-1", type: "REIMPUTATION", montant: 1, date: J, motif: "réimputation d'essai", nature: "COMMISSION", ...par });
await inserer("CptAffectationReimputation", { id: "ai-1", recuperationId: "rv-1", ligneRemunerationId: "lr-1", montant: 1 });
await inserer("CptTraitementAnomalie", { id: "ta-1", type: "X", cle: "k", fait: "{}", motif: "traitement d'essai", traiteeParId: userId });
await inserer("CptPeriode", { id: "pe-1", mois: "2026-01-01", statut: "CLOTUREE", clotureeParId: userId, clotureeAt: T });
await inserer("CptTacheCloture", { id: "tc-1", periodeId: "pe-1", code: "X", libelle: "essai", etat: "FAIT", reste: 0, bloquante: false, rang: 1 });
await inserer("CptPrimeAcquise", { id: "pq-1", periodeId: "pe-1", contratId: "ct-1", acquise: 1, nonAcquise: 2 });
await inserer("CptSequence", { cle: "CPE-2026", valeur: 2 });
await inserer("CptAudit", { entite: "CptContrat", entiteId: "ct-1", action: "creation", userId });
await db.query("SET session_replication_role = origin");

const vides = [];
for (const t of FAITS) if ((await n(t)) === 0) vides.push(t);
verifier("1. au moins une ligne dans chacune des tables de faits", vides.length === 0, vides.join(", "));
const tables = (await q(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'Cpt%'`)).map((r) => r.tablename).sort();
verifier("1. chaque table Cpt de la base est dans la liste des faits ou des référentiels", JSON.stringify(tables) === JSON.stringify([...FAITS, ...REFERENTIELS, "CptMot", "CptMiseEnService"].sort()), tables.length + " tables");
const avant = await photoReferentiels();
const compterTout = async () => {
  const t = [];
  for (const x of FAITS) t.push(await n(x));
  return JSON.stringify(t);
};
const totalAvant = await compterTout();
const rienEfface = async () => (await compterTout()) === totalAvant && (await n("CptMiseEnService")) === 0;

// ---------- 2. Droits et refus (rejeu direct) ----------
const manifeste = JSON.parse(readFileSync(path.join(FRONTEND, ".next/server/server-reference-manifest.json"), "utf8")).node ?? {};
const idAction = Object.entries(manifeste).find(([, v]) => v.exportedName === "mettreEnServiceCptAction" && /compta\/mise-en-service\/actions/.test(v.filename ?? ""))?.[0];
if (!idAction) throw new Error("Action mettreEnServiceCptAction introuvable dans le manifeste (next build ?).");
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
async function connecter(email) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  await p.goto(`${B}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  await p.close();
  return ctx;
}
async function agir(ctx, args) {
  const rep = await ctx.request.post(`${B}/compta/mise-en-service`, {
    headers: { "Next-Action": idAction, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", origin: B },
    data: JSON.stringify(args),
  });
  const brut = await rep.text();
  const m = /"message":"((?:[^"\\]|\\.)*)"/.exec(brut);
  return { statut: /"status":"(success|error)"/.exec(brut)?.[1] ?? null, message: m ? JSON.parse(`"${m[1]}"`) : brut.slice(0, 120) };
}
const SAUVEGARDE = `${B}/api/compta/mise-en-service/sauvegarde`;
const PHRASE = "METTRE-EN-SERVICE-COMPTA";

const anonyme = await browser.newContext();
verifier("2. sauvegarde sans session : 401", (await anonyme.request.get(SAUVEGARDE, { maxRedirects: 0 })).status() === 401);
const rfcrh = await connecter("compta-rfcrh@simassurances.test");
const direction = await connecter("compta-direction@simassurances.test");
const dg = await connecter("dg@simassurances.test");
for (const [nom, ctx] of [["RFCRH", rfcrh], ["Direction", direction]]) {
  verifier(`2. ${nom} sans cpt.mettre_en_service : sauvegarde 403`, (await ctx.request.get(SAUVEGARDE)).status() === 403);
}
const rep = await dg.request.get(SAUVEGARDE);
const empreinte = rep.headers()["x-backup-sha256"] ?? "";
const sauvegarde = rep.ok() ? JSON.parse(await rep.text()) : null;
verifier("2. DG : sauvegarde 200 avec empreinte SHA-256", rep.status() === 200 && /^[0-9a-f]{64}$/.test(empreinte), String(rep.status()));
verifier("2. la sauvegarde contient les lignes de chaque table de faits et les mots des contrats seulement", FAITS.every((t) => sauvegarde?.tables[t]?.length > 0) && sauvegarde.tables.CptMot.length === 1 && !("CptClient" in sauvegarde.tables));
for (const [nom, ctx] of [["RFCRH", rfcrh], ["Direction", direction]]) {
  const r = await agir(ctx, [PHRASE, empreinte]);
  verifier(`2. ${nom} : mise en service refusée par rejeu direct, avec la bonne empreinte`, r.statut === "error" && r.message === "Action non autorisée.", r.message);
}
{
  const r = await agir(dg, ["mettre-en-service-compta", empreinte]);
  verifier("2. DG : phrase inexacte refusée", r.statut === "error" && r.message.includes(PHRASE), r.message);
  const s = await agir(dg, [PHRASE, "b".repeat(64)]);
  verifier("2. DG : empreinte d'une autre sauvegarde refusée", s.statut === "error" && s.message.includes("ont changé"), s.message);
  await db.query(`INSERT INTO "CptSequence" (cle, valeur) VALUES ('CPR-2026', 1)`);
  const t = await agir(dg, [PHRASE, empreinte]);
  verifier("2. DG : données modifiées depuis la sauvegarde : refusé", t.statut === "error" && t.message.includes("ont changé"), t.message);
  await db.query(`DELETE FROM "CptSequence" WHERE cle = 'CPR-2026'`);
}
verifier("2. après tous ces refus, rien n'est effacé et le module n'est pas en service", await rienEfface());

// ---------- 3. Remise à zéro puis mise en service ----------
const bonne = (await dg.request.get(SAUVEGARDE)).headers()["x-backup-sha256"];
const r = await agir(dg, [PHRASE, bonne]);
verifier("3. DG : remise à zéro et mise en service réussies", r.statut === "success", r.message);
const restes = [];
for (const t of FAITS.filter((t) => t !== "CptAudit")) if ((await n(t)) !== 0) restes.push(t);
verifier("3. toutes les tables de faits sont vides", restes.length === 0, restes.join(", "));
const audit = await q(`SELECT entite, action, "userId" FROM "CptAudit"`);
verifier("3. l'audit ne contient plus que la ligne de la mise en service, au nom du DG", audit.length === 1 && audit[0].action === "mise_en_service", JSON.stringify(audit.map((a) => a.action)));
const marque = await q(`SELECT "sauvegardeSha256", u.email FROM "CptMiseEnService" m JOIN "User" u ON u.id = m."activeeParId"`);
verifier("3. marque de mise en service : DG et empreinte de la sauvegarde", marque.length === 1 && marque[0].email === "dg@simassurances.test" && marque[0].sauvegardeSha256 === bonne);
const apres = await photoReferentiels();
const changes = Object.keys(avant).filter((t) => avant[t] !== apres[t]);
verifier("3. référentiels, paramètres, formats et leurs mots de recherche strictement identiques", changes.length === 0, changes.join(", "));
verifier("3. les mots de recherche des contrats sont retirés", (await n("CptMot", `WHERE entite = 'CONTRAT'`)) === 0);
verifier("3. le fichier déposé effacé est supprimé du disque", !existsSync(path.join(FRONTEND, "uploads", FICHIER)));

// ---------- 4. Après la mise en service : suppression refusée en SQL direct ----------
await db.query(
  `INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "creeParId", "majAt") VALUES ('ct-2','POL-APRES','pr-1','INDIVIDUEL','cl-1','2026-01-01','2026-12-31',1,1,$1,now())`,
  [userId]
);
await db.query(`INSERT INTO "CptSequence" (cle, valeur) VALUES ('CPE-2026', 1)`);
for (const [nom, sql] of [
  ["DELETE d'un contrat", `DELETE FROM "CptContrat" WHERE id = 'ct-2'`],
  ["TRUNCATE des contrats", `TRUNCATE "CptContrat" CASCADE`],
  ["DELETE de l'audit", `DELETE FROM "CptAudit"`],
  ["TRUNCATE de l'audit", `TRUNCATE "CptAudit"`],
  ["DELETE d'un taux de taxe", `DELETE FROM "CptTauxTca" WHERE id = 'tx-1'`],
  ["DELETE d'une séquence", `DELETE FROM "CptSequence"`],
  ["DELETE de la marque de mise en service", `DELETE FROM "CptMiseEnService"`],
  ["TRUNCATE de la marque de mise en service", `TRUNCATE "CptMiseEnService"`],
]) {
  let message = "";
  try {
    await db.query(sql);
  } catch (e) {
    message = e.message;
  }
  verifier(`4. ${nom} refusé`, message.includes("CPT_IMMUABLE"), message.slice(0, 90) || "ACCEPTÉ");
}

// ---------- 5. Seconde mise en service ----------
verifier("5. sauvegarde après mise en service : 409", (await dg.request.get(SAUVEGARDE)).status() === 409);
const seconde = await agir(dg, [PHRASE, bonne]);
verifier("5. seconde mise en service refusée", seconde.statut === "error" && seconde.message.includes("en service depuis"), seconde.message);
verifier("5. rien n'a bougé : une seule marque, le contrat saisi après est là", (await n("CptMiseEnService")) === 1 && (await n("CptContrat")) === 1 && (await n("CptAudit")) === 1);
const apresRfcrh = await agir(rfcrh, [PHRASE, bonne]);
verifier("5. compte sans la permission : toujours « Action non autorisée. »", apresRfcrh.message === "Action non autorisée.", apresRfcrh.message);

await browser.close();
await db.end();
console.log(resultats.join("\n"));
const ko = resultats.filter((x) => x.startsWith("KO")).length;
console.log(`\n${resultats.length - ko}/${resultats.length} contrôles réussis.`);
process.exit(ko ? 1 : 0);
