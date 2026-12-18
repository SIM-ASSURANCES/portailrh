// Droits du responsable de service (2026-12-18) : `pointage.consulter_equipe` et `pointage.decider_equipe`, sur base JETABLE.
//   1. avec les droits (défaut) : « À décider » et « Mon équipe », aucun écran RH ;
//   2. sans les droits (décochés sur le rôle) : plus d'accès, et les demandes en attente repartent vers la RH ;
//   3. un seul droit à la fois : chacun n'ouvre que SA fonction ;
//   4. recochés : tout revient.
// Variables : E2E_BASE_URL, E2E_DATABASE_URL (base jetable), E2E_CHROMIUM.
import { chromium } from "playwright";
import pg from "pg";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:pw@localhost:56500/e2e";
if (!/e2e|jetable/i.test(DB)) throw new Error("E2E_DATABASE_URL doit viser une base jetable.");
const db = new pg.Client({ connectionString: DB });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const uid = async (email) => (await q(`SELECT id FROM "User" WHERE email = $1`, [email]))[0].id;

const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
async function connecter(email) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(e.message));
  await p.goto(`${B}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  return { ctx, p };
}
/** Une redirection ou un 404 peut s'exécuter après le chargement : on attend que la page se stabilise. */
async function ouvrir(p, chemin) {
  const reponse = await p.goto(`${B}${chemin}`, { waitUntil: "load" });
  await p.waitForTimeout(800);
  const u = new URL(p.url());
  const texte = await p.locator("body").innerText();
  return { statut: reponse.status(), chemin: u.pathname, ouvert: u.pathname === chemin && reponse.status() === 200 && !/404|introuvable/i.test(texte.slice(0, 400)), texte };
}
const menu = async (p) => p.locator("aside nav a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
const titres = async (p) => (await p.locator("aside nav p").allTextContents()).map((x) => x.trim());

const collab = await uid("collaborateur@simassurances.test");
const role = (await q(`SELECT "roleId" FROM "User" WHERE email = 'responsable-commercial@simassurances.test'`))[0].roleId;
const droits = async (cles) => {
  await q(`DELETE FROM "RolePermission" WHERE "roleId" = $1 AND "permissionId" IN (SELECT id FROM "Permission" WHERE key IN ('pointage.consulter_equipe', 'pointage.decider_equipe'))`, [role]);
  for (const cle of cles) await q(`INSERT INTO "RolePermission"("roleId", "permissionId") SELECT $1, id FROM "Permission" WHERE key = $2`, [role, `pointage.${cle}`]);
};

// Données : une justification SOUMISE et un congé en attente du responsable, pour un membre du service Commercial.
const hier = new Date();
hier.setDate(hier.getDate() - 1);
hier.setHours(8, 10, 0, 0);
await q(`INSERT INTO "Pointage"(id, type, source, heure, "heurePrevue", "estRetard", "minutesRetard", "userId") VALUES ('e2e-rd-p', 'ARRIVEE', 'ORDINATEUR', $1, '07:45', true, 25, $2)`, [hier, collab]);
await q(`INSERT INTO "JustificationPointage"(id, "pointageId", statut, motif, "soumiseAt", "updatedAt") VALUES ('e2e-rd-j', 'e2e-rd-p', 'SOUMISE', 'Embouteillage e2e responsable', now(), now())`);
const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
await q(
  `INSERT INTO "DemandeConge"(id, reference, nature, motif, "dateDebut", "dateFin", "nbJoursOuvres", statut, "etapeResponsableRequise", "userId", "creeParId", "updatedAt")
   VALUES ('e2e-rd-c', 'CNG-209912-0002', 'CONGE', 'Congé e2e responsable', $1, $2, 3, 'EN_ATTENTE_RESPONSABLE', true, $3, $3, now())`,
  [jour(30), jour(32), collab]
);

const RH_PAGES = ["/pointage/rh", "/pointage/rh/presence", "/pointage/conges/toutes", "/pointage/conges/saisie-rh"];

/** Ce que voit le responsable avec l'ensemble de droits donné. */
async function etat(numero, libelle, cles, { decide, consulte }) {
  await droits(cles);
  const { ctx, p } = await connecter("responsable-commercial@simassurances.test");
  await ouvrir(p, "/pointage/pointer");
  const m = await menu(p);
  verifier(`${numero}. ${libelle} : menu « À décider » ${decide ? "présent" : "absent"}`, m.includes("/pointage/a-decider") === decide, m.filter((h) => h.startsWith("/pointage")).join(" "));
  verifier(`${numero}. ${libelle} : menu « Mon équipe » ${consulte ? "présent" : "absent"}`, m.includes("/pointage/mon-equipe") === consulte);
  verifier(`${numero}. ${libelle} : bannière « Responsable » ${decide || consulte ? "présente" : "absente"}`, (await titres(p)).includes("Responsable") === (decide || consulte));
  const equipe = await ouvrir(p, "/pointage/mon-equipe");
  verifier(`${numero}. ${libelle} : « Mon équipe » ${consulte ? "s'ouvre" : "introuvable"}`, equipe.ouvert === consulte, `${equipe.statut} ${equipe.chemin}`);
  const file = await ouvrir(p, "/pointage/a-decider");
  verifier(`${numero}. ${libelle} : « À décider » ${decide ? "s'ouvre avec la justification et le congé" : "refusé"}`, decide ? file.ouvert && file.texte.includes("Embouteillage e2e responsable") && file.texte.includes("CNG-209912-0002") : !file.ouvert, `${file.statut} ${file.chemin}`);
  const detail = await ouvrir(p, "/pointage/conges/e2e-rd-c");
  verifier(`${numero}. ${libelle} : détail du congé d'un membre ${decide ? "lisible" : "refusé"}`, (detail.ouvert && detail.texte.includes("CNG-209912-0002")) === decide, `${detail.statut} ${detail.chemin}`);
  for (const h of RH_PAGES) {
    const r = await ouvrir(p, h);
    verifier(`${numero}. ${libelle} : aucun droit RH, ${h} refusé`, !r.ouvert, `${r.statut} ${r.chemin}`);
  }
  await ctx.close();
}

