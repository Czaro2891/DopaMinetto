#!/usr/bin/env bash
set -euo pipefail

if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Restore is destructive. Set RESTORE_CONFIRM=YES after reviewing the target database." >&2
  exit 2
fi
if [[ -z "${DATABASE_URL:-}" || -z "${1:-}" || ! -f "$1" ]]; then
  echo "Usage: RESTORE_CONFIRM=YES DATABASE_URL=... bash scripts/restore.sh backup.dump" >&2
  exit 1
fi

printf 'Target database: %s\n' "${DATABASE_URL%%@*}@…"
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$1"
echo "Restore finished. Verify the application and database before use."
