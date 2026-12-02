// Gestion Compta, lot GC-4f — CHÈQUES ET ESPÈCES sur une vraie base PostgreSQL JETABLE (jamais la base de dev).
// Lancé depuis la racine du dépôt par e2e/compta-gc1a-schema.sh (étape 23), sur une base FRAÎCHE « compta_caisse » dont toutes les
// migrations sont appliquées : DATABASE_URL doit viser une base dont le nom contient « compta ». Données 100 % synthétiques.
//  1. saisie de chèques et d'espèces ; doublon refusé ; deux saisies simultanées du même chèque : une seule passe ;
//  2. remise, puis import d'un relevé bancaire qui la contient : virement interne, aucune prime en double, contrôle mensuel juste ;
//  3. ordre inverse (relevé avant la remise) ; une prime de caisse n'est jamais « consommée » par un débit bancaire ; une remise ne
//     s'apparie qu'au relevé de SA banque ; rapprochement à la main ; deux remises simultanées du même chèque ;
//  4. chèque impayé : non rattaché neutralisé, rattaché et validé refusé sans rien changer ;
//  4 ter. annulation d'un rattachement validé (C-83 à C-86) : impayé après annulation seulement, échéance due, taxe, rémunération,
//         relevé passé identique, concurrence, gardes SQL, moteur ;
//  5. gardes de la base : saisie, statut, remise jamais modifiés ; après la mise en service, rien ne se supprime.
import { createHash } from "node:crypto";

import { prisma } from "../backend/src/prisma";
import { chargerChequesEtEspecesCpt, chargerRemisesCpt, declarerChequeImpayeCpt, enregistrerRemiseCpt, rapprocherRemiseCpt, saisirPieceCaisseCpt } from "../backend/src/cptCaisseDb";
import { MESSAGE_CHEQUE_NON_REMIS_CPT, MESSAGE_CHEQUE_NON_RETROUVE_CPT, MESSAGE_IMPAYE_RATTACHE_CPT, type GenreCaisseCpt } from "../backend/src/cptCaisse";
import { appliquerImportReleveCpt } from "../backend/src/cptImportReleve";
import { chargerControleMensuelReleves } from "../backend/src/cptControleRelevesDb";
import { confirmerRattachementsCpt, identifierManuellementCpt, lancerRapprochementCpt, rejeterRattachementsCpt, validerRattachementsCpt } from "../backend/src/cptRattachement";
import { formatReleveProposeCpt, lireReleveCpt, type TypeReleveCpt } from "../backend/src/cptReleve";
import { annulerRattachementCpt, listerRattachementsValidesCpt, listerTaxeARegulariserCpt } from "../backend/src/cptAnnulationRattachementDb";
import { MESSAGE_ANNULATION_CONFIRMEUR_CPT, MESSAGE_ANNULATION_VALIDEUR_CPT, MESSAGE_DEJA_ANNULE_CPT } from "../backend/src/cptAnnulationRattachement";
import { chargerReleveRemunerationCpt } from "../backend/src/cptReleveRemunerationDb";
import { chargerRemunerationPartenaireCpt } from "../backend/src/cptRemunerationDb";
import { enregistrerReglementPartenaireCpt } from "../backend/src/cptReglementPartenaireDb";
import { declarerMoisTcaCpt, rattraperTaxesManquantesCpt, taxerEncaissementCpt } from "../backend/src/cptTaxeDb";

const resultats: string[] = [];
const verifier = (nom: string, ok: boolean, detail = "") => resultats.push(`${ok ? "OK " : "KO "} ${nom}${detail ? ` — ${detail}` : ""}`);
const MAINTENANT = new Date("2026-04-20T10:00:00.000Z");
const fcfa = (n: number) => BigInt(n) * BigInt(100);

const ENTETE_BANQUE = "Date de valeur,Référence,Libellé,Débit,Crédit";
const ENTETE_HORS_BUSINESS = "Horodatage,Identifiant de transaction,Montant,Frais,Contrepartie,Téléphone,Libellé";
let compteurFichiers = 0;
async function importer(type: TypeReleveCpt, compteId: string, entete: string, lignes: string[], userId: string) {
  const contenu = Buffer.from([entete, ...lignes].join("\n"), "utf8");
  const lecture = lireReleveCpt(contenu, formatReleveProposeCpt(type));
  const empreinte = createHash("sha256").update(contenu).digest("hex");
  const piece = await prisma.cptPieceJointe.create({
    data: { url: `releve-${++compteurFichiers}-${empreinte.slice(0, 8)}.csv`, mime: "text/csv", taille: contenu.length, sha256: empreinte, deposeeParId: userId },
  });
  return prisma.$transaction(
    (tx) => appliquerImportReleveCpt(tx, { type, compteId, lecture: lecture.lecture, lignes: lecture.lignes, formatId: null, fichierId: piece.id, empreinte, userId, maintenant: MAINTENANT }),
    { timeout: 120_000, maxWait: 10_000 },
  );
}

async function refuseSql(nom: string, sql: string, attendu: string) {
  let message = "";
  try {
    await prisma.$executeRawUnsafe(sql);
  } catch (e) {
    message = String(e instanceof Error ? e.message : e);
  }
  verifier(nom, message.includes(attendu), message ? message.replace(/\s+/g, " ").slice(-200) : "accepté");
}

