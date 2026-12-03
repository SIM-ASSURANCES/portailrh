// Gestion Compta, GC-10 10b — données et contrôles « en base » de la clôture, par les fonctions réelles du module, sur la base e2e
// JETABLE et neuve. Données 100 % synthétiques. Lancé par e2e/compta-gc10b.mjs en trois temps :
//   avant     : le mois précédent (M) est rempli, avec deux contrôles bloquants ouverts ;
//   debloquer : la taxe de M est déclarée et l'encaissement sans contrat est classé « pas une prime » ;
//   apres     : après la clôture de M, les flux tardifs ; chaque contrôle écrit une ligne « OK » ou « KO ».
import { createHash } from "node:crypto";

import { prisma } from "../backend/src/prisma";
import { appliquerImportProductionCpt } from "../backend/src/cptImportProduction";
import { lireTableurSelonFormat } from "../backend/src/cptImportLecture";
import { validerDefinitionFormat } from "../backend/src/cptFormatImport";
import { appliquerImportReleveCpt } from "../backend/src/cptImportReleve";
import { formatReleveProposeCpt, lireReleveCpt } from "../backend/src/cptReleve";
import { classerPasUnePrimeCpt, identifierManuellementCpt, validerRattachementsCpt } from "../backend/src/cptRattachement";
import { declarerMoisTcaCpt, enregistrerPaiementTcaCpt } from "../backend/src/cptTaxeDb";
import { enregistrerRelanceCpt } from "../backend/src/cptRelancesClientDb";
import { chargerRemunerationPartenaireCpt } from "../backend/src/cptRemunerationDb";
import { dernierJourDuMoisCpt, moisDeCpt, moisSuivantClotureCpt } from "../backend/src/cptCloture";

