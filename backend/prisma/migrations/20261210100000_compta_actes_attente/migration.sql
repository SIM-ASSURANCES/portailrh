-- Gestion Compta, lot GC-3d (compléments du 2026-12-01, registre C-58 et C-59). Ajout seul, rejouable sans effet.
--  1. Un retrait ou une annulation dont la date d'effet est future n'est PAS appliqué à l'import : il attend ici sa date d'effet.
--  2. Ce que la ligne du bordereau d'un acte déclare payé est gardé sur l'acte (« déclaré payé non prouvé »).

ALTER TABLE "CptActe" ADD COLUMN IF NOT EXISTS "declarePaye" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "CptActeAttente" (
    "id" TEXT NOT NULL,
    "contratId" TEXT NOT NULL,
    "type" "CptTypeActe" NOT NULL,
    "dateEffet" DATE NOT NULL,
    "saisie" JSONB NOT NULL,
    "importId" TEXT NOT NULL,
    "creeParId" TEXT NOT NULL,
    "creeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traiteAt" TIMESTAMP(3),
    "acteId" TEXT,
    CONSTRAINT "CptActeAttente_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CptActeAttente_acteId_key" ON "CptActeAttente"("acteId");
CREATE INDEX IF NOT EXISTS "CptActeAttente_traiteAt_dateEffet_idx" ON "CptActeAttente"("traiteAt", "dateEffet");
CREATE UNIQUE INDEX IF NOT EXISTS "CptActeAttente_contratId_type_dateEffet_key" ON "CptActeAttente"("contratId", "type", "dateEffet");

ALTER TABLE "CptActeAttente" DROP CONSTRAINT IF EXISTS "CptActeAttente_contratId_fkey";
ALTER TABLE "CptActeAttente" ADD CONSTRAINT "CptActeAttente_contratId_fkey" FOREIGN KEY ("contratId") REFERENCES "CptContrat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CptActeAttente" DROP CONSTRAINT IF EXISTS "CptActeAttente_importId_fkey";
ALTER TABLE "CptActeAttente" ADD CONSTRAINT "CptActeAttente_importId_fkey" FOREIGN KEY ("importId") REFERENCES "CptImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CptActeAttente" DROP CONSTRAINT IF EXISTS "CptActeAttente_creeParId_fkey";
ALTER TABLE "CptActeAttente" ADD CONSTRAINT "CptActeAttente_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CptActeAttente" DROP CONSTRAINT IF EXISTS "CptActeAttente_acteId_fkey";
ALTER TABLE "CptActeAttente" ADD CONSTRAINT "CptActeAttente_acteId_fkey" FOREIGN KEY ("acteId") REFERENCES "CptActe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ce qui a été reçu ne change jamais ; le traitement se renseigne une seule fois. Suppression interdite après la mise en service.
CREATE OR REPLACE FUNCTION cpt_acte_attente_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'traiteAt' - 'acteId') IS DISTINCT FROM (to_jsonb(OLD) - 'traiteAt' - 'acteId')
     OR (OLD."traiteAt" IS NOT NULL AND (NEW."traiteAt" IS DISTINCT FROM OLD."traiteAt" OR (OLD."acteId" IS NOT NULL AND NEW."acteId" IS DISTINCT FROM OLD."acteId"))) THEN
    RAISE EXCEPTION 'CPT_IMMUABLE : un acte en attente ne se modifie pas, son traitement se renseigne une seule fois' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS "cpt_acte_attente_update" ON "CptActeAttente";
CREATE TRIGGER "cpt_acte_attente_update" BEFORE UPDATE ON "CptActeAttente" FOR EACH ROW EXECUTE FUNCTION cpt_acte_attente_garde();
DROP TRIGGER IF EXISTS "cpt_acte_attente_delete" ON "CptActeAttente";
CREATE TRIGGER "cpt_acte_attente_delete" BEFORE DELETE ON "CptActeAttente" FOR EACH ROW EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
DROP TRIGGER IF EXISTS "cpt_acte_attente_truncate" ON "CptActeAttente";
CREATE TRIGGER "cpt_acte_attente_truncate" BEFORE TRUNCATE ON "CptActeAttente" FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
