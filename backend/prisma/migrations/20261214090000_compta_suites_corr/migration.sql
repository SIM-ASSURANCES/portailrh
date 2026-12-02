-- Gestion Compta, GC-10 partie 10-0 : suites de GC-CORR. Rejouable sans effet.

-- 1. C-86 (modifié) : un couple (encaissement, échéance) dont le rattachement a été ANNULÉ peut recevoir un nouveau rattachement.
-- L'unicité « un seul rattachement vivant par couple » ne porte plus que sur les rattachements NON ANNULÉS. Un index partiel ne peut
-- pas lire la table des annulations : l'index unique est remplacé par un contrôle à la création (un rattachement ne change jamais de
-- couple). Même nom d'erreur et même code qu'avant (unique_violation). Aucune ligne n'est modifiée, aucune annulation non plus.
CREATE OR REPLACE FUNCTION cpt_rattachement_couple_unique() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."statut" NOT IN ('PROPOSE', 'CONFIRME', 'VALIDE') THEN
    RETURN NEW;
  END IF;
  -- Deux créations simultanées du même couple : la seconde attend la première, puis la voit.
  PERFORM pg_advisory_xact_lock(hashtextextended('cpt:couple:' || NEW."encaissementId" || ':' || NEW."echeanceId", 0));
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

DROP TRIGGER IF EXISTS "cpt_rattachement_couple_unique" ON "CptRattachement";
CREATE TRIGGER "cpt_rattachement_couple_unique" BEFORE INSERT ON "CptRattachement"
  FOR EACH ROW EXECUTE FUNCTION cpt_rattachement_couple_unique();

DROP INDEX IF EXISTS "CptRattachement_actif_key";

-- 2. C-84 (modifié) : le DG ne saisit rien (réponse Q4). Seule l'attribution de `cpt.annuler_rattachement` aux rôles qui portent la
-- permission sœur du DG (`systeme.reinitialiser`) est retirée ; aucun autre rôle n'est touché. Il peut la recevoir de nouveau dans
-- /admin/roles.
DELETE FROM "RolePermission" rp
USING "Permission" p
WHERE rp."permissionId" = p."id" AND p."key" = 'cpt.annuler_rattachement'
  AND EXISTS (
    SELECT 1 FROM "RolePermission" s JOIN "Permission" sp ON sp."id" = s."permissionId"
    WHERE s."roleId" = rp."roleId" AND sp."key" = 'systeme.reinitialiser'
  );