if (!/e2e/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable.");

const jour = (d: Date) => d.toISOString().slice(0, 10);
const aujourdhui = jour(new Date());
export const M = moisDeCpt(jour(new Date(Date.parse(`${moisDeCpt(aujourdhui)}T00:00:00.000Z`) - 86_400_000)));
const OUVERT = moisSuivantClotureCpt(M);
const finM = dernierJourDuMoisCpt(M);
const dansM = (n: number) => `${M.slice(0, 8)}${String(n).padStart(2, "0")}`;
const decale = (mois: string, n: number) => {
  const d = new Date(`${mois}T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return jour(d);
};
const veille = (d: string) => jour(new Date(Date.parse(`${d}T00:00:00.000Z`) - 86_400_000));

const resultats: string[] = [];
const verifier = (nom: string, ok: boolean, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
function exiger<T extends { ok: boolean; message?: string }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`attendu accepté : ${r.message}`);
  return r as Extract<T, { ok: true }>;
}

const COLONNES = [
  ["Police", "numPolice", "texte", true],
  ["Produit", "produit", "texte", true],
  ["Type", "typeOperation", "texte", false],
  ["Client", "client", "texte", false],
  ["Partenaire", "partenaire", "texte", false],
  ["Fractionnement", "fractionnement", "texte", false],
  ["Effet", "dateEffet", "date", true],
  ["Echeance", "dateEcheance", "date", true],
  ["TTC", "primeTtc", "montant", true],
].map(([entete, champ, type, obligatoire]) => ({ entete, champ, type, obligatoire }));
const ENTETES = COLONNES.map((c) => c.entete as string);
let n = 0;
async function piece(contenu: Buffer, userId: string) {
  const empreinte = createHash("sha256").update(contenu).digest("hex");
  const p = await prisma.cptPieceJointe.create({ data: { url: `gc10b-${++n}-${empreinte.slice(0, 10)}.csv`, mime: "text/csv", taille: contenu.length, sha256: empreinte, deposeeParId: userId } });
  return { empreinte, fichierId: p.id };
}
async function importerProduction(lignes: Record<string, string>[], userId: string) {
  const contenu = Buffer.from([ENTETES.join(","), ...lignes.map((l) => ENTETES.map((e) => l[e] ?? "").join(","))].join("\n"), "utf8");
  const definition = validerDefinitionFormat({ ligneEntete: 1, colonnes: COLONNES });
  if (!definition.ok) throw new Error(definition.erreurs.join(" | "));
  const lecture = lireTableurSelonFormat(contenu, definition.definition);
  const p = await piece(contenu, userId);
  return prisma.$transaction((tx) => appliquerImportProductionCpt(tx, { lecture, formatId: null, ...p, userId }), { timeout: 120_000 });
}
async function importerReleve(compteId: string, lignes: string[], userId: string) {
  const contenu = Buffer.from(["Date de valeur,Référence,Libellé,Débit,Crédit", ...lignes].join("\n"), "utf8");
  const lecture = lireReleveCpt(contenu, formatReleveProposeCpt("RELEVE_BANQUE"));
  const p = await piece(contenu, userId);
  return prisma.$transaction((tx) => appliquerImportReleveCpt(tx, { type: "RELEVE_BANQUE", compteId, lecture: lecture.lecture, lignes: lecture.lignes, formatId: null, ...p, userId }), { timeout: 120_000 });
}

const idDe = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
async function acteurs() {
  return { comptable: await idDe("compta-comptable@simassurances.test"), commercial: await idDe("compta-commercial@simassurances.test"), rfcrh: await idDe("compta-rfcrh@simassurances.test") };
}

async function valider(reference: string, numPolice: string, montant: number) {
  const { commercial, rfcrh } = await acteurs();
  const enc = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: reference } });
  const ech = await prisma.cptEcheance.findFirstOrThrow({ where: { contrat: { numPolice }, etat: "OUVERTE" }, orderBy: [{ datePrevue: "asc" }, { rang: "asc" }] });
  const ids = exiger(
    await prisma.$transaction((tx) => identifierManuellementCpt(tx, { userId: commercial, encaissementId: enc.id, parts: [{ echeanceId: ech.id, montant: BigInt(montant * 100) }], justification: "Paiement confirmé par le client", recuReference: "RECU-GC10B" })),
  ).ids;
  const v = exiger(await prisma.$transaction((tx) => validerRattachementsCpt(tx, ids, { userId: rfcrh })));
  if (!v.resultats[0].ok) throw new Error(v.resultats[0].message);
}

async function avant() {
  const { comptable, rfcrh } = await acteurs();
  const banque = await prisma.cptCompte.create({ data: { id: "co-bni", libelle: "BNI", type: "BANQUE" } });
  await prisma.cptProduit.create({ data: { code: "CLO", libelle: "Produit clôture", branche: "ACCIDENTS" } });
  await prisma.cptTauxTca.create({ data: { branche: "ACCIDENTS", taux: "0.0725", dateEffet: new Date("2020-01-01"), creeParId: rfcrh } });
  const courtier = await prisma.cptPartenaire.create({ data: { id: "pa-clo", nom: "Courtier Clôture", estApporteur: true } });
  await prisma.cptConvention.create({ data: { partenaireId: courtier.id, nature: "COMMISSION", taux: "0.1", base: "TTC", faitGenerateur: "EMISSION", modeReglement: "AU_PRORATA", dateEffet: new Date("2020-01-01"), creeParId: rfcrh } });

  const annee = M.slice(0, 4);
  const debutRetrait = decale(M, -8);
  const b = await importerProduction(
    [
      { Police: "CLO-1", Produit: "CLO", Client: "Awa Kone", Partenaire: "Courtier Clôture", Fractionnement: "Comptant", Effet: `${annee}-01-01`, Echeance: `${annee}-12-31`, TTC: "365000" },
      { Police: "CLO-RET", Produit: "CLO", Client: "Bamba Yao", Fractionnement: "Mensuel", Effet: debutRetrait, Echeance: veille(decale(debutRetrait, 12)), TTC: "120000" },
    ],
    comptable,
  );
  if (b.bilan.contratsCrees !== 2) throw new Error(`2 contrats attendus : ${JSON.stringify(b.bilan)}`);
  await importerReleve(banque.id, [`${dansM(10)},BNI-V-1,VIREMENT CLIENT,,100000`, `${dansM(11)},BNI-SANS-1,VIREMENT INCONNU,,5000`], comptable);
  await valider("BNI-V-1", "CLO-1", 100000);
}

async function debloquer() {
  const { rfcrh } = await acteurs();
  exiger(await prisma.$transaction((tx) => declarerMoisTcaCpt(tx, { mois: M }, { userId: rfcrh })));
  const sans = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: "BNI-SANS-1" } });
  exiger(await prisma.$transaction((tx) => classerPasUnePrimeCpt(tx, { userId: rfcrh, encaissementId: sans.id, montant: BigInt(500000), motif: "Remboursement de frais, pas une prime" })));
}

const enTexte = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x instanceof Map ? [...x] : x));

async function apres() {
  const { comptable, rfcrh } = await acteurs();
  const releveClos = async () => enTexte(await chargerRemunerationPartenaireCpt(prisma, "pa-clo", aujourdhui, finM));
  const avantTardifs = await releveClos();
  const photoAvant = enTexte(await prisma.cptPrimeAcquise.findMany({ orderBy: { contratId: "asc" } }));

  // 1. Ligne de relevé du mois clôturé : enregistrée aujourd'hui, date d'origine gardée.
  const r = await importerReleve("co-bni", [`${dansM(20)},BNI-TARD-1,VIREMENT CLIENT,,40000`], comptable);
  const tard = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: "BNI-TARD-1" } });
  verifier("5. ligne tardive créée, aucune rejetée", r.bilan.encaissementsCrees === 1 && r.bilan.lignesRejetees === 0, enTexte(r.bilan));
  verifier("5. datée d'aujourd'hui, date d'origine conservée", jour(tard.dateValeur) === aujourdhui && !!tard.dateOrigine && jour(tard.dateOrigine) === dansM(20), `${jour(tard.dateValeur)} / ${tard.dateOrigine && jour(tard.dateOrigine)}`);

  // 2. Sa taxe saute le mois clôturé.
  await valider("BNI-TARD-1", "CLO-1", 40000);
  const lignes = await prisma.cptLigneTaxe.findMany({ where: { encaissementId: tard.id } });
  verifier("5. taxe de la ligne tardive imputée au premier mois ouvert", lignes.length > 0 && lignes.every((l) => jour(l.moisDeclaration) === OUVERT), lignes.map((l) => jour(l.moisDeclaration)).join(","));

  // 3. Retrait à effet dans le mois clôturé : appliqué à l'ouverture.
  const avantRetrait = await prisma.cptContrat.findUniqueOrThrow({ where: { numPolice: "CLO-RET" } });
  const b = await importerProduction([{ Police: "CLO-RET", Produit: "CLO", Type: "Retrait", Effet: dansM(15), Echeance: jour(avantRetrait.dateEcheance), TTC: "-5000" }], comptable);
  const acte = await prisma.cptActe.findFirst({ where: { contratId: avantRetrait.id, type: "RETRAIT" } });
  verifier("5. retrait appliqué au premier jour ouvert, date d'effet d'origine gardée", !!acte?.dateEffetOrigine && jour(acte.date) === OUVERT && jour(acte.dateEffetOrigine) === dansM(15), `${enTexte(b.bilan)} ${acte && jour(acte.date)}`);
  verifier("5. signalé en anomalie", (await prisma.cptAnomalie.count({ where: { importId: b.importId, type: "ACTE_PERIODE_CLOTUREE" } })) === 1);
  const abandons = await prisma.cptEcheance.findMany({ where: { abandonActeId: acte?.id ?? "" } });
  verifier("5. aucune échéance due avant l'ouverture n'est abandonnée", abandons.length > 0 && abandons.every((e) => jour(e.datePrevue) > OUVERT), abandons.map((e) => jour(e.datePrevue)).join(","));
  const rejeu = await importerProduction([{ Police: "CLO-RET", Produit: "CLO", Type: "Retrait", Effet: dansM(15), Echeance: jour(avantRetrait.dateEcheance), TTC: "-5000", Client: "Bamba Yao" }], comptable);
  verifier("5. le même retrait réimporté n'est pas appliqué deux fois", rejeu.bilan.actesCrees === 0 && (await prisma.cptActe.count({ where: { contratId: avantRetrait.id, type: "RETRAIT" } })) === 1, enTexte(rejeu.bilan));

  // 4. Contrat saisi après la clôture : absent du relevé partenaire de la période close, présent à ce jour.
  await importerProduction([{ Police: "CLO-TARD", Produit: "CLO", Client: "Cissé Mariam", Partenaire: "Courtier Clôture", Fractionnement: "Comptant", Effet: dansM(2), Echeance: veille(decale(dansM(2), 12)), TTC: "200000" }], comptable);
  const apresTardifs = await releveClos();
  const aCeJour = enTexte(await chargerRemunerationPartenaireCpt(prisma, "pa-clo", aujourdhui, null));
  const idTard = (await prisma.cptContrat.findUniqueOrThrow({ where: { numPolice: "CLO-TARD" } })).id;
  verifier("6. relevé de la période close : le contrat saisi après la clôture en est exclu", !apresTardifs.includes(idTard) && !avantTardifs.includes(idTard) && apresTardifs.includes("CLO-1"));
  verifier("6. à ce jour, il y est", aCeJour.includes(idTard));
  verifier("6. la photo de la prime acquise ne change pas", enTexte(await prisma.cptPrimeAcquise.findMany({ orderBy: { contratId: "asc" } })) === photoAvant);

  // 5. Écritures datées du mois clôturé : refusées avec un message.
  const client = (await prisma.cptContrat.findUniqueOrThrow({ where: { numPolice: "CLO-1" } })).clientId;
  const relance = await prisma.$transaction((tx) => enregistrerRelanceCpt(tx, { clientId: client, saisie: { canal: "TELEPHONE", faiteLe: dansM(25), commentaire: "Appel du client" }, userId: comptable, ip: null, aujourdhui }));
  verifier("7. relance datée du mois clôturé refusée", !relance.ok && relance.message.includes("clôturé"), relance.message);
  const declaration = await prisma.cptDeclarationTca.findUniqueOrThrow({ where: { mois: new Date(M) } });
  const saisie = { quittanceNumero: "Q-1", quittanceDate: aujourdhui, quittanceMontant: declaration.montantAPayer.toString(), datePaiement: dansM(27), pieceOdoo: "" };
  const paieClos = await prisma.$transaction((tx) => enregistrerPaiementTcaCpt(tx, { declarationId: declaration.id, saisie }, { userId: rfcrh }));
  verifier("7. paiement de taxe daté du mois clôturé refusé", !paieClos.ok && JSON.stringify(paieClos).includes("clôturé"), paieClos.ok ? "" : paieClos.message);
  const paie = await prisma.$transaction((tx) => enregistrerPaiementTcaCpt(tx, { declarationId: declaration.id, saisie: { ...saisie, datePaiement: aujourdhui } }, { userId: rfcrh }));
  verifier("7. le même paiement daté d'aujourd'hui passe", paie.ok, paie.ok ? "" : paie.message);
}

const ETAPES: Record<string, () => Promise<void>> = { avant, debloquer, apres };
ETAPES[process.argv[2]]()
  .then(() => console.log(resultats.join("\n") || "fait"))
  .catch((e) => {
    console.log(resultats.join("\n"));
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
