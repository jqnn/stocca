#!/bin/sh
# Container entrypoint for stocca.
#
# 1. Waits for the database and checks that it is empty or managed by Prisma.
# 2. Applies pending migrations with `prisma migrate deploy` (never drops data).
# 3. Seeds the default auth method and admin account (with DEMO=true: resets
#    all data to the demo data set).
# 4. Starts the given command (default: `node server.js`).
#
# Environment:
#   DATABASE_URL       required
#   DB_WAIT_RETRIES    how often to retry connecting to the database (default 30, 2s apart)
#   SKIP_MIGRATIONS    set to "true" to skip steps 1-2 (e.g. when migrating out of band)
#   SKIP_SEED          set to "true" to skip step 3
set -eu

APP_DIR="${APP_DIR:-/app}"
SCHEMA="$APP_DIR/prisma/schema.prisma"
PRISMA_CLI="${PRISMA_CLI:-/opt/prisma-cli/node_modules/prisma/build/index.js}"

log() {
  echo "[entrypoint] $*"
}

prisma() {
  node "$PRISMA_CLI" "$@" --schema "$SCHEMA"
}

# Prints one of:
#   managed   _prisma_migrations exists -> just run migrate deploy
#   empty     no tables at all          -> migrate deploy creates everything
#   foreign   tables exist, but no migration history
# Exits non-zero if the database cannot be reached.
db_state() {
  node - <<'JS'
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();
(async () => {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()",
  );
  const tables = rows.map(({ t }) => String(t).toLowerCase());
  if (tables.includes("_prisma_migrations")) return "managed";
  if (tables.length === 0) return "empty";
  return "foreign";
})()
  .then((state) => {
    process.stdout.write(state);
  })
  .catch((error) => {
    console.error(String(error?.message ?? error));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
JS
}

run_migrations() {
  retries="${DB_WAIT_RETRIES:-30}"
  attempt=1
  while ! state="$(db_state)"; do
    if [ "$attempt" -ge "$retries" ]; then
      log "Database not reachable after $attempt attempts, giving up."
      exit 1
    fi
    log "Database not reachable yet (attempt $attempt/$retries), retrying in 2s..."
    attempt=$((attempt + 1))
    sleep 2
  done

  case "$state" in
    managed | empty)
      log "Database state: $state."
      ;;
    foreign)
      log "ERROR: The database is not empty but has no migration history. Refusing to migrate."
      exit 1
      ;;
    *)
      log "ERROR: Unexpected database state '$state'."
      exit 1
      ;;
  esac

  log "Applying pending migrations..."
  prisma migrate deploy
}

cd "$APP_DIR"

if [ "${SKIP_MIGRATIONS:-false}" = "true" ]; then
  log "SKIP_MIGRATIONS=true, not touching the database schema."
else
  run_migrations
fi

if [ "${SKIP_SEED:-false}" = "true" ]; then
  log "SKIP_SEED=true, skipping seed."
else
  log "Seeding database..."
  node "$APP_DIR/dist/seed.mjs"
fi

exec "$@"
