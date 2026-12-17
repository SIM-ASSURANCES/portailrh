// ".env" de la racine du monorepo chargé AVANT tout autre import (voir `chargerEnv.ts`) : toujours la première ligne.
import "./chargerEnv";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  TABLES_METIER_SURVEILLEES,
  comparerInstantanes,
  construireInstantane,
  type InstantaneDroits,
  type LectureDroits,
} from "../src/instantaneDroitsRh";

/**
 * Instantané des droits Pointage et Congés (fusion des Congés dans le module Pointage, lot 0) — LECTURE SEULE : tout se déroule
 * dans une transaction `SET TRANSACTION READ ONLY` (PostgreSQL refuse toute écriture), puis annulée.
 *
 *   npx tsx prisma/instantane-droits-rh.ts --sortie avant.json
 *   npx tsx prisma/instantane-droits-rh.ts --comparer avant.json apres.json
 *
 * Le fichier ne contient AUCUNE donnée personnelle : noms de rôles, clés de permission, nombres de comptes, identifiants opaques
 * des comptes d'une délégation, comptes et empreintes MD5 des tables métier. Il peut donc être joint à la recette.
 *
 * Mode `--comparer` : n'ouvre aucune base. Code de sortie 0 si aucune différence (droit gagné ou perdu, délégation, donnée
 * touchée) ; 1 sinon. Les changements ATTENDUS de la fusion (module, clés renommées) sont listés à part, sans faire échouer.
 */

function argument(nom: string): string | undefined {
  const i = process.argv.indexOf(nom);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function lireInstantane(fichier: string): InstantaneDroits {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), fichier), "utf-8")) as InstantaneDroits;
}

function comparer() {
  const i = process.argv.indexOf("--comparer");
  const [avantF, apresF] = [process.argv[i + 1], process.argv[i + 2]];
  if (!avantF || !apresF) throw new Error("Usage : --comparer avant.json apres.json");
  const resultat = comparerInstantanes(lireInstantane(avantF), lireInstantane(apresF));
  if (resultat.informations.length) {
    console.log("Changements attendus :");
    for (const l of resultat.informations) console.log(`  - ${l}`);
  }
  if (resultat.differences.length === 0) {
    console.log("Aucune différence de droits, de délégations ni de données métier.");
    return;
  }
  console.log(`${resultat.differences.length} DIFFÉRENCE(S) :`);
  for (const l of resultat.differences) console.log(`  ! ${l}`);
  process.exitCode = 1;
}

async function lire(): Promise<LectureDroits> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL absente.");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const modules = await tx.module.findMany({ select: { key: true, label: true, isActive: true } });
        const permissions = await tx.permission.findMany({ select: { key: true, label: true, module: { select: { key: true } } } });
        const roles = await tx.role.findMany({
          select: {
            name: true,
            estAdmin: true,
            permissions: { select: { permission: { select: { key: true } } } },
            _count: { select: { users: { where: { isActive: true } } } },
          },
        });
        const delegations = await tx.permissionDelegation.findMany({
          select: { donneurId: true, beneficiaireId: true, estActive: true, revokedAt: true, permission: { select: { key: true } } },
        });
        const donnees = [];
        for (const table of TABLES_METIER_SURVEILLEES) {
          // Noms de tables issus d'une liste fixe du code, jamais d'une entrée utilisateur.
          const [ligne] = await tx.$queryRawUnsafe<{ n: number; h: string | null }[]>(
            `SELECT count(*)::int AS n, CASE WHEN count(*) = 0 THEN NULL ELSE md5(string_agg(t::text, '|' ORDER BY t."id")) END AS h FROM "${table}" t`
          );
          donnees.push({ table, lignes: ligne.n, empreinte: ligne.h });
        }
        return {
          modules,
          permissions: permissions.map((p) => ({ key: p.key, label: p.label, moduleKey: p.module.key })),
          roles: roles.map((r) => ({
            name: r.name,
            estAdmin: r.estAdmin,
            nbComptesActifs: r._count.users,
            permissions: r.permissions.map((rp) => rp.permission.key),
          })),
          delegations: delegations.map((d) => ({
            donneurId: d.donneurId,
            beneficiaireId: d.beneficiaireId,
            permissionKey: d.permission.key,
            estActive: d.estActive,
            revokedAt: d.revokedAt,
          })),
          donnees,
        };
      },
      { timeout: 120_000 }
    );
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  if (process.argv.includes("--comparer")) return comparer();
  const sortie = path.resolve(process.cwd(), argument("--sortie") ?? "instantane-droits-rh.json");
  const instantane = construireInstantane(await lire(), new Date().toISOString());
  fs.writeFileSync(sortie, JSON.stringify(instantane, null, 2) + "\n", "utf-8");
  console.log(`Écrit : ${sortie}`);
  console.log(
    `${instantane.permissions.length} permission(s) du périmètre, ${instantane.roles.length} rôle(s), ` +
      `${instantane.delegations.length} délégation(s), modules : ${instantane.modules.map((m) => m.key).join(", ") || "(aucun)"}.`
  );
  for (const d of instantane.donnees) console.log(`  ${d.table.padEnd(24)} ${String(d.lignes).padStart(7)} ligne(s)`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
