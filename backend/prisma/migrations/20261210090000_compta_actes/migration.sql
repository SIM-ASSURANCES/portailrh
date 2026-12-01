-- Gestion Compta, lot GC-3d : actes appliqués à un contrat existant (docs/compta-conception.md, C-50 à C-56). AJOUT SEUL : aucune
-- colonne existante n'est modifiée ni remplie ; les actes et échéances déjà en base gardent des valeurs nulles (première période,
-- échéancier d'origine). Rejouable sans effet.

-- Acte : fin de la période portée par la ligne du bordereau (la période d'un renouvellement).
ALTER TABLE "CptActe" ADD COLUMN IF NOT EXISTS "periodeFin" DATE;

-- Échéance : sa période, l'acte qui l'a ajoutée, l'acte qui l'a abandonnée, l'échéance qu'elle remplace.
ALTER TABLE "CptEcheance" ADD COLUMN IF NOT EXISTS "periodeEffet" DATE;
ALTER TABLE "CptEcheance" ADD COLUMN IF NOT EXISTS "acteId" TEXT;
ALTER TABLE "CptEcheance" ADD COLUMN IF NOT EXISTS "abandonActeId" TEXT;
ALTER TABLE "CptEcheance" ADD COLUMN IF NOT EXISTS "remplaceEcheanceId" TEXT;

CREATE INDEX IF NOT EXISTS "CptEcheance_acteId_idx" ON "CptEcheance"("acteId");
CREATE INDEX IF NOT EXISTS "CptEcheance_abandonActeId_idx" ON "CptEcheance"("abandonActeId");
CREATE UNIQUE INDEX IF NOT EXISTS "CptEcheance_remplaceEcheanceId_key" ON "CptEcheance"("remplaceEcheanceId");

ALTER TABLE "CptEcheance" DROP CONSTRAINT IF EXISTS "CptEcheance_acteId_fkey";
ALTER TABLE "CptEcheance" ADD CONSTRAINT "CptEcheance_acteId_fkey" FOREIGN KEY ("acteId") REFERENCES "CptActe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CptEcheance" DROP CONSTRAINT IF EXISTS "CptEcheance_abandonActeId_fkey";
ALTER TABLE "CptEcheance" ADD CONSTRAINT "CptEcheance_abandonActeId_fkey" FOREIGN KEY ("abandonActeId") REFERENCES "CptActe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CptEcheance" DROP CONSTRAINT IF EXISTS "CptEcheance_remplaceEcheanceId_fkey";
ALTER TABLE "CptEcheance" ADD CONSTRAINT "CptEcheance_remplaceEcheanceId_fkey" FOREIGN KEY ("remplaceEcheanceId") REFERENCES "CptEcheance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CptActe" DROP CONSTRAINT IF EXISTS "CptActe_periode_check";
ALTER TABLE "CptActe" ADD CONSTRAINT "CptActe_periode_check" CHECK ("periodeFin" IS NULL OR "periodeFin" >= "date");

-- Une échéance qui a reçu un encaissement n'est jamais abandonnée par un acte ; une échéance ne se remplace pas elle-même.
ALTER TABLE "CptEcheance" DROP CONSTRAINT IF EXISTS "CptEcheance_abandon_acte_check";
ALTER TABLE "CptEcheance" ADD CONSTRAINT "CptEcheance_abandon_acte_check" CHECK ("abandonActeId" IS NULL OR "montantRegle" = 0);
ALTER TABLE "CptEcheance" DROP CONSTRAINT IF EXISTS "CptEcheance_remplacement_check";
ALTER TABLE "CptEcheance" ADD CONSTRAINT "CptEcheance_remplacement_check" CHECK ("remplaceEcheanceId" IS NULL OR "remplaceEcheanceId" <> "id");

-- Un rattachement ne se valide jamais sur une échéance abandonnée (sa validation la rouvrirait). La ligne de l'échéance est
-- verrouillée : un abandon et une validation simultanés ne se croisent pas.
CREATE OR REPLACE FUNCTION cpt_rattachement_echeance_abandonnee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE etat_echeance "CptEtatEcheance";
BEGIN
  IF NEW."statut" = 'VALIDE' AND (TG_OP = 'INSERT' OR OLD."statut" <> 'VALIDE') THEN
    SELECT "etat" INTO etat_echeance FROM "CptEcheance" WHERE "id" = NEW."echeanceId" FOR UPDATE;
    IF etat_echeance = 'ANNULEE' THEN
      RAISE EXCEPTION 'CPT_ECHEANCE_ABANDONNEE : aucun rattachement ne se valide sur une échéance abandonnée.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "cpt_rattachement_echeance_abandonnee" ON "CptRattachement";
CREATE TRIGGER "cpt_rattachement_echeance_abandonnee" BEFORE INSERT OR UPDATE OF "statut" ON "CptRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_rattachement_echeance_abandonnee();

-- C-57 : la garde des chèques (C-67, GC-4f) suit une échéance remplacée par un retrait : un crédit de banque qui peut être celui
-- d'un chèque non retrouvé ne se valide pas sur la remplaçante d'une échéance que ce chèque couvre. Fonction et déclencheur à part :
-- ceux de GC-4f (migration 20261211090000) ne sont pas redéfinis et restent seuls pour l'échéance elle-même. Les tables des remises
-- peuvent ne pas encore exister quand cette migration s'applique (base neuve : elles viennent après) : le corps d'une fonction
-- plpgsql n'est résolu qu'à son exécution, et il n'est lu que pour une échéance qui en remplace une autre.
CREATE OR REPLACE FUNCTION cpt_rattachement_cheque_remplacee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_numero TEXT;
BEGIN
  IF NEW."statut" <> 'VALIDE' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."statut" = 'VALIDE' THEN RETURN NEW; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "CptEcheance" WHERE "id" = NEW."echeanceId" AND "remplaceEcheanceId" IS NOT NULL) THEN RETURN NEW; END IF;
  WITH RECURSIVE anciennes AS (
    SELECT "remplaceEcheanceId" AS id FROM "CptEcheance" WHERE "id" = NEW."echeanceId"
    UNION
    SELECT e."remplaceEcheanceId" FROM "CptEcheance" e JOIN anciennes a ON e."id" = a.id WHERE e."remplaceEcheanceId" IS NOT NULL
  )
  SELECT c."numero" INTO v_numero
    FROM "CptEncaissement" b
    JOIN "CptCompte" k ON k."id" = b."compteId" AND k."type" IN ('BANQUE','MICROFINANCE')
    JOIN "CptRattachement" x ON x."echeanceId" IN (SELECT id FROM anciennes) AND x."statut" IN ('PROPOSE','CONFIRME','VALIDE') AND x."id" <> NEW."id"
    JOIN "CptCheque" c ON c."encaissementId" = x."encaissementId"
    LEFT JOIN "CptRemiseLigne" l ON l."encaissementId" = c."encaissementId"
    LEFT JOIN "CptRemise" r ON r."id" = l."remiseId"
   WHERE b."id" = NEW."encaissementId" AND b."typeFlux" = 'ENCAISSEMENT'
     AND NOT EXISTS (SELECT 1 FROM "CptTransfertInterne" t WHERE t."encaissementSortantId" = r."sortieId")
     AND CASE WHEN r."id" IS NULL THEN b."montant" = c."montant" AND b."dateValeur" >= c."dateReception"
              ELSE b."compteId" = r."compteBanqueId" AND b."dateValeur" >= r."date" - 3 AND b."montant" IN (r."total", c."montant") END
   LIMIT 1;
  IF v_numero IS NOT NULL THEN
    RAISE EXCEPTION 'CPT_LIGNE_COUVERTE : cette ligne de banque peut être le crédit du chèque %, rattaché à l''échéance que celle-ci remplace', v_numero USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "cpt_rattachement_valide_cheque_remplacee" ON "CptRattachement";
CREATE TRIGGER "cpt_rattachement_valide_cheque_remplacee" BEFORE INSERT OR UPDATE ON "CptRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_rattachement_cheque_remplacee();
