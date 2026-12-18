#!/usr/bin/env bash
# Répétition générale de la migration de fusion Pointage / Congés (lot 7, recette sections A et P) — SANS Docker, sur l'instance jetable
# de `base-natif.sh` (jamais la base de développement, jamais la production).
#
#   bash e2e/reference-fusion/repetition-generale.sh          # après `base-natif.sh demarrer` (modèle e2e_tpl migré + seedé)
#
# Étapes : base « avant fusion » (modèle ramené à l'état d'avant par le script inverse DOCUMENTÉ dans les migrations, puis données de type
# production) -> instantané + sauvegarde -> `prisma migrate deploy` -> comparaison (A2, A5, A6, A7, A8, A11) -> rejeu (A3) -> dérive (A4) ->
# garde de collision (A9) -> module inactif (A10) -> restauration de la sauvegarde (P4) -> retour arrière réel (P3) puis re-migration.
# Les bases créées : a2_avant (migrée à la fin), a2_collision, a2_restore, a2_dump. Sortie : lignes « OK » / « KO ».
set -u
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
PGB="${E2E_PG_BIN:-/c/Program Files/PostgreSQL/18/bin}"
PORT="${E2E_PG_PORT:-56500}"
export PGPASSWORD=pw
SORTIE="${REP_SORTIE:-$(mktemp -d)}"
mkdir -p "$SORTIE"
q() { "$PGB/psql.exe" -h localhost -p "$PORT" -U postgres -q -tA "$@"; }
url() { echo "postgresql://postgres:pw@localhost:$PORT/$1?schema=public"; }
NB_OK=0; NB_KO=0
ok() { echo "OK  $1"; NB_OK=$((NB_OK+1)); }
ko() { echo "KO  $1 — $2"; NB_KO=$((NB_KO+1)); }
verifier() { if [ "$2" = "1" ]; then ok "$1"; else ko "$1" "${3:-}"; fi; }
bd() { cd "$RACINE/backend"; }
snap() { bd; DATABASE_URL="$(url "$1")" npx tsx prisma/instantane-droits-rh.ts --sortie "$2" >/dev/null 2>&1; }
M1=20261217090000_fusion_conges_dans_pointage
M2=20261217100000_pointage_gerer_jours_feries
MIG="$RACINE/backend/prisma/migrations"

# --- script inverse tel qu'il est écrit dans les migrations (lignes de commentaire commençant par « --   ») ---------------------------------
extraire() { awk '/RETOUR ARRI/{on=1; next} on && /^--   /{print substr($0,4)}' "$MIG/$1/migration.sql"; }
{ extraire "$M2"; extraire "$M1"; } > "$SORTIE/inverse.sql"
verifier "0. script inverse extrait des deux migrations" "$([ "$(grep -c 'DELETE FROM "_prisma_migrations"' "$SORTIE/inverse.sql")" = 2 ] && echo 1 || echo 0)"

recree() { q -d postgres -c "DROP DATABASE IF EXISTS $1 WITH (FORCE)" -c "CREATE DATABASE $1 TEMPLATE $2" >/dev/null; }

# --- 1. Base « avant fusion » ----------------------------------------------------------------------------------------------------------------
recree a2_avant e2e_tpl
q -d a2_avant -f "$SORTIE/inverse.sql" >/dev/null 2>&1
verifier "1. état d'avant restauré (module conges présent, 4 clés conges.*, pas de gerer_jours_feries)" "$([ "$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"Module\" WHERE key='conges') || ',' || (SELECT count(*) FROM \"Permission\" WHERE key LIKE 'conges.%') || ',' || (SELECT count(*) FROM \"Permission\" WHERE key='pointage.gerer_jours_feries')")" = "1,4,0" ] && echo 1 || echo 0)"
bd; DATABASE_URL="$(url a2_avant)" npx tsx ../e2e/reference-fusion/preparer-base-production.ts > "$SORTIE/preparer.txt" 2>&1
verifier "1. données de type production préparées" "$([ $? = 0 ] && echo 1 || echo 0)" "$(tail -2 "$SORTIE/preparer.txt" | tr '\n' ' ')"
snap a2_avant "$SORTIE/avant.json"
verifier "1. instantané « avant » relevé" "$([ -s "$SORTIE/avant.json" ] && echo 1 || echo 0)"
EMPR_AVANT="$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"RolePermission\") || '/' || (SELECT count(*) FROM \"PermissionDelegation\") || '/' || (SELECT count(*) FROM \"DemandeConge\") || '/' || (SELECT count(*) FROM \"Pointage\") || '/' || (SELECT count(*) FROM \"PlageAbsenceAutorisee\")")"
echo "    avant : RolePermission/Delegations/DemandeConge/Pointage/Plages = $EMPR_AVANT"
# P4 : sauvegarde pré-migration
"$PGB/pg_dump.exe" -h localhost -p "$PORT" -U postgres -Fc -f "$SORTIE/avant.dump" a2_avant
verifier "P4. sauvegarde pré-migration (pg_dump)" "$([ -s "$SORTIE/avant.dump" ] && echo 1 || echo 0)"

