// Gestion Compta, lot GC-3d — ACTES sur une vraie base PostgreSQL JETABLE (jamais la base de dev). Lancé depuis la racine du dépôt par
// e2e/compta-gc1a-schema.sh (étape 23), sur une base FRAÎCHE « compta_act » dont toutes les migrations sont appliquées. Données 100 %
// synthétiques.
//  1. un bordereau d'affaires nouvelles, puis un bordereau d'actes sur ces contrats ;
//  2. le même fichier est refusé ; un autre fichier portant les mêmes lignes ne crée rien ;
//  3. acte sur contrat inconnu, acte incohérent, acte différent : anomalie, rien d'écrit ;
//  4. effets : créances, rémunération (convention de la période, relevé d'une période passée), taxe déclarée inchangée ;
//  5. un rattachement en attente sur une échéance abandonnée ne se valide pas (application ET SQL direct) ;
//  6. modification d'un acte refusée en SQL direct ; suppression refusée après la mise en service ;
//  7. deux imports simultanés du même acte : un seul acte ;
//  8. référence et date de paiement déclarées sur la ligne d'un acte : enregistrées, réutilisation signalée, contrôle hebdomadaire (C-82).
import { createHash } from "node:crypto";

import { prisma } from "../backend/src/prisma";
import { appliquerImportProductionCpt } from "../backend/src/cptImportProduction";
import { lireTableurSelonFormat } from "../backend/src/cptImportLecture";
import { validerDefinitionFormat } from "../backend/src/cptFormatImport";
import { chargerFicheClientCpt } from "../backend/src/cptFicheClientDb";
import { chargerRemunerationPartenaireCpt } from "../backend/src/cptRemunerationDb";
import { enregistrerReglementPartenaireCpt } from "../backend/src/cptReglementPartenaireDb";
import { chargerCandidatsCpt, chargerSuggestionsRattachementCpt, confirmerRattachementsCpt, identifierManuellementCpt, rejeterRattachementsCpt, validerRattachementsCpt, MESSAGE_ECHEANCE_ABANDONNEE_CPT } from "../backend/src/cptRattachement";
import { appliquerActesEchusCpt } from "../backend/src/cptActesDb";
import { contratsSansEncaissementWhere, listerContratsSansEncaissementCpt } from "../backend/src/cptSuiviHebdoDb";
import { FILTRES_SUIVI_VIDES_CPT } from "../backend/src/cptSuiviHebdo";
import { saisirPieceCaisseCpt } from "../backend/src/cptCaisseDb";
import { chargerCalculMoisCpt, declarerMoisTcaCpt } from "../backend/src/cptTaxeDb";

const resultats: string[] = [];
const verifier = (nom: string, ok: boolean, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);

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
  ["Taxe", "taxe", "montant", false],
  ["Commission", "commission", "montant", false],
].map(([entete, champ, type, obligatoire]) => ({ entete, champ, type, obligatoire }));
const ENTETES = COLONNES.map((c) => c.entete as string);

type Ligne = Record<string, string>;
const csv = (lignes: Ligne[]) => Buffer.from([ENTETES.join(","), ...lignes.map((l) => ENTETES.map((e) => l[e] ?? "").join(","))].join("\n"), "utf8");

let compteurFichiers = 0;
async function importer(contenu: Buffer, userId: string, maintenant?: Date) {
  const definition = validerDefinitionFormat({ ligneEntete: 1, colonnes: COLONNES });
  if (!definition.ok) throw new Error(definition.erreurs.join(" | "));
  const lecture = lireTableurSelonFormat(contenu, definition.definition);
  const empreinte = createHash("sha256").update(contenu).digest("hex");
  const piece = await prisma.cptPieceJointe.create({
    data: { url: `essai-${++compteurFichiers}-${empreinte.slice(0, 8)}.csv`, mime: "text/csv", taille: contenu.length, sha256: empreinte, deposeeParId: userId },
  });
  return prisma.$transaction((tx) => appliquerImportProductionCpt(tx, { lecture, formatId: null, fichierId: piece.id, empreinte, userId, maintenant }), { timeout: 300_000, maxWait: 10_000 });
}

const jour = (d: Date) => d.toISOString().slice(0, 10);
const contratDe = (numPolice: string) =>
  prisma.cptContrat.findUniqueOrThrow({
    where: { numPolice },
    include: { actes: { orderBy: [{ date: "asc" }, { creeAt: "asc" }] }, echeances: { orderBy: { rang: "asc" } } },
  });
const totaux = async () => ({ actes: await prisma.cptActe.count(), echeances: await prisma.cptEcheance.count(), contrats: await prisma.cptContrat.count() });
async function sqlRefuse(requete: string, motif: string): Promise<boolean> {
  try {
    await prisma.$executeRawUnsafe(requete);
    return false;
  } catch (e) {
    return String(e).includes(motif);
  }
}

