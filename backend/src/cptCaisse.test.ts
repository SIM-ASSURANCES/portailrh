import { describe, expect, it } from "vitest";

import {
  apparierRemiseCpt,
  controlerImpayeCpt,
  controlerSaisieCaisseCpt,
  estLigneBancaireDuChequeCpt,
  etatRemiseCpt,
  MESSAGE_CHEQUE_NON_REMIS_CPT,
  MESSAGE_CHEQUE_NON_RETROUVE_CPT,
  refusValidationChequeCpt,
  MESSAGE_IMPAYE_RATTACHE_CPT,
  messageDoublonCaisseCpt,
  normaliserNumeroCaisseCpt,
  referenceCaisseCpt,
  refusDateOperationCpt,
  refusImpayeCpt,
  refusRapprochementRemiseCpt,
  refusRemiseCpt,
  type LigneBanqueCandidateCpt,
  type PieceARemettreCpt,
  type SituationChequeCpt,
  MESSAGE_ESPECES_NON_DEPOSEES_CPT,
  MESSAGE_ESPECES_NON_RETROUVEES_CPT,
  messageLigneCouverteCpt,
  refusValidationEspecesCpt,
} from "./cptCaisse";
import { declarerChequeImpayeCpt, saisirPieceCaisseCpt, type CptCaisseTx } from "./cptCaisseDb";
import { controleMensuelReleves } from "./cptControleReleves";
import { bilanReconnaissance, reconnaitreLignesReleve, type LigneReleveComplete } from "./cptReconnaissance";

const n = (v: number) => BigInt(v);
const contexte = { aujourdhui: "2026-11-30", moisClotures: new Set(["2026-09"]) };

const ligneBanque = (reference: string, dateValeur: string, montant: bigint): LigneReleveComplete => ({
  numeroLigne: 1,
  reference,
  dateValeur,
  montant,
  frais: null,
  net: null,
  typeSource: null,
  payeur: null,
  telephone: null,
  referenceClient: null,
  libelle: "REMISE CHEQUES",
  sessionPaiement: null,
});

describe("remise en banque : une prime comptée une seule fois", () => {
  it("relevé importé APRÈS la remise : le crédit de la banque est un virement interne, pas un encaissement", () => {
    // Le débit de caisse de la remise est la contrepartie « sortie » que l'import (GC-4d) fournit à la reconnaissance de GC-4c.
    const reconnues = reconnaitreLignesReleve([ligneBanque("VIR-1", "2026-11-12", n(25_000_000))], {
      compteId: "banque",
      referencesExistantes: new Set(),
      contreparties: [{ id: "sortie-remise", compteId: "caisse", dateValeur: "2026-11-10", montant: n(25_000_000), sens: "SORTIE" }],
    });
    expect(reconnues[0]).toMatchObject({ typeFlux: "VIREMENT_INTERNE_ENTRANT", raison: "VIREMENT_APPARIE", contrepartieId: "sortie-remise" });
    expect(bilanReconnaissance(reconnues).parType.ENCAISSEMENT).toBe(0);
  });

  it("le contrôle mensuel de la banque concorde avec la remise en virement reçu, sans prime à rattacher", () => {
    const [l] = controleMensuelReleves(
      [{ compteId: "banque", periode: "2026-11-01", nbReleves: 1, totalCredits: n(25_000_000) }],
      [{ compteId: "banque", periode: "2026-11-01", typeFlux: "VIREMENT_INTERNE_ENTRANT", montant: n(25_000_000), resteARattacher: n(0), montantPasUnePrime: n(0) }],
    );
    expect(l.coherent).toBe(true);
    expect(l.primesARattacher + l.primesRattachees).toBe(n(0));
    expect(l.virementsInternesRecus).toBe(n(25_000_000));
  });

  const remise = { reference: "REMISE-CPE-2026-000002", date: "2026-11-10", total: n(25_000_000), compteCaisseId: "caisse" };
  const credit = (id: string, dateValeur: string, montant = n(25_000_000)) => ({ id, compteId: "banque", dateValeur, montant });

  it("relevé importé AVANT la saisie de la remise : le crédit déjà en base est retrouvé", () => {
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-12")], [])).toEqual({ contrepartieId: "a", ambigu: false });
  });

  it("au-delà de 3 jours, autre montant ou aucun crédit : rien n'est apparié", () => {
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-14")], []).contrepartieId).toBeNull();
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-11", n(25_000_100))], []).contrepartieId).toBeNull();
    expect(apparierRemiseCpt(remise, [], [])).toEqual({ contrepartieId: null, ambigu: false });
  });

  it("deux crédits aussi proches, ou une autre remise du même montant : ambigu, un humain tranche", () => {
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-11"), credit("b", "2026-11-11")], [])).toEqual({ contrepartieId: null, ambigu: true });
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-11")], [{ date: "2026-11-09", total: n(25_000_000) }])).toEqual({ contrepartieId: null, ambigu: true });
    expect(apparierRemiseCpt(remise, [credit("a", "2026-11-11")], [{ date: "2026-10-01", total: n(25_000_000) }]).contrepartieId).toBe("a");
  });

  it("remise signalée à partir du délai paramétré (seuil inclus), jamais une fois retrouvée", () => {
    expect(etatRemiseCpt({ date: "2026-11-24", retrouvee: false }, "2026-11-30", 7)).toEqual({ etat: "EN_ATTENTE", age: 6 });
    expect(etatRemiseCpt({ date: "2026-11-23", retrouvee: false }, "2026-11-30", 7)).toEqual({ etat: "NON_RETROUVEE", age: 7 });
    expect(etatRemiseCpt({ date: "2026-01-01", retrouvee: true }, "2026-11-30", 7).etat).toBe("RETROUVEE");
  });

  it("rapprochement à la main : montant exact, ligne libre du compte de la remise", () => {
    const r = { compteBanqueId: "banque", total: n(100), date: "2026-11-10", retrouvee: false };
    const ligne: LigneBanqueCandidateCpt = {
      compteId: "banque",
      typeFlux: "ENCAISSEMENT",
      statut: "A_RATTACHER",
      dateValeur: "2026-11-20",
      montant: n(100),
      resteARattacher: n(100),
      montantPasUnePrime: n(0),
      rattachementsVivants: 0,
      avanceDeTaxe: false,
    };
    expect(refusRapprochementRemiseCpt(r, ligne)).toBeNull();
    expect(refusRapprochementRemiseCpt({ ...r, retrouvee: true }, ligne)).toMatch(/déjà retrouvée/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, compteId: "autre" })).toMatch(/compte de banque/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, montant: n(101) })).toMatch(/montant/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, dateValeur: "2026-11-01" })).toMatch(/avant sa date/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, rattachementsVivants: 1 })).toMatch(/comptée deux fois/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, montantPasUnePrime: n(1), resteARattacher: n(99) })).toMatch(/classée/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, avanceDeTaxe: true })).toMatch(/avance de taxe/);
    expect(refusRapprochementRemiseCpt(r, { ...ligne, typeFlux: "VIREMENT_INTERNE_ENTRANT" })).toMatch(/crédit en attente/);
  });
});