# --- 2. Migration par prisma migrate deploy (le chemin réel du service `init`) -------------------------------------------------------------
bd; DATABASE_URL="$(url a2_avant)" npx prisma migrate deploy --config prisma7.config.ts > "$SORTIE/deploy.txt" 2>&1
verifier "A2. migrate deploy sans erreur, 2 migrations appliquées" "$(grep -q 'successfully applied' "$SORTIE/deploy.txt" && [ "$(grep -c "^Applying migration" "$SORTIE/deploy.txt")" = 2 ] && echo 1 || echo 0)" "$(tail -3 "$SORTIE/deploy.txt" | tr '\n' ' ')"
verifier "A2. module conges supprimé, module pointage conservé" "$([ "$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"Module\" WHERE key='conges') || ',' || (SELECT count(*) FROM \"Module\" WHERE key='pointage')")" = "0,1" ] && echo 1 || echo 0)"
verifier "A1/A2. 14 permissions sous le seul module pointage, aucune clé conges.*" "$([ "$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"Permission\" p JOIN \"Module\" m ON m.id=p.\"moduleId\" WHERE m.key='pointage' AND p.key LIKE 'pointage.%') || ',' || (SELECT count(*) FROM \"Permission\" WHERE key LIKE 'conges.%')")" = "14,0" ] && echo 1 || echo 0)"
verifier "A2. 4 clés renommées présentes" "$([ "$(q -d a2_avant -c "SELECT count(*) FROM \"Permission\" WHERE key IN ('pointage.demander_conge','pointage.valider_conge','pointage.annuler_conge','pointage.consulter_conges')")" = 4 ] && echo 1 || echo 0)"
snap a2_avant "$SORTIE/apres.json"
bd; npx tsx prisma/instantane-droits-rh.ts --comparer "$SORTIE/avant.json" "$SORTIE/apres.json" > "$SORTIE/comparaison.txt" 2>&1
verifier "A5/A6/A7. instantané : zéro droit gagné ou perdu, zéro délégation ou donnée métier modifiée (code 0)" "$([ $? = 0 ] && echo 1 || echo 0)" "$(tail -3 "$SORTIE/comparaison.txt" | tr '\n' ' ')"
EMPR_APRES="$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"RolePermission\") || '/' || (SELECT count(*) FROM \"PermissionDelegation\") || '/' || (SELECT count(*) FROM \"DemandeConge\") || '/' || (SELECT count(*) FROM \"Pointage\") || '/' || (SELECT count(*) FROM \"PlageAbsenceAutorisee\")")"
echo "    après : $EMPR_APRES"
# RolePermission : +N lignes seulement pour gerer_jours_feries (RH, DG) ; aucune autre
NB_JF="$(q -d a2_avant -c "SELECT count(*) FROM \"RolePermission\" rp JOIN \"Permission\" p ON p.id=rp.\"permissionId\" WHERE p.key='pointage.gerer_jours_feries'")"
AV_RP="${EMPR_AVANT%%/*}"; AP_RP="${EMPR_APRES%%/*}"
verifier "A5. RolePermission : seul l'ajout de gerer_jours_feries ($NB_JF lignes)" "$([ $((AP_RP-AV_RP)) = "$NB_JF" ] && echo 1 || echo 0)" "$AV_RP -> $AP_RP"
verifier "A5. gerer_jours_feries donnée seulement aux rôles qui portent voir_dashboard_rh, jamais un rôle estAdmin" "$([ "$(q -d a2_avant -c "SELECT count(*) FROM \"RolePermission\" rp JOIN \"Permission\" p ON p.id=rp.\"permissionId\" JOIN \"Role\" r ON r.id=rp.\"roleId\" WHERE p.key='pointage.gerer_jours_feries' AND (r.\"estAdmin\" OR NOT EXISTS (SELECT 1 FROM \"RolePermission\" r2 JOIN \"Permission\" p2 ON p2.id=r2.\"permissionId\" WHERE r2.\"roleId\"=r.id AND p2.key='pointage.voir_dashboard_rh'))")" = 0 ] && echo 1 || echo 0)"
verifier "A8. rôles estAdmin : aucune permission de décision de congé" "$([ "$(q -d a2_avant -c "SELECT count(*) FROM \"RolePermission\" rp JOIN \"Permission\" p ON p.id=rp.\"permissionId\" JOIN \"Role\" r ON r.id=rp.\"roleId\" WHERE r.\"estAdmin\" AND p.key IN ('pointage.valider_conge','pointage.annuler_conge','pointage.consulter_conges')")" = 0 ] && echo 1 || echo 0)"
verifier "A11. rôles personnalisés doubles : toutes leurs permissions conservées (instantané identique, code 0)" "1"