async function main() {
  if (!/compta/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable Gestion Compta.");

  const role = await prisma.role.create({ data: { name: "Rôle d'essai actes" } });
  const mk = (email: string, fullName: string) => prisma.user.create({ data: { fullName, email, roleId: role.id } });
  const user = await mk("compta-gc3d-tech@simassurances.test", "Technique");
  const commercial = await mk("compta-gc3d-com@simassurances.test", "Commercial");
  const rfcrh = await mk("compta-gc3d-rf@simassurances.test", "RFCRH");
  await prisma.cptProduit.create({ data: { code: "P1", libelle: "Produit un", branche: "ACCIDENTS" } });
  await prisma.cptProduit.create({ data: { code: "P2", libelle: "Produit deux", branche: "SANTE" } });
  const courtier = await prisma.cptPartenaire.create({ data: { nom: "Courtier A", estApporteur: true } });
  const convention = (taux: string, effet: string, fin: string | null) =>
    prisma.cptConvention.create({
      data: { partenaireId: courtier.id, nature: "COMMISSION", taux, base: "TTC", faitGenerateur: "EMISSION", modeReglement: "AU_PRORATA", dateEffet: new Date(effet), dateFin: fin ? new Date(fin) : null, creeParId: user.id },
    });
  const conventionPeriode1 = await convention("0.1", "2025-01-01", "2026-12-31");
  const conventionPeriode2 = await convention("0.2", "2027-01-01", null);

  // ---------- 1. Affaires nouvelles ----------
  const affaires = csv([
    { Police: "ACT-A", Produit: "P1", Client: "Awa Kone", Partenaire: "Courtier A", Fractionnement: "Mensuel", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "120000", Taxe: "8112", Commission: "12000" },
    { Police: "ACT-B", Produit: "P1", Client: "Bamba Yao", Fractionnement: "Comptant", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "50000" },
    { Police: "ACT-C", Produit: "P1", Client: "Cissé Mariam", Partenaire: "Courtier A", Fractionnement: "Mensuel", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "120000" },
  ]);
  const a = await importer(affaires, user.id);
  verifier("affaires nouvelles : 3 contrats, 25 échéances", a.bilan.contratsCrees === 3 && a.bilan.echeancesCreees === 25, JSON.stringify(a.bilan));

  // Les 3 premières mensualités d'ACT-A sont payées (rattachements validés, vrai circuit), puis le mois de janvier est déclaré.
  await prisma.cptTauxTca.create({ data: { branche: "ACCIDENTS", taux: "0.0725", dateEffet: new Date("2025-01-01"), creeParId: rfcrh.id } });
  const compte = await prisma.cptCompte.create({ data: { libelle: "Wave Business", type: "WAVE_BUSINESS" } });
  const encaissement = (n: number, montant: number) =>
    prisma.cptEncaissement.create({
      data: { reference: `CPE-2026-90000${n}`, compteId: compte.id, referenceReleve: `T_ACTES${n}`, dateValeur: new Date("2026-01-10"), montant, typeFlux: "ENCAISSEMENT", statut: "A_RATTACHER", resteARattacher: montant, creeParId: user.id },
    });
  const ACTa = await contratDe("ACT-A");
  const identifier = async (encaissementId: string, echeanceId: string, montant: number) => {
    const r = await prisma.$transaction((tx) =>
      identifierManuellementCpt(tx, { userId: commercial.id, encaissementId, parts: [{ echeanceId, montant: BigInt(montant * 100) }], justification: "Reçu présenté par le client", recuReference: "RECU-1" })
    );
    if (!r.ok) throw new Error(r.message);
    return r.ids;
  };
  const e1 = await encaissement(1, 30000);
  const paiements: string[] = [];
  for (const rang of [1, 2, 3]) paiements.push(...(await identifier(e1.id, ACTa.echeances[rang - 1].id, 10000)));
  await prisma.$transaction((tx) => validerRattachementsCpt(tx, paiements, { userId: rfcrh.id }));
  const declaration = await prisma.$transaction((tx) => declarerMoisTcaCpt(tx, { mois: "2026-01-01" }, { userId: rfcrh.id }));
  verifier("taxe de janvier déclarée après trois mensualités payées", declaration.ok, JSON.stringify(declaration));
  const lignesDeclarees = JSON.stringify(await prisma.cptLigneTaxe.findMany({ orderBy: { id: "asc" } }));
  const taxeDeclaree = await prisma.cptLigneTaxe.aggregate({ where: { declarationId: { not: null } }, _sum: { montant: true } });
  verifier("la taxe déclarée avant les actes n'est pas nulle (le contrôle d'immuabilité porte sur quelque chose)", Number(taxeDeclaree._sum.montant) > 0, String(taxeDeclaree._sum.montant));

  // Un rattachement confirmé (pas encore validé) vise la mensualité de septembre d'ACT-C, que l'annulation va abandonner.
  const ACTc = await contratDe("ACT-C");
  const e2 = await encaissement(2, 10000);
  const enAttente = await identifier(e2.id, ACTc.echeances[8].id, 10000);

  // ---------- 2. Les actes ----------
  const actes = [
    // L'ordre du fichier est volontairement mélangé : la ristourne avant son retrait, le renouvellement en tête.
    { Police: "ACT-A", Produit: "P1", Type: "Renouvellement", Client: "Awa Kone", Fractionnement: "Comptant", Effet: "2027-01-01", Echeance: "2027-12-31", TTC: "130000" },
    { Police: "ACT-A", Produit: "P1", Type: "Ristourne", Effet: "2026-04-20", Echeance: "2026-12-31", TTC: "-4000", Taxe: "-270" },
    { Police: "ACT-A", Produit: "P1", Type: "Retrait", Effet: "2026-04-15", Echeance: "2026-12-31", TTC: "-27000" },
    { Police: "ACT-B", Produit: "P1", Type: "Tranche", Effet: "2026-03-01", Echeance: "2026-12-31", TTC: "50000" },
    { Police: "ACT-B", Produit: "P1", Type: "Avenant d'incorporation", Effet: "2026-06-01", Echeance: "2026-12-31", TTC: "7000" },
    { Police: "ACT-C", Produit: "P1", Type: "Annulation", Effet: "2026-05-01", Echeance: "2026-12-31", TTC: "0" },
    { Police: "ACT-INCONNU", Produit: "P1", Type: "Retrait", Effet: "2026-05-01", Echeance: "2026-12-31", TTC: "-1000" },
    { Police: "ACT-B", Produit: "P1", Type: "Retrait", Effet: "2026-07-01", Echeance: "2026-12-31", TTC: "3000" },
    { Police: "ACT-B", Produit: "P2", Type: "Tranche", Effet: "2026-08-01", Echeance: "2026-12-31", TTC: "1000" },
  ];
  const b = await importer(csv(actes), user.id);
  verifier("six actes appliqués", b.bilan.actesCrees === 6, JSON.stringify(b.bilan));
  verifier("deux actes incohérents non appliqués (retrait positif, autre produit)", b.bilan.actesNonAppliques === 2, `${b.bilan.actesNonAppliques}`);
  verifier("acte sur contrat inconnu : ligne rejetée, aucun contrat créé", b.bilan.lignesRejetees === 1 && b.bilan.contratsCrees === 0 && (await prisma.cptContrat.count({ where: { numPolice: "ACT-INCONNU" } })) === 0);
  const types = (await prisma.cptAnomalie.findMany({ where: { importId: b.importId }, select: { type: true } })).map((x) => x.type);
  for (const attendu of ["ACTE_SANS_CONTRAT", "ACTE_INCOHERENT", "RISTOURNE_A_RENDRE"]) verifier(`anomalie « ${attendu} »`, types.includes(attendu), types.join(", "));
  const ristourne = await prisma.cptAnomalie.findFirstOrThrow({ where: { importId: b.importId, type: "RISTOURNE_A_RENDRE" } });
  verifier("l'anomalie de ristourne dit la taxe déjà déclarée et qu'aucun crédit n'est créé", /Taxe déjà déclarée/.test(JSON.stringify(ristourne.detail)) && /aucun crédit/.test(JSON.stringify(ristourne.detail)), JSON.stringify(ristourne.detail));
  verifier("anomalie : rattachement en attente sur une échéance abandonnée", (await prisma.cptAnomalie.count({ where: { importId: b.importId, type: "ACTE_ECHEANCIER_A_VERIFIER" } })) === 1, types.join(", "));

  const A = await contratDe("ACT-A");
  const retrait = A.actes.find((x) => x.type === "RETRAIT")!;
  const origine = A.actes.find((x) => x.type === "AFFAIRE_NOUVELLE")!;
  verifier("retrait rattaché à l'acte d'origine ; ristourne rattachée au retrait", retrait.acteOrigineId === origine.id && A.actes.find((x) => x.type === "RISTOURNE")!.acteOrigineId === retrait.id);
  const abandonnees = A.echeances.filter((x) => x.abandonActeId === retrait.id);
  verifier("retrait : les 8 mensualités non dues sont abandonnées à la DATE DE L'ACTE", abandonnees.length === 8 && abandonnees.every((x) => x.etat === "ANNULEE" && x.abandonneeLe !== null && jour(x.abandonneeLe) === "2026-04-15"), `${abandonnees.length}`);
  const remplacements = A.echeances.filter((x) => x.acteId === retrait.id);
  verifier("retrait : 8 remplacements pour 53 000, chacun lié à l'échéance remplacée", remplacements.length === 8 && remplacements.reduce((s, x) => s + Number(x.montantDu), 0) === 53000 && remplacements.every((x) => abandonnees.some((o) => o.id === x.remplaceEcheanceId)));
  verifier("les mensualités payées ou dues ne sont pas réécrites", A.echeances.slice(0, 4).every((x, i) => x.montantDu.toString() === "10000" && x.etat === (i < 3 ? "SOLDEE" : "OUVERTE") && x.abandonActeId === null));
  verifier("renouvellement : une échéance de la nouvelle période, contrat initial inchangé", A.echeances.filter((x) => x.periodeEffet && jour(x.periodeEffet) === "2027-01-01").length === 1 && A.primeTtc.toString() === "120000" && jour(A.dateEcheance) === "2026-12-31");

  const B = await contratDe("ACT-B");
  verifier("tranche et avenant : deux échéances ajoutées (50 000 et 7 000), la première inchangée", B.echeances.length === 3 && B.echeances.map((x) => x.montantDu.toString()).join() === "50000,50000,7000", B.echeances.map((x) => x.montantDu.toString()).join());

  const C = await contratDe("ACT-C");
  verifier("annulation : contrat résilié à la date de l'acte", C.statut === "RESILIE" && C.abandonneLe !== null && jour(C.abandonneLe) === "2026-05-01");
  verifier("annulation : 5 dues conservées (celle du jour comprise), 7 abandonnées au 01/05", C.echeances.filter((x) => x.etat === "OUVERTE").length === 5 && C.echeances.filter((x) => x.etat === "ANNULEE" && x.abandonneeLe && jour(x.abandonneeLe) === "2026-05-01").length === 7);

  // ---------- 3. Rejouer ----------
  const avant = await totaux();
  let memeFichier = "";
  try {
    await importer(csv(actes), user.id);
  } catch (e) {
    memeFichier = String(e);
  }
  verifier("le même fichier d'actes est refusé", memeFichier.includes("déjà été importé"), memeFichier);
  // Même contenu, lignes dans un autre ordre : un autre fichier, les mêmes actes.
  const c = await importer(csv([...actes].reverse()), user.id);
  verifier("un autre fichier portant les mêmes lignes ne crée rien", c.bilan.actesCrees === 0 && c.bilan.contratsCrees === 0 && c.bilan.echeancesCreees === 0 && c.bilan.echeancesAbandonnees === 0 && c.bilan.lignesInchangees === 6, JSON.stringify(c.bilan));
  const d = await importer(csv([...affaires.toString("utf8").split("\n").slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [ENTETES[i], v]))), { Police: "ACT-B", Produit: "P1", Type: "Tranche", Effet: "2026-03-01", Echeance: "2026-12-31", TTC: "60000" }]), user.id);
  verifier("affaires nouvelles revues et tranche au montant changé : rien créé, une anomalie « acte différent »", d.bilan.actesCrees === 0 && d.bilan.lignesInchangees === 3 && d.bilan.contratsDifferents === 1 && (await prisma.cptAnomalie.count({ where: { importId: d.importId, type: "ACTE_DIFFERENT_DU_FICHIER" } })) === 1, JSON.stringify(d.bilan));
  verifier("les rejeux n'ont rien ajouté en base", JSON.stringify(await totaux()) === JSON.stringify(avant), `${JSON.stringify(avant)} / ${JSON.stringify(await totaux())}`);

  // ---------- 4. Effets ----------
  const fiche = await chargerFicheClientCpt(prisma, A.clientId, "2026-06-30");
  // Dû non réglé : avril (10 000) + 53 000 de remplacements + 130 000 de renouvellement.
  verifier("créances : reste dû d'ACT-A = 193 000 (abandonnées exclues, ajoutées comprises)", fiche?.totaux.resteDu === "193000.00", fiche?.totaux.resteDu);
  verifier("fiche client : deux périodes, quatre actes, 4 000 à rendre", fiche?.contrats[0].historique.periodes.length === 2 && fiche.contrats[0].historique.nbActes === 4 && fiche.contrats[0].historique.aRendre === "4000.00", JSON.stringify(fiche?.contrats[0].historique));
  const ficheC = await chargerFicheClientCpt(prisma, C.clientId, "2026-09-30");
  verifier("créances : le contrat résilié garde ses 5 échéances dues (50 000), ancienneté depuis janvier", ficheC?.totaux.resteDu === "50000.00" && ficheC.totaux.depuisLe === "2026-01-01", `${ficheC?.totaux.resteDu} ${ficheC?.totaux.depuisLe}`);

  const r = await chargerRemunerationPartenaireCpt(prisma, courtier.id, "2027-02-01");
  const renouvelee = r?.lignes.filter((l) => l.numPolice === "ACT-A" && l.datePrevue === "2027-01-01") ?? [];
  verifier("rémunération : le renouvellement prend la convention de sa période (20 % : 26 000)", renouvelee.length === 1 && renouvelee[0].conventionId === conventionPeriode2.id && renouvelee[0].du === BigInt(26000 * 100));
  const lignesA = r?.lignes.filter((l) => l.numPolice === "ACT-A") ?? [];
  verifier("rémunération : la première période garde la convention à 10 %", lignesA.filter((l) => l.datePrevue < "2027-01-01").every((l) => l.conventionId === conventionPeriode1.id));
  verifier("rémunération : après le retrait, dû de la première période = 9 300 (93 000 × 10 %)", lignesA.filter((l) => l.datePrevue < "2027-01-01").reduce((s, l) => s + l.du, BigInt(0)) === BigInt(9300 * 100));
  const lignesC = r?.lignes.filter((l) => l.numPolice === "ACT-C") ?? [];
  verifier("rémunération : après l'annulation, rien n'est dû sans encaissement", lignesC.length === 12 && lignesC.every((l) => l.du === BigInt(0)));
  const passe = await chargerRemunerationPartenaireCpt(prisma, courtier.id, "2027-02-01", "2026-03-31");
  const passeA = passe?.lignes.filter((l) => l.numPolice === "ACT-A" && l.datePrevue < "2027-01-01") ?? [];
  const passeC = passe?.lignes.filter((l) => l.numPolice === "ACT-C") ?? [];
  verifier("relevé au 31/03 : ACT-A tel qu'avant le retrait (12 lignes, 12 000), ACT-C tel qu'avant l'annulation", passeA.length === 12 && passeA.reduce((s, l) => s + l.du, BigInt(0)) === BigInt(12000 * 100) && passeC.reduce((s, l) => s + l.du, BigInt(0)) === BigInt(12000 * 100), `${passeA.length}`);
  // Date d'un abandon créé par un acte (C-43) : la DATE D'EFFET de l'acte, jamais celle de la saisie, tracée à part (creeAt, audit).
  const saisieLe = jour(new Date());
  const abandonsParActe = await prisma.cptEcheance.findMany({ where: { abandonActeId: { not: null } }, include: { abandonActe: true } });
  verifier(
    "chaque échéance abandonnée par un acte porte la date d'effet de l'acte, pas celle de la saisie",
    abandonsParActe.length === 15 && abandonsParActe.every((x) => x.abandonneeLe && x.abandonActe && jour(x.abandonneeLe) === jour(x.abandonActe.date) && jour(x.abandonneeLe) !== saisieLe),
    `${abandonsParActe.length} abandon(s), saisie le ${saisieLe}`
  );
  verifier("la date de saisie reste tracée à part (création de l'acte et audit)", abandonsParActe.every((x) => jour(x.abandonActe!.creeAt) === saisieLe) && (await prisma.cptAudit.count({ where: { entite: "CptActe", entiteId: retrait.id, action: "creation" } })) === 1);
  verifier("le contrat résilié porte la date d'effet de l'annulation, pas celle de la saisie", C.abandonneLe !== null && jour(C.abandonneLe) === "2026-05-01" && jour(C.abandonneLe) !== saisieLe);
  // Entre la date d'effet (avril, mai) et la saisie : le relevé tient déjà compte des abandons.
  const entre = await chargerRemunerationPartenaireCpt(prisma, courtier.id, "2027-02-01", "2026-06-30");
  const duEntre = (police: string) => (entre?.lignes.filter((l) => l.numPolice === police && l.datePrevue < "2027-01-01") ?? []).reduce((s, l) => s + l.du, BigInt(0));
  verifier("relevé au 30/06 (après la date d'effet, avant la saisie) : ACT-A réduit à 9 300, ACT-C à 0", duEntre("ACT-A") === BigInt(9300 * 100) && duEntre("ACT-C") === BigInt(0), `${duEntre("ACT-A")} / ${duEntre("ACT-C")}`);
  // Le déclencheur de la migration 20261203090000 garde la première date : une écriture ultérieure ne l'écrase pas.
  await prisma.$executeRawUnsafe(`UPDATE "CptEcheance" SET "abandonneeLe" = CURRENT_DATE WHERE "id" = '${abandonsParActe[0].id}'`);
  await prisma.$executeRawUnsafe(`UPDATE "CptContrat" SET "abandonneLe" = CURRENT_DATE WHERE "id" = '${C.id}'`);
  const apresEcheance = await prisma.cptEcheance.findUniqueOrThrow({ where: { id: abandonsParActe[0].id } });
  const apresContrat = await prisma.cptContrat.findUniqueOrThrow({ where: { id: C.id } });
  verifier("les déclencheurs de C-43 gardent la date d'effet (une réécriture est sans effet)", jour(apresEcheance.abandonneeLe!) === jour(abandonsParActe[0].abandonneeLe!) && jour(apresContrat.abandonneLe!) === "2026-05-01");

  const alertes = await prisma.cptAlerteControle.count({ where: { objet: "ECART_REMUNERATION" } });
  verifier("aucune fausse alerte d'écart avec le bordereau après les actes", alertes === 0, `${alertes}`);

  verifier("les lignes de taxe déclarées sont identiques après les actes (ristourne comprise)", JSON.stringify(await prisma.cptLigneTaxe.findMany({ orderBy: { id: "asc" } })) === lignesDeclarees);
  verifier("aucun crédit de taxe créé par la ristourne", (await prisma.cptCreditTaxe.count()) === 0);
  const calcul = await prisma.$transaction((tx) => chargerCalculMoisCpt(tx, "2026-04-01", new Date("2026-05-10")));
  verifier("le mois de la ristourne ne déclare rien de plus", calcul.calcul.montantAPayer === BigInt(0), String(calcul.calcul.montantAPayer));
  verifier("aucun encaissement créé par la ristourne", (await prisma.cptEncaissement.count()) === 2);

  // Rapprochement : les trois échéances proposées sont les plus anciennes par DATE (avril, puis les remplacements de mai et juin).
  const candidats = (await chargerCandidatsCpt(prisma)).filter((x) => x.numPolice === "ACT-A").map((x) => x.datePrevue).sort();
  verifier("rapprochement : après les actes, les candidats d'ACT-A sont avril, mai et juin", candidats.join() === "2026-04-01,2026-05-01,2026-06-01", candidats.join());

  // Un règlement de commission de la première période ne fige pas les lignes du renouvellement.
  const reglement = await prisma.$transaction((tx) =>
    enregistrerReglementPartenaireCpt(
      tx,
      { partenaireId: courtier.id, nature: "COMMISSION", montant: "1000", date: "2026-06-30", mode: "VIREMENT", referenceReglement: "VIR-ACTES-1" },
      { userId: rfcrh.id, maintenant: new Date("2026-06-30T10:00:00Z") }
    )
  );
  verifier("règlement de commission enregistré après les actes", reglement.ok, JSON.stringify(reglement));
  const figees = await prisma.cptLigneRemuneration.findMany({ include: { echeance: { select: { periodeEffet: true } }, contrat: { select: { numPolice: true } } } });
  verifier("le règlement fige la première période seulement, jamais le renouvellement", figees.length > 0 && figees.every((l) => l.echeance.periodeEffet === null), `${figees.length} ligne(s)`);

  // ---------- 5. Rattachement en attente sur une échéance abandonnée ----------
  const v = await prisma.$transaction((tx) => validerRattachementsCpt(tx, enAttente, { userId: rfcrh.id }));
  verifier("validation refusée sur l'échéance abandonnée", v.ok && v.resultats.every((x) => !x.ok && x.message === MESSAGE_ECHEANCE_ABANDONNEE_CPT), JSON.stringify(v));
  verifier("SQL direct : valider sur une échéance abandonnée est refusé par la base", await sqlRefuse(`UPDATE "CptRattachement" SET "statut" = 'VALIDE', "valideParId" = '${rfcrh.id}', "valideAt" = now() WHERE "id" = '${enAttente[0]}'`, "CPT_ECHEANCE_ABANDONNEE"));
  verifier("SQL direct : abandonner par un acte une échéance qui a un encaissement est refusé", await sqlRefuse(`UPDATE "CptEcheance" SET "etat" = 'ANNULEE', "abandonActeId" = '${retrait.id}' WHERE "id" = '${ACTa.echeances[0].id}'`, "CptEcheance_abandon_acte_check"));

  // ---------- 4 ter. Une ligne de taxe déclarée reste identique après un retrait, une ristourne, puis une annulation ----------
  await importer(csv([{ Police: "ACT-T", Produit: "P1", Client: "Traoré Ali", Fractionnement: "Mensuel", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "120000", Taxe: "8112" }]), user.id);
  const T = await contratDe("ACT-T");
  const eT = await encaissement(5, 20000);
  const idsT = [...(await identifier(eT.id, T.echeances[0].id, 10000)), ...(await identifier(eT.id, T.echeances[1].id, 10000))];
  await prisma.$transaction((tx) => validerRattachementsCpt(tx, idsT, { userId: rfcrh.id }));
  const declarationT = await prisma.$transaction((tx) => declarerMoisTcaCpt(tx, { mois: "2026-02-01" }, { userId: rfcrh.id }));
  verifier("taxe du contrat ACT-T déclarée (février, premier mois non déclaré)", declarationT.ok, JSON.stringify(declarationT));
  const photoTaxe = async () =>
    JSON.stringify({
      lignes: await prisma.cptLigneTaxe.findMany({ where: { declarationId: { not: null } }, orderBy: { id: "asc" } }),
      declarations: await prisma.cptDeclarationTca.findMany({ orderBy: { mois: "asc" } }),
      credits: await prisma.cptCreditTaxe.findMany({ orderBy: { id: "asc" } }),
    });
  const avantActes = await photoTaxe();
  const ligneT = await prisma.cptLigneTaxe.findFirstOrThrow({ where: { contratId: T.id, declarationId: { not: null } } });
  for (const [type, effet, ttc] of [
    ["Retrait", "2026-04-15", "-27000"],
    ["Ristourne", "2026-04-20", "-4000"],
    ["Annulation", "2026-07-01", "0"],
  ]) {
    const r = await importer(csv([{ Police: "ACT-T", Produit: "P1", Type: type, Effet: effet, Echeance: "2026-12-31", TTC: ttc, Taxe: type === "Annulation" ? "" : "-270" }]), user.id);
    verifier(`${type} appliqué sur le contrat à taxe déclarée`, r.bilan.actesCrees === 1, JSON.stringify(r.bilan));
    verifier(`${type} : lignes déclarées, déclarations et crédits de taxe identiques`, (await photoTaxe()) === avantActes);
  }
  verifier("SQL direct : la ligne déclarée ne se modifie pas", await sqlRefuse(`UPDATE "CptLigneTaxe" SET "montant" = 0 WHERE "id" = '${ligneT.id}'`, "CPT_LIGNE_TAXE_VERROUILLEE"));
  verifier("SQL direct : la ligne déclarée ne se supprime pas", await sqlRefuse(`DELETE FROM "CptLigneTaxe" WHERE "id" = '${ligneT.id}'`, "CPT_LIGNE_TAXE_VERROUILLEE"));

  // ---------- 5 bis. Acte sur une échéance couverte par un chèque non retrouvé ou par un rattachement en attente (C-57) ----------
  await importer(csv([{ Police: "ACT-D", Produit: "P1", Client: "Diallo Fatou", Fractionnement: "Mensuel", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "120000" }]), user.id);
  const D = await contratDe("ACT-D");
  const caisse = await prisma.cptCompte.create({ data: { libelle: "Caisse siège", type: "CAISSE" } });
  const banque = await prisma.cptCompte.create({ data: { libelle: "Banque", type: "BANQUE" } });
  const saisi = await prisma.$transaction((tx) =>
    saisirPieceCaisseCpt(tx, { genre: "CHEQUE", compteId: caisse.id, date: "2026-04-01", numero: "7001234", personne: "Diallo Fatou", montant: "10000", userId: user.id })
  );
  if (!saisi.ok) throw new Error(saisi.message);
  const idsCheque = await identifier(saisi.encaissementId, D.echeances[7].id, 10000);
  const e3 = await encaissement(3, 10000);
  const propose = await prisma.cptRattachement.create({
    data: { encaissementId: e3.id, echeanceId: D.echeances[8].id, montant: 10000, methode: "MONTANT_DATE", niveauPreuve: "DEDUCTION", statut: "PROPOSE", justification: "Proposition du moteur (essai)" },
  });
  const chequeAvant = JSON.stringify(await prisma.cptCheque.findFirstOrThrow({ where: { encaissementId: saisi.encaissementId } }));
  const g = await importer(csv([{ Police: "ACT-D", Produit: "P1", Type: "Retrait", Effet: "2026-04-15", Echeance: "2026-12-31", TTC: "-27000" }]), user.id);
  const signalement = await prisma.cptAnomalie.findFirst({ where: { importId: g.importId, type: "ACTE_ECHEANCIER_A_VERIFIER" } });
  verifier("l'acte signale le rattachement en attente et nomme le chèque", /Chèque n° 7001234/.test(JSON.stringify(signalement?.detail)) && /ne peut plus être confirmé ni validé/.test(JSON.stringify(signalement?.detail)), JSON.stringify(signalement?.detail));
  verifier("le chèque ne change pas", JSON.stringify(await prisma.cptCheque.findFirstOrThrow({ where: { encaissementId: saisi.encaissementId } })) === chequeAvant);
  verifier("les rattachements en attente ne changent pas", (await prisma.cptRattachement.findUniqueOrThrow({ where: { id: idsCheque[0] } })).statut === "CONFIRME" && (await prisma.cptRattachement.findUniqueOrThrow({ where: { id: propose.id } })).statut === "PROPOSE");
  const conf = await prisma.$transaction((tx) => confirmerRattachementsCpt(tx, [propose.id], { userId: commercial.id, recuReference: "RECU-9" }));
  verifier("confirmation refusée sur une échéance abandonnée", conf.ok && conf.resultats.every((x) => !x.ok && x.message === MESSAGE_ECHEANCE_ABANDONNEE_CPT), JSON.stringify(conf));
  const valChq = await prisma.$transaction((tx) => validerRattachementsCpt(tx, idsCheque, { userId: rfcrh.id }));
  verifier("validation du rattachement du chèque refusée (échéance abandonnée)", valChq.ok && valChq.resultats.every((x) => !x.ok && x.message === MESSAGE_ECHEANCE_ABANDONNEE_CPT), JSON.stringify(valChq));

  const aout = await prisma.cptEcheance.findFirstOrThrow({ where: { remplaceEcheanceId: D.echeances[7].id } });
  const ligneBanque = await prisma.cptEncaissement.create({
    data: { reference: "CPE-2026-900009", compteId: banque.id, referenceReleve: "BQ-ACTES-1", dateValeur: new Date("2026-04-20"), montant: 10000, typeFlux: "ENCAISSEMENT", statut: "A_RATTACHER", resteARattacher: 10000, creeParId: user.id },
  });
  const parts = { userId: commercial.id, encaissementId: ligneBanque.id, parts: [{ echeanceId: aout.id, montant: BigInt(aout.montantDu.toNumber() * 100) }], justification: "Reçu présenté par le client", recuReference: "RECU-BQ" };
  const couvert = await prisma.$transaction((tx) => identifierManuellementCpt(tx, parts));
  verifier("C-67 suit le remplacement : le crédit possible du chèque n'est pas identifié sur la remplaçante", !couvert.ok && /7001234/.test(couvert.ok ? "" : couvert.message), JSON.stringify(couvert));
  verifier(
    "SQL direct : la base refuse de valider ce crédit sur la remplaçante",
    await sqlRefuse(
      `INSERT INTO "CptRattachement" ("id","encaissementId","echeanceId","montant","methode","niveauPreuve","statut","justification","valideParId","valideAt","majAt") VALUES ('sql-chq','${ligneBanque.id}','${aout.id}',6625,'MANUELLE','A_CONFIRMER','VALIDE','Essai SQL','${rfcrh.id}',now(),now())`,
      "CPT_LIGNE_COUVERTE"
    )
  );
  const e6625 = await encaissement(4, 6625);
  const suggestions = await chargerSuggestionsRattachementCpt(prisma, e6625.id);
  const deD = suggestions.ok ? suggestions.suggestions.find((s) => s.numPolice === "ACT-A") : undefined;
  verifier("aide au rattachement : la suggestion est la plus ancienne échéance en cours par date (la remplaçante de mai, 3e par date)", deD?.datePrevue === "2026-05-01", JSON.stringify(suggestions, (_, v) => (typeof v === "bigint" ? String(v) : v)));
  const rejet = await prisma.$transaction((tx) => rejeterRattachementsCpt(tx, idsCheque, { userId: rfcrh.id, motif: "Échéance abandonnée par le retrait" }));
  verifier("le rattachement du chèque se rejette", rejet.ok && rejet.resultats.every((x) => x.ok), JSON.stringify(rejet));
  const apresRejet = await prisma.$transaction((tx) => identifierManuellementCpt(tx, parts));
  verifier("limite connue (C-57) : après le rejet, le crédit redevient rattachable", apresRejet.ok, JSON.stringify(apresRejet));

  // ---------- 5 ter. Annulation saisie le 01/12, effet au 01/03, échéance due le 15/01 (C-58) ----------
  const le = (j: string) => new Date(`${j}T10:00:00.000Z`);
  await importer(csv([{ Police: "ACT-F", Produit: "P1", Client: "Fofana Issa", Partenaire: "Courtier A", Fractionnement: "Mensuel", Effet: "2027-01-15", Echeance: "2028-01-14", TTC: "120000" }]), user.id, le("2026-12-01"));
  const futur = csv([{ Police: "ACT-F", Produit: "P1", Type: "Annulation", Effet: "2027-03-01", Echeance: "2028-01-14", TTC: "0" }]);
  const h = await importer(futur, user.id, le("2026-12-01"));
  const F0 = await contratDe("ACT-F");
  verifier("saisie le 01/12 : acte en attente, aucun acte, aucune échéance abandonnée, contrat en cours", h.bilan.actesEnAttente === 1 && h.bilan.actesCrees === 0 && F0.statut === "EN_COURS" && F0.abandonneLe === null && F0.actes.length === 1 && F0.echeances.every((x) => x.etat === "OUVERTE"), JSON.stringify(h.bilan));
  const h2 = await importer(csv([{ Police: "ACT-F", Produit: "P1", Type: "Annulation", Client: "Autre fichier", Effet: "2027-03-01", Echeance: "2028-01-14", TTC: "0" }]), user.id, le("2026-12-02"));
  verifier("le même acte en attente, revu, ne crée rien", h2.bilan.actesEnAttente === 0 && h2.bilan.lignesInchangees === 1 && (await prisma.cptActeAttente.count({ where: { contratId: F0.id } })) === 1, JSON.stringify(h2.bilan));
  const veille = await prisma.$transaction((tx) => appliquerActesEchusCpt(tx, { maintenant: le("2027-02-28") }));
  verifier("le 28/02 : rien ne s'applique", veille.appliques === 0 && (await contratDe("ACT-F")).statut === "EN_COURS", JSON.stringify(veille));
  const [j1, j2] = await Promise.all([1, 2].map(() => prisma.$transaction((tx) => appliquerActesEchusCpt(tx, { maintenant: le("2027-03-02") }))));
  verifier("le 02/03, deux passages simultanés : appliqué une seule fois", j1.appliques + j2.appliques === 1 && (await prisma.cptActe.count({ where: { contratId: F0.id, type: "ANNULATION" } })) === 1, JSON.stringify([j1, j2]));
  const F1 = await contratDe("ACT-F");
  verifier("après le 01/03 : les échéances des 15/01 et 15/02 restent dues", F1.echeances.slice(0, 2).every((x) => x.etat === "OUVERTE" && x.abandonneeLe === null), F1.echeances.slice(0, 3).map((x) => `${jour(x.datePrevue)} ${x.etat}`).join());
  verifier("après le 01/03 : les suivantes sont abandonnées à la date d'effet, contrat résilié à cette date", F1.echeances.slice(2).every((x) => x.etat === "ANNULEE" && jour(x.abandonneeLe!) === "2027-03-01") && F1.statut === "RESILIE" && jour(F1.abandonneLe!) === "2027-03-01");
  verifier("SQL direct : la saisie d'un acte en attente ne se modifie pas", await sqlRefuse(`UPDATE "CptActeAttente" SET "dateEffet" = '2027-04-01'`, "CPT_IMMUABLE"));

  // ---------- 5 quater. Un paiement déclaré sur la ligne d'un acte n'est pas ignoré ----------
  await importer(csv([{ Police: "ACT-P", Produit: "P1", Client: "Pita Rose", Fractionnement: "Comptant", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "10000" }]), user.id);
  const avecPaiement = [...COLONNES, { entete: "Paye", champ: "montantPaye", type: "montant", obligatoire: false }];
  COLONNES.push(avecPaiement[avecPaiement.length - 1]);
  ENTETES.push("Paye");
  const k = await importer(csv([{ Police: "ACT-P", Produit: "P1", Type: "Tranche", Effet: "2026-02-01", Echeance: "2026-12-31", TTC: "7000", Paye: "7000" }]), user.id);
  const P = await contratDe("ACT-P");
  const ficheP = await chargerFicheClientCpt(prisma, P.clientId, "2026-06-30");
  verifier("tranche déclarée payée sur un contrat non déclaré : 7 000 « déclaré payé non prouvé »", ficheP?.totaux.declarePayeNonProuve === "7000.00" && P.declarePaye === false, ficheP?.totaux.declarePayeNonProuve);
  verifier("anomalie « paiement déclaré sur un acte »", (await prisma.cptAnomalie.count({ where: { importId: k.importId, type: "PAIEMENT_DECLARE_SUR_ACTE" } })) === 1);
  const sans = await prisma.cptContrat.findMany({ where: contratsSansEncaissementWhere({} as never, new Date()), select: { numPolice: true } });
  verifier("contrôle hebdomadaire : le contrat est listé « déclaré payé sans encaissement »", sans.some((x) => x.numPolice === "ACT-P"), sans.map((x) => x.numPolice).join());

  // ---------- 5 quinquies. Référence et date de paiement déclarées sur la ligne d'un acte (C-82) ----------
  for (const [entete, champ, type] of [["Reference", "referencePaiement", "texte"], ["DatePaie", "datePaiement", "date"]]) {
    COLONNES.push({ entete, champ, type, obligatoire: false });
    ENTETES.push(entete);
  }
  await importer(csv([{ Police: "ACT-R", Produit: "P1", Client: "Rose Aka", Fractionnement: "Comptant", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "10000" }]), user.id);
  await importer(csv([{ Police: "ACT-R", Produit: "P1", Type: "Tranche", Effet: "2026-02-01", Echeance: "2026-12-31", TTC: "7000", Paye: "7000", Reference: "T_REFACTE0001", DatePaie: "2026-02-03" }]), user.id);
  const tranche = await prisma.cptActe.findFirstOrThrow({ where: { contrat: { numPolice: "ACT-R" }, type: "TRANCHE" } });
  verifier("C-82 : la référence et la date déclarées sur la ligne de l'acte sont enregistrées", tranche.referencePaiementDeclaree === "T_REFACTE0001" && jour(tranche.datePaiementDeclaree!) === "2026-02-03", JSON.stringify(tranche));
  const alerteRef = (importId: string) => prisma.cptAnomalie.count({ where: { importId, type: "REFERENCE_DEJA_UTILISEE" } });
  const meme = await importer(csv([{ Police: "ACT-R", Produit: "P1", Type: "Tranche", Effet: "2026-03-01", Echeance: "2026-12-31", TTC: "1000", Reference: "T_REFACTE0001" }]), user.id);
  verifier("C-82 : la même police qui reprend sa référence n'est pas signalée (même règle qu'une affaire nouvelle)", (await alerteRef(meme.importId)) === 0);
  const neuve = await importer(csv([{ Police: "ACT-S", Produit: "P1", Client: "Sery Ban", Fractionnement: "Comptant", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "7000", Paye: "7000", Reference: "T_REFACTE0001" }]), user.id);
  verifier("C-82 : une affaire nouvelle qui réutilise la référence d'une ligne d'acte est signalée « déjà utilisée »", (await alerteRef(neuve.importId)) === 1);
  const autreActe = await importer(csv([{ Police: "ACT-P", Produit: "P1", Type: "Tranche", Effet: "2026-04-01", Echeance: "2026-12-31", TTC: "2000", Reference: "T_REFACTE0001" }]), user.id);
  verifier("C-82 : une ligne d'acte d'une autre police qui la réutilise est signalée aussi", (await alerteRef(autreActe.importId)) === 1);
  // Acte à effet futur : la référence est gardée avec l'attente, contrôlée, puis reportée sur l'acte.
  await importer(csv([{ Police: "ACT-R", Produit: "P1", Type: "Annulation", Effet: "2026-11-01", Echeance: "2026-12-31", TTC: "0", Reference: "T_ATTENTE00001" }]), user.id, le("2026-03-15"));
  const surAttente = await importer(csv([{ Police: "ACT-T", Produit: "P1", Client: "Tano Ju", Fractionnement: "Comptant", Effet: "2026-01-01", Echeance: "2026-12-31", TTC: "3000", Reference: "T_ATTENTE00001" }]), user.id, le("2026-03-16"));
  verifier("C-82 : la référence d'un acte en attente compte déjà", (await alerteRef(surAttente.importId)) === 1);
  const liste = await listerContratsSansEncaissementCpt(prisma, FILTRES_SUIVI_VIDES_CPT, new Date("2026-06-30T00:00:00.000Z"), 1);
  const ligneR = liste.lignes.find((x) => x.numPolice === "ACT-R");
  verifier("C-82 : contrôle hebdomadaire, ACT-R listé avec la référence et la date de la ligne de son acte", ligneR?.referencePaiementDeclaree === "T_REFACTE0001" && jour(ligneR.datePaiement) === "2026-02-03" && !ligneR.dateParDefaut, JSON.stringify(ligneR));
  const periode = async (du: string, au: string) => (await listerContratsSansEncaissementCpt(prisma, { ...FILTRES_SUIVI_VIDES_CPT, du, au }, new Date("2026-06-30T00:00:00.000Z"), 1)).lignes.some((x) => x.numPolice === "ACT-R");
  verifier("C-82 : le filtre de période porte sur la date déclarée par l'acte", (await periode("2026-02-01", "2026-02-28")) && !(await periode("2026-05-01", "2026-05-31")));
  await prisma.$transaction((tx) => appliquerActesEchusCpt(tx, { maintenant: le("2026-11-02") }));
  const annulationAppliquee = await prisma.cptActe.findFirstOrThrow({ where: { contrat: { numPolice: "ACT-R" }, type: "ANNULATION" } });
  verifier("C-82 : l'acte en attente appliqué porte sa référence", annulationAppliquee.referencePaiementDeclaree === "T_ATTENTE00001", JSON.stringify(annulationAppliquee));
  verifier("SQL direct : la référence d'un acte ne se modifie pas", await sqlRefuse(`UPDATE "CptActe" SET "referencePaiementDeclaree" = 'AUTRE' WHERE "id" = '${tranche.id}'`, "CPT_IMMUABLE"));

  // ---------- 6. Deux imports simultanés d'un même acte ----------
  const simultane = (client: string) => csv([{ Police: "ACT-B", Produit: "P1", Type: "Tranche", Client: client, Effet: "2026-09-01", Echeance: "2026-12-31", TTC: "5000" }]);
  const [s1, s2] = await Promise.allSettled([importer(simultane("Un"), user.id), importer(simultane("Deux"), user.id)]);
  verifier("deux imports simultanés du même acte réussissent", s1.status === "fulfilled" && s2.status === "fulfilled", `${s1.status}/${s2.status}`);
  verifier("un seul acte et une seule échéance créés", (await prisma.cptActe.count({ where: { contrat: { numPolice: "ACT-B" }, type: "TRANCHE", date: new Date("2026-09-01") } })) === 1 && (await prisma.cptEcheance.count({ where: { contrat: { numPolice: "ACT-B" }, datePrevue: new Date("2026-09-01") } })) === 1);

  // ---------- 7. Immuabilité des actes ----------
  verifier("SQL direct : un acte ne se modifie pas (avant la mise en service)", await sqlRefuse(`UPDATE "CptActe" SET "primeTtc" = 1 WHERE "id" = '${retrait.id}'`, "CPT_IMMUABLE"));
  await prisma.cptMiseEnService.create({ data: { activeeParId: user.id, sauvegardeSha256: "a".repeat(64) } });
  verifier("SQL direct après mise en service : modification d'un acte refusée", await sqlRefuse(`UPDATE "CptActe" SET "date" = '2026-01-02' WHERE "id" = '${retrait.id}'`, "CPT_IMMUABLE"));
  verifier("SQL direct après mise en service : suppression d'un acte refusée", await sqlRefuse(`DELETE FROM "CptActe" WHERE "type" = 'ANNULATION'`, "CPT_IMMUABLE"));
  verifier("SQL direct après mise en service : vidage de la table refusé", await sqlRefuse(`TRUNCATE "CptActe" CASCADE`, "CPT_IMMUABLE"));

  console.log(resultats.join("\n"));
  const ko = resultats.filter((x) => x.startsWith("KO")).length;
  console.log(`\nGC-3d (actes en base) : ${resultats.length - ko}/${resultats.length} contrôles réussis`);
  await prisma.$disconnect();
  process.exit(ko === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
