import { describe, expect, it } from "vitest";

import { controlerSaisieCaisseCpt, messageDoublonCaisseCpt, normaliserNumeroCaisseCpt, referenceCaisseCpt, refusDateOperationCpt } from "./cptCaisse";
import { saisirPieceCaisseCpt, type CptCaisseTx } from "./cptCaisseDb";

const n = (v: number) => BigInt(v);
const contexte = { aujourdhui: "2026-11-30", moisClotures: new Set(["2026-09"]) };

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