describe("saisie d'un chèque ou d'un reçu", () => {
  const saisie = { date: "2026-11-30", numero: " 00 123 a ", personne: "  Société   TEST ", montant: "250 000", referenceClient: " POL-1 " };

  it("normalise le numéro (zéros gardés) et le montant en FCFA", () => {
    const r = controlerSaisieCaisseCpt("CHEQUE", saisie, contexte);
    expect(r).toEqual({ ok: true, valeurs: { date: "2026-11-30", numero: "00123A", personne: "Société TEST", montant: n(25_000_000), referenceClient: "POL-1" } });
    expect(referenceCaisseCpt("CHEQUE", "00123A")).toBe("CHQ-00123A");
    expect(referenceCaisseCpt("ESPECES", "45")).toBe("ESP-45");
    expect(normaliserNumeroCaisseCpt("  ")).toBeNull();
    expect(normaliserNumeroCaisseCpt("n°12")).toBeNull();
  });

  it("refuse date future, mois clôturé, date impossible, montant nul ou avec décimales, personne vide", () => {
    for (const [champ, valeur] of [
      ["date", "2026-12-01"],
      ["date", "2026-09-15"],
      ["date", "2026-02-30"],
      ["montant", "0"],
      ["montant", "12,5"],
      ["montant", "-4"],
      ["personne", "A"],
      ["numero", ""],
    ] as const) {
      const r = controlerSaisieCaisseCpt("ESPECES", { ...saisie, [champ]: valeur }, contexte);
      expect(r.ok, `${champ}=${valeur}`).toBe(false);
      if (!r.ok) expect(r.erreurs[champ], `${champ}=${valeur}`).toBeTruthy();
    }
    expect(refusDateOperationCpt("2026-09-30", contexte)).toMatch(/clôturé/);
  });

  it("un numéro déjà saisi sur le compte est refusé avec un message clair, sans rien écrire (RG-04)", async () => {
    const ecritures: string[] = [];
    const db = {
      cptPeriode: { findMany: async () => [] },
      cptCompte: { findUnique: async () => ({ id: "c", libelle: "Caisse siège", type: "CAISSE", actif: true }) },
      $executeRaw: async () => 0,
      cptEncaissement: {
        findUnique: async () => ({ reference: "CPE-2026-000007", dateValeur: new Date("2026-11-02T00:00:00Z") }),
        create: async () => ecritures.push("encaissement"),
      },
      cptCheque: { create: async () => ecritures.push("cheque") },
    } as unknown as CptCaisseTx;
    const r = await saisirPieceCaisseCpt(db, { ...saisie, genre: "CHEQUE", compteId: "c", userId: "u", maintenant: new Date("2026-11-30T10:00:00Z") });
    expect(r).toEqual({ ok: false, message: messageDoublonCaisseCpt("CHEQUE", "00123A", "Caisse siège", { reference: "CPE-2026-000007", date: "2026-11-02" }) });
    expect(r.ok ? "" : r.message).toBe(
      "Le chèque n° 00123A est déjà enregistré sur le compte « Caisse siège » (CPE-2026-000007, du 02/11/2026) : il n'est pas saisi une seconde fois.",
    );
    expect(ecritures).toEqual([]);
  });
});