async function main() {
  if (!/compta/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable Gestion Compta.");

  const role = await prisma.role.create({ data: { name: "Rôle d'essai caisse" } });
  const mk = (email: string, nom: string) => prisma.user.create({ data: { fullName: nom, email, roleId: role.id } });
  const comptable = await mk("compta-gc4f-cpt@simassurances.test", "Comptable");
  const commercial = await mk("compta-gc4f-com@simassurances.test", "Commercial");
  const rfcrh = await mk("compta-gc4f-rf@simassurances.test", "RFCRH");
  const caisse = await prisma.cptCompte.create({ data: { libelle: "Caisse siège", type: "CAISSE" } });
  const bni = await prisma.cptCompte.create({ data: { libelle: "BNI", type: "BANQUE" } });
  const sgci = await prisma.cptCompte.create({ data: { libelle: "Autre banque", type: "BANQUE" } });
  const wave = await prisma.cptCompte.create({ data: { libelle: "Wave perso", type: "WAVE_HORS_BUSINESS" } });

  const saisir = (genre: GenreCaisseCpt, numero: string, montant: string, date = "2026-04-02", extra: { referenceClient?: string; compteId?: string } = {}) =>
    prisma.$transaction((tx) =>
      saisirPieceCaisseCpt(tx, { genre, compteId: extra.compteId ?? caisse.id, date, numero, personne: `Tireur ${numero}`, montant, referenceClient: extra.referenceClient, userId: comptable.id, maintenant: MAINTENANT }),
    );
  const remettre = (type: "CHEQUES" | "ESPECES", ids: string[], date: string, banqueId = bni.id) =>
    prisma.$transaction((tx) => enregistrerRemiseCpt(tx, { type, compteCaisseId: caisse.id, compteBanqueId: banqueId, date, encaissementIds: ids, userId: comptable.id, maintenant: MAINTENANT }));
  const impayer = (chequeId: string, date = "2026-04-15") =>
    prisma.$transaction((tx) => declarerChequeImpayeCpt(tx, { chequeId, date, motif: "Provision insuffisante signalée par la banque", userId: rfcrh.id, maintenant: MAINTENANT }));
  const exiger = <T extends { ok: boolean; message?: string }>(r: T) => {
    if (!r.ok) throw new Error(`attendu accepté : ${r.message}`);
    return r as Extract<T, { ok: true }>;
  };
  const enc = (id: string) => prisma.cptEncaissement.findUniqueOrThrow({ where: { id } });
  const primes = () => prisma.cptEncaissement.aggregate({ where: { typeFlux: "ENCAISSEMENT" }, _count: true, _sum: { montant: true } });

  // ---------- 1. Saisie ----------
  const c1 = exiger(await saisir("CHEQUE", "0012345", "100 000", "2026-04-02", { referenceClient: "POL-CHQ-1" }));
  const c2 = exiger(await saisir("CHEQUE", "0012346", "150 000", "2026-04-03"));
  const l1 = await enc(c1.encaissementId);
  const chq1 = await prisma.cptCheque.findUniqueOrThrow({ where: { encaissementId: c1.encaissementId } });
  verifier(
    "chèque reçu : encaissement CPE à rattacher sur la caisse, référence CHQ-0012345, chèque RECU lié",
    l1.reference === "CPE-2026-000001" && l1.referenceReleve === "CHQ-0012345" && l1.statut === "A_RATTACHER" && l1.resteARattacher.toString() === "100000" && l1.releveId === null && l1.referenceClient === "POL-CHQ-1" && chq1.statut === "RECU",
  );
  const e1 = exiger(await saisir("ESPECES", "R-45", "40 000"));
  verifier("reçu d'espèces : encaissement ESP-R-45 sans chèque", (await enc(e1.encaissementId)).referenceReleve === "ESP-R-45" && e1.chequeId === null);

  const doublon = await saisir("CHEQUE", " 00 12345 ", "999");
  verifier("le même numéro de chèque sur le compte est refusé avec un message clair", !doublon.ok && doublon.message.includes("déjà enregistré") && doublon.message.includes("CPE-2026-000001"), doublon.ok ? "accepté" : doublon.message);
  const avantSimultane = await prisma.cptEncaissement.count();
  const deux = await Promise.allSettled([saisir("CHEQUE", "SIMUL-1", "5 000"), saisir("CHEQUE", "SIMUL-1", "5 000")]);
  const passees = deux.filter((r) => r.status === "fulfilled" && r.value.ok).length;
  const refusees = deux.filter((r) => r.status === "fulfilled" && !r.value.ok && r.value.message.includes("déjà enregistré")).length;
  verifier("deux saisies simultanées du même chèque : une seule passe, l'autre reçoit « déjà enregistré »", passees === 1 && refusees === 1 && (await prisma.cptEncaissement.count()) === avantSimultane + 1 && (await prisma.cptCheque.count({ where: { numero: "SIMUL-1" } })) === 1, JSON.stringify(deux.map((r) => (r.status === "fulfilled" ? r.value.ok : String(r.reason)))));
  const surBanque = await saisir("CHEQUE", "X1", "10", "2026-04-02", { compteId: bni.id });
  verifier("un chèque ne se saisit que sur un compte de caisse", !surBanque.ok && surBanque.message.includes("Caisse"));
  await prisma.cptPeriode.create({ data: { mois: new Date("2026-01-01"), statut: "CLOTUREE", clotureeParId: rfcrh.id, clotureeAt: MAINTENANT } });
  const clos = await saisir("CHEQUE", "X2", "10", "2026-01-15");
  verifier("mois clôturé refusé (RG-08)", !clos.ok && clos.message.includes("clôturé"));

  // ---------- 2. Remise, puis relevé de la banque ----------
  const avant = await primes();
  const remise = exiger(await remettre("CHEQUES", [c1.encaissementId, c2.encaissementId], "2026-04-06"));
  verifier("remise de 2 chèques : 250 000, pas encore retrouvée", remise.total === "250000.00" && !remise.retrouvee && !remise.ambigu, JSON.stringify(remise));
  const sortie = await prisma.cptEncaissement.findFirstOrThrow({ where: { reference: remise.reference } });
  verifier("la remise écrit un débit de caisse sans objet ; les chèques passent « remis en banque »", sortie.typeFlux === "AUTRE_DEBIT" && sortie.compteId === caisse.id && sortie.statut === "SANS_OBJET" && (await prisma.cptCheque.count({ where: { statut: "REMIS_EN_BANQUE", dateRemiseBanque: new Date("2026-04-06") } })) === 2);
  verifier("la remise ne crée aucune prime", (await primes())._sum.montant?.toString() === avant._sum.montant?.toString());
  const deja = await remettre("CHEQUES", [c1.encaissementId], "2026-04-07");
  verifier("un chèque ne se remet pas deux fois", !deja.ok && deja.message.includes("déjà sur un bordereau"));

  // Un autre compte qui crédite le même montant ne s'apparie pas (la remise va à la BNI).
  const autre = await importer("RELEVE_BANQUE", sgci.id, ENTETE_BANQUE, ["2026-04-07,SG-1,VIREMENT CLIENT,,250000"], comptable.id);
  verifier("le crédit de même montant d'une AUTRE banque reste une prime à rattacher", autre.bilan.virementsApparies === 0 && autre.bilan.parType.ENCAISSEMENT === 1, JSON.stringify(autre.bilan.parType));

  const releveBni = await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-08,BNI-REM-1,REMISE CHEQUES,,250000", "2026-04-08,BNI-CLI-1,VIREMENT CLIENT,,70000"], comptable.id);
  verifier("relevé BNI : la remise est reconnue comme virement interne, le client reste une prime", releveBni.bilan.virementsApparies === 1 && releveBni.bilan.parType.VIREMENT_INTERNE_ENTRANT === 1 && releveBni.bilan.parType.ENCAISSEMENT === 1, JSON.stringify(releveBni.bilan.parType));
  const apresImport = await primes();
  verifier("aucun doublon de prime : seuls les deux clients bancaires s'ajoutent (250 000 + 70 000)", Number(apresImport._sum.montant) - Number(avant._sum.montant) === 320000 && apresImport._count === avant._count + 2, `${avant._sum.montant} → ${apresImport._sum.montant}`);
  const sortieApres = await enc(sortie.id);
  verifier("le débit de caisse est devenu un virement sortant, avec son transfert", sortieApres.typeFlux === "VIREMENT_INTERNE_SORTANT" && (await prisma.cptTransfertInterne.count({ where: { encaissementSortantId: sortie.id, compteCibleId: bni.id } })) === 1);
  const controle = await chargerControleMensuelReleves(prisma);
  const ligneBni = controle.find((l) => l.compteId === bni.id)!;
  verifier("contrôle mensuel BNI juste : 320 000 = 70 000 à rattacher + 250 000 de virement reçu", ligneBni.coherent && ligneBni.creditsReleve === fcfa(320000) && ligneBni.primesARattacher === fcfa(70000) && ligneBni.virementsInternesRecus === fcfa(250000));

  // ---------- 3. Ordre inverse, protections, rapprochement à la main ----------
  await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-10,BNI-ESP-1,VERSEMENT ESPECES,,40000"], comptable.id);
  const depot = exiger(await remettre("ESPECES", [e1.encaissementId], "2026-04-09"));
  verifier("relevé importé AVANT la saisie du dépôt : la ligne de la banque est retrouvée", depot.retrouvee, JSON.stringify(depot));
  const ligneEsp = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: "BNI-ESP-1" } });
  verifier("la ligne de la banque devient virement reçu, sans objet", ligneEsp.typeFlux === "VIREMENT_INTERNE_ENTRANT" && ligneEsp.statut === "SANS_OBJET" && ligneEsp.resteARattacher.toString() === "0");
  verifier("contrôle mensuel toujours juste après le rapprochement inverse", (await chargerControleMensuelReleves(prisma)).every((l) => l.coherent));

  const e2 = exiger(await saisir("ESPECES", "R-46", "33 000", "2026-04-11"));
  const retrait = await importer("RELEVE_BANQUE", sgci.id, ENTETE_BANQUE, ["2026-04-11,SG-RET-1,RETRAIT,33000,"], comptable.id);
  verifier("un débit bancaire de même montant ne « consomme » pas un reçu de caisse : la prime reste à rattacher", retrait.bilan.virementsApparies === 0 && (await enc(e2.encaissementId)).typeFlux === "ENCAISSEMENT" && (await enc(e2.encaissementId)).statut === "A_RATTACHER", JSON.stringify(retrait.bilan.parType));

  const c3 = exiger(await saisir("CHEQUE", "900", "80 000", "2026-04-01"));
  const tardive = exiger(await remettre("CHEQUES", [c3.encaissementId], "2026-04-01"));
  await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-14,BNI-TARD-1,REMISE CHEQUE,,80000"], comptable.id);
  const suivi = await chargerRemisesCpt(prisma, { maintenant: MAINTENANT, delaiJours: 7, avecCandidates: true });
  const r = suivi.nonRetrouvees.find((x) => x.reference === tardive.reference);
  verifier("créditée 13 jours après : non retrouvée, signalée, et la ligne est proposée au rapprochement", r?.etat === "NON_RETROUVEE" && r.age === 19 && r.candidates.length === 1 && r.candidates[0].refus === null && suivi.nbNonRetrouvees === 1, JSON.stringify(r));
  verifier("avec un délai de 30 jours elle n'est pas encore signalée", (await chargerRemisesCpt(prisma, { maintenant: MAINTENANT, delaiJours: 30 })).nbNonRetrouvees === 0);
  const remiseTardive = await prisma.cptRemise.findFirstOrThrow({ where: { sortie: { reference: tardive.reference } } });
  const manuel = await prisma.$transaction((tx) => rapprocherRemiseCpt(tx, { remiseId: remiseTardive.id, encaissementId: r!.candidates[0].id, userId: comptable.id }));
  verifier("rapprochement à la main accepté", manuel.ok, manuel.ok ? "" : manuel.message);
  const rejoue = await prisma.$transaction((tx) => rapprocherRemiseCpt(tx, { remiseId: remiseTardive.id, encaissementId: r!.candidates[0].id, userId: comptable.id }));
  verifier("rejoué : refusé", !rejoue.ok && rejoue.message.includes("déjà retrouvée"));
  verifier("plus aucune remise signalée, contrôle mensuel juste", (await chargerRemisesCpt(prisma, { maintenant: MAINTENANT, delaiJours: 7 })).nbNonRetrouvees === 0 && (await chargerControleMensuelReleves(prisma)).every((l) => l.coherent));

  const c4 = exiger(await saisir("CHEQUE", "901", "12 000", "2026-04-12"));
  const simultanees = await Promise.allSettled([remettre("CHEQUES", [c4.encaissementId], "2026-04-12"), remettre("CHEQUES", [c4.encaissementId], "2026-04-12")]);
  verifier("deux remises simultanées du même chèque : une seule passe", simultanees.filter((x) => x.status === "fulfilled" && x.value.ok).length === 1 && (await prisma.cptRemiseLigne.count({ where: { encaissementId: c4.encaissementId } })) === 1);
  // Un virement Wave → BNI ordinaire (GC-4d) reste reconnu : le second mécanisme n'existe pas.
  await importer("RELEVE_WAVE_HORS_BUSINESS", wave.id, ENTETE_HORS_BUSINESS, ["2026-04-16 10:00:00,W-VIR-1,-61000,0,SIM Assurances,,Virement vers BNI"], comptable.id);
  const virement = await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-16,BNI-W-1,VIREMENT DE WAVE,,61000"], comptable.id);
  verifier("le virement Wave → banque ordinaire est toujours reconnu", virement.bilan.virementsApparies === 1);

  // ---------- 4. Impayé ----------
  const chq2 = await prisma.cptCheque.findUniqueOrThrow({ where: { encaissementId: c2.encaissementId } });
  const nbAvant = await prisma.cptEncaissement.count();
  const impaye = await impayer(chq2.id);
  const l2 = await enc(c2.encaissementId);
  verifier(
    "impayé non rattaché : chèque IMPAYE (date, motif, auteur), encaissement soldé « pas une prime », rien de supprimé",
    impaye.ok && l2.statut === "SOLDE" && l2.montantPasUnePrime.toString() === "150000" && l2.resteARattacher.toString() === "0" && (l2.motifPasUnePrime ?? "").includes("impayé le 15/04/2026") && (await prisma.cptEncaissement.count()) === nbAvant &&
      (await prisma.cptCheque.count({ where: { id: chq2.id, statut: "IMPAYE", impayeParId: rfcrh.id, dateImpaye: new Date("2026-04-15") } })) === 1,
    impaye.ok ? "" : impaye.message,
  );
  verifier("l'impayé est tracé dans l'audit avec son motif", (await prisma.cptAudit.count({ where: { entiteId: c2.encaissementId, action: "cheque_impaye", motif: { contains: "Provision" } } })) === 1);
  const encore = await impayer(chq2.id);
  verifier("impayé rejoué : refusé", !encore.ok && encore.message.includes("déjà impayé"));
  const nonRemis = exiger(await saisir("CHEQUE", "902", "9 000", "2026-04-12"));
  const refusNonRemis = await impayer(nonRemis.chequeId!);
  verifier("un chèque non remis ne se déclare pas impayé", !refusNonRemis.ok && refusNonRemis.message.includes("pas encore été remis"));

  // Chèque 1 : rattaché puis validé par le circuit normal (GC-5).
  const produit = await prisma.cptProduit.create({ data: { code: "P1", libelle: "Produit 1", branche: "ACCIDENTS" } });
  const client = await prisma.cptClient.create({ data: { nom: "Client Chèque" } });
  const contrat = await prisma.cptContrat.create({
    data: { numPolice: "POL-CHQ-1", produitId: produit.id, natureContrat: "INDIVIDUEL", clientId: client.id, dateEffet: new Date("2026-01-01"), dateEcheance: new Date("2026-12-31"), primeNetteHt: 100000, primeTtc: 100000, creeParId: comptable.id },
  });
  const echeance = await prisma.cptEcheance.create({ data: { contratId: contrat.id, rang: 1, periodeDebut: new Date("2026-01-01"), periodeFin: new Date("2026-12-31"), datePrevue: new Date("2026-04-01"), primeTtc: 100000, primeHt: 93000, taxe: 7000, montantDu: 100000 } });
  const identifier = () =>
    prisma.$transaction((tx) => identifierManuellementCpt(tx, { encaissementId: c1.encaissementId, parts: [{ echeanceId: echeance.id, montant: fcfa(100000) }], justification: "Chèque du client pour sa police", recuReference: "RECU-1", userId: commercial.id }));
  const id1 = exiger(await identifier());
  const enCours = await impayer(chq1.id);
  verifier("rattachement confirmé non validé : impayé refusé, il se rejette d'abord", !enCours.ok && enCours.message.includes("rejette d'abord"), enCours.ok ? "accepté" : enCours.message);
  await prisma.$transaction((tx) => rejeterRattachementsCpt(tx, id1.ids, { userId: rfcrh.id, motif: "Erreur de police à corriger" }));
  const id2 = exiger(await identifier());
  await prisma.$transaction((tx) => confirmerRattachementsCpt(tx, id2.ids, { userId: commercial.id, recuReference: "RECU-1" }));
  const valide = await prisma.$transaction((tx) => validerRattachementsCpt(tx, id2.ids, { userId: rfcrh.id, maintenant: MAINTENANT }));
  verifier("le chèque suit le circuit normal : rattachement validé, échéance soldée", valide.ok && valide.resultats.every((x) => x.ok) && (await prisma.cptEcheance.findUniqueOrThrow({ where: { id: echeance.id } })).etat === "SOLDEE", JSON.stringify(valide));
  const photoAvant = JSON.stringify([await enc(c1.encaissementId), await prisma.cptCheque.findUnique({ where: { id: chq1.id } }), await prisma.cptRattachement.findMany({ where: { encaissementId: c1.encaissementId }, orderBy: { id: "asc" } })]);
  const refus = await impayer(chq1.id);
  const photoApres = JSON.stringify([await enc(c1.encaissementId), await prisma.cptCheque.findUnique({ where: { id: chq1.id } }), await prisma.cptRattachement.findMany({ where: { encaissementId: c1.encaissementId }, orderBy: { id: "asc" } })]);
  verifier("impayé d'un chèque rattaché ET validé : refusé avec la marche à suivre, rien n'est défait", !refus.ok && refus.message === MESSAGE_IMPAYE_RATTACHE_CPT && photoAvant === photoApres, refus.ok ? "accepté" : refus.message);
  const vues = await chargerChequesEtEspecesCpt(prisma);
  verifier("l'écran grise le bouton avec la même raison", vues.remis.find((x) => x.numero === "0012345")?.refusImpaye === MESSAGE_IMPAYE_RATTACHE_CPT);

  // ---------- 4 bis. Validation d'un chèque : le relevé fait foi (RG-01) ; jamais la ligne de banque sur la même échéance ----------
  const contratAvec = async (police: string, montant: number) => {
    const ct = await prisma.cptContrat.create({
      data: { numPolice: police, produitId: produit.id, natureContrat: "INDIVIDUEL", clientId: client.id, dateEffet: new Date("2026-01-01"), dateEcheance: new Date("2026-12-31"), primeNetteHt: montant, primeTtc: montant, creeParId: comptable.id },
    });
    return prisma.cptEcheance.create({ data: { contratId: ct.id, rang: 1, periodeDebut: new Date("2026-01-01"), periodeFin: new Date("2026-12-31"), datePrevue: new Date("2026-04-01"), primeTtc: montant, primeHt: montant * 0.93, taxe: montant * 0.07, montantDu: montant } });
  };
  // L'échéance peut recevoir les DEUX montants : le plafond « montant dû » ne protège donc pas à lui seul.
  const double = await contratAvec("POL-DOUBLE", 142_000);
  const ch = exiger(await saisir("CHEQUE", "950", "71 000", "2026-04-17", { referenceClient: "POL-DOUBLE" }));
  const identifierSur = (encaissementId: string, echeanceId: string) =>
    prisma.$transaction((tx) => identifierManuellementCpt(tx, { encaissementId, parts: [{ echeanceId, montant: fcfa(71000) }], justification: "Paiement du client pour sa police", recuReference: "RECU-950", userId: commercial.id }));
  const valider = (ids: string[]) => prisma.$transaction((tx) => validerRattachementsCpt(tx, ids, { userId: rfcrh.id, maintenant: MAINTENANT }));
  const messageDe = (r: Awaited<ReturnType<typeof valider>>) => (r.ok ? (r.resultats[0].ok ? "validé" : r.resultats[0].message!) : r.message);
  const idCh = await identifierSur(ch.encaissementId, double.id);
  verifier("chèque reçu non remis : l'étape 1 est possible dès la réception", idCh.ok, idCh.ok ? "" : idCh.message);
  const idsCh = exiger(idCh).ids;
  const v1 = messageDe(await valider(idsCh));
  verifier("étape 2 refusée tant que le chèque n'est pas sur un bordereau", v1 === MESSAGE_CHEQUE_NON_REMIS_CPT, v1);
  const sqlValider = (id: string) => `UPDATE "CptRattachement" SET statut = 'VALIDE', "valideParId" = '${rfcrh.id}', "valideAt" = now() WHERE id = '${id}'`;
  await refuseSql("base : validation directe d'un chèque non remis refusée", sqlValider(idsCh[0]), "CPT_CHEQUE_NON_RETROUVE");

  exiger(await remettre("CHEQUES", [ch.encaissementId], "2026-04-17"));
  const v2 = messageDe(await valider(idsCh));
  verifier("étape 2 refusée tant que la remise n'est pas retrouvée sur un relevé", v2 === MESSAGE_CHEQUE_NON_RETROUVE_CPT, v2);
  await refuseSql("base : validation directe d'une remise non retrouvée refusée", sqlValider(idsCh[0]), "CPT_CHEQUE_NON_RETROUVE");

  // La banque crédite 6 jours plus tard : hors fenêtre, la ligne reste « à rattacher » alors que le chèque couvre déjà l'échéance.
  await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-23,BNI-DBL-1,REMISE CHEQUE POL-DOUBLE,,71000"], comptable.id);
  const ligneDbl = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: "BNI-DBL-1" } });
  verifier("la ligne de banque non rapprochée est bien « à rattacher »", ligneDbl.typeFlux === "ENCAISSEMENT" && ligneDbl.statut === "A_RATTACHER");
  await prisma.$transaction((tx) => lancerRapprochementCpt(tx, { userId: comptable.id }), { timeout: 60_000 });
  verifier("le moteur ne propose pas cette ligne sur l'échéance couverte par le chèque", (await prisma.cptRattachement.count({ where: { encaissementId: ligneDbl.id, echeanceId: double.id } })) === 0);
  const idDbl = await identifierSur(ligneDbl.id, double.id);
  verifier("identification manuelle de la ligne sur la même échéance refusée, les deux étant en attente", !idDbl.ok && idDbl.message.includes("chèque n° 950") && idDbl.message.includes("deux fois"), idDbl.ok ? "acceptée" : idDbl.message);
  // Une proposition écrite avant la garde (ou par un autre chemin) ne passe ni la confirmation ni la validation.
  const ancienne = await prisma.cptRattachement.create({ data: { encaissementId: ligneDbl.id, echeanceId: double.id, montant: 71000, methode: "MANUELLE", niveauPreuve: "A_CONFIRMER", justification: "Proposition antérieure" } });
  const conf = await prisma.$transaction((tx) => confirmerRattachementsCpt(tx, [ancienne.id], { userId: commercial.id, recuReference: "R" }));
  verifier("confirmation de la ligne couverte refusée", conf.ok && !conf.resultats[0].ok && conf.resultats[0].message!.includes("deux fois"), JSON.stringify(conf));
  await prisma.cptRattachement.update({ where: { id: ancienne.id }, data: { statut: "CONFIRME", confirmeParId: commercial.id, confirmeAt: MAINTENANT, recuReference: "R" } });
  const v3 = messageDe(await valider([ancienne.id]));
  verifier("validation de la ligne couverte refusée", v3.includes("chèque n° 950"), v3);
  await refuseSql("base : validation directe de la ligne couverte refusée", sqlValider(ancienne.id), "CPT_LIGNE_COUVERTE");
  verifier("aucune prime payée sur cette échéance", Number((await prisma.cptEcheance.findUniqueOrThrow({ where: { id: double.id } })).montantRegle) === 0);
  // Sortie normale : rejeter la ligne, rapprocher la remise, valider le chèque.
  await prisma.$transaction((tx) => rejeterRattachementsCpt(tx, [ancienne.id], { userId: rfcrh.id, motif: "C'est le crédit de la remise du chèque" }));
  const remiseDbl = await prisma.cptRemise.findFirstOrThrow({ where: { lignes: { some: { encaissementId: ch.encaissementId } } } });
  exiger(await prisma.$transaction((tx) => rapprocherRemiseCpt(tx, { remiseId: remiseDbl.id, encaissementId: ligneDbl.id, userId: comptable.id })));
  const v4 = messageDe(await valider(idsCh));
  verifier("remise retrouvée : le chèque se valide, la prime est comptée une fois", v4 === "validé" && Number((await prisma.cptEcheance.findUniqueOrThrow({ where: { id: double.id } })).montantRegle) === 71000, v4);
  // Espèces (C-98) : la règle des chèques. Confirmées dès le reçu, validées seulement une fois le dépôt retrouvé sur le relevé.
  const esp = exiger(await saisir("ESPECES", "R-99", "71 000", "2026-04-10"));
  const echEsp = await contratAvec("POL-ESP", 71_000);
  const idsEsp = exiger(await identifierSur(esp.encaissementId, echEsp.id)).ids;
  const v5 = messageDe(await valider(idsEsp));
  verifier("espèces non déposées : confirmées mais non validables", v5.includes("pas encore sur un bordereau de dépôt"), v5);
  await refuseSql("base : validation directe d'espèces non déposées refusée", sqlValider(idsEsp[0]), "CPT_ESPECES_NON_RETROUVEES");
  const depotEsp = exiger(await remettre("ESPECES", [esp.encaissementId], "2026-04-10"));
  const v6 = messageDe(await valider(idsEsp));
  verifier("espèces déposées, dépôt non retrouvé : toujours non validables", v6.includes("dépôt de ces espèces n'est pas encore retrouvé"), v6);
  // La ligne de banque hors de la fenêtre de 3 jours : elle peut être ce dépôt, elle ne se rattache pas à la même échéance.
  await importer("RELEVE_BANQUE", bni.id, ENTETE_BANQUE, ["2026-04-16,BNI-ESP-9,DEPOT ESPECES,,71000"], comptable.id);
  const ligneEsp9 = await prisma.cptEncaissement.findFirstOrThrow({ where: { referenceReleve: "BNI-ESP-9" } });
  const idEsp9 = await identifierSur(ligneEsp9.id, echEsp.id);
  verifier("ligne de banque du dépôt : refusée sur l'échéance que le reçu couvre", !idEsp9.ok && idEsp9.message.includes("reçu n° R-99"), idEsp9.ok ? "acceptée" : idEsp9.message);
  const remiseEsp = await prisma.cptRemise.findFirstOrThrow({ where: { lignes: { some: { encaissementId: esp.encaissementId } } } });
  exiger(await prisma.$transaction((tx) => rapprocherRemiseCpt(tx, { remiseId: remiseEsp.id, encaissementId: ligneEsp9.id, userId: comptable.id })));
  const v7 = messageDe(await valider(idsEsp));
  verifier("dépôt retrouvé : les espèces se valident, la prime comptée une fois", v7 === "validé" && Number((await prisma.cptEcheance.findUniqueOrThrow({ where: { id: echEsp.id } })).montantRegle) === 71000, `${v7} ${depotEsp.ok}`);

  // ---------- 4 ter. Annulation d'un rattachement validé (C-83) ; chèque impayé déjà validé (C-84) ----------
  const direction = await mk("compta-gc4f-dir@simassurances.test", "Direction");
  const le = (j: string) => new Date(`${j}T10:00:00.000Z`);
  const courtier = await prisma.cptPartenaire.create({ data: { nom: "Courtier Annulation", estApporteur: true } });
  await prisma.cptConvention.create({
    data: { partenaireId: courtier.id, produitCode: "P1", nature: "HONORAIRES", taux: "0.1", base: "TTC", faitGenerateur: "ENCAISSEMENT", modeReglement: "AU_PRORATA", dateEffet: new Date("2025-01-01"), creeParId: rfcrh.id },
  });
  await prisma.cptTauxTca.create({ data: { branche: "ACCIDENTS", taux: "0.0725", dateEffet: new Date("2025-01-01"), creeParId: rfcrh.id } });
  await prisma.$transaction((tx) => rattraperTaxesManquantesCpt(tx, { userId: rfcrh.id, maintenant: MAINTENANT }));
  const du = (await chargerRemunerationPartenaireCpt(prisma, courtier.id, "2026-04-20"))!.soldes.HONORAIRES.payable;
  const reglement = await prisma.$transaction((tx) =>
    enregistrerReglementPartenaireCpt(tx, { partenaireId: courtier.id, nature: "HONORAIRES", montant: (du / BigInt(100)).toString(), date: "2026-04-19", mode: "VIREMENT", referenceReglement: "VIR-HON-1" }, { userId: rfcrh.id, maintenant: MAINTENANT }),
  );
  verifier("honoraires versés sur la prime payée par le chèque", reglement.ok, JSON.stringify(reglement));
  const releveMars = async () =>
    JSON.stringify(await chargerReleveRemunerationCpt(prisma, courtier.id, "HONORAIRES", "2026-05-20", { du: "2026-04-01", au: "2026-04-30" }), (_, v) => (typeof v === "bigint" ? String(v) : v instanceof Map ? [...v] : v));
  const releveAvant = await releveMars();
  const soldeHonoraires = async () => (await chargerRemunerationPartenaireCpt(prisma, courtier.id, "2026-04-20"))!.soldes.HONORAIRES;
  const soldeAvant = await soldeHonoraires();

  const rattChq1 = await prisma.cptRattachement.findFirstOrThrow({ where: { encaissementId: c1.encaissementId, statut: "VALIDE" } });
  const lignesDe = (rattachementId: string) => prisma.cptLigneTaxe.findMany({ where: { rattachementId }, orderBy: { id: "asc" } });
  const taxeAvant = JSON.stringify(await lignesDe(rattChq1.id));
  const annuler = (rattachementId: string, userId: string, motif = "Chèque revenu impayé après validation") =>
    prisma.$transaction((tx) => annulerRattachementCpt(tx, { rattachementId, userId, motif, maintenant: le("2026-05-02") }), { timeout: 60_000 });
  const parValideur = await annuler(rattChq1.id, rfcrh.id);
  verifier("annulation par le validateur : refusée", !parValideur.ok && parValideur.message === MESSAGE_ANNULATION_VALIDEUR_CPT, JSON.stringify(parValideur));
  const parConfirmeur = await annuler(rattChq1.id, commercial.id);
  verifier("annulation par le confirmateur : refusée", !parConfirmeur.ok && parConfirmeur.message === MESSAGE_ANNULATION_CONFIRMEUR_CPT, JSON.stringify(parConfirmeur));
  const courte = await annuler(rattChq1.id, direction.id, "trop");
  verifier("motif trop court : refusé", !courte.ok && courte.message.includes("10 caractères"));
  const insertionSql = (id: string, rattachement: string, userId: string) =>
    `INSERT INTO "CptAnnulationRattachement" (id, "rattachementId", date, motif, "creeParId") VALUES ('${id}', '${rattachement}', DATE '2026-04-20', 'Insertion directe de test', '${userId}')`;
  await refuseSql("base : annulation par le validateur refusée en SQL direct", insertionSql("sql-1", rattChq1.id, rfcrh.id), "CPT_ANNULATION_RATTACHEMENT_AUTEUR");
  await refuseSql("base : annulation sans recalcul refusée en SQL direct (contrôle différé)", insertionSql("sql-2", rattChq1.id, direction.id), "CPT_ANNULATION_RATTACHEMENT_ECHEANCE");
  verifier("rien n'a été écrit par les tentatives", (await prisma.cptAnnulationRattachement.count()) === 0);

  const comptes = async () => JSON.stringify([await prisma.cptEncaissement.count(), await prisma.cptTransfertInterne.count(), await prisma.cptLigneTaxe.count()]);
  const comptesAvant = await comptes();
  const deux2 = await Promise.allSettled([annuler(rattChq1.id, direction.id), annuler(rattChq1.id, direction.id)]);
  const reussies = deux2.filter((x) => x.status === "fulfilled" && x.value.ok).length;
  const dejaDit = deux2.filter((x) => x.status === "fulfilled" && !x.value.ok && x.value.message === MESSAGE_DEJA_ANNULE_CPT).length;
  verifier("deux annulations simultanées : une seule passe, l'autre reçoit « déjà annulé »", reussies === 1 && dejaDit === 1 && (await prisma.cptAnnulationRattachement.count()) === 1, JSON.stringify(deux2, (_, v) => (typeof v === "bigint" ? String(v) : v)));

  const echApres = await prisma.cptEcheance.findUniqueOrThrow({ where: { id: echeance.id } });
  const encApres = await enc(c1.encaissementId);
  const rattApres = await prisma.cptRattachement.findUniqueOrThrow({ where: { id: rattChq1.id } });
  verifier("échéance de nouveau due depuis sa date prévue, montant revenu à rattacher, rattachement intact", echApres.etat === "OUVERTE" && Number(echApres.montantRegle) === 0 && echApres.datePrevue.toISOString().startsWith("2026-04-01") && encApres.statut === "A_RATTACHER" && encApres.resteARattacher.toString() === "100000" && JSON.stringify(rattApres) === JSON.stringify(rattChq1));
  const liste = await listerRattachementsValidesCpt(prisma, { annules: true });
  verifier("liste des annulés : motif, auteur, taxe signalée", liste.total === 1 && liste.lignes[0].annulation?.auteur === "Direction" && liste.lignes[0].taxe.lignes > 0, JSON.stringify(liste.lignes[0], (_, v) => (typeof v === "bigint" ? String(v) : v)));
  verifier("taxe : lignes inchangées, signalées « à régulariser » (pas encore déclarées)", JSON.stringify(await lignesDe(rattChq1.id)) === taxeAvant && (await listerTaxeARegulariserCpt(prisma)).every((l) => l.declaration === null && l.montant === fcfa(7000)) && (await listerTaxeARegulariserCpt(prisma)).length === 1 && liste.lignes[0].taxe.montant === fcfa(7000));
  const avance = await prisma.$transaction((tx) => taxerEncaissementCpt(tx, { encaissementId: c1.encaissementId, produitCode: "P1" }, { userId: rfcrh.id }));
  verifier("aucune avance de taxe sur cet argent (elle serait comptée deux fois)", !avance.ok && avance.message.includes("à régulariser"), JSON.stringify(avance));
  const rattrapage = await prisma.$transaction((tx) => rattraperTaxesManquantesCpt(tx, { userId: rfcrh.id }));
  verifier("le rattrapage des taxes ignore le rattachement annulé", rattrapage.lignesCreees === 0, JSON.stringify(rattrapage));
  const soldeApres = await soldeHonoraires();
  verifier("honoraires : le payable baisse, le versé au-delà devient une avance", soldeApres.payable === soldeAvant.payable - fcfa(10000) && soldeApres.paye === soldeAvant.paye && soldeApres.avance === soldeAvant.avance + fcfa(10000), JSON.stringify([soldeAvant, soldeApres], (_, v) => (typeof v === "bigint" ? String(v) : v)));
  verifier("relevé partenaire d'avril (passé) identique avant et après l'annulation", (await releveMars()) === releveAvant, `${releveAvant.length}`);
  verifier("l'annulation ne crée ni encaissement, ni virement, ni ligne de taxe", (await comptes()) === comptesAvant, comptesAvant);

  await prisma.$transaction((tx) => lancerRapprochementCpt(tx, { userId: comptable.id }), { timeout: 60_000 });
  verifier("le moteur ne repropose pas le couple annulé", (await prisma.cptRattachement.count({ where: { encaissementId: c1.encaissementId, echeanceId: echeance.id } })) === 2);
  const meme = await identifier();
  const nouvelle = meme.ok ? await prisma.cptRattachement.findUniqueOrThrow({ where: { id: meme.ids[0] } }) : null;
  verifier("identification du même couple de nouveau possible (C-86 modifié), avec la mention de l'annulation", nouvelle?.statut === "CONFIRME" && nouvelle.justification.includes("a été annulé le 02/05/2026"), meme.ok ? (nouvelle?.justification ?? "") : meme.message);
  // Rejetée ici pour que la suite du scénario (impayé) porte sur l'état d'avant ; le circuit complet est rejoué par compta-gc5c.
  if (meme.ok) await prisma.$transaction((tx) => rejeterRattachementsCpt(tx, meme.ids, { userId: rfcrh.id, motif: "Chèque impayé : rattachement non repris" }));

  const impayeApres = await impayer(chq1.id, "2026-04-20");
  const l1b = await enc(c1.encaissementId);
  verifier("après annulation : le chèque se marque impayé (geste séparé), montant « pas une prime »", impayeApres.ok && l1b.statut === "SOLDE" && l1b.montantPasUnePrime.toString() === "100000" && (await prisma.cptCheque.count({ where: { id: chq1.id, statut: "IMPAYE" } })) === 1, impayeApres.ok ? "" : impayeApres.message);

  // La même ligne de taxe se déclare avec le mois ; une taxe DÉJÀ déclarée ne change pas quand son rattachement est annulé.
  const declaration = await prisma.$transaction((tx) => declarerMoisTcaCpt(tx, { mois: "2026-04-01" }, { userId: rfcrh.id, maintenant: le("2026-05-05") }));
  verifier("avril se déclare", declaration.ok, JSON.stringify(declaration));
  const rattCh = await prisma.cptRattachement.findUniqueOrThrow({ where: { id: idsCh[0] } });
  const declarees = JSON.stringify(await lignesDe(rattCh.id));
  const aAnnuler = await prisma.$transaction((tx) => annulerRattachementCpt(tx, { rattachementId: rattCh.id, userId: direction.id, motif: "Mauvaise échéance choisie à la saisie", maintenant: le("2026-05-10") }), { timeout: 60_000 });
  verifier("annulation après déclaration : acceptée, lignes déclarées strictement identiques et signalées", aAnnuler.ok && aAnnuler.lignesTaxe > 0 && aAnnuler.taxeARegulariser === fcfa(4970) && JSON.stringify(await lignesDe(rattCh.id)) === declarees && (await listerTaxeARegulariserCpt(prisma)).some((l) => l.declaration !== null), JSON.stringify(aAnnuler, (_, v) => (typeof v === "bigint" ? String(v) : v)));

  await refuseSql("annulation : jamais modifiée en SQL direct", `UPDATE "CptAnnulationRattachement" SET motif = 'Motif réécrit après coup'`, "CPT_IMMUABLE");
  await refuseSql("annulation : jamais supprimée en SQL direct (même avant la mise en service)", `DELETE FROM "CptAnnulationRattachement"`, "CPT_IMMUABLE");

  // ---------- 5. Gardes de la base ----------
  await refuseSql("chèque : le montant ne change pas (avant même la mise en service)", `UPDATE "CptCheque" SET "montant" = 1 WHERE "id" = '${chq1.id}'`, "CPT_IMMUABLE");
  await refuseSql("chèque : le statut ne recule pas", `UPDATE "CptCheque" SET "statut" = 'RECU' WHERE "id" = '${chq1.id}'`, "CPT_IMMUABLE");
  await refuseSql("chèque : la date de remise ne se réécrit pas", `UPDATE "CptCheque" SET "dateRemiseBanque" = DATE '2026-04-19' WHERE "id" = '${chq1.id}'`, "CPT_IMMUABLE");
  await refuseSql("chèque : le motif d'un impayé ne se réécrit pas", `UPDATE "CptCheque" SET "motifImpaye" = 'Un tout autre motif' WHERE "id" = '${chq2.id}'`, "CPT_IMMUABLE");
  await refuseSql("chèque : impayé sans motif refusé", `UPDATE "CptCheque" SET "statut" = 'IMPAYE' WHERE "id" = '${ch.chequeId}'`, "CptCheque_impaye_check");
  await refuseSql("encaissement d'un chèque : montant immuable", `UPDATE "CptEncaissement" SET "montant" = 1 WHERE "id" = '${c1.encaissementId}'`, "CPT_IMMUABLE");
  await refuseSql("remise : jamais modifiée", `UPDATE "CptRemise" SET "total" = 1 WHERE "id" = '${remiseTardive.id}'`, "CPT_IMMUABLE");
  await refuseSql("remise : une ligne ajoutée après coup casse le total, refusée", `INSERT INTO "CptRemiseLigne" ("id","remiseId","encaissementId") VALUES ('intrus','${remiseTardive.id}','${nonRemis.encaissementId}')`, "CPT_REMISE");
  await prisma.cptMiseEnService.create({ data: { activeeParId: rfcrh.id, sauvegardeSha256: "sha-synthetique" } });
  await refuseSql("après mise en service : un chèque ne se supprime pas", `DELETE FROM "CptCheque" WHERE "id" = '${nonRemis.chequeId}'`, "CPT_IMMUABLE");
  await refuseSql("après mise en service : l'encaissement d'espèces ne se supprime pas", `DELETE FROM "CptEncaissement" WHERE "id" = '${e2.encaissementId}'`, "CPT_IMMUABLE");
  await refuseSql("après mise en service : une ligne de remise ne se supprime pas", `DELETE FROM "CptRemiseLigne" WHERE "remiseId" = '${remiseTardive.id}'`, "CPT_IMMUABLE");
  await refuseSql("après mise en service : une remise ne se supprime pas", `DELETE FROM "CptRemise" WHERE "id" = '${remiseTardive.id}'`, "CPT_IMMUABLE");
  await refuseSql("après mise en service : TRUNCATE des remises interdit", `TRUNCATE "CptRemise" CASCADE`, "CPT_IMMUABLE");
  await refuseSql("après mise en service : TRUNCATE des annulations de rattachements interdit", `TRUNCATE "CptAnnulationRattachement" CASCADE`, "CPT_IMMUABLE");

  console.log(resultats.join("\n"));
  const ko = resultats.filter((x) => x.startsWith("KO")).length;
  console.log(`${resultats.length - ko}/${resultats.length} contrôles réussis`);
  if (ko > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.log(resultats.join("\n"));
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
