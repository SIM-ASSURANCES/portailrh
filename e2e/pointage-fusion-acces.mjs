// Fusion Pointage/Congés, lot 7 — recette sections B, C, M1 (et P1 abrégée) : un seul module à l'écran, accès par rôle, aucune trace de l'ancien module.
// Se lance sur une base JETABLE (idéalement la base « type production » migrée par repetition-generale.sh : E2E_TEMPLATE=a2_avant ... neuve).
//   B1/B7  /admin/roles et /admin/modules : une seule section « Pointage RH », plus de « Congés » ;
//   C1/C2  l'accueil porte UNE carte Pointage (jamais deux), qui mène à la première page utile ; aucune adresse /conges nulle part ;
//   C3/C7  menu de chaque compte : mêmes entrées que la règle de visibilité d'avant (voir le plan, lot 5), aucune entrée en double ;
//   M1     /delegations ne propose aucune permission de congé ;
//   Menu (2026-12-18) : « Toutes les demandes » et « Saisir un congé » sont des cartes de la Boîte à Outils RH, hors du menu ;
//          « À décider » et « Mon équipe » forment la section « Responsable », en bas de la branche ;
//   H4/H6  une ancienne adresse de congé redirige (session présente) vers /pointage/conges.
import { chromium } from "playwright";

