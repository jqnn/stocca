#!/bin/sh
# Container entrypoint for stocca.
#
# The database schema is NOT migrated on start. On the first start, open
# /setup in the browser: it creates the schema and the first administrator.
# Later migrations are applied in the admin settings (Settings -> Database).
#
# Commands:
#   (default)  starts the given command, `node server.js`
#   migrate    applies pending migrations from the command line and exits,
#              e.g. `docker compose run --rm web migrate` when the web UI
#              cannot be reached
#
# Environment:
#   DATABASE_URL  required
#   PRISMA_CLI    path of the Prisma CLI (set in the image)
set -eu

APP_DIR="${APP_DIR:-/app}"
SCHEMA="$APP_DIR/prisma/schema.prisma"
PRISMA_CLI="${PRISMA_CLI:-/opt/prisma-cli/node_modules/prisma/build/index.js}"

cd "$APP_DIR"

if [ "${1:-}" = "migrate" ]; then
  shift
  echo "[entrypoint] Applying pending migrations..."
  exec node "$PRISMA_CLI" migrate deploy --schema "$SCHEMA" "$@"
fi

exec "$@"
