// Gestion Compta, GC-10a — données des anomalies, écrites par les fonctions réelles du module, sur la base e2e JETABLE et neuve.
// Chaque double comptage connu est reproduit. Données 100 % synthétiques. Lancé par e2e/compta-gc10a.mjs.
//   npx tsx e2e/compta-gc10a-donnees.ts
import { createHash } from "node:crypto";

import { prisma } from "../backend/src/prisma";
import { annulerRattachementCpt } from "../backend/src/cptAnnulationRattachementDb";
import { enregistrerRemiseCpt, saisirPieceCaisseCpt } from "../backend/src/cptCaisseDb";
import { appliquerImportReleveCpt } from "../backend/src/cptImportReleve";
import { identifierManuellementCpt, validerRattachementsCpt } from "../backend/src/cptRattachement";
import { formatReleveProposeCpt, lireReleveCpt } from "../backend/src/cptReleve";

if (!/e2e|compta/i.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL doit viser une base jetable.");

const jourAvant = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const fcfa = (n: number) => BigInt(n) * BigInt(100);
function exiger<T extends { ok: boolean; message?: string }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`attendu accepté : ${r.message}`);
  return r as Extract<T, { ok: true }>;
}

async function main() {
  const idDe = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  const comptable = await idDe("compta-comptable@simassurances.test");
  const commercial = await idDe("compta-commercial@simassurances.test");
  const rfcrh = await idDe("compta-rfcrh@simassurances.test");
  const direction = await idDe("compta-direction@simassurances.test");

  const bni = await prisma.cptCompte.create({ data: { id: "co-bni", libelle: "BNI", type: "BANQUE" } });
  await prisma.cptCompte.create({ data: { id: "co-wave", libelle: "Wave Business", type: "WAVE_BUSINESS" } });
  const caisse = await prisma.cptCompte.create({ data: { id: "co-caisse", libelle: "Caisse siège", type: "CAISSE" } });
  const partenaire = await prisma.cptPartenaire.create({ data: { id: "pa-a", nom: "Courtier Anomalies", estApporteur: true } });
  const produit = await prisma.cptProduit.create({ data: { id: "pr-a", code: "ANO", libelle: "Produit anomalies", branche: "ACCIDENTS" } });
  const sansTaux = await prisma.cptProduit.create({ data: { id: "pr-b", code: "ANOB", libelle: "Produit sans taux", branche: "DECES" } });
  await prisma.cptTauxTca.create({ data: { branche: "ACCIDENTS", taux: "0.0725", dateEffet: new Date("2020-01-01"), creeParId: rfcrh } });
  const client = await prisma.cptClient.create({ data: { id: "cl-a", nom: "Client Anomalies" } });

  async function contrat(police: string, montant: number, p: { produitId?: string; reference?: string; declarePaye?: boolean } = {}) {
    const c = await prisma.cptContrat.create({
      data: {
        id: `ct-${police}`, numPolice: police, produitId: p.produitId ?? produit.id, natureContrat: "INDIVIDUEL", clientId: client.id, partenaireApporteurId: partenaire.id,
        dateEffet: new Date("2026-01-01"), dateEcheance: new Date("2027-12-31"), primeNetteHt: montant, primeTtc: montant, creeParId: comptable,
        referencePaiementDeclaree: p.reference ?? null, declarePaye: p.declarePaye ?? false, datePaiementDeclaree: p.declarePaye ? new Date(jourAvant(40)) : null,
      },
    });
    const e = await prisma.cptEcheance.create({
      data: { id: `ec-${police}`, contratId: c.id, rang: 1, periodeDebut: new Date("2026-01-01"), periodeFin: new Date("2027-12-31"), datePrevue: new Date("2026-01-05"), primeTtc: montant, primeHt: montant, montantDu: montant },
    });
    return { c, e };
  }

  let n = 0;
  async function releve(compteId: string, type: "RELEVE_BANQUE", lignes: string[]) {
    const contenu = Buffer.from(["Date de valeur,Référence,Libellé,Débit,Crédit", ...lignes].join("\n"), "utf8");
    const lecture = lireReleveCpt(contenu, formatReleveProposeCpt(type));
    const empreinte = createHash("sha256").update(contenu).digest("hex");
    const piece = await prisma.cptPieceJointe.create({ data: { url: `gc10a-${++n}-${empreinte.slice(0, 8)}.csv`, mime: "text/csv", taille: contenu.length, sha256: empreinte, deposeeParId: comptable } });
    await prisma.$transaction((tx) => appliquerImportReleveCpt(tx, { type, compteId, lecture: lecture.lecture, lignes: lecture.lignes, formatId: null, fichierId: piece.id, empreinte, userId: comptable }), { timeout: 120_000 });
  }
  const saisir = async (genre: "CHEQUE" | "ESPECES", numero: string, montant: string, date: string) =>
    exiger(await prisma.$transaction((tx) => saisirPieceCaisseCpt(tx, { genre, compteId: caisse.id, numero, personne: "Client Anomalies", montant, date, userId: comptable })));
  const remettre = async (type: "CHEQUES" | "ESPECES", id: string, date: string) =>
    exiger(await prisma.$transaction((tx) => enregistrerRemiseCpt(tx, { type, compteCaisseId: caisse.id, compteBanqueId: bni.id, date, encaissementIds: [id], userId: comptable })));
  const encaissement = (id: string, compteId: string, reference: string, montant: number, date: string, telephone: string | null = null) =>
    prisma.cptEncaissement.create({
      data: { id, reference, compteId, referenceReleve: `R-${id}`, dateValeur: new Date(date), montant, typeFlux: "ENCAISSEMENT", resteARattacher: montant, telephone, creeParId: comptable },
    });

  // a) Double comptage entre comptes : même montant, même téléphone, même jour, Wave et BNI.
  await encaissement("dblA", "co-wave", "CPE-2026-900001", 31000, jourAvant(6), "0700000001");
  await encaissement("dblB", bni.id, "CPE-2026-900002", 31000, jourAvant(6), "0700000001");

  // b) Remise appariée à une ligne ; une autre ligne du même montant, 5 jours après, reste à rattacher.
  const cheque = await saisir("CHEQUE", "4100", "41 000", jourAvant(12));
  await remettre("CHEQUES", cheque.encaissementId, jourAvant(12));
  await releve(bni.id, "RELEVE_BANQUE", [`${jourAvant(12)},BNI-REM-41,REMISE CHEQUE,,41000`, `${jourAvant(7)},BNI-AUTRE-41,VERSEMENT,,41000`]);

  // c) Espèces non déposées et une ligne de banque du même montant.
  await saisir("ESPECES", "R-52", "52 000", jourAvant(5));
  await releve(bni.id, "RELEVE_BANQUE", [`${jourAvant(3)},BNI-ESP-52,DEPOT,,52000`]);

  // d) Remise de plus de 7 jours jamais retrouvée.
  const oublie = await saisir("CHEQUE", "6300", "63 000", jourAvant(20));
  await remettre("CHEQUES", oublie.encaissementId, jourAvant(20));

  // e) Même référence de paiement déclarée par deux contrats ; f) et h) contrats déclarés payés sans encaissement.
  await contrat("ANO-REF-1", 1111, { reference: "T_PARTAGEE0001", declarePaye: true });
  await contrat("ANO-REF-2", 1112, { reference: "T_PARTAGEE0001" });

  // f) Taxe à régulariser : rattachement validé puis annulé. g) Taux manquant : validé sur un produit sans taux.
  async function valide(police: string, encId: string, montant: number, produitId?: string) {
    const { e } = await contrat(police, montant, { produitId });
    await encaissement(encId, bni.id, `CPE-2026-90${String(1000 + ++n)}`, montant, jourAvant(2));
    const ids = exiger(
      await prisma.$transaction((tx) => identifierManuellementCpt(tx, { userId: commercial, encaissementId: encId, parts: [{ echeanceId: e.id, montant: fcfa(montant) }], justification: "Paiement confirmé par le client", recuReference: "RECU-GC10A" })),
    ).ids;
    const v = exiger(await prisma.$transaction((tx) => validerRattachementsCpt(tx, ids, { userId: rfcrh })));
    if (!v.resultats[0].ok) throw new Error(v.resultats[0].message);
    return ids[0];
  }
  const aAnnuler = await valide("ANO-TAXE", "enTaxe", 107250);
  exiger(await prisma.$transaction((tx) => annulerRattachementCpt(tx, { rattachementId: aAnnuler, userId: direction, motif: "Contrat choisi par erreur à la saisie" })));
  await valide("ANO-SANSTAUX", "enSansTaux", 9000, sansTaux.id);

  // i) Anomalie d'import (production) et j) alerte d'écart avec les conventions.
  await prisma.cptAnomalie.create({ data: { id: "an-prod", type: "MONTANT_DIFFERENT_TARIF", objetEntite: "CONTRAT", objetId: "ct-ANO-REF-2", detail: { message: "Prime différente du tarif." } } });
  await prisma.cptAlerteControle.create({
    data: { id: "al-ecart", objet: "ECART_REMUNERATION", objetId: "ct-ANO-REF-1", palier: "ALERTE", detail: { contratId: "ct-ANO-REF-1", numPolice: "ANO-REF-1", nature: "COMMISSION", declare: "100.00", attendu: "90.00", ecart: "10.00", conventionIds: [], importId: "x" } },
  });
  console.log("données GC-10a écrites");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