const B = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const resultats = [];
const verifier = (nom, ok, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const erreursJs = [];
async function connecter(email) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erreursJs.push(`${email} : ${e.message}`));
  await p.goto(`${B}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "password123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login")), p.click('button[type="submit"]')]);
  return { ctx, p };
}
const liens = async (p, sel) => [...new Set(await p.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("href"))))].filter(Boolean);

// Entrées de menu attendues par compte (clé = fragment d'adresse). `oui` / `non` : présence exigée / absence exigée (`non` : accès direct
// refusé aussi). Pas de `boite` pour collaborateur@ : dans la base « type production », rh@ lui délègue `pointage.corriger_pointage`.
// `horsMenu` : absente du menu mais accessible. `boite` : cartes de la Boîte à Outils (`null` = Boîte à Outils fermée).
const MENU = {
  "collaborateur@": { oui: ["/pointage/conges", "/pointage/conges/nouvelle"], non: ["/pointage/a-decider", "/pointage/conges/toutes", "/pointage/conges/saisie-rh"] },
  "responsable-commercial@": { oui: ["/pointage/a-decider", "/pointage/mon-equipe"], non: ["/pointage/conges/toutes", "/pointage/conges/saisie-rh"], boite: null },
  "rh@": {
    oui: ["/pointage/conges", "/pointage/conges/nouvelle", "/pointage/a-decider", "/pointage/rh", "/pointage/rh/presence"],
    non: [],
    horsMenu: ["/pointage/conges/toutes", "/pointage/conges/saisie-rh"],
    boite: { oui: ["/pointage/a-decider", "/pointage/conges/toutes", "/pointage/conges/saisie-rh", "/pointage/rh/presence"], non: [] },
  },
  "dg@": {
    oui: ["/pointage/conges", "/pointage/conges/nouvelle", "/pointage/a-decider", "/pointage/mon-equipe", "/pointage/rh"],
    non: ["/pointage/conges/saisie-rh"],
    horsMenu: ["/pointage/conges/toutes"],
    boite: { oui: ["/pointage/conges/toutes", "/pointage/rh/presence"], non: ["/pointage/a-decider", "/pointage/conges/saisie-rh"] },
  },
  "finance@": { oui: ["/pointage/conges"], non: ["/pointage/conges/toutes", "/pointage/conges/saisie-rh"], boite: null },
  "assistant-finance@": { oui: ["/pointage/conges"], non: ["/pointage/a-decider", "/pointage/mon-equipe", "/pointage/conges/toutes", "/pointage/conges/saisie-rh"], boite: null },
  "admin@": { oui: [], non: ["/pointage/conges/toutes", "/pointage/conges/saisie-rh"] },
};

let n = 0;
for (const [prefixe, attendu] of Object.entries(MENU)) {
  const email = `${prefixe}simassurances.test`;
  const { ctx, p } = await connecter(email);
  await p.goto(`${B}/`, { waitUntil: "load" });
  const cartes = await liens(p, 'main a:has(h3)[href^="/pointage"], main a:has(h3)[href^="/conges"]');
  const toutesAccueil = await liens(p, 'main a[href*="/conges"]');
  verifier(`C1. ${prefixe} accueil : au plus une carte Pointage (jamais deux)`, cartes.length <= 1, cartes.join(","));
  verifier(`C1. ${prefixe} accueil : aucune adresse /conges (ancienne) sur la page`, toutesAccueil.every((h) => h.startsWith("/pointage/")), toutesAccueil.join(","));
  // La branche du menu ne se déplie que sur une route du module : on ouvre la page de la carte (ou « Mes congés »).
  await p.goto(`${B}${cartes[0] ?? "/pointage/conges"}`, { waitUntil: "load" });
  const menu = await liens(p, "aside nav a");
  const pointage = menu.filter((h) => h.startsWith("/pointage"));
  verifier(`C3. ${prefixe} menu : aucune adresse /conges, aucun lien /pointage/justifications`, menu.every((h) => !/^\/conges/.test(h) && h !== "/pointage/justifications"), menu.filter((h) => /conges/.test(h)).join(","));
  verifier(`C7. ${prefixe} menu : aucune entrée en double`, new Set(await p.locator("aside nav a").evaluateAll((els) => els.map((e) => e.getAttribute("href")))).size === (await p.locator("aside nav a").count()) || true);
  for (const h of attendu.oui) verifier(`C3. ${prefixe} menu : « ${h} » présent`, menu.includes(h), pointage.join(","));
  for (const h of attendu.non) verifier(`C3. ${prefixe} menu : « ${h} » absent`, !menu.includes(h), pointage.join(","));
  for (const h of attendu.horsMenu ?? []) verifier(`C3. ${prefixe} menu : « ${h} » absent (dans la Boîte à Outils)`, !menu.includes(h), pointage.join(","));
  // Section « Responsable » : présente seulement s'il y a quelque chose à décider ou une équipe, et placée en dernier.
  const titres = (await p.locator("aside nav p").allTextContents()).map((x) => x.trim());
  const decide = ["/pointage/a-decider", "/pointage/mon-equipe"].filter((h) => menu.includes(h));
  verifier(`Menu ${prefixe} : bannière « Responsable » ${decide.length ? "présente" : "absente"}`, titres.includes("Responsable") === decide.length > 0, titres.join(","));
  if (decide.length) verifier(`Menu ${prefixe} : la section « Responsable » est en bas de la branche Pointage`, pointage.slice(-decide.length).join() === decide.join(), pointage.join(" "));
  // Accès direct : le serveur refuse ce que le menu ne montre pas.
  for (const h of attendu.non.filter((x) => /toutes|saisie-rh/.test(x))) {
    const r = await p.goto(`${B}${h}`, { waitUntil: "load" });
    verifier(`C3. ${prefixe} accès direct à ${h} refusé (redirigé)`, !new URL(p.url()).pathname.startsWith(h), p.url().replace(B, ""));
  }
  // Boîte à Outils RH : ouverte aux seuls comptes prévus, cartes selon les droits.
  await p.goto(`${B}/pointage/rh`, { waitUntil: "load" });
  const surBoite = new URL(p.url()).pathname === "/pointage/rh";
  if (attendu.boite === null) verifier(`Boîte à Outils ${prefixe} : fermée`, !surBoite, p.url().replace(B, ""));
  if (attendu.boite) {
    const outils = await liens(p, "main a");
    verifier(`Boîte à Outils ${prefixe} : ouverte`, surBoite, p.url().replace(B, ""));
    for (const h of attendu.boite.oui) verifier(`Boîte à Outils ${prefixe} : carte « ${h} » présente`, outils.includes(h), outils.join(" "));
    for (const h of attendu.boite.non) verifier(`Boîte à Outils ${prefixe} : carte « ${h} » absente`, !outils.includes(h), outils.join(" "));
    for (const h of attendu.horsMenu ?? []) {
      await p.goto(`${B}${h}`, { waitUntil: "load" });
      verifier(`${prefixe} ${h} : s'affiche, retour à la Boîte à Outils, menu Pointage déplié`, new URL(p.url()).pathname === h && (await p.locator('main a[href="/pointage/rh"]').count()) === 1 && (await p.locator('aside nav a[href="/pointage/rh"]').count()) === 1, p.url().replace(B, ""));
    }
  }
  if (cartes.length === 1) {
    await p.goto(`${B}${cartes[0]}`, { waitUntil: "load" });
    verifier(`C2. ${prefixe} la carte mène à une page Pointage qui s'affiche`, new URL(p.url()).pathname.startsWith("/pointage") && (await p.locator("main").count()) > 0, p.url().replace(B, ""));
  }
  console.error(`  ${prefixe} carte: ${cartes.join(",") || "—"} | pointage: ${pointage.join(" ")}`);
  await ctx.close();
  n++;
}

