# syntax=docker/dockerfile:1

# Node and Alpine versions must match: the runtime image copies the Node
# binary out of the official node:*-alpine image into a plain Alpine image
# (no npm, npx, yarn, corepack or bun in the final image).
# Bun is only the package manager and script runner of the build stages;
# keep BUN_VERSION in step with `packageManager` in package.json.
ARG NODE_VERSION=22
ARG ALPINE_VERSION=3.23
ARG BUN_VERSION=1.3.10

# ---------------------------------------------------------------------------
# bun: source of the (musl) Bun binary for the build stages
# ---------------------------------------------------------------------------
FROM oven/bun:${BUN_VERSION}-alpine AS bun

# ---------------------------------------------------------------------------
# node: official Node image, used for building and as source of the binary
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS node

# ---------------------------------------------------------------------------
# base: build base (OpenSSL is required to detect/load the Prisma engines)
# ---------------------------------------------------------------------------
FROM node AS base
RUN apk add --no-cache openssl
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
  CHECKPOINT_DISABLE=1 \
  PRISMA_HIDE_UPDATE_MESSAGE=1

# ---------------------------------------------------------------------------
# deps: install all dependencies (incl. dev) for the build
# ---------------------------------------------------------------------------
FROM base AS deps
# Fallback toolchain for native modules without a prebuilt musl binary.
RUN apk add --no-cache python3 make g++
COPY package.json bun.lock bunfig.toml ./
# `postinstall` runs `prisma generate`, which needs the schema.
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile

# ---------------------------------------------------------------------------
# builder: build the Next.js standalone server
# ---------------------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV SKIP_ENV_VALIDATION=1
# The @node-rs directory is created so the COPY in the app stage also works
# while no such native module is installed.
RUN bun run build \
  && mkdir -p node_modules/@node-rs

# ---------------------------------------------------------------------------
# prisma-cli: a minimal, production-only install of the Prisma CLI (same
# version as locked in bun.lock). The app runs it to apply migrations on start
# and for the database section of the admin settings (`migrate deploy`,
# `migrate diff`).
# ---------------------------------------------------------------------------
FROM base AS prisma-cli
WORKDIR /opt/prisma-cli
COPY --from=deps /app/node_modules/prisma/package.json /tmp/prisma-package.json
RUN --mount=type=cache,target=/root/.bun/install/cache \
  PRISMA_VERSION="$(node -p "require('/tmp/prisma-package.json').version")" \
  && printf '{"name":"stocca-prisma-cli","private":true,"dependencies":{"prisma":"%s"}}' "$PRISMA_VERSION" > package.json \
  && bun install --production --no-save --linker=hoisted \
  && find . \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.md' \) -type f -delete \
  && rm /tmp/prisma-package.json

# ---------------------------------------------------------------------------
# app: assemble everything that ends up in /app in one directory, so files
# are not duplicated across layers (the standalone output already contains
# parts of node_modules) and unused files can be pruned
# ---------------------------------------------------------------------------
FROM base AS app
WORKDIR /out

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Prisma client + query engine
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/node_modules/@node-rs ./node_modules/@node-rs

COPY --from=builder /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=builder /app/prisma/migrations ./prisma/migrations
COPY --chmod=0755 docker-entrypoint.sh ./docker-entrypoint.sh

# Prune what is never loaded at runtime:
# - sharp/libvips: only used by the Next.js image optimizer, which is
#   disabled (`images.unoptimized` in next.config.js)
# - Prisma runtimes for edge/wasm/react-native and their WASM engines (the
#   Node library engine in node_modules/.prisma/client is used instead)
# - source maps and type declarations
RUN rm -rf node_modules/sharp node_modules/@img \
  && cd node_modules/@prisma/client/runtime \
  && rm -f edge*.js wasm*.js react-native.js query_engine_bg.* query_compiler_bg.* \
  && cd /out \
  && find . \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.wasm' \) -type f -delete

# ---------------------------------------------------------------------------
# runner: plain Alpine + the Node binary, the Prisma CLI and the app
# ---------------------------------------------------------------------------
FROM alpine:${ALPINE_VERSION} AS runner
# The Alpine image itself lags behind its security fixes, hence the upgrade. CI
# always rebuilds this stage (`no-cache-filters`), so the cache cannot keep old
# packages.
RUN apk upgrade --no-cache \
  && apk add --no-cache libstdc++ openssl \
  && addgroup -g 1000 node \
  && adduser -u 1000 -G node -s /bin/sh -D node

COPY --from=node /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
ENV NODE_ENV=production \
  PORT=3000 \
  HOSTNAME=0.0.0.0 \
  NEXT_TELEMETRY_DISABLED=1 \
  CHECKPOINT_DISABLE=1 \
  PRISMA_HIDE_UPDATE_MESSAGE=1 \
  PRISMA_CLI=/opt/prisma-cli/node_modules/prisma/build/index.js

COPY --from=prisma-cli /opt/prisma-cli /opt/prisma-cli
COPY --from=app --chown=node:node /out ./

USER node

EXPOSE 3000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "server.js"]
