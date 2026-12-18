-- Gestion Compta : « trop-versé » (Q26, décision du 2026-11-27, registre C-42). Un règlement réellement versé à tort s'annule en
-- « versement fait » : l'annulation crée dans la MÊME transaction une créance de SIM sur le partenaire, récupérée par un
-- remboursement bancaire (part « pas une prime » d'un encaissement) ou par réimputation sur ce qui lui est dû aujourd'hui.
-- Aucune retenue automatique. Ce qui reste à récupérer est calculé, jamais stocké.
-- Rejouable sans effet.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CptTypeRecuperation') THEN
    CREATE TYPE "CptTypeRecuperation" AS ENUM ('REMBOURSEMENT', 'REIMPUTATION');
  END IF;
END $$;

-- Annulation : « aucun versement » OU « le versement a bien été fait » pour un règlement ; ni l'un ni l'autre pour une compensation.
ALTER TABLE "CptAnnulationRemuneration" ADD COLUMN IF NOT EXISTS "versementEffectue" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CptAnnulationRemuneration" DROP CONSTRAINT IF EXISTS "CptAnnulationRemuneration_versement_check";
ALTER TABLE "CptAnnulationRemuneration" ADD CONSTRAINT "CptAnnulationRemuneration_versement_check"
  CHECK (CASE WHEN "reglementId" IS NULL THEN NOT "versementEffectue" ELSE "sansVersement" <> "versementEffectue" END);

CREATE OR REPLACE FUNCTION cpt_annulation_remuneration_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CPT_REMUNERATION_IMMUABLE : une annulation ne se supprime pas.';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."reglementId" IS DISTINCT FROM OLD."reglementId" OR NEW."compensationId" IS DISTINCT FROM OLD."compensationId"
     OR NEW."date" <> OLD."date" OR NEW."motif" <> OLD."motif" OR NEW."sansVersement" <> OLD."sansVersement"
     OR NEW."versementEffectue" <> OLD."versementEffectue"
     OR NEW."creeParId" <> OLD."creeParId" OR NEW."creeAt" <> OLD."creeAt"
     OR (OLD."pieceOdoo" IS NOT NULL AND NEW."pieceOdoo" IS DISTINCT FROM OLD."pieceOdoo")
     OR (OLD."dateComptabilisation" IS NOT NULL AND NEW."dateComptabilisation" IS DISTINCT FROM OLD."dateComptabilisation") THEN
    RAISE EXCEPTION 'CPT_REMUNERATION_IMMUABLE : une annulation ne se modifie pas (seule la pièce Odoo, d''abord vide, se renseigne une fois).';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS "CptTropVerse" (
    "id" TEXT NOT NULL,
    "partenaireId" TEXT NOT NULL,
    "annulationId" TEXT NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "date" DATE NOT NULL,
    "creeParId" TEXT NOT NULL,
    "creeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CptTropVerse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CptRecuperationTropVerse" (
    "id" TEXT NOT NULL,
    "tropVerseId" TEXT NOT NULL,
    "type" "CptTypeRecuperation" NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "date" DATE NOT NULL,
    "motif" TEXT NOT NULL,
    "encaissementId" TEXT,
    "nature" "CptNatureRemuneration",
    "creeParId" TEXT NOT NULL,
    "creeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CptRecuperationTropVerse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CptAffectationReimputation" (
    "id" TEXT NOT NULL,
    "recuperationId" TEXT NOT NULL,
    "ligneRemunerationId" TEXT NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "CptAffectationReimputation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CptTropVerse_annulationId_key" ON "CptTropVerse"("annulationId");
CREATE INDEX IF NOT EXISTS "CptTropVerse_partenaireId_idx" ON "CptTropVerse"("partenaireId");
CREATE INDEX IF NOT EXISTS "CptRecuperationTropVerse_tropVerseId_idx" ON "CptRecuperationTropVerse"("tropVerseId");
CREATE INDEX IF NOT EXISTS "CptRecuperationTropVerse_encaissementId_idx" ON "CptRecuperationTropVerse"("encaissementId");
CREATE UNIQUE INDEX IF NOT EXISTS "CptAffectationReimputation_recuperationId_ligneRemuneration_key" ON "CptAffectationReimputation"("recuperationId", "ligneRemunerationId");
CREATE INDEX IF NOT EXISTS "CptAffectationReimputation_ligneRemunerationId_idx" ON "CptAffectationReimputation"("ligneRemunerationId");

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('CptTropVerse', 'CptTropVerse_partenaireId_fkey', 'partenaireId', 'CptPartenaire'),
    ('CptTropVerse', 'CptTropVerse_annulationId_fkey', 'annulationId', 'CptAnnulationRemuneration'),
    ('CptTropVerse', 'CptTropVerse_creeParId_fkey', 'creeParId', 'User'),
    ('CptRecuperationTropVerse', 'CptRecuperationTropVerse_tropVerseId_fkey', 'tropVerseId', 'CptTropVerse'),
    ('CptRecuperationTropVerse', 'CptRecuperationTropVerse_encaissementId_fkey', 'encaissementId', 'CptEncaissement'),
    ('CptRecuperationTropVerse', 'CptRecuperationTropVerse_creeParId_fkey', 'creeParId', 'User'),
    ('CptAffectationReimputation', 'CptAffectationReimputation_recuperationId_fkey', 'recuperationId', 'CptRecuperationTropVerse'),
    ('CptAffectationReimputation', 'CptAffectationReimputation_ligneRemunerationId_fkey', 'ligneRemunerationId', 'CptLigneRemuneration')
  ) AS t(tbl, nom, colonne, cible) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.nom) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I("id") ON DELETE RESTRICT ON UPDATE CASCADE', c.tbl, c.nom, c.colonne, c.cible);
    END IF;
  END LOOP;
END $$;

ALTER TABLE "CptTropVerse" DROP CONSTRAINT IF EXISTS "CptTropVerse_montant_check";
ALTER TABLE "CptTropVerse" ADD CONSTRAINT "CptTropVerse_montant_check" CHECK ("montant" > 0);
ALTER TABLE "CptRecuperationTropVerse" DROP CONSTRAINT IF EXISTS "CptRecuperationTropVerse_montant_check";
ALTER TABLE "CptRecuperationTropVerse" ADD CONSTRAINT "CptRecuperationTropVerse_montant_check" CHECK ("montant" > 0);
ALTER TABLE "CptRecuperationTropVerse" DROP CONSTRAINT IF EXISTS "CptRecuperationTropVerse_motif_check";
ALTER TABLE "CptRecuperationTropVerse" ADD CONSTRAINT "CptRecuperationTropVerse_motif_check" CHECK (char_length(btrim("motif")) >= 10);
-- Un remboursement vient d'un encaissement ; une réimputation porte sur une nature ; jamais les deux.
ALTER TABLE "CptRecuperationTropVerse" DROP CONSTRAINT IF EXISTS "CptRecuperationTropVerse_type_check";
ALTER TABLE "CptRecuperationTropVerse" ADD CONSTRAINT "CptRecuperationTropVerse_type_check"
  CHECK (CASE WHEN "type" = 'REMBOURSEMENT' THEN "encaissementId" IS NOT NULL AND "nature" IS NULL ELSE "encaissementId" IS NULL AND "nature" IS NOT NULL END);
ALTER TABLE "CptAffectationReimputation" DROP CONSTRAINT IF EXISTS "CptAffectationReimputation_montant_check";
ALTER TABLE "CptAffectationReimputation" ADD CONSTRAINT "CptAffectationReimputation_montant_check" CHECK ("montant" > 0);

-- La créance reprend exactement le règlement annulé en « versement fait ».
CREATE OR REPLACE FUNCTION cpt_trop_verse_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v record;
BEGIN
  SELECT a."versementEffectue", a."creeParId", g."montant", g."partenaireId" INTO v
    FROM "CptAnnulationRemuneration" a JOIN "CptReglementPartenaire" g ON g."id" = a."reglementId" WHERE a."id" = NEW."annulationId";
  IF NOT FOUND OR NOT v."versementEffectue" THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_ORIGINE : une créance trop-versé vient seulement de l''annulation d''un règlement dont le versement a été fait.';
  END IF;
  IF NEW."montant" <> v."montant" OR NEW."partenaireId" <> v."partenaireId" OR NEW."creeParId" <> v."creeParId" THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_ORIGINE : la créance reprend le montant et le partenaire du règlement annulé.';
  END IF;
  RETURN NEW;
END;
$$;

-- Une annulation « versement fait » ne se valide pas sans sa créance (contrôle à la fin de la transaction).
CREATE OR REPLACE FUNCTION cpt_verifier_annulation_trop_verse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."versementEffectue" AND NOT EXISTS (SELECT 1 FROM "CptTropVerse" WHERE "annulationId" = NEW."id") THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_ORIGINE : un versement fait à tort crée une créance dans la même transaction que son annulation.';
  END IF;
  RETURN NULL;
END;
$$;

-- Verrous des récupérations : la créance (deux récupérations simultanées se suivent), l'encaissement d'un remboursement, et
-- l'auteur du règlement d'origine ne réimpute jamais.
CREATE OR REPLACE FUNCTION cpt_recuperation_trop_verse_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_auteur text;
BEGIN
  PERFORM 1 FROM "CptTropVerse" WHERE "id" = NEW."tropVerseId" FOR UPDATE;
  IF NEW."type" = 'REMBOURSEMENT' THEN
    PERFORM 1 FROM "CptEncaissement" WHERE "id" = NEW."encaissementId" FOR UPDATE;
  ELSE
    SELECT g."creeParId" INTO v_auteur FROM "CptTropVerse" t
      JOIN "CptAnnulationRemuneration" a ON a."id" = t."annulationId"
      JOIN "CptReglementPartenaire" g ON g."id" = a."reglementId" WHERE t."id" = NEW."tropVerseId";
    IF v_auteur = NEW."creeParId" THEN
      RAISE EXCEPTION 'CPT_TROP_VERSE_AUTEUR : l''auteur du règlement d''origine ne peut pas réimputer sa créance.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Payé d'une ligne : règlements et compensations non annulés, plus les réimputations de trop-versé.
CREATE OR REPLACE FUNCTION cpt_verifier_ligne_remuneration(p_ligne text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_du numeric; v_paye numeric;
BEGIN
  SELECT "du" INTO v_du FROM "CptLigneRemuneration" WHERE "id" = p_ligne;
  IF v_du IS NULL THEN RETURN; END IF;
  SELECT coalesce((SELECT sum(a."montant") FROM "CptAffectationReglement" a
                    WHERE a."ligneRemunerationId" = p_ligne
                      AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."reglementId" = a."reglementId")), 0)
       + coalesce((SELECT sum(a."montant") FROM "CptAffectationCompensation" a
                    WHERE a."ligneRemunerationId" = p_ligne
                      AND NOT EXISTS (SELECT 1 FROM "CptAnnulationRemuneration" x WHERE x."compensationId" = a."compensationId")), 0)
       + coalesce((SELECT sum(a."montant") FROM "CptAffectationReimputation" a WHERE a."ligneRemunerationId" = p_ligne), 0)
    INTO v_paye;
  IF v_paye < 0 OR v_paye > v_du THEN
    RAISE EXCEPTION 'CPT_LIGNE_REMUNERATION_PAYE : le payé d''une ligne (%) doit rester entre 0 et son montant dû (%).', v_paye, v_du;
  END IF;
END;
$$;

-- Contrôle DIFFÉRÉ d'une récupération : jamais au-delà de la créance, ni de la part « pas une prime » de l'encaissement ; une
-- réimputation est affectée en entier, aux lignes du même partenaire et de sa nature, sans dépasser leur dû.
CREATE OR REPLACE FUNCTION cpt_verifier_recuperation_trop_verse(p_recuperation text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record; v_creance numeric; v_recupere numeric; v_lie numeric; v_pas_une_prime numeric; v_affecte numeric; v_ligne text;
BEGIN
  SELECT * INTO r FROM "CptRecuperationTropVerse" WHERE "id" = p_recuperation;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT "montant" INTO v_creance FROM "CptTropVerse" WHERE "id" = r."tropVerseId";
  SELECT coalesce(sum("montant"), 0) INTO v_recupere FROM "CptRecuperationTropVerse" WHERE "tropVerseId" = r."tropVerseId";
  IF v_recupere > v_creance THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_DEPASSE : les récupérations (%) dépassent la créance (%).', v_recupere, v_creance;
  END IF;
  IF r."type" = 'REMBOURSEMENT' THEN
    SELECT coalesce(sum("montant"), 0) INTO v_lie FROM "CptRecuperationTropVerse" WHERE "encaissementId" = r."encaissementId";
    SELECT "montantPasUnePrime" INTO v_pas_une_prime FROM "CptEncaissement" WHERE "id" = r."encaissementId";
    IF v_lie > v_pas_une_prime THEN
      RAISE EXCEPTION 'CPT_TROP_VERSE_ENCAISSEMENT : les remboursements liés (%) dépassent la part « pas une prime » de l''encaissement (%).', v_lie, v_pas_une_prime;
    END IF;
  ELSE
    SELECT coalesce(sum("montant"), 0) INTO v_affecte FROM "CptAffectationReimputation" WHERE "recuperationId" = r."id";
    IF v_affecte <> r."montant" THEN
      RAISE EXCEPTION 'CPT_TROP_VERSE_AFFECTATION : la réimputation (%) doit être affectée en entier (%).', r."montant", v_affecte;
    END IF;
    IF EXISTS (SELECT 1 FROM "CptAffectationReimputation" a
                 JOIN "CptLigneRemuneration" l ON l."id" = a."ligneRemunerationId"
                 JOIN "CptTropVerse" t ON t."id" = r."tropVerseId"
                WHERE a."recuperationId" = r."id" AND (l."partenaireBeneficiaireId" <> t."partenaireId" OR l."nature" <> r."nature")) THEN
      RAISE EXCEPTION 'CPT_TROP_VERSE_AFFECTATION : une réimputation ne porte que sur les lignes du même partenaire et de sa nature.';
    END IF;
    FOR v_ligne IN SELECT "ligneRemunerationId" FROM "CptAffectationReimputation" WHERE "recuperationId" = r."id" LOOP
      PERFORM cpt_verifier_ligne_remuneration(v_ligne);
    END LOOP;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION cpt_recuperation_trop_verse_controle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM cpt_verifier_recuperation_trop_verse(NEW."id");
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION cpt_affectation_reimputation_controle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM cpt_verifier_recuperation_trop_verse(NEW."recuperationId");
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION cpt_affectation_reimputation_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "CptLigneRemuneration" WHERE "id" = NEW."ligneRemunerationId" FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM "CptRecuperationTropVerse" WHERE "id" = NEW."recuperationId" AND "type" = 'REIMPUTATION') THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_AFFECTATION : seule une réimputation s''affecte à des lignes de rémunération.';
  END IF;
  RETURN NEW;
END;
$$;

-- La part « pas une prime » d'un encaissement ne descend jamais sous ce qui y est lié.
CREATE OR REPLACE FUNCTION cpt_encaissement_remboursement_garde() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."montantPasUnePrime" < (SELECT coalesce(sum("montant"), 0) FROM "CptRecuperationTropVerse" WHERE "encaissementId" = NEW."id") THEN
    RAISE EXCEPTION 'CPT_TROP_VERSE_ENCAISSEMENT : la part « pas une prime » ne peut pas descendre sous les remboursements liés.';
  END IF;
  RETURN NEW;
END;
$$;

-- Écritures en ajout seul : jamais modifiées, jamais supprimées ligne par ligne, même avant la mise en service (supprimer une
-- créance effacerait une dette réelle ; supprimer une récupération la ferait renaître). TRUNCATE seulement avant la mise en service.
CREATE OR REPLACE FUNCTION cpt_trop_verse_suppression() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CPT_REMUNERATION_IMMUABLE : une écriture de trop-versé ne se supprime pas.';
END;
$$;

DROP TRIGGER IF EXISTS "cpt_trop_verse_avant_insert" ON "CptTropVerse";
CREATE TRIGGER "cpt_trop_verse_avant_insert" BEFORE INSERT ON "CptTropVerse" FOR EACH ROW EXECUTE FUNCTION cpt_trop_verse_insert();
DROP TRIGGER IF EXISTS "cpt_annulation_remuneration_trop_verse" ON "CptAnnulationRemuneration";
CREATE CONSTRAINT TRIGGER "cpt_annulation_remuneration_trop_verse" AFTER INSERT ON "CptAnnulationRemuneration"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_verifier_annulation_trop_verse();
DROP TRIGGER IF EXISTS "cpt_recuperation_trop_verse_avant_insert" ON "CptRecuperationTropVerse";
CREATE TRIGGER "cpt_recuperation_trop_verse_avant_insert" BEFORE INSERT ON "CptRecuperationTropVerse"
  FOR EACH ROW EXECUTE FUNCTION cpt_recuperation_trop_verse_insert();
DROP TRIGGER IF EXISTS "cpt_recuperation_trop_verse_controle" ON "CptRecuperationTropVerse";
CREATE CONSTRAINT TRIGGER "cpt_recuperation_trop_verse_controle" AFTER INSERT ON "CptRecuperationTropVerse"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_recuperation_trop_verse_controle();
DROP TRIGGER IF EXISTS "cpt_affectation_reimputation_avant_insert" ON "CptAffectationReimputation";
CREATE TRIGGER "cpt_affectation_reimputation_avant_insert" BEFORE INSERT ON "CptAffectationReimputation"
  FOR EACH ROW EXECUTE FUNCTION cpt_affectation_reimputation_insert();
DROP TRIGGER IF EXISTS "cpt_affectation_reimputation_controle" ON "CptAffectationReimputation";
CREATE CONSTRAINT TRIGGER "cpt_affectation_reimputation_controle" AFTER INSERT ON "CptAffectationReimputation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cpt_affectation_reimputation_controle();
DROP TRIGGER IF EXISTS "cpt_encaissement_remboursement_garde" ON "CptEncaissement";
CREATE TRIGGER "cpt_encaissement_remboursement_garde" BEFORE UPDATE OF "montantPasUnePrime" ON "CptEncaissement"
  FOR EACH ROW EXECUTE FUNCTION cpt_encaissement_remboursement_garde();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['CptTropVerse', 'CptRecuperationTropVerse', 'CptAffectationReimputation'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS "cpt_trop_verse_immuable" ON %I', t);
    EXECUTE format('CREATE TRIGGER "cpt_trop_verse_immuable" BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION cpt_remuneration_immuable()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS "cpt_trop_verse_pas_de_suppression" ON %I', t);
    EXECUTE format('CREATE TRIGGER "cpt_trop_verse_pas_de_suppression" BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION cpt_trop_verse_suppression()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS "cpt_trop_verse_truncate" ON %I', t);
    EXECUTE format('CREATE TRIGGER "cpt_trop_verse_truncate" BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION cpt_interdire_apres_mise_en_service()', t);
  END LOOP;
END $$;
