// Remise à zéro et mise en service de Gestion Compta (GC-11 11e, docs/compta-conception.md §8, registre C-117 à C-120).
//
// UNE seule opération, à usage unique : les données de FAITS saisies avant la mise en service sont effacées, puis la ligne
// `CptMiseEnService` est posée, dans la MÊME transaction. Dès qu'elle existe, les triggers du module interdisent suppression et
// TRUNCATE, et cette opération n'est plus possible. Les référentiels et le paramétrage ne sont jamais vidés.
//
// Le vidage se fait par un SEUL `TRUNCATE` de toutes les tables de faits, sans CASCADE : les tables d'ajout seul interdisent la
// suppression ligne par ligne (même avant la mise en service), et une table vidée avec toutes celles qui la référencent passe les
// clés étrangères. Sans CASCADE, un oubli dans la liste fait échouer l'opération au lieu de vider une table non voulue.
//
// Intégrité : sauvegarde JSON des lignes effacées avec empreinte SHA-256 ; la mise en service verrouille les tables, relit les
// mêmes lignes et s'arrête si l'empreinte a changé depuis la sauvegarde. Les fichiers déposés ne sont pas dans la sauvegarde.
//
// Module indépendant (mécanisme refait ici, aucun import d'un autre module métier).

import { createHash } from "node:crypto";

import { ecrireAudit } from "./cptAudit";
import { CPT_PERMISSION_MISE_EN_SERVICE } from "./cptPermissions";
import type { Prisma, PrismaClient } from "./generated/prisma/client";

export const PERMISSION_MISE_EN_SERVICE_CPT = CPT_PERMISSION_MISE_EN_SERVICE.key;
export const CONFIRMATION_MISE_EN_SERVICE_CPT = "METTRE-EN-SERVICE-COMPTA";

/** Tables de faits, vidées par la remise à zéro (enfants avant parents, pour la lecture : le TRUNCATE les prend ensemble). */
export const TABLES_REMISE_A_ZERO_CPT = [
  "CptPrimeAcquise",
  "CptTacheCloture",
  "CptPeriode",
  "CptTraitementAnomalie",
  "CptPaireDoublon",
  "CptAffectationReimputation",
  "CptRecuperationTropVerse",
  "CptTropVerse",
  "CptAnnulationRemuneration",
  "CptAffectationCompensation",
  "CptCompensation",
  "CptAffectationReglement",
  "CptReglementPartenaire",
  "CptDecisionModeRemuneration",
  "CptLigneRemuneration",
  "CptCreditTaxe",
  "CptLigneTaxe",
  "CptDeclarationTca",
  "CptPromesse",
  "CptRelance",
  "CptAlerteControle",
  "CptAnnulationRattachement",
  "CptRattachement",
  "CptRemiseLigne",
  "CptRemise",
  "CptCheque",
  "CptTransfertInterne",
  "CptEncaissement",
  "CptReleve",
  "CptEcheance",
  "CptActeAttente",
  "CptActe",
  "CptContrat",
  "CptAnomalie",
  "CptImport",
  "CptPieceJointe",
  "CptSequence",
  "CptAudit",
] as const;

/** Référentiels et paramétrage : JAMAIS vidés. */
export const TABLES_CONSERVEES_CPT = [
  "CptPartenaire",
  "CptClient",
  "CptProduit",
  "CptTauxTca",
  "CptConvention",
  "CptCompte",
  "CptFormatImport",
  "CptParametre",
  "CptMiseEnService",
] as const;

/** Index de recherche : seules les lignes des contrats (effacés) sont retirées, celles des référentiels restent. */
export const TABLE_PARTIELLE_CPT = { table: "CptMot", entiteEffacee: "CONTRAT" } as const;

export const LIBELLES_TABLES_CONSERVEES_CPT: Record<(typeof TABLES_CONSERVEES_CPT)[number], string> = {
  CptPartenaire: "Partenaires",
  CptClient: "Clients",
  CptProduit: "Produits",
  CptTauxTca: "Taux de taxe",
  CptConvention: "Conventions de rémunération",
  CptCompte: "Comptes d'encaissement",
  CptFormatImport: "Formats d'import",
  CptParametre: "Paramètres",
  CptMiseEnService: "Marque de mise en service",
};

