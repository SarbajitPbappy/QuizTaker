#!/usr/bin/env bash
# Copies EVERYTHING from the current PostgreSQL database to a NEW, EMPTY PostgreSQL database and then
# proves the copy is identical (row count and a fingerprint of every row, table by table).
# It only READS the old database. Nothing is deleted anywhere.
#
#   OLD_DATABASE_URL="postgresql://...old DIRECT url..."  NEW_DATABASE_URL="postgresql://...new DIRECT url..."  bash scripts/db-copy.sh
#
# Use the DIRECT (non-pooled) connection strings. pg_dump must be the same version as, or newer than, the OLD server.
set -euo pipefail

: "${OLD_DATABASE_URL:?Set OLD_DATABASE_URL (direct connection string of the current database)}"
: "${NEW_DATABASE_URL:?Set NEW_DATABASE_URL (direct connection string of the new, empty database)}"
for tool in pg_dump pg_restore psql; do command -v "$tool" >/dev/null || { echo "Missing $tool: install the PostgreSQL client tools"; exit 2; }; done

if [ "$OLD_DATABASE_URL" = "$NEW_DATABASE_URL" ]; then echo "OLD and NEW are the same database. Stopping."; exit 2; fi

q() { psql "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"; }

echo "== 1/4  Checking the new database is empty"
existing=$(q "$NEW_DATABASE_URL" "select count(*) from information_schema.tables where table_schema='public'")
if [ "$existing" != "0" ]; then
  echo "The NEW database already has $existing tables in schema public. Use a brand-new empty database so nothing can be overwritten."
  exit 3
fi

dump="$(mktemp -t quiztaker-dump.XXXXXX)"
trap 'rm -f "$dump"' EXIT

old_v=$(q "$OLD_DATABASE_URL" "show server_version_num"); new_v=$(q "$NEW_DATABASE_URL" "show server_version_num")
echo "   old server: PostgreSQL $((old_v / 10000)), new server: PostgreSQL $((new_v / 10000)), tools: $(pg_dump --version | awk '{print $3}')"
if [ $((new_v / 10000)) -lt $((old_v / 10000)) ]; then
  echo "   note: the new server is an OLDER major version than the old one. The copy usually works for this app's plain tables;"
  echo "         if the restore step reports an error, paste it and stop (nothing is switched and the old database is untouched)."
fi

echo "== 2/4  Reading the old database (read-only)"
# PostgreSQL 18 tools also dump planner statistics, which older servers cannot load; they are not data, so skip them when supported.
extra=""; if pg_dump --help | grep -q -- "--no-statistics"; then extra="--no-statistics"; fi
pg_dump "$OLD_DATABASE_URL" --format=custom --schema=public --no-owner --no-privileges $extra --file="$dump"
echo "   dump size: $(du -h "$dump" | cut -f1)"

echo "== 3/4  Writing into the new database"
pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-privileges --exit-on-error --schema=public "$dump"

echo "== 4/4  Verifying: every table, every row"
bash "$(dirname "$0")/db-verify.sh"
