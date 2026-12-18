-- Permissions du responsable de service (2026-12-18), distinctes de toute permission RH.
--
-- Avant : être désigné responsable (`Service.responsableId`) suffisait pour « Mon équipe » et pour décider les justifications et les congés de
-- son équipe. Il faut désormais aussi la permission correspondante sur son RÔLE (cochable dans /admin/roles).
--
-- Attribution à TOUS les rôles existants (y compris `estAdmin` : un compte d'administration peut être responsable d'un service), pour que personne
-- ne perde un accès au déploiement. La désignation reste nécessaire : ces permissions seules ne donnent accès à aucune équipe.
-- Aucune RolePermission existante n'est modifiée ni supprimée. Rejouable (ON CONFLICT DO NOTHING) — mais un nouveau passage à la main
-- recocherait les cases décochées depuis.
--
-- RETOUR ARRIÈRE (à la main, après avoir redéployé l'ancienne image, qui n'exige aucune permission) :
--   DELETE FROM "RolePermission" WHERE "permissionId" IN (SELECT "id" FROM "Permission" WHERE "key" IN ('pointage.consulter_equipe', 'pointage.decider_equipe'));
--   DELETE FROM "Permission" WHERE "key" IN ('pointage.consulter_equipe', 'pointage.decider_equipe');
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218090000_pointage_permissions_responsable';

INSERT INTO "Permission" ("id", "key", "label", "moduleId")
SELECT v."id", v."key", v."label", m."id"
FROM (VALUES
  ('perm-pointage-consulter-equipe', 'pointage.consulter_equipe', 'Responsable de service : consulter son équipe (« Mon équipe »)'),
  ('perm-pointage-decider-equipe', 'pointage.decider_equipe', 'Responsable de service : décider les justifications et les congés de son équipe')
) AS v("id", "key", "label")
JOIN "Module" m ON m."key" = 'pointage'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE p."key" IN ('pointage.consulter_equipe', 'pointage.decider_equipe')
ON CONFLICT DO NOTHING;
