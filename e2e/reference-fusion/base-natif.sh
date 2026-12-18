#!/usr/bin/env bash
# Base PostgreSQL jetable SANS Docker (Windows + PostgreSQL installé) pour rejouer les e2e de la fusion Pointage / Congés.
# Instance séparée (jamais la base de développement du port 5432), base modèle migrée + seedée, copie neuve à la demande.
#
#   bash e2e/reference-fusion/base-natif.sh demarrer     # initdb si besoin, démarre l'instance, crée le modèle (migrations + seed)
#   bash e2e/reference-fusion/base-natif.sh neuve [true] # base `e2e` neuve (copie du modèle) + `next start` sur le port 3100 ; `true` = planificateur actif + faux SMTP
#   bash e2e/reference-fusion/base-natif.sh arreter      # arrête le serveur (3100) et l'instance
#
# Variables : E2E_PG_BIN (défaut C:/Program Files/PostgreSQL/18/bin), E2E_PGDATA (défaut ~/pg-fusion-e2e), E2E_PG_PORT (défaut 56500 :
# 55497 et 55498 sont réservés par Windows sur certaines machines — voir `netsh int ipv4 show excludedportrange protocol=tcp`).
# Prérequis : `next build` fait. Puis : E2E_DATABASE_URL="postgresql://postgres:pw@localhost:56500/e2e" E2E_BASE_URL=http://localhost:3100 node e2e/<script>.mjs
set -e
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
PGB="${E2E_PG_BIN:-/c/Program Files/PostgreSQL/18/bin}"
PGD="${E2E_PGDATA:-$HOME/pg-fusion-e2e}"
PORT="${E2E_PG_PORT:-56500}"
export PGPASSWORD=pw
psql_() { "$PGB/psql.exe" -h localhost -p "$PORT" -U postgres -q "$@"; }
arreter_serveur() {
  powershell.exe -NoProfile -Command "Get-NetTCPConnection -LocalPort 3100 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force }" || true
}
case "$1" in
  demarrer)
    if [ ! -d "$PGD" ]; then
      echo -n pw > "$PGD.pw"; "$PGB/initdb.exe" -D "$PGD" -U postgres -A scram-sha-256 --pwfile="$PGD.pw" -E UTF8 --locale=C >/dev/null; rm -f "$PGD.pw"
    fi
    # `pg_ctl start` garde le terminal ouvert : on le lance en arrière-plan puis on attend que l'instance réponde.
    ("$PGB/pg_ctl.exe" -D "$PGD" -o "-p $PORT -c max_connections=300 -c fsync=off" -l "$PGD.log" start >/dev/null 2>&1 &)
    for i in $(seq 1 30); do psql_ -d postgres -tAc "select 1" >/dev/null 2>&1 && break; sleep 1; done
    psql_ -d postgres -c "DROP DATABASE IF EXISTS e2e_tpl WITH (FORCE)" -c "CREATE DATABASE e2e_tpl"
    cd "$RACINE/backend"
    export DATABASE_URL="postgresql://postgres:pw@localhost:$PORT/e2e_tpl?schema=public"
    npx prisma migrate deploy --config prisma7.config.ts | tail -1
    npx tsx prisma/seed.ts | grep -iE "utilisateurs créés|erreur"
    ;;
  neuve)
    arreter_serveur; sleep 1
    psql_ -d postgres -c "DROP DATABASE IF EXISTS e2e WITH (FORCE)" -c "CREATE DATABASE e2e TEMPLATE ${E2E_TEMPLATE:-e2e_tpl}"
    cd "$RACINE/frontend"
    export DATABASE_URL="postgresql://postgres:pw@localhost:$PORT/e2e?schema=public" AUTH_URL="http://localhost:3100" ALLOWED_OFFICE_IPS="10.9.9.9,127.0.0.1,::1" CRON_SECRET="secret-e2e"
    if [ "$2" = "true" ]; then export PLANIFICATEUR_ACTIF=true SMTP_HOST=127.0.0.1 SMTP_PORT=1 SMTP_USER=x SMTP_PASS=y; else export PLANIFICATEUR_ACTIF=false; fi
    nohup npx next start -p 3100 > "$PGD.next.log" 2>&1 &
    for i in $(seq 1 40); do curl -s -o /dev/null -w "%{http_code}" http://localhost:3100/login 2>/dev/null | grep -q 200 && break; sleep 1; done
    echo "base neuve + serveur prêt sur http://localhost:3100 (planificateur : $PLANIFICATEUR_ACTIF)"
    ;;
  arreter)
    arreter_serveur
    "$PGB/pg_ctl.exe" -D "$PGD" stop -m fast >/dev/null 2>&1 || true
    echo "Serveur et instance arrêtés."
    ;;
  *) sed -n 2,9p "$0"; exit 1 ;;
esac