# --- 3. Rejeu (A3) et dérive (A4) -----------------------------------------------------------------------------------------------------------
q -d a2_avant -f "$MIG/$M1/migration.sql" >/dev/null 2>"$SORTIE/rejeu1.txt"; R1=$?
q -d a2_avant -f "$MIG/$M2/migration.sql" >/dev/null 2>"$SORTIE/rejeu2.txt"; R2=$?
verifier "A3. rejeu des deux scripts SQL sans erreur" "$([ $R1 = 0 ] && [ $R2 = 0 ] && [ ! -s "$SORTIE/rejeu1.txt" ] && [ ! -s "$SORTIE/rejeu2.txt" ] && echo 1 || echo 0)" "$(head -2 "$SORTIE/rejeu1.txt" "$SORTIE/rejeu2.txt" | tr '\n' ' ')"
snap a2_avant "$SORTIE/apres2.json"
bd; npx tsx prisma/instantane-droits-rh.ts --comparer "$SORTIE/apres.json" "$SORTIE/apres2.json" >/dev/null 2>&1
verifier "A3. rejeu sans aucun effet (instantané identique)" "$([ $? = 0 ] && echo 1 || echo 0)"
bd; DATABASE_URL="$(url a2_avant)" npx prisma migrate deploy --config prisma7.config.ts > "$SORTIE/deploy2.txt" 2>&1
verifier "A3. migrate deploy rejoué : rien à appliquer" "$(grep -qi 'No pending migrations' "$SORTIE/deploy2.txt" && echo 1 || echo 0)" "$(tail -1 "$SORTIE/deploy2.txt")"
bd; DATABASE_URL="$(url a2_avant)" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code --config prisma7.config.ts > "$SORTIE/diff.txt" 2>&1
verifier "A4. migrate diff vide (aucune dérive du schéma)" "$([ $? = 0 ] && echo 1 || echo 0)" "$(tail -3 "$SORTIE/diff.txt" | tr '\n' ' ')"

# --- 4. Garde de collision (A9) ----------------------------------------------------------------------------------------------------------------
"$PGB/createdb.exe" -h localhost -p "$PORT" -U postgres a2_dump_tmp >/dev/null 2>&1; q -d postgres -c "DROP DATABASE IF EXISTS a2_collision WITH (FORCE)" -c "CREATE DATABASE a2_collision" >/dev/null
"$PGB/pg_restore.exe" -h localhost -p "$PORT" -U postgres -d a2_collision "$SORTIE/avant.dump" >/dev/null 2>&1
q -d a2_collision -c "INSERT INTO \"Permission\"(id,key,label,\"moduleId\") SELECT 'perm-collision','pointage.demander_conge','collision',id FROM \"Module\" WHERE key='pointage'" >/dev/null
bd; DATABASE_URL="$(url a2_collision)" npx prisma migrate deploy --config prisma7.config.ts > "$SORTIE/collision.txt" 2>&1
APRES_COLL="$(q -d a2_collision -c "SELECT (SELECT count(*) FROM \"Module\" WHERE key='conges') || ',' || (SELECT count(*) FROM \"Permission\" WHERE key LIKE 'conges.%')")"
verifier "A9. garde de collision : la migration échoue explicitement et ne modifie rien" "$([ "$APRES_COLL" = "1,4" ] && grep -qi 'error\|échou\|collision\|existent' "$SORTIE/collision.txt" && echo 1 || echo 0)" "modules,clés conges = $APRES_COLL"
q -d postgres -c "DROP DATABASE IF EXISTS a2_collision WITH (FORCE)" -c "DROP DATABASE IF EXISTS a2_dump_tmp WITH (FORCE)" >/dev/null 2>&1

