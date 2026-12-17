import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — module JavaScript sans déclaration, lu par next.config.ts
import { REDIRECTIONS_POINTAGE } from "../../frontend/redirections-pointage.mjs";
import { ROUTE_A_DECIDER, ROUTE_CONGES, ROUTES_CONGES, routeConge, routeCongeModifier, routeCongesToutes, routeExportConges } from "./pointageRoutes";

// Fusion Pointage/Congés, lot 4 : toutes les adresses du module sont centralisées, les anciennes adresses redirigent.

interface Redirection {
  source: string;
  destination: string;
  permanent: boolean;
}
const redirections = REDIRECTIONS_POINTAGE as Redirection[];

/** Même sémantique que Next.js pour les deux formes utilisées : `/chemin` exact et `/chemin/:param*`. */
function rediriger(adresse: string): string | null {
  for (const r of redirections) {
    const joker = r.source.endsWith("/:path*");
    const base = joker ? r.source.slice(0, -"/:path*".length) : r.source;
    if (adresse === base) return joker ? r.destination.replace("/:path*", "") : r.destination;
    if (joker && adresse.startsWith(`${base}/`)) return r.destination.replace(":path*", adresse.slice(base.length + 1));
  }
  return null;
}

describe("adresses du module Pointage (congés compris)", () => {
  it("les écrans de congés sont sous /pointage/conges, l'export sous /api/pointage/conges, la file de décision est la file unifiée", () => {
    expect(ROUTE_CONGES).toBe("/pointage/conges");
    expect(ROUTE_A_DECIDER).toBe("/pointage/a-decider");
    expect(ROUTES_CONGES.aDecider).toBe(ROUTE_A_DECIDER);
    for (const [nom, adresse] of Object.entries(ROUTES_CONGES)) {
      if (nom === "aDecider") continue;
      expect(adresse.startsWith(nom === "export" ? "/api/pointage/conges/" : "/pointage/conges"), nom).toBe(true);
    }
    expect(routeConge("abc")).toBe("/pointage/conges/abc");
    expect(routeCongeModifier("abc")).toBe("/pointage/conges/abc/modifier");
    expect(routeCongesToutes()).toBe("/pointage/conges/toutes");
    expect(routeCongesToutes("onglet=toutes&page=2")).toBe("/pointage/conges/toutes?onglet=toutes&page=2");
    expect(routeExportConges()).toBe("/api/pointage/conges/export");
    expect(routeExportConges("statut=VALIDEE")).toBe("/api/pointage/conges/export?statut=VALIDEE");
  });
});

describe("redirections des anciennes adresses (une par une)", () => {
  it("toutes sont permanentes", () => {
    expect(redirections.length).toBeGreaterThan(0);
    for (const r of redirections) expect(r.permanent, r.source).toBe(true);
  });

  it.each([
    ["/conges", ROUTES_CONGES.mesConges],
    ["/conges/nouvelle", ROUTES_CONGES.nouvelle],
    ["/conges/a-decider", ROUTE_A_DECIDER],
    ["/pointage/conges/a-decider", ROUTE_A_DECIDER],
    ["/pointage/justifications", ROUTE_A_DECIDER],
    ["/conges/toutes", ROUTES_CONGES.toutes],
    ["/conges/saisie-rh", ROUTES_CONGES.saisieRH],
    ["/conges/cm9abc123", routeConge("cm9abc123")],
    ["/conges/cm9abc123/modifier", routeCongeModifier("cm9abc123")],
    ["/api/conges/export", ROUTES_CONGES.export],
  ])("%s → %s", (ancienne, nouvelle) => {
    expect(rediriger(ancienne)).toBe(nouvelle);
  });

  it("les adresses du Pointage d'origine ne sont jamais redirigées (le QR code imprimé reste valable)", () => {
    for (const a of ["/pointage", "/pointage/pointer", "/pointage/qr", "/pointage/historique", ROUTE_A_DECIDER, "/pointage/mon-equipe", "/pointage/rh/presence", "/pointage/justifier/abc", "/api/pointage/stream", "/api/pointage/rh/reporting/export"]) {
      expect(rediriger(a), a).toBeNull();
    }
  });

  it("un préfixe voisin n'est pas redirigé ; aucune boucle (la destination n'est jamais elle-même redirigée)", () => {
    expect(rediriger("/congesx")).toBeNull();
    for (const a of ["/conges", "/conges/a-decider", "/conges/x/modifier", "/api/conges/export", "/pointage/conges/a-decider", "/pointage/justifications"]) {
      expect(rediriger(rediriger(a)!), a).toBeNull();
    }
  });
});

describe("aucune adresse /conges écrite à la main", () => {
  const racine = path.resolve(__dirname, "../..");
  const parcourir = (dossier: string): string[] =>
    readdirSync(dossier).flatMap((nom) => {
      const chemin = path.join(dossier, nom);
      if (nom === "node_modules" || nom === ".next" || nom === "generated") return [];
      if (statSync(chemin).isDirectory()) return parcourir(chemin);
      return /\.(ts|tsx)$/.test(nom) && !/\.test\.ts$/.test(nom) ? [chemin] : [];
    });

  it("ni /conges ni /api/conges dans une chaîne du code (hors tests et redirections), ni lien /conges", () => {
    const fautes: string[] = [];
    for (const f of [...parcourir(path.join(racine, "frontend/src")), ...parcourir(path.join(racine, "backend/src"))]) {
      const texte = readFileSync(f, "utf8");
      // Chaînes ou gabarits dont le contenu commence par /conges ou /api/conges (les commentaires ne comptent pas).
      for (const m of texte.matchAll(/["'`](\/conges(?:\/[^"'`]*)?|\/api\/conges[^"'`]*)["'`]/g)) {
        // Le préfixe de la liste blanche de retour après connexion cite /conges volontairement.
        if (path.basename(f) === "cheminRetour.ts") continue;
        fautes.push(`${path.relative(racine, f)} : ${m[1]}`);
      }
    }
    expect(fautes).toEqual([]);
  });

  it("les dossiers d'écrans et d'API de congés sont sous pointage/", () => {
    const dashboard = path.join(racine, "frontend/src/app/(dashboard)");
    expect(statSync(path.join(dashboard, "pointage/conges")).isDirectory()).toBe(true);
    expect(() => statSync(path.join(dashboard, "conges"))).toThrow();
    expect(statSync(path.join(racine, "frontend/src/app/api/pointage/conges/export/route.ts")).isFile()).toBe(true);
    expect(() => statSync(path.join(racine, "frontend/src/app/api/conges"))).toThrow();
  });
});
