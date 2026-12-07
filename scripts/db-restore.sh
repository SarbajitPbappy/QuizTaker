#!/usr/bin/env bash
# Restores a backup file made by db-backup.sh into a NEW, EMPTY PostgreSQL database.
#   NEW_DATABASE_URL="postgresql://...DIRECT url of an empty database..." bash scripts/db-restore.sh backups/quiztaker-XXXX.dump
# Afterwards point DATABASE_URL / DIRECT_URL at that database (run `npx prisma migrate deploy` once: it will say nothing is pending).
set -euo pipefail
: "${NEW_DATABASE_URL:?Set NEW_DATABASE_URL (direct connection string of an empty database)}"
file="${1:?Usage: db-restore.sh <backup.dump>}"
existing=$(psql "$NEW_DATABASE_URL" -X -At -c "select count(*) from information_schema.tables where table_schema='public'")
if [ "$existing" != "0" ]; then echo "The target database already has $existing tables. Use a brand-new empty database."; exit 3; fi
pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-privileges --exit-on-error --schema=public "$file"
echo "Restored. Row counts:"
psql "$NEW_DATABASE_URL" -X -At -c "select 'students='||(select count(*) from \"Student\")||'  exams='||(select count(*) from \"Exam\")||'  attempts='||(select count(*) from \"Attempt\")||'  photos='||(select count(*) from \"Snapshot\")"
