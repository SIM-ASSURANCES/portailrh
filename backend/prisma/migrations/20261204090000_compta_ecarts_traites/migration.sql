-- Gestion Compta : une alerte d'écart avec les conventions peut être marquée « traitée » (décision du 2026-11-27, registre C-44) :
-- motif, auteur et date, une fois pour toutes. La clé unique de l'alerte (contrat | nature | écart) la garde : le même écart n'est
-- jamais recréé, un écart différent est une nouvelle alerte. Rejouable sans effet.

ALTER TABLE "CptAlerteControle" ADD COLUMN IF NOT EXISTS "traiteeAt" TIMESTAMP(3);
ALTER TABLE "CptAlerteControle" ADD COLUMN IF NOT EXISTS "traiteeParId" TEXT;
ALTER TABLE "CptAlerteControle" ADD COLUMN IF NOT EXISTS "motifTraitement" TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptAlerteControle_traiteeParId_fkey') THEN
    ALTER TABLE "CptAlerteControle" ADD CONSTRAINT "CptAlerteControle_traiteeParId_fkey" FOREIGN KEY ("traiteeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Seule une alerte d'écart se traite, avec les trois informations ensemble et un motif de 10 caractères au moins.
ALTER TABLE "CptAlerteControle" DROP CONSTRAINT IF EXISTS "CptAlerteControle_traitement_check";
ALTER TABLE "CptAlerteControle" ADD CONSTRAINT "CptAlerteControle_traitement_check" CHECK (
  num_nonnulls("traiteeAt", "traiteeParId", "motifTraitement") = 0
  OR (num_nonnulls("traiteeAt", "traiteeParId", "motifTraitement") = 3 AND "objet"::text = 'ECART_REMUNERATION' AND char_length(btrim("motifTraitement")) >= 10)
);

CREATE OR REPLACE FUNCTION cpt_alerte_traitement_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."traiteeAt" IS NOT NULL AND (NEW."traiteeAt" IS DISTINCT FROM OLD."traiteeAt" OR NEW."traiteeParId" IS DISTINCT FROM OLD."traiteeParId"
     OR NEW."motifTraitement" IS DISTINCT FROM OLD."motifTraitement") THEN
    RAISE EXCEPTION 'CPT_ALERTE_TRAITEE : une alerte traitée ne se modifie plus.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "cpt_alerte_traitement_garde" ON "CptAlerteControle";
CREATE TRIGGER "cpt_alerte_traitement_garde" BEFORE UPDATE ON "CptAlerteControle" FOR EACH ROW EXECUTE FUNCTION cpt_alerte_traitement_garde();
