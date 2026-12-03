#!/usr/bin/env bash
# Gestion Compta, lot GC-1a : vérifie le schéma du socle sur une base PostgreSQL 16 JETABLE (conteneur créé puis supprimé ici,
# jamais la base de développement).
#   1. toutes les migrations s'appliquent depuis zéro ;
#   2. aucun écart entre schema.prisma et la base (`prisma migrate diff`) ;
#   3. contraintes et triggers du socle (e2e/compta-gc1a-triggers.sql).
# Usage : bash e2e/compta-gc1a-schema.sh      (Docker requis ; port COMPTA_PG_PORT, 55498 par défaut)
set -euo pipefail
cd "$(dirname "$0")/.."

NOM="pg-compta-gc1a"
PORT="${COMPTA_PG_PORT:-55498}"
nettoyer() { docker rm -f "$NOM" >/dev/null 2>&1 || true; }
trap nettoyer EXIT
nettoyer

docker run -d --rm --name "$NOM" -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=compta -p "$PORT":5432 postgres:16 >/dev/null
# L'image démarre un serveur temporaire puis le relance : attendre le SECOND "ready to accept connections".
for _ in $(seq 1 60); do
  [ "$(docker logs "$NOM" 2>&1 | grep -c "ready to accept connections")" -ge 2 ] && break
  sleep 1
done
sleep 1

export DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta?schema=public"

