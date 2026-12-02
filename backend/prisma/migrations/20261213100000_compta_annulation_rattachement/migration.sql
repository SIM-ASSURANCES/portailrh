-- Gestion Compta, GC-CORR (C-83) : annulation d'un rattachement VALIDÉ. Ajout seul : le rattachement n'est ni modifié ni supprimé ;
-- une ligne d'annulation (une seule par rattachement) le neutralise. Rejouable sans effet.

CREATE TABLE IF NOT EXISTS "CptAnnulationRattachement" (
    "id" TEXT NOT NULL,
    "rattachementId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "motif" TEXT NOT NULL,
    "pieceOdoo" TEXT,
    "dateComptabilisation" DATE,
    "creeParId" TEXT NOT NULL,
    "creeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CptAnnulationRattachement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CptAnnulationRattachement_rattachementId_key" ON "CptAnnulationRattachement"("rattachementId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptAnnulationRattachement_rattachementId_fkey') THEN
    ALTER TABLE "CptAnnulationRattachement" ADD CONSTRAINT "CptAnnulationRattachement_rattachementId_fkey" FOREIGN KEY ("rattachementId") REFERENCES "CptRattachement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptAnnulationRattachement_creeParId_fkey') THEN
    ALTER TABLE "CptAnnulationRattachement" ADD CONSTRAINT "CptAnnulationRattachement_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptAnnulationRattachement_motif_check') THEN
    ALTER TABLE "CptAnnulationRattachement" ADD CONSTRAINT "CptAnnulationRattachement_motif_check" CHECK (char_length(btrim("motif")) >= 10);
  END IF;
END $$;

-- Seul un rattachement VALIDÉ s'annule ; jamais par le compte qui l'a validé ou confirmé. Mêmes verrous que la validation
-- (encaissement puis échéance).
CREATE OR REPLACE FUNCTION cpt_annulation_rattachement_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD;
BEGIN
  SELECT "encaissementId", "echeanceId" INTO v FROM "CptRattachement" WHERE "id" = NEW."rattachementId";
  PERFORM 1 FROM "CptEncaissement" WHERE "id" = v."encaissementId" FOR UPDATE;
  PERFORM 1 FROM "CptEcheance" WHERE "id" = v."echeanceId" FOR UPDATE;
  SELECT "statut", "valideParId", "confirmeParId" INTO v FROM "CptRattachement" WHERE "id" = NEW."rattachementId" FOR UPDATE;
  IF v."statut" IS DISTINCT FROM 'VALIDE' THEN
    RAISE EXCEPTION 'CPT_ANNULATION_RATTACHEMENT_STATUT : seul un rattachement validé s''annule.' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."creeParId" = v."valideParId" OR NEW."creeParId" = v."confirmeParId" THEN
    RAISE EXCEPTION 'CPT_ANNULATION_RATTACHEMENT_AUTEUR : ni le validateur ni le confirmateur ne peuvent annuler un rattachement.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- Contrôle DIFFÉRÉ : à la fin de la transaction, l'échéance et l'encaissement ne comptent plus le rattachement annulé.
CREATE OR REPLACE FUNCTION cpt_annulation_rattachement_soldes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD; v_regle numeric; v_somme numeric; v_enc RECORD;
BEGIN
  SELECT "encaissementId", "echeanceId" INTO v FROM "CptRattachement" WHERE "id" = NEW."rattachementId";
  SELECT "montantRegle" INTO v_regle FROM "CptEcheance" WHERE "id" = v."echeanceId";
  SELECT COALESCE(SUM(r."montant"), 0) INTO v_somme FROM "CptRattachement" r
    WHERE r."echeanceId" = v."echeanceId" AND r."statut" = 'VALIDE' AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r."id");
  IF v_regle <> v_somme THEN
    RAISE EXCEPTION 'CPT_ANNULATION_RATTACHEMENT_ECHEANCE : le réglé de l''échéance (%) ne suit pas l''annulation (attendu %).', v_regle, v_somme USING ERRCODE = 'P0001';
  END IF;
  SELECT "montant", "montantPasUnePrime", "resteARattacher" INTO v_enc FROM "CptEncaissement" WHERE "id" = v."encaissementId";
  SELECT COALESCE(SUM(r."montant"), 0) INTO v_somme FROM "CptRattachement" r
    WHERE r."encaissementId" = v."encaissementId" AND r."statut" = 'VALIDE' AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r."id");
  IF v_enc."resteARattacher" <> v_enc."montant" - v_enc."montantPasUnePrime" - v_somme THEN
    RAISE EXCEPTION 'CPT_ANNULATION_RATTACHEMENT_ENCAISSEMENT : le reste à rattacher de l''encaissement ne suit pas l''annulation.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END;
$$;