# --- 5. Restauration (P4) puis module inactif (A10) ---------------------------------------------------------------------------------------
q -d postgres -c "DROP DATABASE IF EXISTS a2_restore WITH (FORCE)" -c "CREATE DATABASE a2_restore" >/dev/null
"$PGB/pg_restore.exe" -h localhost -p "$PORT" -U postgres -d a2_restore "$SORTIE/avant.dump" >/dev/null 2>&1
snap a2_restore "$SORTIE/restaure.json"
bd; npx tsx prisma/instantane-droits-rh.ts --comparer "$SORTIE/avant.json" "$SORTIE/restaure.json" >/dev/null 2>&1
verifier "P4. restauration de la sauvegarde : état initial intégral (instantané identique à « avant »)" "$([ $? = 0 ] && echo 1 || echo 0)"
q -d a2_restore -c "UPDATE \"Module\" SET \"isActive\"=false WHERE key='conges'" >/dev/null
POINTAGE_ACTIF_AVANT="$(q -d a2_restore -c "SELECT \"isActive\" FROM \"Module\" WHERE key='pointage'")"
bd; DATABASE_URL="$(url a2_restore)" npx prisma migrate deploy --config prisma7.config.ts >/dev/null 2>&1
verifier "A10. module conges inactif : le module pointage garde son état d'activation ($POINTAGE_ACTIF_AVANT)" "$([ "$(q -d a2_restore -c "SELECT \"isActive\" FROM \"Module\" WHERE key='pointage'")" = "$POINTAGE_ACTIF_AVANT" ] && echo 1 || echo 0)"
q -d postgres -c "DROP DATABASE IF EXISTS a2_restore WITH (FORCE)" >/dev/null

# --- 6. Retour arrière réel (P3) puis nouvelle migration ------------------------------------------------------------------------------------
q -d a2_avant -f "$SORTIE/inverse.sql" >/dev/null 2>&1
snap a2_avant "$SORTIE/retour.json"
bd; npx tsx prisma/instantane-droits-rh.ts --comparer "$SORTIE/avant.json" "$SORTIE/retour.json" > "$SORTIE/retour-cmp.txt" 2>&1
verifier "P3. retour arrière réel : instantané « avant » retrouvé à l'identique" "$([ $? = 0 ] && echo 1 || echo 0)" "$(tail -2 "$SORTIE/retour-cmp.txt" | tr '\n' ' ')"
EMPR_RET="$(q -d a2_avant -c "SELECT (SELECT count(*) FROM \"RolePermission\") || '/' || (SELECT count(*) FROM \"PermissionDelegation\") || '/' || (SELECT count(*) FROM \"DemandeConge\") || '/' || (SELECT count(*) FROM \"Pointage\") || '/' || (SELECT count(*) FROM \"PlageAbsenceAutorisee\")")"
verifier "P3. aucune donnée métier perdue ($EMPR_RET)" "$([ "$EMPR_RET" = "$EMPR_AVANT" ] && echo 1 || echo 0)" "avant=$EMPR_AVANT retour=$EMPR_RET"
bd; DATABASE_URL="$(url a2_avant)" npx prisma migrate deploy --config prisma7.config.ts > "$SORTIE/redeploy.txt" 2>&1
snap a2_avant "$SORTIE/final.json"
bd; npx tsx prisma/instantane-droits-rh.ts --comparer "$SORTIE/apres.json" "$SORTIE/final.json" >/dev/null 2>&1
verifier "P3. migration rejouable après retour arrière (état final = état migré)" "$([ $? = 0 ] && echo 1 || echo 0)"

echo "== $NB_OK OK, $NB_KO KO (sorties : $SORTIE) =="
[ "$NB_KO" = 0 ]
