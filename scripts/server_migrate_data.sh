#!/bin/bash
set -euo pipefail

PID="$(pgrep -f 'uvicorn main:app' | head -1)"
export DATABASE_URL="$(tr '\0' '\n' < "/proc/${PID}/environ" | sed -n 's/^DATABASE_URL=//p')"

if [ -z "${DATABASE_URL}" ]; then
  echo "DATABASE_URL not found" >&2
  exit 1
fi

cd "$HOME/app"
.pixi/envs/web-fastapi/bin/python scripts/migrate_sqlite_to_postgres.py