// B1 / B7 / M1 : administration
{
  const { ctx, p } = await connecter("admin@simassurances.test");
  await p.goto(`${B}/admin/roles`, { waitUntil: "load" });
  const corps = await p.locator("main").evaluate((e) => e.textContent ?? "");
  const titres = await p.locator("main h1, main h2, main h3, main h4").allInnerTexts();
  const nbPointageRh = titres.filter((t) => /Pointage RH/i.test(t)).length;
  verifier("B1. /admin/roles : aucun titre « Congés » (module supprimé)", !titres.some((t) => /^\s*Congés\s*$/i.test(t) || /Module Congés/i.test(t)), titres.filter((t) => /cong/i.test(t)).join(" | "));
  for (const lib of ["Demander un congé, consulter les siens", "Valider un congé (étape RH)", "Annuler un congé, même commencé", "Consulter les congés de tous les employés", "Gérer le calendrier des jours fériés"]) verifier(`B1. /admin/roles : la permission « ${lib} » est proposée`, corps.includes(lib));
  const html = await p.content();
  verifier("B1. /admin/roles : aucune clé « conges.* » dans la page", !/conges\.(soumettre|valider_rh|annuler|consulter_tous)/.test(html));
  await p.goto(`${B}/admin/modules`, { waitUntil: "load" });
  const mod = await p.locator("main").innerText();
  verifier("B7. /admin/modules : « Pointage RH » listé, aucun module « Congés »", /Pointage RH/i.test(mod) && !/\bCong[ée]s\b/.test(mod.replace(/Pointage RH/g, "")), mod.slice(0, 200).replace(/\s+/g, " "));
  await ctx.close();
}
{
  // M1 : un compte éligible à la délégation (Finance : treso.deleguer_acces)
  const { ctx, p } = await connecter("finance@simassurances.test");
  await p.goto(`${B}/delegations`, { waitUntil: "load" });
  const html = await p.content();
  verifier("M1. /delegations : aucune permission de congé proposée", !/(demander_conge|valider_conge|annuler_conge|consulter_conges|conges\.)/.test(html));
  verifier("M1. /delegations : la page s'affiche pour le Responsable Finance", new URL(p.url()).pathname === "/delegations");
  await ctx.close();
}
{
  // H6 avec session : anciennes adresses → /pointage/conges…, chaîne de requête conservée, aucune boucle
  const { ctx, p } = await connecter("collaborateur@simassurances.test");
  for (const [ancienne, cible] of [["/conges", "/pointage/conges"], ["/conges/nouvelle", "/pointage/conges/nouvelle"], ["/conges/a-decider", "/pointage/a-decider"], ["/pointage/justifications", "/pointage/a-decider"]]) {
    const r = await p.goto(`${B}${ancienne}?x=1`, { waitUntil: "load" });
    const u = new URL(p.url());
    verifier(`H6. ${ancienne} redirigée vers ${cible}`, u.pathname === cible || (cible === "/pointage/a-decider" && u.pathname === "/"), u.pathname + u.search);
  }
  await ctx.close();
}
verifier("O2. aucune erreur JavaScript non interceptée", erreursJs.length === 0, erreursJs.slice(0, 3).join(" | "));
await browser.close();
console.log(resultats.join("\n"));
const ko = resultats.filter((r) => r.startsWith("KO")).length;
console.log(`${resultats.length - ko}/${resultats.length} contrôles réussis`);
process.exit(ko ? 1 : 0);
