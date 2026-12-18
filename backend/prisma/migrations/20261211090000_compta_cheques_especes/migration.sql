-- Gestion Compta, lot GC-4f : chèques et espèces (saisie, remise en banque, impayé). Docs : compta-conception.md, registre C-60 à C-66.
-- L'encaissement d'un chèque existe désormais dès sa réception (compte de caisse) ; une remise écrit un débit de caisse que la ligne de
-- crédit du relevé de la banque vient apparier (virement interne, GC-4c) : l'argent n'est compté qu'une fois.

-- CreateEnum
CREATE TYPE "CptTypeRemise" AS ENUM ('CHEQUES', 'ESPECES');

-- AlterTable
ALTER TABLE "CptCheque" ADD COLUMN "pieceId" TEXT,
ADD COLUMN "dateImpaye" DATE,
ADD COLUMN "motifImpaye" TEXT,
ADD COLUMN "impayeParId" TEXT;

-- CreateTable
CREATE TABLE "CptRemise" (
    "id" TEXT NOT NULL,
    "type" "CptTypeRemise" NOT NULL,
    "date" DATE NOT NULL,
    "compteCaisseId" TEXT NOT NULL,
    "compteBanqueId" TEXT NOT NULL,
    "numeroBordereau" TEXT,
    "total" DECIMAL(14,2) NOT NULL,
    "sortieId" TEXT NOT NULL,
    "creeParId" TEXT NOT NULL,
    "creeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CptRemise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CptRemiseLigne" (
    "id" TEXT NOT NULL,
    "remiseId" TEXT NOT NULL,
    "encaissementId" TEXT NOT NULL,

    CONSTRAINT "CptRemiseLigne_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CptCheque_pieceId_key" ON "CptCheque"("pieceId");

-- CreateIndex
CREATE UNIQUE INDEX "CptRemise_sortieId_key" ON "CptRemise"("sortieId");

-- CreateIndex
CREATE INDEX "CptRemise_compteBanqueId_date_idx" ON "CptRemise"("compteBanqueId", "date");

-- CreateIndex
CREATE INDEX "CptRemise_date_idx" ON "CptRemise"("date");

-- CreateIndex
CREATE UNIQUE INDEX "CptRemiseLigne_encaissementId_key" ON "CptRemiseLigne"("encaissementId");

-- CreateIndex
CREATE INDEX "CptRemiseLigne_remiseId_idx" ON "CptRemiseLigne"("remiseId");

-- AddForeignKey
ALTER TABLE "CptCheque" ADD CONSTRAINT "CptCheque_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "CptPieceJointe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptCheque" ADD CONSTRAINT "CptCheque_impayeParId_fkey" FOREIGN KEY ("impayeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_compteCaisseId_fkey" FOREIGN KEY ("compteCaisseId") REFERENCES "CptCompte"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_compteBanqueId_fkey" FOREIGN KEY ("compteBanqueId") REFERENCES "CptCompte"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_sortieId_fkey" FOREIGN KEY ("sortieId") REFERENCES "CptEncaissement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemiseLigne" ADD CONSTRAINT "CptRemiseLigne_remiseId_fkey" FOREIGN KEY ("remiseId") REFERENCES "CptRemise"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CptRemiseLigne" ADD CONSTRAINT "CptRemiseLigne_encaissementId_fkey" FOREIGN KEY ("encaissementId") REFERENCES "CptEncaissement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================================================================
-- Ajouts manuels (non modélisables par Prisma).
-- =====================================================================================================================

-- GC-4a interdisait un encaissement à un chèque seulement « reçu » : il existe désormais dès la réception (C-60).
ALTER TABLE "CptCheque" DROP CONSTRAINT "CptCheque_encaissement_check";

-- Impayé : date, motif (10 caractères au moins) et auteur vont avec le statut, et jamais avant la remise.
ALTER TABLE "CptCheque" ADD CONSTRAINT "CptCheque_impaye_check"
  CHECK (("statut" = 'IMPAYE') = ("dateImpaye" IS NOT NULL)
         AND ("dateImpaye" IS NULL) = ("motifImpaye" IS NULL)
         AND ("dateImpaye" IS NULL) = ("impayeParId" IS NULL)
         AND ("motifImpaye" IS NULL OR length(btrim("motifImpaye")) >= 10)
         AND ("dateImpaye" IS NULL OR ("dateRemiseBanque" IS NOT NULL AND "dateImpaye" >= "dateRemiseBanque")));

-- Chèque : ce qui le décrit ne change jamais (avant comme après la mise en service, comme un encaissement) ; son statut ne fait
-- qu'avancer (reçu → remis en banque → impayé) et chaque information de suivi ne s'écrit qu'une fois.
CREATE OR REPLACE FUNCTION cpt_cheque_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['statut','dateRemiseBanque','dateImpaye','motifImpaye','impayeParId','encaissementId','majAt'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['statut','dateRemiseBanque','dateImpaye','motifImpaye','impayeParId','encaissementId','majAt']) THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : la saisie d''un chèque ne se modifie jamais (chèque %)', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."statut" IS DISTINCT FROM OLD."statut"
     AND NOT ((OLD."statut" = 'RECU' AND NEW."statut" = 'REMIS_EN_BANQUE') OR (OLD."statut" = 'REMIS_EN_BANQUE' AND NEW."statut" = 'IMPAYE')) THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : le statut d''un chèque ne fait qu''avancer (reçu, remis en banque, impayé) (chèque %)', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  IF (OLD."encaissementId" IS NOT NULL AND NEW."encaissementId" IS DISTINCT FROM OLD."encaissementId")
     OR (OLD."dateRemiseBanque" IS NOT NULL AND NEW."dateRemiseBanque" IS DISTINCT FROM OLD."dateRemiseBanque")
     OR (OLD."dateImpaye" IS NOT NULL AND (NEW."dateImpaye" IS DISTINCT FROM OLD."dateImpaye"
         OR NEW."motifImpaye" IS DISTINCT FROM OLD."motifImpaye" OR NEW."impayeParId" IS DISTINCT FROM OLD."impayeParId")) THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : une information de suivi d''un chèque ne se réécrit pas (chèque %)', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "cpt_cheque_update" BEFORE UPDATE ON "CptCheque"
  FOR EACH ROW EXECUTE FUNCTION cpt_cheque_garde();

ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_montant_check" CHECK ("total" > 0);
ALTER TABLE "CptRemise" ADD CONSTRAINT "CptRemise_comptes_check" CHECK ("compteCaisseId" <> "compteBanqueId");

-- Une remise est cohérente à la validation de la transaction : compte de caisse vers compte de banque ou de microfinance ; le débit de
-- caisse porte le total ; les lignes, toutes du même compte de caisse et du même genre (chèques ou espèces), font le total.
CREATE OR REPLACE FUNCTION cpt_verifier_remise(p_remise TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r RECORD;
  v_somme NUMERIC;
  v_nb INT;
  v_etrangeres INT;
BEGIN
  SELECT * INTO r FROM "CptRemise" WHERE "id" = p_remise;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM "CptCompte" WHERE "id" = r."compteCaisseId" AND "type" = 'CAISSE')
     OR NOT EXISTS (SELECT 1 FROM "CptCompte" WHERE "id" = r."compteBanqueId" AND "type" IN ('BANQUE','MICROFINANCE')) THEN
    RAISE EXCEPTION 'CPT_REMISE : une remise va d''un compte de caisse vers un compte de banque ou de microfinance' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "CptEncaissement" e WHERE e."id" = r."sortieId" AND e."compteId" = r."compteCaisseId" AND e."montant" = r."total"
                 AND e."typeFlux" IN ('AUTRE_DEBIT','VIREMENT_INTERNE_SORTANT')) THEN
    RAISE EXCEPTION 'CPT_REMISE : la sortie de caisse doit être un débit du compte de caisse, du total de la remise' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*), coalesce(sum(e."montant"), 0),
         count(*) FILTER (WHERE e."compteId" <> r."compteCaisseId" OR e."typeFlux" <> 'ENCAISSEMENT'
                          OR (r."type" = 'CHEQUES') <> EXISTS (SELECT 1 FROM "CptCheque" c WHERE c."encaissementId" = e."id"))
    INTO v_nb, v_somme, v_etrangeres
    FROM "CptRemiseLigne" l JOIN "CptEncaissement" e ON e."id" = l."encaissementId"
   WHERE l."remiseId" = p_remise;
  IF v_nb = 0 OR v_etrangeres > 0 OR v_somme <> r."total" THEN
    RAISE EXCEPTION 'CPT_REMISE : les lignes d''une remise sont des chèques ou des reçus de ce compte de caisse et leur somme fait le total' USING ERRCODE = 'P0001';
  END IF;
