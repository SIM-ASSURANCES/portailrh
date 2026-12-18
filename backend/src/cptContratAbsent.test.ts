import { describe, expect, it } from "vitest";

import { lireContratAbsentCpt, messageContratAbsentCpt } from "./cptContratAbsent";

describe("contrat introuvable (C-88)", () => {
  const justification = "Reçu présenté : contrat moto jamais saisi";
  it("au moins le produit, le client ou le partenaire, et une justification de 10 caractères au moins", () => {
    expect(lireContratAbsentCpt({ client: "  KONE   Awa ", justification }).ok).toBe(true);
    expect(lireContratAbsentCpt({ produitCode: "MOTO", justification }).ok).toBe(true);
    expect(lireContratAbsentCpt({ partenaire: "Courtier", justification }).ok).toBe(true);
    expect(lireContratAbsentCpt({ client: " ", justification }).ok).toBe(false);
    expect(lireContratAbsentCpt({ client: "KONE", justification: "court" }).ok).toBe(false);
    expect(lireContratAbsentCpt({ client: "x".repeat(121), justification }).ok).toBe(false);
    expect(lireContratAbsentCpt({ client: "KONE", justification: "x".repeat(501) }).ok).toBe(false);
    expect(lireContratAbsentCpt({ client: 12, justification: undefined }).ok).toBe(false);
  });
  it("la production lit ce que le commercial sait", () => {
    expect(messageContratAbsentCpt({ encaissement: "CPE-1", produit: null, client: "KONE Awa", partenaire: "Courtier", justification })).toBe(
      `Contrat introuvable pour l'encaissement CPE-1 : client KONE Awa, partenaire Courtier. ${justification}`,
    );
  });
});
