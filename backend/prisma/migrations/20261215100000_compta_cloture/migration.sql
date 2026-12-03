-- Gestion Compta, GC-10 partie 10b : clôture mensuelle (RG-08). Rejouable sans effet. Indépendante de 20261215110000 (appliquée avant
-- ou après elle, selon la base).

-- 1. Dates d'origine gardées quand une écriture arrive après la clôture de son mois.
ALTER TABLE "CptEncaissement" ADD COLUMN IF NOT EXISTS "dateOrigine" DATE;
ALTER TABLE "CptActe" ADD COLUMN IF NOT EXISTS "dateEffetOrigine" DATE;
CREATE INDEX IF NOT EXISTS "cpt_enc_date_origine" ON "CptEncaissement" ("montant", "dateOrigine") WHERE "dateOrigine" IS NOT NULL;

-- 2. Historique des clôtures : tâches du mois telles qu'elles étaient, et photo prime acquise / non acquise (information seulement).
CREATE TABLE IF NOT EXISTS "CptTacheCloture" (
    "id" TEXT NOT NULL,
    "periodeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "etat" TEXT NOT NULL,
    "reste" INTEGER NOT NULL,
    "bloquante" BOOLEAN NOT NULL,
    "rang" INTEGER NOT NULL,
    CONSTRAINT "CptTacheCloture_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CptTacheCloture_periodeId_code_key" ON "CptTacheCloture"("periodeId", "code");

CREATE TABLE IF NOT EXISTS "CptPrimeAcquise" (
    "id" TEXT NOT NULL,
    "periodeId" TEXT NOT NULL,
    "contratId" TEXT NOT NULL,
    "acquise" DECIMAL(14,2) NOT NULL,
    "nonAcquise" DECIMAL(14,2) NOT NULL,
    CONSTRAINT "CptPrimeAcquise_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CptPrimeAcquise_periodeId_contratId_key" ON "CptPrimeAcquise"("periodeId", "contratId");
CREATE INDEX IF NOT EXISTS "CptPrimeAcquise_contratId_idx" ON "CptPrimeAcquise"("contratId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptTacheCloture_periodeId_fkey') THEN
    ALTER TABLE "CptTacheCloture" ADD CONSTRAINT "CptTacheCloture_periodeId_fkey" FOREIGN KEY ("periodeId") REFERENCES "CptPeriode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptPrimeAcquise_periodeId_fkey') THEN
    ALTER TABLE "CptPrimeAcquise" ADD CONSTRAINT "CptPrimeAcquise_periodeId_fkey" FOREIGN KEY ("periodeId") REFERENCES "CptPeriode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CptPrimeAcquise_contratId_fkey') THEN
    ALTER TABLE "CptPrimeAcquise" ADD CONSTRAINT "CptPrimeAcquise_contratId_fkey" FOREIGN KEY ("contratId") REFERENCES "CptContrat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION cpt_photo_cloture_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CPT_IMMUABLE : l''historique d''une clôture ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS "cpt_tache_cloture_garde" ON "CptTacheCloture";
CREATE TRIGGER "cpt_tache_cloture_garde" BEFORE UPDATE OR DELETE ON "CptTacheCloture" FOR EACH ROW EXECUTE FUNCTION cpt_photo_cloture_garde();
DROP TRIGGER IF EXISTS "cpt_prime_acquise_garde" ON "CptPrimeAcquise";
CREATE TRIGGER "cpt_prime_acquise_garde" BEFORE UPDATE OR DELETE ON "CptPrimeAcquise" FOR EACH ROW EXECUTE FUNCTION cpt_photo_cloture_garde();
DROP TRIGGER IF EXISTS "cpt_tache_cloture_truncate" ON "CptTacheCloture";
CREATE TRIGGER "cpt_tache_cloture_truncate" BEFORE TRUNCATE ON "CptTacheCloture" FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();
DROP TRIGGER IF EXISTS "cpt_prime_acquise_truncate" ON "CptPrimeAcquise";
CREATE TRIGGER "cpt_prime_acquise_truncate" BEFORE TRUNCATE ON "CptPrimeAcquise" FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service();

-- 3. Verrou des tables de faits (RG-08) : aucune écriture DATÉE dans un mois clôturé. Les colonnes qui datent chaque table sont données
-- au trigger. Une mise à jour n'est contrôlée que si une de ces dates change (un statut peut toujours avancer). Verrou consultatif
-- partagé : une clôture (verrou exclusif) attend les écritures en cours, et les écritures suivantes voient le mois clôturé.
CREATE OR REPLACE FUNCTION cpt_periode_verrou() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_colonne TEXT;
  v_valeur TEXT;
  v_date DATE;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext('cpt:cloture'));
  FOREACH v_colonne IN ARRAY TG_ARGV LOOP
    IF TG_OP = 'DELETE' THEN
      v_valeur := to_jsonb(OLD) ->> v_colonne;
    ELSE
      v_valeur := to_jsonb(NEW) ->> v_colonne;
      IF TG_OP = 'UPDATE' AND v_valeur IS NOT DISTINCT FROM (to_jsonb(OLD) ->> v_colonne) THEN
        CONTINUE;
      END IF;
    END IF;
    IF v_valeur IS NULL THEN
      CONTINUE;
    END IF;
    v_date := v_valeur::timestamp::date;
    -- Les mois se clôturent dans l'ordre : un mois antérieur au dernier mois clôturé est fermé lui aussi.
    IF EXISTS (SELECT 1 FROM "CptPeriode" p WHERE p."statut" = 'CLOTUREE' AND p."mois" >= date_trunc('month', v_date)::date) THEN
      RAISE EXCEPTION 'CPT_PERIODE_CLOTUREE : % sur % datée du %, mois clôturé', TG_OP, TG_TABLE_NAME, v_date USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('CptEncaissement', 'INSERT OR DELETE', '''dateValeur''', ''),
    ('CptRemise', 'INSERT OR DELETE', '''date''', ''),
    ('CptCheque', 'INSERT OR UPDATE OR DELETE', '''dateReception'', ''dateRemiseBanque'', ''dateImpaye''', ''),
    ('CptRattachement', 'INSERT OR UPDATE OR DELETE', '''valideAt''', ''),
    ('CptAnnulationRattachement', 'INSERT', '''date''', ''),
    ('CptReglementPartenaire', 'INSERT OR DELETE', '''date''', ''),
    ('CptCompensation', 'INSERT', '''creeAt''', ''),
    ('CptAnnulationRemuneration', 'INSERT', '''date''', ''),
    ('CptTropVerse', 'INSERT', '''date''', ''),
    ('CptRecuperationTropVerse', 'INSERT', '''date''', ''),
    ('CptLigneTaxe', 'INSERT OR DELETE', '''moisDeclaration''', ''),
    ('CptDeclarationTca', 'INSERT OR UPDATE', '''mois'', ''datePaiement''', ''),
    ('CptRelance', 'INSERT', '''faiteLe''', ''),
    ('CptEcheance', 'UPDATE', '''abandonneeLe''', ''),
    ('CptActe', 'INSERT', '''date''', 'WHEN (NEW."type" IN (''RETRAIT'', ''ANNULATION''))')
  ) AS v(nom, operations, colonnes, condition) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS "cpt_periode_verrou" ON %I', t.nom);
    EXECUTE format('CREATE TRIGGER "cpt_periode_verrou" BEFORE %s ON %I FOR EACH ROW %s EXECUTE FUNCTION cpt_periode_verrou(%s)', t.operations, t.nom, t.condition, t.colonnes);
  END LOOP;
END $$;

-- 4. Doubles comptages : la reconnaissance se fait aussi sur la date d'ORIGINE d'une ligne arrivée après clôture. Trigger distinct de
-- celui de 20261215110000 (qu'aucun ordre d'application ne doit remplacer) ; il ne cherche que les paires où l'une des deux lignes a
-- une date d'origine.
CREATE OR REPLACE FUNCTION cpt_paires_doublon_origine() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_date DATE := COALESCE(NEW."dateOrigine", NEW."dateValeur");
  v_tel TEXT := regexp_replace(COALESCE(NEW."telephone", ''), '\D', '', 'g');
  v_cli TEXT := upper(btrim(COALESCE(NEW."referenceClient", '')));
  v_pay TEXT := upper(btrim(COALESCE(NEW."payeur", '')));
BEGIN
  IF NEW."typeFlux" NOT IN ('ENCAISSEMENT', 'VIREMENT_INTERNE_ENTRANT') THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cpt:doublons'));
  INSERT INTO "CptPaireDoublon" ("encaissementAId", "encaissementBId", "motif")
  SELECT LEAST(NEW."id", o."id"), GREATEST(NEW."id", o."id"),
         min(CASE WHEN length(v_cli) >= 4 AND upper(btrim(COALESCE(o."referenceClient", ''))) = v_cli THEN 'cli'
                  WHEN length(v_pay) >= 4 AND upper(btrim(COALESCE(o."payeur", ''))) = v_pay THEN 'pay'
                  ELSE 'tel' END)
  FROM "CptEncaissement" o
  WHERE o."montant" = NEW."montant" AND (NEW."dateOrigine" IS NOT NULL OR o."dateOrigine" IS NOT NULL)
    AND o."id" <> NEW."id" AND o."compteId" <> NEW."compteId" AND o."typeFlux" IN ('ENCAISSEMENT', 'VIREMENT_INTERNE_ENTRANT')
    AND abs(COALESCE(o."dateOrigine", o."dateValeur") - v_date) <= 1
    AND ((length(v_tel) >= 8 AND regexp_replace(COALESCE(o."telephone", ''), '\D', '', 'g') = v_tel)
      OR (length(v_cli) >= 4 AND upper(btrim(COALESCE(o."referenceClient", ''))) = v_cli)
      OR (length(v_pay) >= 4 AND upper(btrim(COALESCE(o."payeur", ''))) = v_pay))
  GROUP BY o."id"
  ON CONFLICT ("encaissementAId", "encaissementBId") DO NOTHING;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS "cpt_paires_doublon_origine" ON "CptEncaissement";
CREATE TRIGGER "cpt_paires_doublon_origine" AFTER INSERT ON "CptEncaissement" FOR EACH ROW EXECUTE FUNCTION cpt_paires_doublon_origine();
