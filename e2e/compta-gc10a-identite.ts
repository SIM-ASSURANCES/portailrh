// Gestion Compta, GC-10 10a-d — les détections accélérées donnent EXACTEMENT le calcul direct. Base JETABLE et fraîche, migrations
// appliquées (voir compta-gc1a-schema.sh, étape 25). Données 100 % synthétiques.
//  1. doubles comptages : la table de paires inscrite par la base = le calcul direct sur tous les encaissements, avant et après les
//     changements (part « pas une prime », ligne devenue virement, nouvelle ligne, deux créations simultanées) ;
//  2. contrats déclarés payés sans encaissement : la requête groupée = le filtre du contrôle hebdomadaire, filtre par filtre ;
//  3. unicité du couple (C-95) : des milliers de rattachements créés dans une transaction (aucun verrou consultatif par ligne).
import { prisma } from "../backend/src/prisma";
import { lireFiltresAnomaliesCpt } from "../backend/src/cptDetection";
import { doublesComptagesCpt, doublesComptagesDirectsCpt, sqlContratsSansEncaissementCpt } from "../backend/src/cptDetectionDb";
import { contratsSansEncaissementWhere } from "../backend/src/cptSuiviHebdoDb";

if (!/compta|e2e/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable.");
const resultats: string[] = [];
const verifier = (nom: string, ok: boolean, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const jour = (j: string) => new Date(`${j}T00:00:00.000Z`);
/** Générateur reproductible. */
let graine = 7;
const alea = (n: number) => {
  graine = (graine * 48271) % 2147483647;
  return graine % n;
};

async function main() {
  const role = await prisma.role.create({ data: { name: "Rôle d'essai identité" } });
  const u = await prisma.user.create({ data: { fullName: "Identité", email: "compta-gc10-id@simassurances.test", roleId: role.id } });
  const comptes = [];
  for (const [id, type] of [["i-bni", "BANQUE"], ["i-wave", "WAVE_BUSINESS"], ["i-sgci", "BANQUE"], ["i-caisse", "CAISSE"]] as const) {
    comptes.push(await prisma.cptCompte.create({ data: { id, libelle: id, type } }));
  }
  let n = 0;
  const prises = new Set<string>();
  const encaissement = (p: { compte?: string; montant?: number; date?: string } = {}) => {
    const i = ++n;
    const montant = p.montant ?? 1000 + alea(4) * 500;
    const compteId = p.compte ?? comptes[alea(4)].id;
    // Une même référence de relevé sur deux comptes (l'indice cherché), jamais deux fois sur le même (RG-04).
    const partagee = `PARTAGE-${alea(10)}`;
    const referenceReleve = alea(5) === 0 && !prises.has(`${compteId}|${partagee}`) ? partagee : `R-${i}`;
    prises.add(`${compteId}|${referenceReleve}`);
    return {
      id: `i-en${i}`,
      reference: `CPE-2026-${700000 + i}`,
      compteId,
      referenceReleve,
      dateValeur: jour(p.date ?? `2026-03-0${1 + alea(6)}`),
      montant,
      typeFlux: "ENCAISSEMENT" as const,
      resteARattacher: montant,
      payeur: alea(3) === 0 ? `Payeur ${alea(8)}` : null,
      telephone: alea(3) === 0 ? `07 00 00 00 ${10 + alea(8)}` : null,
      referenceClient: alea(4) === 0 ? ` pol-${alea(8)} ` : null,
      creeParId: u.id,
    };
  };
  await prisma.cptEncaissement.createMany({ data: Array.from({ length: 400 }, () => encaissement()) });
  const comparer = async (nom: string) => {
    const [a, b] = await Promise.all([doublesComptagesCpt(prisma), doublesComptagesDirectsCpt(prisma)]);
    verifier(`1. doubles comptages identiques au calcul direct : ${nom}`, JSON.stringify(a) === JSON.stringify(b) && a.length > 0, `${a.length} paire(s) / ${b.length}`);
    return a;
  };
  const avant = await comparer("après un import de 400 lignes");
  const [premiere, seconde] = avant;
  const idDe = (cle: string, i: number) => cle.split(":")[i];
  const a1 = await prisma.cptEncaissement.findUniqueOrThrow({ where: { id: idDe(premiere.cle, 1) } });
  await prisma.cptEncaissement.update({ where: { id: a1.id }, data: { montantPasUnePrime: a1.montant, motifPasUnePrime: "Pas une prime de test", resteARattacher: 0, statut: "SOLDE" } });
  await prisma.cptEncaissement.update({ where: { id: idDe(seconde.cle, 2) }, data: { typeFlux: "VIREMENT_INTERNE_ENTRANT", statut: "SANS_OBJET", resteARattacher: 0 } });
  const apres = await comparer("après « pas une prime » et un virement reconnu");
  verifier("1. les paires qui ne comptent plus deux fois disparaissent", !apres.some((f) => f.cle === premiere.cle || f.cle === seconde.cle));
  await prisma.cptEncaissement.create({ data: encaissement({ compte: "i-bni", montant: 98765, date: "2026-04-01" }) });
  await prisma.cptEncaissement.create({ data: { ...encaissement({ compte: "i-wave", montant: 98765, date: "2026-04-02" }), referenceReleve: "AUTRE", telephone: "0799999999" } });
  await comparer("après de nouvelles lignes isolées");
  const simultanees = [encaissement({ compte: "i-bni", montant: 55555, date: "2026-04-03" }), encaissement({ compte: "i-wave", montant: 55555, date: "2026-04-03" })].map((d) => ({ ...d, telephone: "0711111111" }));
  await Promise.all(simultanees.map((data) => prisma.$transaction(async (tx) => {
    await tx.cptEncaissement.create({ data });
    await tx.$executeRaw`SELECT pg_sleep(0.3)`;
  })));
  const fin = await comparer("après deux créations simultanées");
  verifier("1. deux créations simultanées : la paire est inscrite", fin.some((f) => f.cle.includes(simultanees[0].id) && f.cle.includes(simultanees[1].id)));

  // ---------- 2. Contrats déclarés payés sans encaissement ----------
  const produit = await prisma.cptProduit.create({ data: { code: "ID", libelle: "Identité", branche: "ACCIDENTS" } });
  const client = await prisma.cptClient.create({ data: { nom: "Client identité" } });
  const partenaire = await prisma.cptPartenaire.create({ data: { id: "i-pa", nom: "Courtier identité", estApporteur: true } });
  const libres = await prisma.cptEncaissement.findMany({ where: { typeFlux: "ENCAISSEMENT", statut: "A_RATTACHER", compte: { type: "BANQUE" } }, take: 400 });
  for (let i = 1; i <= 240; i++) {
    const declare = alea(3) !== 0;
    const c = await prisma.cptContrat.create({
      data: {
        id: `i-ct${i}`, numPolice: `ID-${1000 + i}`, produitId: produit.id, natureContrat: "INDIVIDUEL", clientId: client.id, partenaireApporteurId: alea(2) ? partenaire.id : null,
        dateEffet: jour("2026-01-01"), dateEcheance: jour("2026-12-31"), primeNetteHt: 100, primeTtc: 100, creeParId: u.id, statut: alea(10) === 0 ? "ANNULE" : "EN_COURS",
        declarePaye: declare, datePaiementDeclaree: declare && alea(4) !== 0 ? jour(`2026-0${1 + alea(6)}-10`) : null, creeAt: jour(`2026-0${1 + alea(6)}-15`),
      },
    });
    const echeances = [await prisma.cptEcheance.create({ data: { contratId: c.id, rang: 1, periodeDebut: jour("2026-01-01"), periodeFin: jour("2026-12-31"), datePrevue: jour("2026-01-05"), primeTtc: 100, primeHt: 100, montantDu: 100 } })];
    if (alea(3) === 0) {
      const acte = await prisma.cptActe.create({ data: { contratId: c.id, type: "TRANCHE", date: jour("2026-05-01"), creeParId: u.id, declarePaye: alea(3) !== 0, datePaiementDeclaree: alea(2) ? jour(`2026-0${1 + alea(6)}-20`) : null } });
      echeances.push(await prisma.cptEcheance.create({ data: { contratId: c.id, rang: 2, periodeDebut: jour("2026-05-01"), periodeFin: jour("2026-12-31"), datePrevue: jour("2026-05-05"), primeTtc: 100, primeHt: 100, montantDu: 100, acteId: acte.id, etat: alea(6) === 0 ? "ANNULEE" : "OUVERTE" } }));
    }
    const cible = echeances[alea(echeances.length)];
    const cas = alea(6);
    const enc = libres.pop();
    if (enc && cas < 4 && cible.etat !== "ANNULEE") {
      const r = await prisma.cptRattachement.create({ data: { encaissementId: enc.id, echeanceId: cible.id, montant: 1, methode: "REFERENCE_EXACTE", niveauPreuve: "PREUVE", justification: "identité" } });
      if (cas === 1) await prisma.cptRattachement.update({ where: { id: r.id }, data: { statut: "REJETE", rejeteParId: u.id, rejeteAt: new Date(), motifRejet: "Rejet de test" } });
    }
  }
  const filtres: Record<string, string>[] = [{}, { du: "2026-03-01" }, { au: "2026-03-31" }, { du: "2026-02-01", au: "2026-05-31" }, { partenaire: "i-pa" }, { compte: "i-bni" }, { du: "2026-06-15", au: "2026-06-15" }];
  for (const brut of filtres) {
    const f = lireFiltresAnomaliesCpt(brut);
    const direct = f.compteId
      ? []
      : (await prisma.cptContrat.findMany({ where: contratsSansEncaissementWhere({ du: f.du, au: f.au, compteId: null, partenaireId: f.partenaireId, branche: null }, new Date()), select: { id: true } })).map((c) => c.id).sort();
    const rapide = (await prisma.$queryRaw<{ id: string }[]>`SELECT t."id" FROM (${sqlContratsSansEncaissementCpt(f, [])}) t`).map((c) => c.id).sort();
    verifier(`2. contrats sans encaissement identiques au filtre du contrôle hebdomadaire ${JSON.stringify(brut)}`, JSON.stringify(direct) === JSON.stringify(rapide) && (f.compteId !== null || brut.du === "2026-06-15" || direct.length > 0), `${rapide.length} / ${direct.length}`);
  }

  // ---------- 3. Unicité du couple à grand volume ----------
  await prisma.$executeRawUnsafe(`
    INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", "resteARattacher", "creeParId", "majAt")
    SELECT 'v-en' || g, 'CPE-2026-' || (800000 + g), 'i-bni', 'V-' || g, DATE '2026-07-01', 1, 'ENCAISSEMENT', 1, '${u.id}', now() FROM generate_series(1, 12000) g`);
  let erreur = "";
  try {
    await prisma.$executeRawUnsafe(`
      INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", justification, "majAt")
      SELECT 'v-ra' || g, 'v-en' || g, (SELECT id FROM "CptEcheance" WHERE "contratId" = 'i-ct1' AND rang = 1), 1, 'REFERENCE_EXACTE', 'PREUVE', 'volume', now() FROM generate_series(1, 12000) g`);
  } catch (e) {
    erreur = String(e instanceof Error ? e.message : e).slice(-200);
  }
  verifier("3. 12 000 rattachements créés dans une seule transaction (aucune saturation de la table des verrous)", erreur === "" && (await prisma.cptRattachement.count({ where: { id: { startsWith: "v-ra" } } })) === 12000, erreur);

  console.log(resultats.join("\n"));
  const ko = resultats.filter((r) => r.startsWith("KO")).length;
  console.log(`\nGC-10a-d (identité avec le calcul direct) : ${resultats.length - ko}/${resultats.length} contrôles réussis.`);
  if (ko) process.exit(1);
}

main()
  .catch((e) => {
    console.log(resultats.join("\n"));
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