echo "== 1. Migrations depuis zéro =="
(cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_socle_technique|successfully applied|rror")

echo "== 2. Écart schéma / base (doit être nul) =="
(cd backend && npx prisma migrate diff --config prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code 2>&1 | grep -E "No difference|rror|difference") \
  || { echo "KO : écart détecté entre schema.prisma et la base"; exit 1; }

echo "== 3. Contraintes et triggers =="
docker exec -i "$NOM" psql -U postgres -d compta -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc1a-triggers.sql

echo "== 4. Paramètres par défaut (GC-1b) =="
psql_cpt() { docker exec -i "$NOM" psql -U postgres -d compta -v ON_ERROR_STOP=1 -q -t -A "$@"; }
verifier() { # verifier "libellé" "valeur attendue" "requête"
  local obtenu; obtenu="$(psql_cpt -c "$3")"
  [ "$obtenu" = "$2" ] || { echo "KO : $1 (attendu $2, obtenu $obtenu)"; exit 1; }
  echo "OK $1"
}
verifier "14 paramètres posés par les migrations" "14" 'SELECT count(*) FROM "CptParametre"'
verifier "jour limite de la taxe = 20" "20" "SELECT valeur FROM \"CptParametre\" WHERE cle = 'tca.jour_limite_paiement'"
# Une valeur modifiée n'est jamais écrasée par un rejeu de la migration (ON CONFLICT DO NOTHING) ; le rejeu est sans effet.
psql_cpt -c "UPDATE \"CptParametre\" SET valeur = '15' WHERE cle = 'tca.jour_limite_paiement'" >/dev/null
psql_cpt < backend/prisma/migrations/20261101100000_compta_parametres_defauts/migration.sql >/dev/null
verifier "rejeu : valeur modifiée conservée" "15" "SELECT valeur FROM \"CptParametre\" WHERE cle = 'tca.jour_limite_paiement'"
verifier "rejeu : toujours 14 paramètres" "14" 'SELECT count(*) FROM "CptParametre"'
refuse() { # refuse "libellé" "requête" : la requête doit échouer sur la contrainte de borne
  if psql_cpt -c "$2" >/dev/null 2>&1; then echo "KO : $1 aurait dû être refusé"; exit 1; fi
  echo "OK $1"
}
refuse "jour limite 0 refusé" "UPDATE \"CptParametre\" SET valeur = '0' WHERE cle = 'tca.jour_limite_paiement'"
refuse "jour limite 29 refusé" "UPDATE \"CptParametre\" SET valeur = '29' WHERE cle = 'tca.jour_limite_paiement'"
refuse "jour limite non numérique refusé" "UPDATE \"CptParametre\" SET valeur = 'vingt' WHERE cle = 'tca.jour_limite_paiement'"
psql_cpt -c "UPDATE \"CptParametre\" SET valeur = '28' WHERE cle = 'tca.jour_limite_paiement'" >/dev/null && echo "OK jour limite 28 accepté"
psql_cpt -c "UPDATE \"CptParametre\" SET valeur = 'abc' WHERE cle = 'relance.jours'" >/dev/null && echo "OK la borne ne vise que le jour limite (autre clé libre)"

echo "== 5. Tâches planifiées vides (GC-1e) =="
verifier "enum TacheNom : 7 valeurs (4 existantes + 3 Gestion Compta)" "7" \
  "SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'TacheNom'"
verifier "les trois valeurs COMPTA_* existent" "3" \
  "SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'TacheNom' AND e.enumlabel LIKE 'COMPTA\\_%'"
# Le rejeu de la migration est sans effet (ADD VALUE IF NOT EXISTS) : toujours 7 valeurs.
psql_cpt < backend/prisma/migrations/20261101120000_compta_taches_planifiees/migration.sql >/dev/null
verifier "rejeu de la migration : toujours 7 valeurs" "7" \
  "SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'TacheNom'"
# Preuve que l'application pourra écrire ses lignes d'exécution (sinon le planificateur échouerait à chaque passage).
for t in COMPTA_CONTROLE_HEBDO COMPTA_RELANCES COMPTA_RAPPEL_TCA; do
  psql_cpt -c "INSERT INTO \"ExecutionTache\" (id, tache, declenchement, debut, fin, statut, bilan) VALUES ('e2e-$t', '$t', 'PLANIFICATEUR', now(), now(), 'SUCCES', '{\"traites\":0,\"erreurs\":0,\"enAttenteDuModule\":true}')" >/dev/null
  echo "OK ExecutionTache accepte $t"
done
verifier "3 exécutions Gestion Compta enregistrées" "3" "SELECT count(*) FROM \"ExecutionTache\" WHERE tache::text LIKE 'COMPTA\\_%'"
refuse "une valeur inconnue reste refusée par l'enum" "INSERT INTO \"ExecutionTache\" (id, tache, declenchement, debut, fin, statut) VALUES ('e2e-x', 'COMPTA_INCONNUE', 'PLANIFICATEUR', now(), now(), 'SUCCES')"

echo "== 6. Formats d'import (GC-1f) =="
COL='[{"entete":"Date","champ":"date","type":"date","obligatoire":true}]'
ajout_format() { # ajout_format type nom ligneEntete colonnes defaut
  psql_cpt -c "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"parDefaut\", \"majAt\") VALUES ('e2e-' || md5(random()::text), '$1', '$2', $3, '$4'::jsonb, $5, now())"
}
ajout_format RELEVE_WAVE_BUSINESS "Wave 2026" 1 "$COL" true >/dev/null && echo "OK un format valide est accepté"
verifier "la migration pose UN seul format (PRODUCTION par défaut, lot GC-3f) : avec celui de l'essai, il y en a 2" "2" 'SELECT count(*) FROM "CptFormatImport"'
verifier "le format posé par la migration est le PRODUCTION par défaut, actif" "1" "SELECT count(*) FROM \"CptFormatImport\" WHERE type = 'PRODUCTION' AND \"parDefaut\" AND actif"
refuse "même type et même nom refusés (unicité)" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-dup', 'RELEVE_WAVE_BUSINESS', 'Wave 2026', 1, '$COL'::jsonb, now())"
refuse "deux formats par défaut pour le même type refusés (index partiel)" \
  "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"parDefaut\", \"majAt\") VALUES ('e2e-def2', 'RELEVE_WAVE_BUSINESS', 'Wave bis', 1, '$COL'::jsonb, true, now())"
ajout_format RELEVE_WAVE_BUSINESS "Wave ancien" 1 "$COL" false >/dev/null && echo "OK un second format NON par défaut du même type est accepté"
ajout_format RELEVE_BANQUE "Banque 2026" 3 "$COL" true >/dev/null && echo "OK un format par défaut d'un AUTRE type est accepté"
refuse "ligne d'en-têtes 0 refusée" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-l0', 'PRODUCTION', 'L0', 0, '$COL'::jsonb, now())"
refuse "ligne d'en-têtes 51 refusée" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-l51', 'PRODUCTION', 'L51', 51, '$COL'::jsonb, now())"
refuse "colonnes vides ([]) refusées" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-vide', 'PRODUCTION', 'Vide', 1, '[]'::jsonb, now())"
refuse "colonnes qui ne sont pas un tableau refusées" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-obj', 'PRODUCTION', 'Objet', 1, '{\"a\":1}'::jsonb, now())"
refuse "type d'import inconnu refusé par l'enum" "INSERT INTO \"CptFormatImport\" (id, type, nom, \"ligneEntete\", colonnes, \"majAt\") VALUES ('e2e-typ', 'INCONNU', 'X', 1, '$COL'::jsonb, now())"
# Le rejeu de la migration échoue sur CREATE TABLE (comme toute migration de création) : elle n'est jamais rejouée, `_prisma_migrations` l'empêche.

echo "== 7. Référentiels (GC-2a), sur une base FRAÎCHE =="
# Base séparée : le module y est mis « en service » en cours de test, ce qui ne se défait pas, et l'on veut aussi prouver
# qu'une suppression est acceptée AVANT cette mise en service.
psql_cpt -d postgres -c 'CREATE DATABASE compta_ref' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_ref?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_referentiels|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_ref -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc2a-referentiels.sql

echo "== 8. Index de recherche par mots (GC-2d) =="
verifier "la colonne mot est en collation C (sert un LIKE 'x%')" "C" \
  "SELECT collation_name FROM information_schema.columns WHERE table_name = 'CptMot' AND column_name = 'mot'"
verifier "la migration ne pose aucun mot sur une base vide" "0" 'SELECT count(*) FROM "CptMot"'
# Fiches d'essai, insérées APRÈS la migration : on rejoue ensuite le seul remplissage (idempotent) comme sur une base déjà peuplée.
psql_cpt -c "INSERT INTO \"CptPartenaire\" (id, nom, \"estApporteur\", coordonnees, \"tiersOdoo\", \"majAt\") VALUES ('p-alpha', 'Courtier Alpha', true, 'Plateau, Abidjan', 'T-ALPHA', now()), ('p-beta', 'Bénéficiaire Beta', false, NULL, NULL, now())" >/dev/null
psql_cpt -c "INSERT INTO \"CptClient\" (id, nom, telephone, \"pieceIdentite\", \"partenaireOrigineId\", \"tiersOdoo\", \"majAt\") VALUES ('c-aya', 'Aya N''Guessan', '+2250700000001', 'CNI-123', 'p-alpha', 'T-9', now()), ('c-aissatou', 'Aïssatou Koné', NULL, NULL, NULL, NULL, now())" >/dev/null
psql_cpt -c "INSERT INTO \"CptProduit\" (id, code, libelle, branche, \"compteOdoo\", \"majAt\") VALUES ('x-secur', 'SECUR-PRO', 'Sécurité Pro', 'DECES', '411100', now()), ('x-sante', 'SANTE-1', 'Santé 1', 'SANTE', NULL, now())" >/dev/null
sed -n '/^INSERT INTO "CptMot"/,$p' backend/prisma/migrations/20261101150000_compta_recherche_mots/migration.sql | psql_cpt >/dev/null
verifier "le remplissage indexe les trois types de fiches" "3" 'SELECT count(DISTINCT entite) FROM "CptMot"'
verifier "N'Guessan : jeton joint, partie, téléphone sans « + »" "3" \
  "SELECT count(*) FROM \"CptMot\" WHERE entite = 'CLIENT' AND \"entiteId\" = 'c-aya' AND mot IN ('nguessan', 'guessan', '2250700000001')"
verifier "le nom du partenaire d'origine fait partie des mots du client" "1" \
  "SELECT count(*) FROM \"CptMot\" WHERE entite = 'CLIENT' AND \"entiteId\" = 'c-aya' AND mot = 'courtier'"
verifier "la branche (accent retiré) fait partie des mots du produit" "1" \
  "SELECT count(*) FROM \"CptMot\" WHERE entite = 'PRODUIT' AND \"entiteId\" = 'x-secur' AND mot = 'deces'"
NB_AVANT="$(psql_cpt -c 'SELECT count(*) FROM "CptMot"')"
sed -n '/^INSERT INTO "CptMot"/,$p' backend/prisma/migrations/20261101150000_compta_recherche_mots/migration.sql | psql_cpt >/dev/null
verifier "rejeu du remplissage : aucun doublon, même nombre de mots" "$NB_AVANT" 'SELECT count(*) FROM "CptMot"'
# Le calcul TypeScript (utilisé par les écrans) et le remplissage SQL donnent EXACTEMENT les mêmes mots ; la recherche les retrouve.
# COMPTA_PERF=1 ajoute 150 000 clients synthétiques et chronomètre les recherches.
COMPTA_PG_CONTENEUR="$NOM" npx tsx e2e/compta-gc2d-mots.ts | tail -40

echo "== 9. Production (GC-3a), sur une base FRAÎCHE =="
# Base séparée : la mise en service du module, simulée par le script SQL, ne se défait pas.
psql_cpt -d postgres -c 'CREATE DATABASE compta_prod' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_prod?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_production|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_prod -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc3a-production.sql

echo "== 10. Import de production (GC-3c), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_imp' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_imp?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_imp?schema=public" npx tsx e2e/compta-gc3c-import.ts | tail -60

echo "== 11. Encaissements et relevés (GC-4a), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_enc' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_enc?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_encaissements|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_enc -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc4a-encaissements.sql
# Aucun écart entre la migration écrite à la main et schema.prisma (code de sortie 2 = écart).
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_enc?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1; code=$?; if [ $code -eq 0 ]; then echo "OK  migrate diff vide (schéma et migrations alignés)"; else echo "KO  migrate diff non vide (code $code)"; exit 1; fi')

echo "== 12. Import des relevés (GC-4d), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_rel' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rel?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rel?schema=public" COMPTA_PERF="${COMPTA_PERF:-}" npx tsx e2e/compta-gc4d-import.ts | tail -80

echo "== 13. Rattachements (GC-5b), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_rat' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rat?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_rattachements|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_rat -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc5b-rattachements.sql
# Aucun écart entre la migration écrite à la main et schema.prisma (code de sortie 2 = écart).
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rat?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1; code=$?; if [ $code -eq 0 ]; then echo "OK  migrate diff vide (schéma et migrations alignés)"; else echo "KO  migrate diff non vide (code $code)"; exit 1; fi')

echo "== 14. Rattachement en base (GC-5c), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_rat2' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rat2?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rat2?schema=public" npx tsx e2e/compta-gc5c-rattachements.ts | tail -60

echo "== 15. Relances 7 / 30 / 60 jours (GC-6b), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_rl6' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rl6?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rl6?schema=public" npx tsx e2e/compta-gc6b-relances.ts | tail -60

echo "== 16. Taxe sur les contrats (GC-8a), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_tca' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_taxe|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_tca -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc8a-taxe.sql
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1; code=$?; if [ $code -eq 0 ]; then echo "OK  migrate diff vide (schéma et migrations alignés)"; else echo "KO  migrate diff non vide (code $code)"; exit 1; fi')
# Rejeu de la partie manuelle sans effet notable : la migration crée des tables, elle ne se rejoue pas (comme toutes les migrations de création) ;
# `migrate deploy` relancé ne réapplique rien.
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "No pending|rror"')

echo "== 17. Taxe en base (GC-8b), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_tca2' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca2?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca2?schema=public" npx tsx e2e/compta-gc8b-taxe.ts | tail -40

echo "== 18. Rappels de la taxe (GC-8f), horloge simulée, sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_tca3' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca3?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tca3?schema=public" npx tsx e2e/compta-gc8f-rappel.ts | tail -30

echo "== 19. Rémunération des partenaires (GC-9a), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_rem' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rem?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_remuneration|successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_rem -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc9a-remuneration.sql
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rem?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1; code=$?; if [ $code -eq 0 ]; then echo "OK  migrate diff vide (schéma et migrations alignés)"; else echo "KO  migrate diff non vide (code $code)"; exit 1; fi')
# Rejeu direct du SQL de la migration sur une base déjà migrée : sans effet, sans erreur.
docker exec -i "$NOM" psql -U postgres -d compta_rem -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261128090000_compta_remuneration/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration rejoué sans erreur"
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_rem?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1 && echo "OK  migrate diff toujours vide après le rejeu"')

echo "== 20. Honoraires en base (GC-9c), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_hon' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_hon?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_hon?schema=public" npx tsx e2e/compta-gc9c-honoraires.ts | tail -20


echo "== 21. Migrations du 2026-11-29 et du 2026-11-30 (lecture de la rémunération, annulations) : permissions et rejeu =="
ROLES_LECTURE="SELECT string_agg(r.name, ', ' ORDER BY r.name) FROM \"RolePermission\" rp JOIN \"Role\" r ON r.id = rp.\"roleId\" JOIN \"Permission\" p ON p.id = rp.\"permissionId\" WHERE p.key = 'cpt.consulter_remuneration'"
verifier "sur une base migrée sans seed : la lecture va aux rôles qui règlent ou tranchent" "Compta – Direction, Compta – RFCRH" "$ROLES_LECTURE"
NB_RP="$(psql_cpt -c 'SELECT count(*) FROM "RolePermission"')"
for m in 20261129090000_compta_consulter_remuneration 20261130090000_compta_annulations_remuneration; do
  psql_cpt < "backend/prisma/migrations/$m/migration.sql" >/dev/null
done
verifier "rejeu des deux migrations : aucune attribution ajoutée" "$NB_RP" 'SELECT count(*) FROM "RolePermission"'
(cd backend && DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta?schema=public" npx prisma migrate diff --config prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code 2>&1 | grep -E "No difference|rror|difference")   || { echo "KO : écart après rejeu"; exit 1; }

echo "== 22. Trop-versé aux partenaires (C-42), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_tv' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tv?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_tv -v ON_ERROR_STOP=1 -q -t -A < e2e/compta-gc9h-trop-verse.sql
psql_tv() { docker exec -i "$NOM" psql -U postgres -d compta_tv -v ON_ERROR_STOP=1 -q -t -A "$@"; }
docker exec -i "$NOM" psql -U postgres -d compta_tv -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261202090000_compta_trop_verse/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration rejoué sans erreur"
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tv?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu" || { echo "KO : écart après rejeu"; exit 1; }
# Les deux migrations suivantes (dates d'abandon, alertes traitées) se rejouent elles aussi.
for MIG in 20261203090000_compta_dates_abandon 20261204090000_compta_ecarts_traites; do
  docker exec -i "$NOM" psql -U postgres -d compta_tv -v ON_ERROR_STOP=1 -q < "backend/prisma/migrations/$MIG/migration.sql" >/dev/null 2>&1 && echo "OK  SQL de la migration $MIG rejoué sans erreur" || { echo "KO : rejeu de $MIG"; exit 1; }
done
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_tv?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu des trois migrations" || { echo "KO : écart après rejeu"; exit 1; }
# Deux récupérations SIMULTANÉES de 10 sur un reste de 10 (créance 100, 90 déjà récupérés) : la première garde le verrou 3 secondes,
# la seconde l'attend puis dépasserait le reste : une seule passe.
recuperer() { # recuperer id attente
  printf '%s' "BEGIN;
INSERT INTO \"CptRecuperationTropVerse\" (id,\"tropVerseId\",type,montant,date,motif,nature,\"creeParId\") VALUES ('$1','t1','REIMPUTATION',10,'2026-03-05','Récupération simultanée','COMMISSION','u-dir');
INSERT INTO \"CptAffectationReimputation\" (id,\"recuperationId\",\"ligneRemunerationId\",montant) VALUES ('a-$1','$1','l1',10);
SELECT pg_sleep($2);
COMMIT;" | docker exec -i "$NOM" psql -U postgres -d compta_tv -v ON_ERROR_STOP=1 -q -t -A 2>&1
}
SORTIE_A="$(mktemp)"; SORTIE_B="$(mktemp)"
recuperer sim-a 3 > "$SORTIE_A" & A=$!
sleep 1
recuperer sim-b 0 > "$SORTIE_B" & B=$!
CODE_A=0; wait $A || CODE_A=$?
CODE_B=0; wait $B || CODE_B=$?
NB="$(psql_tv -c "SELECT count(*) FROM \"CptRecuperationTropVerse\" WHERE id LIKE 'sim-%'")"
TOTAL="$(psql_tv -c "SELECT sum(montant)::int FROM \"CptRecuperationTropVerse\" WHERE \"tropVerseId\" = 't1'")"
if [ "$NB" = "1" ] && [ "$TOTAL" = "100" ] && grep -q CPT_TROP_VERSE_DEPASSE "$SORTIE_B" && [ "$CODE_A" = "0" ]; then
  echo "OK  deux récupérations simultanées qui dépasseraient le reste : une seule passe (récupéré 100 sur 100)"
else
  echo "KO  récupérations simultanées : $NB enregistrée(s), total $TOTAL, codes $CODE_A / $CODE_B"; cat "$SORTIE_A" "$SORTIE_B"; exit 1
fi
rm -f "$SORTIE_A" "$SORTIE_B"

echo "== 23. Chèques et espèces (GC-4f), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_caisse' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_caisse?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_cheques_especes|successfully applied|rror"')
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_caisse?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1; code=$?; if [ $code -eq 0 ]; then echo "OK  migrate diff vide (schéma et migrations alignés)"; else echo "KO  migrate diff non vide (code $code)"; exit 1; fi')
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_caisse?schema=public" npx tsx e2e/compta-gc4f-caisse.ts | tail -120
# C-83 : rejeu direct du SQL de la migration des annulations sur la base déjà migrée.
docker exec -i "$NOM" psql -U postgres -d compta_caisse -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261213100000_compta_annulation_rattachement/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration des annulations de rattachement rejoué sans erreur" || { echo "KO : rejeu de la migration des annulations"; exit 1; }
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_caisse?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu des annulations" || { echo "KO : écart après rejeu des annulations"; exit 1; }

echo "== 24. Actes sur un contrat existant (GC-3d), sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_act' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_act?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
# Rejeu direct du SQL de la migration sur la base déjà migrée : sans effet, sans erreur, aucun écart.
docker exec -i "$NOM" psql -U postgres -d compta_act -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261210090000_compta_actes/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration des actes rejoué sans erreur" || { echo "KO : rejeu de la migration des actes"; exit 1; }
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_act?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu" || { echo "KO : écart après rejeu"; exit 1; }
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_act?schema=public" npx tsx e2e/compta-gc3d-actes.ts | tail -80
docker exec -i "$NOM" psql -U postgres -d compta_act -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261213090000_compta_corrections/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration des corrections (références des actes) rejoué sans erreur" || { echo "KO : rejeu de la migration des corrections"; exit 1; }
docker exec -i "$NOM" psql -U postgres -d compta_act -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261210100000_compta_actes_attente/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration des actes en attente rejoué sans erreur" || { echo "KO : rejeu de la migration des actes en attente"; exit 1; }
# Ordre de fusion : GC-4f (20261211090000) est déjà appliquée quand arrive celle de GC-3d (20261210090000, horodatage antérieur).
psql_cpt -d postgres -c 'CREATE DATABASE compta_ordre' >/dev/null
SANS="backend/prisma/.migrations_sans_actes"; CONF="backend/prisma7.sans-actes.config.ts"
rm -rf "$SANS" "$CONF"; cp -r backend/prisma/migrations "$SANS"; rm -rf "$SANS/20261210090000_compta_actes" "$SANS/20261210100000_compta_actes_attente" "$SANS/20261213090000_compta_corrections" "$SANS/20261213100000_compta_annulation_rattachement" "$SANS/20261214090000_compta_suites_corr" "$SANS/20261215090000_compta_anomalies" "$SANS/20261215100000_compta_cloture" "$SANS/20261215110000_compta_anomalies_perf" # les dernieres dependent des actes
sed 's|path: "prisma/migrations"|path: "prisma/.migrations_sans_actes"|' backend/prisma7.config.ts > "$CONF"
ORDRE="postgresql://postgres:pw@localhost:${PORT}/compta_ordre?schema=public"
(DATABASE_URL="$ORDRE" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.sans-actes.config.ts 2>&1 | grep -E "successfully applied|rror"')
rm -rf "$SANS" "$CONF"
verifier_ordre() { docker exec -i "$NOM" psql -U postgres -d compta_ordre -v ON_ERROR_STOP=1 -q -t -A -c "$1"; }
[ "$(verifier_ordre "SELECT count(*) FROM _prisma_migrations WHERE migration_name IN ('20261211090000_compta_cheques_especes','20261210090000_compta_actes')")" = "1" ] && echo "OK  base préparée avec la migration de GC-4f et sans celle de GC-3d" || { echo "KO : base de départ inattendue"; exit 1; }
(DATABASE_URL="$ORDRE" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "compta_actes|successfully applied|rror"')
[ "$(verifier_ordre "SELECT count(*) FROM _prisma_migrations WHERE migration_name = '20261210090000_compta_actes' AND finished_at IS NOT NULL")" = "1" ] && echo "OK  la migration de GC-3d s'applique après celle de GC-4f" || { echo "KO : migration de GC-3d non appliquée après GC-4f"; exit 1; }
(DATABASE_URL="$ORDRE" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide dans cet ordre" || { echo "KO : écart dans cet ordre"; exit 1; }
[ "$(verifier_ordre "SELECT count(*) FROM pg_trigger WHERE tgname IN ('cpt_rattachement_valide_cheque','cpt_rattachement_valide_cheque_remplacee','cpt_rattachement_echeance_abandonnee')")" = "3" ] && echo "OK  les trois gardes de rattachement sont en place" || { echo "KO : gardes manquantes"; exit 1; }

echo "== 25. Anomalies accélérées (GC-10 10a-d) : identiques au calcul direct, sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_anom' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_anom?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
for m in 20261214090000_compta_suites_corr 20261215090000_compta_anomalies 20261215110000_compta_anomalies_perf; do
  docker exec -i "$NOM" psql -U postgres -d compta_anom -v ON_ERROR_STOP=1 -q < "backend/prisma/migrations/$m/migration.sql" >/dev/null 2>&1 && echo "OK  SQL de la migration $m rejoué sans erreur" || { echo "KO : rejeu de $m"; exit 1; }
done
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_anom?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu" || { echo "KO : écart après rejeu"; exit 1; }
DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_anom?schema=public" npx tsx e2e/compta-gc10a-identite.ts | tail -20

echo "== 26. Clôture mensuelle (GC-10 10b) : migration rejouée et verrou en base, sur une base FRAÎCHE =="
psql_cpt -d postgres -c 'CREATE DATABASE compta_clo' >/dev/null
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_clo?schema=public" bash -c 'cd backend && npx prisma migrate deploy --config prisma7.config.ts 2>&1 | grep -E "successfully applied|rror"')
docker exec -i "$NOM" psql -U postgres -d compta_clo -v ON_ERROR_STOP=1 -q < backend/prisma/migrations/20261215100000_compta_cloture/migration.sql >/dev/null 2>&1 && echo "OK  SQL de la migration 20261215100000_compta_cloture rejoué sans erreur" || { echo "KO : rejeu de la migration de clôture"; exit 1; }
(DATABASE_URL="postgresql://postgres:pw@localhost:${PORT}/compta_clo?schema=public" bash -c 'cd backend && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts >/dev/null 2>&1') && echo "OK  migrate diff vide après le rejeu" || { echo "KO : écart après rejeu"; exit 1; }
NB_VERROUS="$(docker exec "$NOM" psql -U postgres -d compta_clo -t -A -c "SELECT count(*) FROM pg_trigger WHERE tgname = 'cpt_periode_verrou'")"
[ "$NB_VERROUS" = "15" ] && echo "OK  15 tables de faits verrouillées" || { echo "KO : $NB_VERROUS triggers de verrou"; exit 1; }

echo "GC-1a, GC-1b, GC-1e, GC-1f, GC-2a, GC-2d, GC-3a, GC-3c, GC-4a, GC-4d, GC-5b, GC-5c, GC-6b, GC-8a, GC-8b, GC-8f, GC-9a et GC-9c : schéma, paramètres, tâches planifiées, formats d'import, référentiels, index de recherche, production, import de production, encaissements, import des relevés, rattachements, relances, rémunération des partenaires et migrations des 29 et 30 novembre vérifiés."
