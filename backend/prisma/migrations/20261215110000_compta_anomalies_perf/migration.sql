-- Gestion Compta, GC-10 partie 10a-d : performance des anomalies. Rejouable sans effet.

-- 1. Unicité du couple (C-95) : le verrou CONSULTATIF par couple de la migration 20261214090000 consommait une entrée de la table des
-- verrous par rattachement créé ; un rapprochement de plusieurs milliers de lignes pouvait l'épuiser (« out of shared memory »). Il est
-- remplacé par un verrou de LIGNE sur l'encaissement (aucune entrée partagée) : deux créations simultanées du même couple se suivent
-- de la même façon. Même contrôle, même message, même code d'erreur.
CREATE OR REPLACE FUNCTION cpt_rattachement_couple_unique() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."statut" NOT IN ('PROPOSE', 'CONFIRME', 'VALIDE') THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "CptEncaissement" WHERE "id" = NEW."encaissementId" FOR NO KEY UPDATE;
  IF EXISTS (
    SELECT 1 FROM "CptRattachement" r
    WHERE r."encaissementId" = NEW."encaissementId" AND r."echeanceId" = NEW."echeanceId" AND r."id" <> NEW."id"
      AND r."statut" IN ('PROPOSE', 'CONFIRME', 'VALIDE')
      AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r."id")
  ) THEN
    RAISE EXCEPTION 'CptRattachement_actif_key : un rattachement vivant existe déjà entre cet encaissement et cette échéance.'
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'CptRattachement_actif_key';
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Paires CANDIDATES de doubles comptages entre comptes. Les champs qui font une paire (montant, compte, date, références, téléphone,
-- payeur) ne changent jamais : la base les inscrit à la création de l'encaissement, dans la même transaction. Ce qui change (type de
-- flux, part « pas une prime », type du compte) est lu au moment de l'affichage : la liste n'est jamais périmée.
CREATE TABLE IF NOT EXISTS "CptPaireDoublon" (
    "encaissementAId" TEXT NOT NULL,
    "encaissementBId" TEXT NOT NULL,
    "motif" TEXT NOT NULL,

    CONSTRAINT "CptPaireDoublon_pkey" PRIMARY KEY ("encaissementAId", "encaissementBId")
);
CREATE INDEX IF NOT EXISTS "CptPaireDoublon_encaissementBId_idx" ON "CptPaireDoublon"("encaissementBId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptPaireDoublon_encaissementAId_fkey') THEN
    ALTER TABLE "CptPaireDoublon" ADD CONSTRAINT "CptPaireDoublon_encaissementAId_fkey" FOREIGN KEY ("encaissementAId") REFERENCES "CptEncaissement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptPaireDoublon_encaissementBId_fkey') THEN
    ALTER TABLE "CptPaireDoublon" ADD CONSTRAINT "CptPaireDoublon_encaissementBId_fkey" FOREIGN KEY ("encaissementBId") REFERENCES "CptEncaissement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "cpt_enc_doublon_ref" ON "CptEncaissement" ("montant", upper(btrim("referenceReleve")));
CREATE INDEX IF NOT EXISTS "cpt_enc_doublon_tel" ON "CptEncaissement" ("montant", regexp_replace("telephone", '\D', '', 'g'), "dateValeur") WHERE "telephone" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "cpt_enc_doublon_cli" ON "CptEncaissement" ("montant", upper(btrim("referenceClient")), "dateValeur") WHERE "referenceClient" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "cpt_enc_doublon_pay" ON "CptEncaissement" ("montant", upper(btrim("payeur")), "dateValeur") WHERE "payeur" IS NOT NULL;

CREATE OR REPLACE FUNCTION cpt_paires_doublon_ajouter() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_tel TEXT := regexp_replace(COALESCE(NEW."telephone", ''), '\D', '', 'g');
  v_cli TEXT := upper(btrim(COALESCE(NEW."referenceClient", '')));
  v_pay TEXT := upper(btrim(COALESCE(NEW."payeur", '')));
BEGIN
  IF NEW."typeFlux" NOT IN ('ENCAISSEMENT', 'VIREMENT_INTERNE_ENTRANT') THEN
    RETURN NULL;
  END IF;
  -- Deux créations simultanées : la seconde attend la première et la voit (un seul verrou, pas un par ligne).
  PERFORM pg_advisory_xact_lock(hashtext('cpt:doublons'));
  INSERT INTO "CptPaireDoublon" ("encaissementAId", "encaissementBId", "motif")
  SELECT LEAST(NEW."id", o."id"), GREATEST(NEW."id", o."id"), min(o.motif)
  FROM (
    SELECT e."id", e."compteId", e."typeFlux", 'ref' AS motif FROM "CptEncaissement" e
     WHERE e."montant" = NEW."montant" AND upper(btrim(e."referenceReleve")) = upper(btrim(NEW."referenceReleve"))
    UNION ALL
    SELECT e."id", e."compteId", e."typeFlux", 'tel' FROM "CptEncaissement" e
     WHERE length(v_tel) >= 8 AND e."telephone" IS NOT NULL AND e."montant" = NEW."montant" AND regexp_replace(e."telephone", '\D', '', 'g') = v_tel
       AND e."dateValeur" BETWEEN NEW."dateValeur" - 1 AND NEW."dateValeur" + 1
    UNION ALL
    SELECT e."id", e."compteId", e."typeFlux", 'cli' FROM "CptEncaissement" e
     WHERE length(v_cli) >= 4 AND e."referenceClient" IS NOT NULL AND e."montant" = NEW."montant" AND upper(btrim(e."referenceClient")) = v_cli
       AND e."dateValeur" BETWEEN NEW."dateValeur" - 1 AND NEW."dateValeur" + 1
    UNION ALL
    SELECT e."id", e."compteId", e."typeFlux", 'pay' FROM "CptEncaissement" e
     WHERE length(v_pay) >= 4 AND e."payeur" IS NOT NULL AND e."montant" = NEW."montant" AND upper(btrim(e."payeur")) = v_pay
       AND e."dateValeur" BETWEEN NEW."dateValeur" - 1 AND NEW."dateValeur" + 1
  ) o
  WHERE o."id" <> NEW."id" AND o."compteId" <> NEW."compteId" AND o."typeFlux" IN ('ENCAISSEMENT', 'VIREMENT_INTERNE_ENTRANT')
  GROUP BY o."id"
  ON CONFLICT ("encaissementAId", "encaissementBId") DO NOTHING;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS "cpt_paires_doublon" ON "CptEncaissement";
CREATE TRIGGER "cpt_paires_doublon" AFTER INSERT ON "CptEncaissement" FOR EACH ROW EXECUTE FUNCTION cpt_paires_doublon_ajouter();

-- Paires des encaissements déjà en base.
INSERT INTO "CptPaireDoublon" ("encaissementAId", "encaissementBId", "motif")
WITH c AS (
  SELECT "id", "compteId", "montant", "dateValeur", "referenceReleve", "telephone", "referenceClient", "payeur"
  FROM "CptEncaissement" WHERE "typeFlux" IN ('ENCAISSEMENT', 'VIREMENT_INTERNE_ENTRANT')
), cles AS (
  SELECT "id", "compteId", "montant", "dateValeur", 'ref:' || upper(btrim("referenceReleve")) AS cle FROM c
  UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'tel:' || regexp_replace("telephone", '\D', '', 'g') FROM c WHERE length(regexp_replace(COALESCE("telephone", ''), '\D', '', 'g')) >= 8
  UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'cli:' || upper(btrim("referenceClient")) FROM c WHERE length(btrim(COALESCE("referenceClient", ''))) >= 4
  UNION ALL SELECT "id", "compteId", "montant", "dateValeur", 'pay:' || upper(btrim("payeur")) FROM c WHERE length(btrim(COALESCE("payeur", ''))) >= 4
)
SELECT a."id", b."id", min(left(a.cle, 3))
FROM cles a JOIN cles b ON a."montant" = b."montant" AND a.cle = b.cle AND a."compteId" <> b."compteId" AND a."id" < b."id"
  AND (a.cle LIKE 'ref:%' OR abs(a."dateValeur" - b."dateValeur") <= 1)
GROUP BY a."id", b."id"
ON CONFLICT ("encaissementAId", "encaissementBId") DO NOTHING;

-- 3. Index des autres détections.
CREATE INDEX IF NOT EXISTS "cpt_enc_a_rattacher" ON "CptEncaissement" ("dateValeur", "reference") WHERE "typeFlux" = 'ENCAISSEMENT' AND "statut" = 'A_RATTACHER' AND "resteARattacher" > 0;
CREATE INDEX IF NOT EXISTS "cpt_enc_credit_montant" ON "CptEncaissement" ("montant", "dateValeur") WHERE "typeFlux" = 'ENCAISSEMENT';
CREATE INDEX IF NOT EXISTS "cpt_contrat_declare_paye" ON "CptContrat" ("datePaiementDeclaree", "numPolice") WHERE "declarePaye";
CREATE INDEX IF NOT EXISTS "cpt_acte_declare_paye" ON "CptActe" ("contratId") WHERE "declarePaye";