END;
$$;
CREATE OR REPLACE FUNCTION cpt_remise_coherence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'CptRemise' THEN
    PERFORM cpt_verifier_remise(NEW."id");
  ELSE
    PERFORM cpt_verifier_remise(NEW."remiseId");
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "cpt_remise_coherence" AFTER INSERT ON "CptRemise"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_remise_coherence();
CREATE CONSTRAINT TRIGGER "cpt_remise_ligne_coherence" AFTER INSERT ON "CptRemiseLigne"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_remise_coherence();

-- Remise et lignes : jamais modifiées ; suppression et TRUNCATE interdits dès la mise en service.
CREATE TRIGGER "cpt_remise_update" BEFORE UPDATE ON "CptRemise" FOR EACH ROW EXECUTE FUNCTION cpt_interdire();
CREATE TRIGGER "cpt_remise_delete" BEFORE DELETE ON "CptRemise" FOR EACH ROW EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
CREATE TRIGGER "cpt_remise_truncate" BEFORE TRUNCATE ON "CptRemise" FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
CREATE TRIGGER "cpt_remise_ligne_update" BEFORE UPDATE ON "CptRemiseLigne" FOR EACH ROW EXECUTE FUNCTION cpt_interdire();
CREATE TRIGGER "cpt_remise_ligne_delete" BEFORE DELETE ON "CptRemiseLigne" FOR EACH ROW EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
CREATE TRIGGER "cpt_remise_ligne_truncate" BEFORE TRUNCATE ON "CptRemiseLigne" FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();

