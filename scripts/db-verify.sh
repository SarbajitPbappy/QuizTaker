#!/usr/bin/env bash
# Compares two PostgreSQL databases table by table: row count and a fingerprint of every row.
# Run it after db-copy.sh, and AGAIN right before you switch the website over.
#   OLD_DATABASE_URL=... NEW_DATABASE_URL=... bash scripts/db-verify.sh      (exit code 0 = identical)
set -euo pipefail
: "${OLD_DATABASE_URL:?Set OLD_DATABASE_URL}"
: "${NEW_DATABASE_URL:?Set NEW_DATABASE_URL}"
q() { psql "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"; }

tables=$(q "$OLD_DATABASE_URL" "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")
new_tables=$(q "$NEW_DATABASE_URL" "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")
bad=0
if [ "$tables" != "$new_tables" ]; then echo "The two databases do not have the same tables."; bad=1; fi
printf '%-20s %10s %10s  %s\n' TABLE OLD_ROWS NEW_ROWS RESULT
for t in $tables; do
  sql="select count(*) || ' ' || coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), 'empty') from \"$t\" x"
  o=$(q "$OLD_DATABASE_URL" "$sql")
  n=$(q "$NEW_DATABASE_URL" "$sql" 2>/dev/null || echo "missing")
  if [ "$o" = "$n" ]; then r="identical"; else r="MISMATCH"; bad=1; fi
  printf '%-20s %10s %10s  %s\n' "$t" "${o%% *}" "${n%% *}" "$r"
done
if [ "$bad" -ne 0 ]; then
  echo; echo "VERIFICATION FAILED: the databases differ. Do NOT switch over."
  exit 1
fi
echo; echo "VERIFIED: the databases are identical."
