-- Retrait du module « Encaissements, taxes et commissions » (préfixe Enc*, permissions enc.*), remplacé par Gestion Compta.
-- DESTRUCTIF : supprime définitivement les 14 tables Enc*, leurs types et fonctions SQL, les permissions enc.*, le module
-- `encaissements` et les rôles « Encaissements – … » qui n'ont aucun compte. Gestion Compta (Cpt*) n'en dépend pas.
-- Les anciennes migrations Encaissements restent dans l'historique (elles ont été appliquées). À sauvegarder avant d'appliquer.

-- 1. Tables (les déclencheurs partent avec elles ; CASCADE pour les clés étrangères entre tables Enc*).
DROP TABLE IF EXISTS "EncSignalement" CASCADE;
DROP TABLE IF EXISTS "EncEncaissement" CASCADE;
DROP TABLE IF EXISTS "EncContratMot" CASCADE;
DROP TABLE IF EXISTS "EncContrat" CASCADE;
DROP TABLE IF EXISTS "EncImport" CASCADE;
DROP TABLE IF EXISTS "EncTauxControle" CASCADE;
DROP TABLE IF EXISTS "EncPartenaire" CASCADE;
DROP TABLE IF EXISTS "EncBeneficiaireHonoraires" CASCADE;
DROP TABLE IF EXISTS "EncBranche" CASCADE;
DROP TABLE IF EXISTS "EncPieceJointe" CASCADE;
DROP TABLE IF EXISTS "EncAudit" CASCADE;
DROP TABLE IF EXISTS "EncSequence" CASCADE;
DROP TABLE IF EXISTS "EncParametre" CASCADE;
DROP TABLE IF EXISTS "EncMiseEnService" CASCADE;

-- 2. Types et fonctions propres au module.
DROP TYPE IF EXISTS "EncAnalyseSignalement";
DROP TYPE IF EXISTS "EncNiveauSignalement";
DROP TYPE IF EXISTS "EncSourceEncaissement";
DROP TYPE IF EXISTS "EncStatutEncaissement";
DROP TYPE IF EXISTS "EncStatutImport";
DROP TYPE IF EXISTS "EncStatutSignalement";
DROP TYPE IF EXISTS "EncTypeImport";
DROP FUNCTION IF EXISTS enc_interdire() CASCADE;
DROP FUNCTION IF EXISTS enc_interdire_apres_mise_en_service() CASCADE;
DROP FUNCTION IF EXISTS enc_sequence_garde() CASCADE;

-- 3. Permissions enc.* : attributions aux rôles et délégations d'abord, puis les permissions.
DELETE FROM "RolePermission" WHERE "permissionId" IN (SELECT id FROM "Permission" WHERE key LIKE 'enc.%');
DELETE FROM "PermissionDelegation" WHERE "permissionId" IN (SELECT id FROM "Permission" WHERE key LIKE 'enc.%');
DELETE FROM "Permission" WHERE key LIKE 'enc.%';

-- 4. Module « encaissements » (plus aucune permission) et rôles de départ sans compte. Un rôle encore porté par un compte
--    est conservé (sans permission) : à réaffecter ou supprimer dans /admin/roles.
DELETE FROM "Module" WHERE key = 'encaissements' AND NOT EXISTS (SELECT 1 FROM "Permission" p WHERE p."moduleId" = "Module".id);
DELETE FROM "Role"
 WHERE name IN ('Encaissements – Équipe technique', 'Encaissements – Finance', 'Encaissements – Consultation')
   AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."roleId" = "Role".id)
   AND NOT EXISTS (SELECT 1 FROM "RolePermission" rp WHERE rp."roleId" = "Role".id);