-- Délai au-delà duquel une remise sans ligne de relevé est signalée (réglable à l'écran des paramètres).
INSERT INTO "CptParametre" ("cle", "valeur") VALUES
  ('remise.delai_alerte_jours', '7')
ON CONFLICT ("cle") DO NOTHING;

-- Passage à VALIDE d'un rattachement (C-60 réponse provisoire à Q39, C-67) : mêmes gardes que le serveur.
--  (1) un encaissement par chèque ne se valide que si le débit de sa remise est apparié à une ligne d'un relevé importé ;
--  (2) une ligne de banque qui peut être le crédit d'un chèque non retrouvé ne se valide pas sur une échéance que ce chèque couvre.
CREATE OR REPLACE FUNCTION cpt_rattachement_cheque() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_numero TEXT;
BEGIN
  IF NEW."statut" <> 'VALIDE' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."statut" = 'VALIDE' THEN RETURN NEW; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM "CptCheque" c WHERE c."encaissementId" = NEW."encaissementId")
     AND NOT EXISTS (SELECT 1 FROM "CptRemiseLigne" l
                       JOIN "CptRemise" r ON r."id" = l."remiseId"
                       JOIN "CptTransfertInterne" t ON t."encaissementSortantId" = r."sortieId"
                       JOIN "CptEncaissement" b ON b."id" = t."encaissementEntrantId" AND b."releveId" IS NOT NULL
                      WHERE l."encaissementId" = NEW."encaissementId") THEN
    RAISE EXCEPTION 'CPT_CHEQUE_NON_RETROUVE : la remise de ce chèque n''est pas retrouvée sur un relevé importé (encaissement %)', NEW."encaissementId" USING ERRCODE = 'P0001';
  END IF;
  SELECT c."numero" INTO v_numero
    FROM "CptEncaissement" b
    JOIN "CptCompte" k ON k."id" = b."compteId" AND k."type" IN ('BANQUE','MICROFINANCE')
    JOIN "CptRattachement" x ON x."echeanceId" = NEW."echeanceId" AND x."statut" IN ('PROPOSE','CONFIRME','VALIDE') AND x."id" <> NEW."id"
    JOIN "CptCheque" c ON c."encaissementId" = x."encaissementId"
    LEFT JOIN "CptRemiseLigne" l ON l."encaissementId" = c."encaissementId"
    LEFT JOIN "CptRemise" r ON r."id" = l."remiseId"
   WHERE b."id" = NEW."encaissementId" AND b."typeFlux" = 'ENCAISSEMENT'
     AND NOT EXISTS (SELECT 1 FROM "CptTransfertInterne" t WHERE t."encaissementSortantId" = r."sortieId")
     AND CASE WHEN r."id" IS NULL THEN b."montant" = c."montant" AND b."dateValeur" >= c."dateReception"
              ELSE b."compteId" = r."compteBanqueId" AND b."dateValeur" >= r."date" - 3 AND b."montant" IN (r."total", c."montant") END
   LIMIT 1;
  IF v_numero IS NOT NULL THEN
    RAISE EXCEPTION 'CPT_LIGNE_COUVERTE : cette ligne de banque peut être le crédit du chèque %, déjà rattaché à cette échéance', v_numero USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "cpt_rattachement_valide_cheque" BEFORE INSERT OR UPDATE ON "CptRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_rattachement_cheque();