/** La RH voit la justification et le congé dans SA file quand le responsable ne peut pas décider. */
async function fileRH(numero, attendus) {
  const { ctx, p } = await connecter("rh@simassurances.test");
  const file = await ouvrir(p, "/pointage/a-decider");
  verifier(`${numero}. rh@ : justification ${attendus ? "dans" : "hors de"} sa file`, file.texte.includes("Embouteillage e2e responsable") === attendus);
  verifier(`${numero}. rh@ : congé ${attendus ? "dans" : "hors de"} sa file`, file.texte.includes("CNG-209912-0002") === attendus);
  await ctx.close();
}

await etat(1, "deux droits", ["consulter_equipe", "decider_equipe"], { decide: true, consulte: true });
await fileRH(1, false);
await etat(2, "aucun droit", [], { decide: false, consulte: false });
await fileRH(2, true);
await etat(3, "consulter seul", ["consulter_equipe"], { decide: false, consulte: true });
await etat(4, "décider seul", ["decider_equipe"], { decide: true, consulte: false });
await fileRH(4, false);
await etat(5, "droits recochés", ["consulter_equipe", "decider_equipe"], { decide: true, consulte: true });

// Les permissions ne suffisent pas sans désignation : un collaborateur du même rôle, non responsable, ne voit rien.
{
  const { ctx, p } = await connecter("collaborateur@simassurances.test");
  await ouvrir(p, "/pointage/pointer");
  const m = await menu(p);
  verifier("6. non désigné, mêmes droits : ni « À décider » ni « Mon équipe »", !m.includes("/pointage/a-decider") && !m.includes("/pointage/mon-equipe"));
  verifier("6. non désigné : « Mon équipe » introuvable", !(await ouvrir(p, "/pointage/mon-equipe")).ouvert);
  await ctx.close();
}

// La section se trouve sur la carte des rôles, et la permission n'est pas proposée à la délégation.
{
  const { ctx, p } = await connecter("admin@simassurances.test");
  await ouvrir(p, "/admin/roles");
  const corps = await p.locator("main").evaluate((e) => e.textContent ?? "");
  for (const lib of ["Responsable de service : consulter son équipe", "Responsable de service : décider les justifications et les congés de son équipe"]) {
    verifier(`7. /admin/roles propose « ${lib} »`, corps.includes(lib));
  }
  await ctx.close();
}
{
  const { ctx, p } = await connecter("finance@simassurances.test");
  await ouvrir(p, "/delegations");
  verifier("7. /delegations ne propose pas les droits de responsable", !(await p.content()).includes("Responsable de service"));
  await ctx.close();
}

verifier("aucune erreur JavaScript non interceptée", erreursJs.length === 0, erreursJs.slice(0, 3).join(" | "));
await browser.close();
await db.end();
console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`${resultats.length - ko}/${resultats.length} contrôles réussis`);
process.exit(ko ? 1 : 0);
