-- Gestion Compta, GC-10 partie 10a. Rejouable sans effet.

-- 1. Espèces (C-98, choix prudent provisoire à Q38) : la règle des chèques (C-60, C-67) s'applique aux reçus d'espèces. Un reçu ne passe
-- à VALIDE qu'une fois son dépôt retrouvé sur un relevé importé, et la ligne de banque qui peut être ce dépôt ne se valide pas sur une
-- échéance que le reçu couvre. Fonction de la migration 20261211090000 reprise, étendue aux espèces ; elle ignore désormais aussi les
-- rattachements annulés dans la garde de la ligne couverte.
CREATE OR REPLACE FUNCTION cpt_rattachement_cheque() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_numero TEXT;
BEGIN
  IF NEW."statut" <> 'VALIDE' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."statut" = 'VALIDE' THEN RETURN NEW; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM "CptEncaissement" p JOIN "CptCompte" k ON k."id" = p."compteId"
              WHERE p."id" = NEW."encaissementId"
                AND (EXISTS (SELECT 1 FROM "CptCheque" c WHERE c."encaissementId" = p."id") OR (p."typeSource" = 'ESPECES' AND k."type" = 'CAISSE')))
     AND NOT EXISTS (SELECT 1 FROM "CptRemiseLigne" l
                       JOIN "CptRemise" r ON r."id" = l."remiseId"
                       JOIN "CptTransfertInterne" t ON t."encaissementSortantId" = r."sortieId"
                       JOIN "CptEncaissement" b ON b."id" = t."encaissementEntrantId" AND b."releveId" IS NOT NULL
                      WHERE l."encaissementId" = NEW."encaissementId") THEN
    IF EXISTS (SELECT 1 FROM "CptCheque" c WHERE c."encaissementId" = NEW."encaissementId") THEN
      RAISE EXCEPTION 'CPT_CHEQUE_NON_RETROUVE : la remise de ce chèque n''est pas retrouvée sur un relevé importé (encaissement %)', NEW."encaissementId" USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'CPT_ESPECES_NON_RETROUVEES : le dépôt de ces espèces n''est pas retrouvé sur un relevé importé (encaissement %)', NEW."encaissementId" USING ERRCODE = 'P0001';
  END IF;
  -- Pièces de caisse (chèque, sinon reçu d'espèces) non retrouvées qui couvrent déjà cette échéance.
  SELECT COALESCE(c."numero", regexp_replace(p."referenceReleve", '^ESP-', '')) INTO v_numero
    FROM "CptEncaissement" b
    JOIN "CptCompte" k ON k."id" = b."compteId" AND k."type" IN ('BANQUE','MICROFINANCE')
    JOIN "CptRattachement" x ON x."echeanceId" = NEW."echeanceId" AND x."statut" IN ('PROPOSE','CONFIRME','VALIDE') AND x."id" <> NEW."id"
      AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRattachement" a WHERE a."rattachementId" = x."id")
    JOIN "CptEncaissement" p ON p."id" = x."encaissementId"
    JOIN "CptCompte" kp ON kp."id" = p."compteId"
    LEFT JOIN "CptCheque" c ON c."encaissementId" = p."id"
    LEFT JOIN "CptRemiseLigne" l ON l."encaissementId" = p."id"
    LEFT JOIN "CptRemise" r ON r."id" = l."remiseId"
   WHERE b."id" = NEW."encaissementId" AND b."typeFlux" = 'ENCAISSEMENT'
     AND (c."id" IS NOT NULL OR (p."typeSource" = 'ESPECES' AND kp."type" = 'CAISSE'))
     AND NOT EXISTS (SELECT 1 FROM "CptTransfertInterne" t WHERE t."encaissementSortantId" = r."sortieId")
     AND CASE WHEN r."id" IS NULL THEN b."montant" = COALESCE(c."montant", p."montant") AND b."dateValeur" >= COALESCE(c."dateReception", p."dateValeur")
              ELSE b."compteId" = r."compteBanqueId" AND b."dateValeur" >= r."date" - 3 AND b."montant" IN (r."total", COALESCE(c."montant", p."montant")) END
   LIMIT 1;
  IF v_numero IS NOT NULL THEN
    RAISE EXCEPTION 'CPT_LIGNE_COUVERTE : cette ligne de banque peut être le crédit de la pièce de caisse n° %, déjà rattachée à cette échéance', v_numero USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Traitement des anomalies détectées : ajout seul, un seul traitement par fait.
CREATE TABLE IF NOT EXISTS "CptTraitementAnomalie" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "fait" JSONB NOT NULL,
    "motif" TEXT NOT NULL,
    "traiteeParId" TEXT NOT NULL,
    "traiteeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CptTraitementAnomalie_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CptTraitementAnomalie_type_cle_key" ON "CptTraitementAnomalie"("type", "cle");
CREATE INDEX IF NOT EXISTS "CptTraitementAnomalie_type_traiteeAt_idx" ON "CptTraitementAnomalie"("type", "traiteeAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptTraitementAnomalie_traiteeParId_fkey') THEN
    ALTER TABLE "CptTraitementAnomalie" ADD CONSTRAINT "CptTraitementAnomalie_traiteeParId_fkey" FOREIGN KEY ("traiteeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptTraitementAnomalie_motif_check') THEN
    ALTER TABLE "CptTraitementAnomalie" ADD CONSTRAINT "CptTraitementAnomalie_motif_check" CHECK (char_length(btrim("motif")) >= 10);
  END IF;
END $$;

-- Un traitement ne se modifie ni ne se supprime ligne par ligne (le supprimer ferait revenir l'anomalie) ; TRUNCATE avant la mise en service.
CREATE OR REPLACE FUNCTION cpt_traitement_anomalie_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CPT_IMMUABLE : un traitement d''anomalie ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS "cpt_traitement_anomalie_garde" ON "CptTraitementAnomalie";
CREATE TRIGGER "cpt_traitement_anomalie_garde" BEFORE UPDATE OR DELETE ON "CptTraitementAnomalie"
  FOR EACH ROW EXECUTE FUNCTION cpt_traitement_anomalie_garde();
DROP TRIGGER IF EXISTS "cpt_traitement_anomalie_truncate" ON "CptTraitementAnomalie";
CREATE TRIGGER "cpt_traitement_anomalie_truncate" BEFORE TRUNCATE ON "CptTraitementAnomalie"
  FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();

-- 3. Droit de traiter une anomalie détectée, donné PAR PERMISSION SŒUR à qui clôture le mois (RFCRH), jamais par nom de rôle.
INSERT INTO "Permission" ("id", "key", "label", "moduleId")
SELECT 'perm-cpt-traiter-anomalie', 'cpt.traiter_anomalie', 'Gestion Compta : traiter une anomalie détectée', m."id"
FROM "Module" m
WHERE m."key" = 'compta'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT DISTINCT rp."roleId", np."id"
FROM (VALUES ('cpt.traiter_anomalie', 'cpt.cloturer_periode')) AS m(nouvelle, soeur)
JOIN "Permission" np ON np."key" = m.nouvelle
JOIN "Permission" sp ON sp."key" = m.soeur
JOIN "RolePermission" rp ON rp."permissionId" = sp."id"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
