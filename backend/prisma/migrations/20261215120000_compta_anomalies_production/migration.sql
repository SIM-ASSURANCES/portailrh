-- Gestion Compta : la production peut marquer traitées les anomalies détectées (guide utilisateur, profil Production).
-- Donné PAR PERMISSION SŒUR (`cpt.saisir_contrat`, propre au profil Production), jamais par nom de rôle ; rejouable.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT DISTINCT rp."roleId", np."id"
FROM (VALUES ('cpt.traiter_anomalie', 'cpt.saisir_contrat')) AS m(nouvelle, soeur)
JOIN "Permission" np ON np."key" = m.nouvelle
JOIN "Permission" sp ON sp."key" = m.soeur
JOIN "RolePermission" rp ON rp."permissionId" = sp."id"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
