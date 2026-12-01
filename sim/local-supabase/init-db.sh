#!/usr/bin/env bash
# Spielt das App-Schema und alle Migrationen in die lokale Docker-Datenbank ein.
# Wird von `npm run sim:local:up` aufgerufen. Bricht beim ersten Fehler ab und
# zeigt, welche Migration kaputt ist.
set -euo pipefail

CONTAINER="${SIM_DB_CONTAINER:-agora-sim-db-1}"

psql_in_db() {
  docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

already=$(docker exec "$CONTAINER" psql -U postgres -d postgres -tAc \
  "select to_regclass('public.member') is not null" 2>/dev/null || echo "f")
if [ "$already" = "t" ]; then
  echo "Datenbank ist schon eingerichtet (Tabelle member existiert). Nichts zu tun."
  echo "Für einen frischen Start: npm run sim:local:reset"
  exit 0
fi

# Nur lokal nötig: In der Cloud legt der Storage-Dienst diese Spalte an.
# Lokal läuft kein Storage-Dienst, die Migration für den Foto-Bucket braucht sie aber.
docker exec -i "$CONTAINER" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS public boolean DEFAULT false;
SQL

echo "→ supabase/schema.sql"
psql_in_db -f /app-supabase/schema.sql

count=0
for f in $(docker exec "$CONTAINER" bash -c 'ls /app-supabase/migrations/*.sql' | sort); do
  name=$(basename "$f")
  if ! out=$(psql_in_db -f "$f" 2>&1); then
    echo ""
    echo "✗ Migration fehlgeschlagen: $name"
    echo "$out" | grep -E "ERROR|LINE" | head -5
    exit 1
  fi
  count=$((count + 1))
done
echo "✓ $count Migrationen eingespielt"

# PostgREST soll die neuen Tabellen sofort kennen
psql_in_db -c "NOTIFY pgrst, 'reload schema';"