describe("chèque : le relevé fait foi, jamais deux fois", () => {
  it("la validation attend la remise retrouvée sur un relevé", () => {
    expect(refusValidationChequeCpt({ surBordereau: false, remiseRetrouvee: false })).toBe(MESSAGE_CHEQUE_NON_REMIS_CPT);
    expect(refusValidationChequeCpt({ surBordereau: true, remiseRetrouvee: false })).toBe(MESSAGE_CHEQUE_NON_RETROUVE_CPT);
    expect(refusValidationChequeCpt({ surBordereau: true, remiseRetrouvee: true })).toBeNull();
  });

  const ligne = { compteId: "banque", compteType: "BANQUE", typeFlux: "ENCAISSEMENT", dateValeur: "2026-11-12", montant: n(100) };
  const remis = { dateReception: "2026-11-01", montant: n(40), remise: { compteBanqueId: "banque", date: "2026-11-10", total: n(100) } };

  it("reconnaît la ligne qui peut être le crédit du chèque (total du bordereau ou montant du chèque)", () => {
    expect(estLigneBancaireDuChequeCpt(ligne, remis)).toBe(true);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, montant: n(40), dateValeur: "2026-12-30" }, remis)).toBe(true);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, montant: n(99) }, remis)).toBe(false);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, compteId: "autre" }, remis)).toBe(false);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, dateValeur: "2026-11-06" }, remis)).toBe(false);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, compteType: "WAVE_BUSINESS" }, remis)).toBe(false);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, typeFlux: "VIREMENT_INTERNE_ENTRANT" }, remis)).toBe(false);
  });

  it("sans bordereau saisi : le montant du chèque, à partir de sa réception, sur toute banque", () => {
    const nonRemis = { ...remis, remise: null };
    expect(estLigneBancaireDuChequeCpt({ ...ligne, compteId: "autre", montant: n(40) }, nonRemis)).toBe(true);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, montant: n(100) }, nonRemis)).toBe(false);
    expect(estLigneBancaireDuChequeCpt({ ...ligne, montant: n(40), dateValeur: "2026-10-31" }, nonRemis)).toBe(false);
  });
});

describe("bordereau de remise", () => {
  const piece: PieceARemettreCpt = { libelle: "Le chèque n° 1", compteId: "caisse", genre: "CHEQUE", date: "2026-11-05", statutCheque: "RECU", dejaSurBordereau: false };
  const p = { type: "CHEQUES" as const, compteCaisseId: "caisse", date: "2026-11-10" };

  it("accepte des chèques reçus du même compte, refuse le reste", () => {
    expect(refusRemiseCpt(p, [piece], contexte)).toBeNull();
    expect(refusRemiseCpt(p, [], contexte)).toMatch(/Cochez/);
    expect(refusRemiseCpt(p, [{ ...piece, compteId: "autre" }], contexte)).toMatch(/compte de caisse/);
    expect(refusRemiseCpt(p, [{ ...piece, genre: "ESPECES", statutCheque: null }], contexte)).toMatch(/ne mélange pas/);
    expect(refusRemiseCpt(p, [{ ...piece, dejaSurBordereau: true }], contexte)).toMatch(/déjà sur un bordereau/);
    expect(refusRemiseCpt(p, [{ ...piece, statutCheque: "IMPAYE" }], contexte)).toMatch(/déjà sur un bordereau/);
    expect(refusRemiseCpt({ ...p, date: "2026-11-04" }, [piece], contexte)).toMatch(/précéder la réception/);
    expect(refusRemiseCpt({ ...p, date: "2026-12-01" }, [piece], contexte)).toMatch(/futur/);
  });
});