export class CptMiseEnServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CptMiseEnServiceError";
  }
}

export function messageDejaEnServiceCpt(activeeAt: Date, par: string): string {
  const le = activeeAt.toLocaleDateString("fr-FR", { timeZone: "Africa/Abidjan" });
  return `Gestion Compta est en service depuis le ${le} (${par}) : la remise à zéro et la mise en service ne sont plus possibles.`;
}

type CptDb = PrismaClient | Prisma.TransactionClient;

export interface InfoMiseEnServiceCpt {
  activeeAt: Date;
  par: string;
  sauvegardeSha256: string;
}

export async function lireMiseEnServiceCpt(db: CptDb): Promise<InfoMiseEnServiceCpt | null> {
  const ligne = await db.cptMiseEnService.findFirst({ include: { activeePar: { select: { fullName: true } } } });
  return ligne ? { activeeAt: ligne.activeeAt, par: ligne.activeePar.fullName, sauvegardeSha256: ligne.sauvegardeSha256 } : null;
}

async function exigerPasEnService(db: CptDb) {
  const info = await lireMiseEnServiceCpt(db);
  if (info) throw new CptMiseEnServiceError(messageDejaEnServiceCpt(info.activeeAt, info.par));
}

/** Droit relu en base sur le RÔLE d'un compte actif (le module n'est pas délégable) : la couche base ne croit pas l'appelant. */
async function exigerDroit(db: CptDb, userId: string) {
  const n = await db.user.count({
    where: { id: userId, isActive: true, role: { permissions: { some: { permission: { key: PERMISSION_MISE_EN_SERVICE_CPT } } } } },
  });
  if (n === 0) throw new CptMiseEnServiceError("Action non autorisée.");
}

/** Lignes qui seront effacées, en texte JSON écrit par PostgreSQL (montants et grands entiers sans perte), dans un ordre stable. */
async function lireLignesAEffacer(db: CptDb): Promise<Record<string, string[]>> {
  const jeux: Record<string, string[]> = {};
  for (const table of TABLES_REMISE_A_ZERO_CPT) {
    const lignes = await db.$queryRawUnsafe<{ ligne: string }[]>(`SELECT to_jsonb(t)::text AS ligne FROM "${table}" t ORDER BY 1`);
    jeux[table] = lignes.map((l) => l.ligne);
  }
  const mots = await db.$queryRawUnsafe<{ ligne: string }[]>(
    `SELECT to_jsonb(t)::text AS ligne FROM "${TABLE_PARTIELLE_CPT.table}" t WHERE t."entite" = '${TABLE_PARTIELLE_CPT.entiteEffacee}' ORDER BY 1`
  );
  jeux[TABLE_PARTIELLE_CPT.table] = mots.map((l) => l.ligne);
  return jeux;
}

export function empreinteSauvegardeCpt(jeux: Record<string, string[]>): string {
  const h = createHash("sha256");
  for (const table of Object.keys(jeux).sort()) {
    h.update(`${table}:${jeux[table].length}\n`);
    for (const ligne of jeux[table]) h.update(`${ligne}\n`);
  }
  return h.digest("hex");
}

export function decompteSauvegardeCpt(jeux: Record<string, string[]>): Record<string, number> {
  return Object.fromEntries(Object.entries(jeux).map(([table, lignes]) => [table, lignes.length]));
}

/** Décompte affiché avant la sauvegarde : ce qui sera effacé et ce qui sera gardé. Lecture seule. */
export async function simulerRemiseAZeroCpt(db: CptDb) {
  const compter = async (sql: string) => Number((await db.$queryRawUnsafe<{ n: bigint }[]>(sql))[0].n);
  const effacees: { table: string; lignes: number }[] = [];
  for (const table of TABLES_REMISE_A_ZERO_CPT) effacees.push({ table, lignes: await compter(`SELECT count(*) AS n FROM "${table}"`) });
  const conservees: { table: (typeof TABLES_CONSERVEES_CPT)[number]; lignes: number }[] = [];
  for (const table of TABLES_CONSERVEES_CPT) conservees.push({ table, lignes: await compter(`SELECT count(*) AS n FROM "${table}"`) });
  return { effacees, conservees };
}

