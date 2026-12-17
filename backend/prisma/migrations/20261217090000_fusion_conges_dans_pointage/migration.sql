-- Fusion des Congés dans le module Pointage (lot 1 du plan docs/PLAN_FUSION_MODULE_RH.md, 2026-12-17).
--
-- Les 4 permissions du module « conges » deviennent des permissions du module « pointage », sous une nouvelle clé :
--   conges.soumettre       -> pointage.demander_conge
--   conges.valider_rh      -> pointage.valider_conge
--   conges.annuler         -> pointage.annuler_conge
--   conges.consulter_tous  -> pointage.consulter_conges
-- Les 9 permissions pointage.* d'origine ne sont PAS touchées. Le module « conges », vidé, est supprimé.
--
-- Aucune attribution n'est perdue : RolePermission et PermissionDelegation référencent l'IDENTIFIANT de la permission, pas sa clé ;
-- aucune ligne de ces deux tables n'est lue, écrite ni supprimée ici. Aucune donnée métier (pointages, justifications, congés,
-- plages, absences) n'est touchée.
--
-- Rejouable : une permission déjà renommée est ignorée. Garde : si l'ancienne ET la nouvelle clé existent (cas anormal), la
-- migration échoue explicitement plutôt que de fusionner deux permissions en silence.
--
-- Le module « pointage » est normalement posé par le seed (aucune migration antérieure ne le crée sur une base vide) : il est créé
-- ici s'il manque, pour que la migration soit autonome. Son état d'activation (isActive) n'est jamais modifié.
--
-- RETOUR ARRIÈRE (à exécuter à la main, jamais automatiquement ; testé par la recette P3). Redéployer d'abord l'ancienne image :
--   INSERT INTO "Module" ("id", "key", "label") VALUES ('module-conges', 'conges', 'Congés') ON CONFLICT ("key") DO NOTHING;
--   UPDATE "Permission" p SET "key" = v.ancienne, "moduleId" = (SELECT "id" FROM "Module" WHERE "key" = 'conges')
--     FROM (VALUES ('pointage.demander_conge', 'conges.soumettre'), ('pointage.valider_conge', 'conges.valider_rh'),
--                  ('pointage.annuler_conge', 'conges.annuler'), ('pointage.consulter_conges', 'conges.consulter_tous')
--          ) AS v(nouvelle, ancienne) WHERE p."key" = v.nouvelle;
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261217090000_fusion_conges_dans_pointage';  -- pour pouvoir la rejouer plus tard

DO $$
DECLARE
  v_module_pointage TEXT;
  r RECORD;
BEGIN
  INSERT INTO "Module" ("id", "key", "label") VALUES ('module-pointage', 'pointage', 'Pointage RH')
  ON CONFLICT ("key") DO NOTHING;
  SELECT "id" INTO v_module_pointage FROM "Module" WHERE "key" = 'pointage';

  FOR r IN
    SELECT * FROM (VALUES
      ('conges.soumettre', 'pointage.demander_conge'),
      ('conges.valider_rh', 'pointage.valider_conge'),
      ('conges.annuler', 'pointage.annuler_conge'),
      ('conges.consulter_tous', 'pointage.consulter_conges')
    ) AS v(ancienne, nouvelle)
  LOOP
    IF EXISTS (SELECT 1 FROM "Permission" WHERE "key" = r.ancienne) THEN
      IF EXISTS (SELECT 1 FROM "Permission" WHERE "key" = r.nouvelle) THEN
        RAISE EXCEPTION 'Fusion Congés/Pointage : les clés % et % existent toutes les deux ; rien n''a été modifié', r.ancienne, r.nouvelle;
      END IF;
      UPDATE "Permission" SET "key" = r.nouvelle, "moduleId" = v_module_pointage WHERE "key" = r.ancienne;
    END IF;
  END LOOP;

  -- Le module « conges » n'est supprimé que s'il ne porte plus aucune permission.
  DELETE FROM "Module" m
  WHERE m."key" = 'conges'
    AND NOT EXISTS (SELECT 1 FROM "Permission" p WHERE p."moduleId" = m."id");
END $$;