describe("chèque impayé", () => {
  const libre: SituationChequeCpt = { statut: "REMIS_EN_BANQUE", rattachementsValides: 0, rattachementsEnCours: 0, avanceDeTaxe: false };

  it("refuse un chèque rattaché et validé en disant quoi faire, un chèque non remis, un rattachement en cours, une avance de taxe", () => {
    expect(refusImpayeCpt(libre)).toBeNull();
    expect(refusImpayeCpt({ ...libre, rattachementsValides: 1 })).toBe(MESSAGE_IMPAYE_RATTACHE_CPT);
    expect(MESSAGE_IMPAYE_RATTACHE_CPT).toMatch(/faites d'abord annuler ce rattachement par une personne qui en a le droit/);
    expect(refusImpayeCpt({ ...libre, statut: "RECU" })).toMatch(/pas encore été remis/);
    expect(refusImpayeCpt({ ...libre, statut: "IMPAYE" })).toMatch(/déjà impayé/);
    expect(refusImpayeCpt({ ...libre, rattachementsEnCours: 1 })).toMatch(/rejette d'abord/);
    expect(refusImpayeCpt({ ...libre, avanceDeTaxe: true })).toMatch(/avance de taxe/);
  });

  it("exige un motif et une date après la remise", () => {
    const base = { date: "2026-11-20", motif: "Provision insuffisante", dateRemise: "2026-11-10" };
    expect(controlerImpayeCpt(libre, base, contexte).ok).toBe(true);
    expect(controlerImpayeCpt(libre, { ...base, motif: "court" }, contexte).ok).toBe(false);
    expect(controlerImpayeCpt(libre, { ...base, date: "2026-11-09" }, contexte).ok).toBe(false);
  });

  function base(rattachements: { statut: string }[]) {
    const ecritures: { table: string; data: Record<string, unknown> }[] = [];
    const cheque = {
      id: "ch",
      statut: "REMIS_EN_BANQUE",
      numero: "123",
      dateRemiseBanque: new Date("2026-11-10T00:00:00Z"),
      encaissementId: "e",
      encaissement: {
        reference: "CPE-2026-000001",
        montantPasUnePrime: "0",
        motifPasUnePrime: null,
        resteARattacher: "250000.00",
        rattachements,
        lignesTaxe: [],
      },
    };
    const noter = (table: string) => async (a: { data: Record<string, unknown> }) => {
      ecritures.push({ table, data: a.data });
      return { count: 1 };
    };
    const db = {
      $queryRaw: async () => [],
      cptPeriode: { findMany: async () => [] },
      cptCheque: { findUnique: async () => cheque, updateMany: noter("cheque") },
      cptEncaissement: { update: noter("encaissement"), delete: noter("SUPPRESSION") },
      cptAudit: { create: noter("audit") },
    } as unknown as CptCaisseTx;
    return { db, ecritures };
  }
  const demande = { chequeId: "ch", date: "2026-11-20", motif: "Provision insuffisante", userId: "u", maintenant: new Date("2026-11-30T10:00:00Z") };

  it("non rattaché : l'encaissement est neutralisé par une écriture tracée « pas une prime », sans suppression", async () => {
    const { db, ecritures } = base([]);
    const r = await declarerChequeImpayeCpt(db, demande);
    expect(r).toEqual({ ok: true, reference: "CPE-2026-000001", neutralise: "250000.00" });
    expect(ecritures.map((e) => e.table)).toEqual(["cheque", "encaissement", "audit"]);
    expect(ecritures[1].data).toEqual({
      montantPasUnePrime: "250000.00",
      motifPasUnePrime: "Chèque n° 123 impayé le 20/11/2026 : Provision insuffisante",
      resteARattacher: "0.00",
      statut: "SOLDE",
    });
    expect(ecritures[2].data).toMatchObject({ action: "cheque_impaye", entite: "CptEncaissement", motif: "Provision insuffisante" });
  });

  it("rattaché et validé : refusé, RIEN n'est écrit", async () => {
    const { db, ecritures } = base([{ statut: "VALIDE" }]);
    expect(await declarerChequeImpayeCpt(db, demande)).toEqual({ ok: false, message: MESSAGE_IMPAYE_RATTACHE_CPT });
    expect(ecritures).toEqual([]);
  });
});

describe("GC-10 (C-98) : les espèces suivent la règle des chèques", () => {
  it("un reçu ne se valide qu'une fois son dépôt retrouvé", () => {
    expect(refusValidationEspecesCpt({ surBordereau: false, remiseRetrouvee: false })).toBe(MESSAGE_ESPECES_NON_DEPOSEES_CPT);
    expect(refusValidationEspecesCpt({ surBordereau: true, remiseRetrouvee: false })).toBe(MESSAGE_ESPECES_NON_RETROUVEES_CPT);
    expect(refusValidationEspecesCpt({ surBordereau: true, remiseRetrouvee: true })).toBeNull();
  });

  it("la ligne couverte nomme le reçu d'espèces", () => {
    const m = messageLigneCouverteCpt("R-99", false, "ESPECES");
    expect(m).toContain("reçu n° R-99");
    expect(m).toContain("saisissez le dépôt des espèces");
    expect(messageLigneCouverteCpt("950", true)).toContain("chèque n° 950");
  });
});