export async function genererSauvegardeCpt(db: PrismaClient, userId: string, maintenant: Date = new Date()) {
  await exigerDroit(db, userId);
  await exigerPasEnService(db);
  // Lecture cohérente : toutes les tables vues au même instant.
  const jeux = await db.$transaction((tx) => lireLignesAEffacer(tx), { isolationLevel: "RepeatableRead", timeout: 120_000, maxWait: 10_000 });
  const empreinte = empreinteSauvegardeCpt(jeux);
  const decompte = decompteSauvegardeCpt(jeux);
  const meta = {
    type: "sauvegarde-avant-mise-en-service-gestion-compta",
    generueeAt: maintenant.toISOString(),
    generueePar: userId,
    empreinteSha256: empreinte,
    decompte,
    note: "Lignes que la remise à zéro efface. Les référentiels n'y sont pas (ils sont conservés) et les fichiers déposés non plus.",
  };
  const tables = Object.entries(jeux)
    .map(([table, lignes]) => `${JSON.stringify(table)}:[${lignes.join(",")}]`)
    .join(",");
  return { contenu: `{"meta":${JSON.stringify(meta)},"tables":{${tables}}}`, empreinte, decompte };
}

/**
 * Remise à zéro PUIS mise en service, en une seule transaction (tout ou rien). Refus : droit absent, phrase inexacte, module déjà
 * en service, ou données modifiées depuis la sauvegarde. Renvoie les fichiers déposés dont la ligne a été effacée : l'appelant les
 * supprime du disque APRÈS la validation.
 */
export async function mettreEnServiceCpt(
  db: PrismaClient,
  params: { userId: string; confirmation: string; sauvegardeSha256: string; ip?: string | null }
): Promise<{ decompte: Record<string, number>; fichiers: string[] }> {
  await exigerDroit(db, params.userId);
  if (params.confirmation !== CONFIRMATION_MISE_EN_SERVICE_CPT) {
    throw new CptMiseEnServiceError(`Saisissez exactement « ${CONFIRMATION_MISE_EN_SERVICE_CPT} » pour confirmer.`);
  }
  if (!/^[0-9a-f]{64}$/.test(params.sauvegardeSha256)) {
    throw new CptMiseEnServiceError("Téléchargez d'abord la sauvegarde.");
  }
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cpt:mise_en_service'))`;
      await exigerPasEnService(tx);
      // Verrou AVANT la relecture : aucune écriture ne peut s'intercaler entre le contrôle de l'empreinte et le TRUNCATE.
      const tables = TABLES_REMISE_A_ZERO_CPT.map((t) => `"${t}"`).join(", ");
      await tx.$executeRawUnsafe(`LOCK TABLE ${tables}, "${TABLE_PARTIELLE_CPT.table}" IN ACCESS EXCLUSIVE MODE`);
      const jeux = await lireLignesAEffacer(tx);
      if (empreinteSauvegardeCpt(jeux) !== params.sauvegardeSha256) {
        throw new CptMiseEnServiceError("Les données ont changé depuis la sauvegarde : téléchargez-en une nouvelle puis recommencez.");
      }
      const fichiers = (await tx.cptPieceJointe.findMany({ select: { url: true } })).map((p) => p.url);

      await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY`);
      await tx.$executeRawUnsafe(`DELETE FROM "${TABLE_PARTIELLE_CPT.table}" WHERE "entite" = '${TABLE_PARTIELLE_CPT.entiteEffacee}'`);

      // La marque de mise en service APRÈS le vidage : à partir d'elle, les triggers interdisent suppression et TRUNCATE.
      await tx.cptMiseEnService.create({ data: { activeeParId: params.userId, sauvegardeSha256: params.sauvegardeSha256 } });
      const decompte = decompteSauvegardeCpt(jeux);
      await ecrireAudit(tx, {
        entite: "CptMiseEnService",
        entiteId: "1",
        action: "mise_en_service",
        apres: { decompte, sauvegardeSha256: params.sauvegardeSha256 },
        userId: params.userId,
        ip: params.ip ?? null,
      });
      return { decompte, fichiers };
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
}
