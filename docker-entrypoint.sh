#!/bin/sh
# Container entrypoint for stocca.
#
# The server itself waits for the database and applies pending migrations on
# start (see src/server/database/startup.ts). On the first start, open /setup
# in the browser to create the first administrator.
#
# Commands:
#   (default)  starts the given command, `node server.js`
#   migrate    only applies pending migrations and exits, e.g.
#              `docker compose run --rm web migrate`
#
# Environment:
#   DATABASE_URL     required
#   PRISMA_CLI       path of the Prisma CLI (set in the image)
#   SKIP_MIGRATIONS  "true" to start without applying migrations
#   DB_WAIT_RETRIES  how often to try reaching the database (default 30, 2s apart)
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
