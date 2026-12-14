#!/usr/bin/env bash
# Menjalankan migrasi + tes pgTAP pada Postgres polos (tanpa Docker/Supabase CLI).
# Butuh: psql, pg_prove, ekstensi pgtap. Contoh:
#   PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/test-db-local.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${TEST_DB:-rapat_doksim_test}"

dropdb --if-exists "$DB"
createdb "$DB"

psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$ROOT/supabase/local-test/supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f"
done

# Muat seed seperti `supabase db start`, agar tes juga lolos di atas data contoh.
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$ROOT/supabase/seed.sql"

pg_prove -d "$DB" "$ROOT"/supabase/tests/database/*.test.sql