-- Une annulation ne se modifie pas (seule la pièce Odoo, d'abord vide, se renseigne une fois) et ne se supprime jamais ligne par
-- ligne : la supprimer ferait revivre le rattachement.
CREATE OR REPLACE FUNCTION cpt_annulation_rattachement_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : une annulation de rattachement ne se supprime pas.' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'pieceOdoo' - 'dateComptabilisation') IS DISTINCT FROM (to_jsonb(OLD) - 'pieceOdoo' - 'dateComptabilisation')
     OR (OLD."pieceOdoo" IS NOT NULL AND NEW."pieceOdoo" IS DISTINCT FROM OLD."pieceOdoo")
     OR (OLD."dateComptabilisation" IS NOT NULL AND NEW."dateComptabilisation" IS DISTINCT FROM OLD."dateComptabilisation") THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : une annulation de rattachement ne se modifie pas.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "cpt_annulation_rattachement_avant_insert" ON "CptAnnulationRattachement";
CREATE TRIGGER "cpt_annulation_rattachement_avant_insert" BEFORE INSERT ON "CptAnnulationRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_annulation_rattachement_insert();
DROP TRIGGER IF EXISTS "cpt_annulation_rattachement_soldes" ON "CptAnnulationRattachement";
CREATE CONSTRAINT TRIGGER "cpt_annulation_rattachement_soldes" AFTER INSERT ON "CptAnnulationRattachement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_annulation_rattachement_soldes();
DROP TRIGGER IF EXISTS "cpt_annulation_rattachement_garde" ON "CptAnnulationRattachement";
CREATE TRIGGER "cpt_annulation_rattachement_garde" BEFORE UPDATE OR DELETE ON "CptAnnulationRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_annulation_rattachement_garde();
DROP TRIGGER IF EXISTS "cpt_annulation_rattachement_truncate" ON "CptAnnulationRattachement";
CREATE TRIGGER "cpt_annulation_rattachement_truncate" BEFORE TRUNCATE ON "CptAnnulationRattachement"
  FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();

-- Les plafonds de validation (RG-04) ne comptent plus un rattachement annulé. Fonction de la migration 20261101190000 reprise à
-- l'identique, à ce filtre près.
CREATE OR REPLACE FUNCTION cpt_rattachement_garde() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_enc RECORD;
  v_du NUMERIC;
  v_somme NUMERIC;
BEGIN
  IF OLD."statut" IN ('VALIDE', 'REJETE') THEN
    IF to_jsonb(NEW) - 'majAt' IS DISTINCT FROM to_jsonb(OLD) - 'majAt' THEN
      RAISE EXCEPTION 'CPT_IMMUABLE : un rattachement % est définitif (rattachement %)', OLD."statut", OLD."id" USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['statut','confirmeParId','confirmeAt','recuReference','recuPieceId','commentaireConfirmation','valideParId','valideAt','rejeteParId','rejeteAt','motifRejet','majAt'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['statut','confirmeParId','confirmeAt','recuReference','recuPieceId','commentaireConfirmation','valideParId','valideAt','rejeteParId','rejeteAt','motifRejet','majAt']) THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : les champs d''une proposition de rattachement ne changent jamais (rattachement %)', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  IF OLD."statut" = 'CONFIRME' AND NEW."statut" = 'PROPOSE' THEN
    RAISE EXCEPTION 'CPT_TRANSITION : une confirmation ne se défait pas (rattachement %)', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."statut" = 'VALIDE' THEN
    SELECT "montant", "montantPasUnePrime" INTO v_enc FROM "CptEncaissement" WHERE "id" = NEW."encaissementId" FOR UPDATE;
    SELECT COALESCE(SUM(r."montant"), 0) INTO v_somme FROM "CptRattachement" r
      WHERE r."encaissementId" = NEW."encaissementId" AND r."statut" = 'VALIDE' AND r."id" <> NEW."id"
        AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r."id");
    IF v_somme + NEW."montant" + v_enc."montantPasUnePrime" > v_enc."montant" THEN
      RAISE EXCEPTION 'CPT_SOMME_ENCAISSEMENT : le total rattaché dépasserait le montant de l''encaissement %', NEW."encaissementId" USING ERRCODE = 'P0001';
    END IF;
    SELECT "montantDu" INTO v_du FROM "CptEcheance" WHERE "id" = NEW."echeanceId" FOR UPDATE;
    SELECT COALESCE(SUM(r."montant"), 0) INTO v_somme FROM "CptRattachement" r
      WHERE r."echeanceId" = NEW."echeanceId" AND r."statut" = 'VALIDE' AND r."id" <> NEW."id"
        AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = r."id");
    IF v_somme + NEW."montant" > v_du THEN
      RAISE EXCEPTION 'CPT_SOMME_ECHEANCE : le total rattaché dépasserait le montant dû de l''échéance %', NEW."echeanceId" USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Nouvelle permission, donnée PAR PERMISSION SŒUR aux rôles qui tranchent les litiges (Direction, DG), jamais par nom de rôle.
INSERT INTO "Permission" ("id", "key", "label", "moduleId")
SELECT 'perm-cpt-annuler-rattachement', 'cpt.annuler_rattachement', 'Gestion Compta : annuler un rattachement validé', m."id"
FROM "Module" m
WHERE m."key" = 'compta'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT DISTINCT rp."roleId", np."id"
FROM (VALUES ('cpt.annuler_rattachement', 'cpt.trancher_litige')) AS m(nouvelle, soeur)
JOIN "Permission" np ON np."key" = m.nouvelle
JOIN "Permission" sp ON sp."key" = m.soeur
JOIN "RolePermission" rp ON rp."permissionId" = sp."id"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
