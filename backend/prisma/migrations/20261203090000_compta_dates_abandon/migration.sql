-- Gestion Compta : date d'abandon d'une prime (décision du 2026-11-27, registre C-43). Un relevé d'une période passée calcule le dû
-- tel qu'il était à sa date de fin. Aucune date n'existait : la base l'enregistre désormais AU MOMENT du changement de statut
-- (échéance annulée ; contrat annulé ou résilié). Aucune date n'est inventée pour l'existant : les primes déjà abandonnées (ou
-- insérées déjà abandonnées) restent sans date, et leur abandon vaut pour toutes les périodes, comme avant. Rejouable sans effet.

ALTER TABLE "CptEcheance" ADD COLUMN IF NOT EXISTS "abandonneeLe" DATE;
ALTER TABLE "CptContrat" ADD COLUMN IF NOT EXISTS "abandonneLe" DATE;

-- Jour (UTC, comme l'application) du passage à l'état abandonné ; un écrivain peut fournir la date. La première date est gardée tant
-- que la prime reste abandonnée ; un retour en cours l'efface.
CREATE OR REPLACE FUNCTION cpt_echeance_date_abandon() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."etat" = 'ANNULEE' THEN
    IF OLD."etat" <> 'ANNULEE' THEN
      NEW."abandonneeLe" := coalesce(NEW."abandonneeLe", (now() AT TIME ZONE 'UTC')::date);
    ELSE
      NEW."abandonneeLe" := OLD."abandonneeLe";
    END IF;
  ELSE
    NEW."abandonneeLe" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION cpt_contrat_date_abandon() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."statut" IN ('ANNULE', 'RESILIE') THEN
    IF OLD."statut" NOT IN ('ANNULE', 'RESILIE') THEN
      NEW."abandonneLe" := coalesce(NEW."abandonneLe", (now() AT TIME ZONE 'UTC')::date);
    ELSE
      NEW."abandonneLe" := OLD."abandonneLe";
    END IF;
  ELSE
    NEW."abandonneLe" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "cpt_echeance_date_abandon" ON "CptEcheance";
CREATE TRIGGER "cpt_echeance_date_abandon" BEFORE UPDATE ON "CptEcheance" FOR EACH ROW EXECUTE FUNCTION cpt_echeance_date_abandon();
DROP TRIGGER IF EXISTS "cpt_contrat_date_abandon" ON "CptContrat";
CREATE TRIGGER "cpt_contrat_date_abandon" BEFORE UPDATE ON "CptContrat" FOR EACH ROW EXECUTE FUNCTION cpt_contrat_date_abandon();
