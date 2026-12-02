// Gestion Compta, GC-10a — temps de détection des anomalies sur un volume réaliste, base JETABLE seulement.
// 100 000 encaissements (dont 15 000 encore à rattacher), 50 000 contrats (dont 5 000 déclarés payés), 200 références partagées,
// 200 paires « même téléphone sur deux comptes ». Données 100 % synthétiques.
// Volume cible à 10 ans : E2E_ENCAISSEMENTS=1000000 E2E_CONTRATS=500000 (les encaissements soldés y sont rattachés, validés, avec leur
// ligne de taxe).
//   DATABASE_URL=… npx tsx e2e/compta-gc10a-mesure.ts
import { prisma } from "../backend/src/prisma";
import { lireFiltresAnomaliesCpt } from "../backend/src/cptDetection";
import { chargerVueAnomaliesCpt } from "../backend/src/cptDetectionDb";

if (!/e2e|compta/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable.");
const SEUIL_MS = Number(process.env.E2E_SEUIL_MS ?? 10_000);
const NB_ENC = Number(process.env.E2E_ENCAISSEMENTS ?? 100_000);
const NB_CT = Number(process.env.E2E_CONTRATS ?? 50_000);
const AVEC_RATTACHEMENTS = process.env.E2E_RATTACHEMENTS === "1" || NB_ENC >= 500_000;

async function main() {
  const depart = Date.now();
  const user = await prisma.user.findFirstOrThrow({ select: { id: true } });
  await prisma.$executeRawUnsafe(`INSERT INTO "CptCompte" (id, libelle, type, "majAt") VALUES ('m-bni','Mesure BNI','BANQUE',now()), ('m-wave','Mesure Wave','WAVE_BUSINESS',now()) ON CONFLICT DO NOTHING`);
  await prisma.$executeRawUnsafe(`INSERT INTO "CptProduit" (id, code, libelle, branche, "majAt") VALUES ('m-pr','MESURE','Mesure','ACCIDENTS',now()) ON CONFLICT DO NOTHING`);
  await prisma.$executeRawUnsafe(`INSERT INTO "CptClient" (id, nom, "majAt") VALUES ('m-cl','Client mesure',now()) ON CONFLICT DO NOTHING`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "CptContrat" (id, "numPolice", "produitId", "natureContrat", "clientId", "dateEffet", "dateEcheance", "primeNetteHt", "primeTtc", "declarePaye", "datePaiementDeclaree", "referencePaiementDeclaree", "creeParId", "majAt")
    SELECT 'm-ct' || g, 'MES-' || g, 'm-pr', 'INDIVIDUEL', 'm-cl', '2026-01-01', '2026-12-31', 5000 + g % 97, 5000 + g % 97, g % 10 = 0, DATE '2026-01-01' + (g % 300),
           CASE WHEN g <= 400 THEN 'PARTAGE-' || (g % 200) ELSE 'REF-' || g END, '${user.id}', now()
    FROM generate_series(1, ${NB_CT}) g`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "CptEcheance" (id, "contratId", rang, "periodeDebut", "periodeFin", "datePrevue", "primeTtc", "primeHt", "montantDu", "majAt")
    SELECT 'm-ec' || g, 'm-ct' || g, 1, '2026-01-01', '2026-12-31', '2026-01-05', 5000 + g % 97, 5000 + g % 97, 5000 + g % 97, now() FROM generate_series(1, ${NB_CT}) g`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", statut, "resteARattacher", payeur, telephone, "creeParId", "majAt")
    SELECT 'm-en' || g, 'CPE-2026-' || (1000000 + g), CASE WHEN g % 2 = 0 THEN 'm-bni' ELSE 'm-wave' END, 'M-' || g, DATE '2026-01-01' + (g % 300), 2500 + g % 1000,
           'ENCAISSEMENT', CASE WHEN g % 100 < 15 THEN 'A_RATTACHER' ELSE 'SOLDE' END::"CptStatutEncaissement", CASE WHEN g % 100 < 15 THEN 2500 + g % 1000 ELSE 0 END,
           'PAYEUR ' || (g % 20000), '07' || lpad(((g % 60000))::text, 8, '0'), '${user.id}', now()
    FROM generate_series(1, ${NB_ENC}) g`);
  // 200 doubles : la même identité et le même montant le même jour sur l'autre compte.
  await prisma.$executeRawUnsafe(`
    INSERT INTO "CptEncaissement" (id, reference, "compteId", "referenceReleve", "dateValeur", montant, "typeFlux", statut, "resteARattacher", telephone, "creeParId", "majAt")
    SELECT 'm-dbl' || g, 'CPE-2027-' || (100000 + g), CASE WHEN g % 2 = 0 THEN 'm-wave' ELSE 'm-bni' END, 'MD-' || g, DATE '2026-01-01' + (g % 300), 2500 + g % 1000,
           'ENCAISSEMENT', 'A_RATTACHER', 2500 + g % 1000, '07' || lpad(((g % 60000))::text, 8, '0'), '${user.id}', now()
    FROM generate_series(1, 200) g`);
  if (AVEC_RATTACHEMENTS) {
    // Chaque encaissement soldé : un rattachement validé sur un contrat non déclaré payé, et sa ligne de taxe.
    await prisma.$executeRawUnsafe(`
      INSERT INTO "CptRattachement" (id, "encaissementId", "echeanceId", montant, methode, "niveauPreuve", statut, justification, "valideParId", "valideAt", "majAt")
      SELECT 'm-ra' || g, 'm-en' || g, 'm-ec' || (CASE WHEN (g % ${NB_CT}) % 10 = 0 THEN (g % ${NB_CT}) + 1 ELSE (g % ${NB_CT}) END), 1, 'REFERENCE_EXACTE', 'PREUVE', 'VALIDE', 'mesure', '${user.id}', now(), now()
      FROM generate_series(1, ${NB_ENC}) g WHERE g % 100 >= 15 AND g % ${NB_CT} > 0`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "CptLigneTaxe" (id, origine, "moisDeclaration", "encaissementId", "rattachementId", "echeanceId", "contratId", base, "primeHt", taux, montant, "creeParId")
      SELECT 'm-tx' || substr(r.id, 5), 'RATTACHEMENT', DATE '2026-03-01', r."encaissementId", r.id, r."echeanceId", substr(r."echeanceId", 1, 2) || 'ct' || substr(r."echeanceId", 5), 1, 1, 0.0725, 0, '${user.id}'
      FROM "CptRattachement" r WHERE r.id LIKE 'm-ra%'`);
  }
  console.log(`données écrites en ${Math.round((Date.now() - depart) / 1000)} s`);
  await prisma.$executeRawUnsafe("ANALYZE");

  const mesurer = async (nom: string, requete: Record<string, string>) => {
    const debut = Date.now();
    const vue = await chargerVueAnomaliesCpt(prisma, lireFiltresAnomaliesCpt(requete), { avecEcarts: true });
    const ms = Date.now() - debut;
    console.log(`${ms <= SEUIL_MS ? "OK " : "KO "} ${nom} : ${ms} ms — ${vue.total} anomalie(s), ${vue.lignes.length} affichée(s) · ${vue.comptes.map((c) => `${c.type}=${c.total}`).join(" ")}`);
    return ms;
  };
  const durees = [
    await mesurer("écran complet, page 1", {}),
    await mesurer("écran complet, page 100", { page: "100" }),
    await mesurer("filtre compte", { compte: "m-bni" }),
    await mesurer("filtre période d'un mois", { du: "2026-03-01", au: "2026-03-31" }),
  ];
  console.log(`\nGC-10a mesure : 100 200 encaissements, 50 000 contrats ; pire chargement ${Math.max(...durees)} ms (seuil ${SEUIL_MS} ms).`);
  if (Math.max(...durees) > SEUIL_MS) process.exit(1);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
