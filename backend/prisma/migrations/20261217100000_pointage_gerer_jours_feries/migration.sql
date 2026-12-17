-- Permission « Gérer le calendrier des jours fériés » (lot 2 du plan docs/PLAN_FUSION_MODULE_RH.md, 2026-12-17).
--
-- Avant : l'écran du calendrier (pointage/rh/calendrier) vérifiait `pointage.voir_dashboard_rh` pour ajouter ou supprimer un jour férié, et
-- un ancien fichier (pointage/rh/jours-feries/actions.ts) citait `pointage.gerer_jours_feries`, qui n'existait nulle part. Cette permission est
-- maintenant créée et vérifiée par l'écran.
--
-- Attribution PAR PERMISSION SŒUR (jamais par nom de rôle) : les rôles qui portent `pointage.voir_dashboard_rh` la reçoivent, donc personne ne perd
-- le droit qu'il avait de gérer les jours fériés. Les rôles `estAdmin` ne la reçoivent pas (à cocher à la main dans /admin/roles).
-- Aucune RolePermission existante n'est modifiée ni supprimée. Rejouable (ON CONFLICT DO NOTHING).
--
-- RETOUR ARRIÈRE (à la main, après avoir redéployé l'ancienne image ; l'ancien écran vérifie `pointage.voir_dashboard_rh`, qui n'est pas touchée) :
--   DELETE FROM "RolePermission" WHERE "permissionId" IN (SELECT "id" FROM "Permission" WHERE "key" = 'pointage.gerer_jours_feries');
--   DELETE FROM "PermissionDelegation" WHERE "permissionId" IN (SELECT "id" FROM "Permission" WHERE "key" = 'pointage.gerer_jours_feries');
--   DELETE FROM "Permission" WHERE "key" = 'pointage.gerer_jours_feries';
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261217100000_pointage_gerer_jours_feries';

INSERT INTO "Permission" ("id", "key", "label", "moduleId")
SELECT 'perm-pointage-gerer-jours-feries', 'pointage.gerer_jours_feries', 'Gérer le calendrier des jours fériés', m."id"
FROM "Module" m
WHERE m."key" = 'pointage'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT DISTINCT rp."roleId", np."id"
FROM "RolePermission" rp
JOIN "Permission" soeur ON soeur."id" = rp."permissionId" AND soeur."key" = 'pointage.voir_dashboard_rh'
JOIN "Role" r ON r."id" = rp."roleId" AND r."estAdmin" = false
JOIN "Permission" np ON np."key" = 'pointage.gerer_jours_feries'
ON CONFLICT DO NOTHING;
