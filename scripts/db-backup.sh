#!/usr/bin/env bash
# Makes a dated, restorable backup file of the whole database (read-only on the database).
#   DATABASE_URL="postgresql://...DIRECT url..." bash scripts/db-backup.sh [folder]      (default folder: ./backups)
# Restore a backup into a new EMPTY database with:  NEW_DATABASE_URL=... bash scripts/db-restore.sh backups/<file>.dump
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL (direct connection string)}"
dir="${1:-backups}"; mkdir -p "$dir"
file="$dir/quiztaker-$(date -u +%Y%m%d-%H%M%S).dump"
extra=""; if pg_dump --help | grep -q -- "--no-statistics"; then extra="--no-statistics"; fi   # PostgreSQL 18 tools: skip planner statistics so older servers can restore it
pg_dump "$DATABASE_URL" --format=custom --schema=public --no-owner --no-privileges $extra --file="$file"
tables=$(pg_restore --list "$file" | grep -c " TABLE DATA " || true)   # proves the file is readable
echo "Backup written: $file ($(du -h "$file" | cut -f1), $tables tables)"
