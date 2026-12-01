#!/usr/bin/env bash
# Startet die lokale Supabase (Docker) und richtet die Datenbank ein.
set -euo pipefail
cd "$(dirname "$0")"

COMPOSE=(docker compose --env-file local.env)

if ! docker info >/dev/null 2>&1; then
  echo "Docker läuft nicht. Bitte Docker Desktop starten und nochmal versuchen."
  exit 1
fi

echo "→ Starte Datenbank …"
"${COMPOSE[@]}" up -d --wait db

echo "→ Starte Auth-Dienst …"
"${COMPOSE[@]}" up -d auth
for i in $(seq 1 60); do
  ready=$(docker exec agora-sim-db-1 psql -U postgres -d postgres -tAc \
    "select count(*) > 0 from information_schema.tables where table_schema='auth' and table_name='identities'" 2>/dev/null || echo f)
  [ "$ready" = "t" ] && break
  sleep 1
done

echo "→ Spiele Schema und Migrationen ein …"
bash ./init-db.sh

echo "→ Starte REST-API und Gateway …"
"${COMPOSE[@]}" up -d rest gateway
for i in $(seq 1 60); do
  if curl -fs http://localhost:54321/health >/dev/null 2>&1; then break; fi
  sleep 1
done

# shellcheck disable=SC1091
source ./local.env
cat <<EOF

✓ Lokale Supabase läuft.

  URL:              http://localhost:54321
  ANON_KEY:         $ANON_KEY
  SERVICE_ROLE_KEY: $SERVICE_ROLE_KEY

Die passenden Werte stehen schon in sim/.env.sim.local.example.
EOF
