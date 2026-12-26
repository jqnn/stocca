<div align="center">

<img src="public/favicon.svg" alt="stocca logo" width="96" height="96" />

# stocca

**Barcode-driven inventory management for IT consumables.**

Track cables, adapters, peripherals, toner and other consumables across multiple warehouses,<br />
book stock with a hand scanner or a phone camera, and never run out of what your team hands out every day.

[![CI](https://github.com/jqnn/stocca/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/jqnn/stocca/actions/workflows/ci.yaml)
[![Docker Build](https://github.com/jqnn/stocca/actions/workflows/build.yaml/badge.svg?branch=main)](https://github.com/jqnn/stocca/actions/workflows/build.yaml)
[![Container image](https://img.shields.io/badge/image-ghcr.io%2Fjqnn%2Fstocca-2496ED?logo=docker&logoColor=white)](https://github.com/jqnn/stocca/pkgs/container/stocca)
![Node.js](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=nodedotjs&logoColor=white)
![Bun](https://img.shields.io/badge/bun-1.3-000000?logo=bun&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Live demo](https://stocca.alytic.de) ·
[Features](#features) ·
[Quick start](#quick-start) ·
[Configuration](#configuration) ·
[Deployment](#deployment) ·
[REST API](docs/API.md) ·
[Development](#development)

</div>

---

## Table of contents

- [Overview](#overview)
- [Features](#features)
- [Architecture](#architecture)
- [Quick start](#quick-start)
  - [Docker Compose (recommended)](#docker-compose-recommended)
  - [Local installation](#local-installation)
- [First-run setup](#first-run-setup)
- [Configuration](#configuration)
- [Deployment](#deployment)
  - [Reverse proxy and HTTPS](#reverse-proxy-and-https)
  - [Database migrations](#database-migrations)
  - [Upgrading](#upgrading)
- [Demo mode](#demo-mode)
- [Integrations](#integrations)
- [Development](#development)
  - [Scripts](#scripts)
  - [Project structure](#project-structure)
  - [Testing](#testing)
  - [Continuous integration](#continuous-integration)
- [Security](#security)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

stocca is a self-hosted inventory system built for the consumables an IT department hands out every day. Stock is tracked as a **quantity per item and warehouse**: there are no serial numbers and no asset lifecycle, which keeps booking fast enough to happen at the shelf.

Every item gets an immutable Code128 barcode. Staff book withdrawals and receipts by scanning that barcode with a USB hand scanner or a phone camera, and stocca keeps a complete, filterable journal of every movement. Minimum stock levels drive a reorder list and a daily email, so shortages are visible before they become a problem.

| | |
|---|---|
| **Scope** | IT consumables (cables, adapters, mice, keyboards, toner, …) |
| **Not in scope** | Serial numbers, asset management, purchasing with prices, unit conversion, CSV import |
| **Interface languages** | German (default), English |
| **Deployment** | Single Docker container plus MySQL/MariaDB |

The full functional specification is available in [`docs/SPEC.md`](docs/SPEC.md) (German).

> [!TIP]
> **Try it out:** a public demo runs at [stocca.alytic.de](https://stocca.alytic.de), with one-click sign-in. Its data is reset regularly.

## Features

### Inventory

- **Global item catalog** with category, unit, manufacturer, supplier, order link and image. Items are deactivated, never deleted, so the history stays intact.
- **Search by device:** note which devices an item fits, and entering a printer model finds its toner.
- **Multiple warehouses** with their own stock levels, minimum stock and target stock, edited per item or for a whole warehouse in one table. Warehouses are archived rather than deleted once their stock is zero.
- **Complete booking journal** covering withdrawals, receipts, returns, transfers, initial stock, corrections and reversals, filterable and searchable. Negative stock is allowed with a warning, so real-world mistakes never block a booking.
- **Recipient and ticket tracking:** withdrawals and returns record a person (user or free text) and a ticket number, which can link to your help desk. The names can be removed automatically after a period of your choice.

### Scanning and labels

- **Scan page** for USB hand scanners (keyboard input) and phone cameras, in withdrawal, receipt or return mode. Scanning the same code again raises the quantity; scanning a different item books the previous one.
- **Code128 labels** as PDF, either on A4 sheets (default: Avery 3474, 3 × 8) with a selectable start position or as single labels. A test sheet with frames helps calibrate printers.

### Operations

- **Stocktaking by scan:** count a warehouse with the scanner, optionally without showing the stock on record; differences are booked when the stocktake is completed. Count lists are available as PDF, the protocol as PDF or CSV.
- **Kits:** bundle several items under one barcode (`SET-…`), for example a workstation kit, and book them with a single scan.
- **Reservations:** set stock aside for planned rollouts and issue it later, all at once or in parts. An email reminds you before the due date.
- **Reordering:** reorder list with suggested order quantities based on target stock, pending orders with partial deliveries and a daily summary email to warehouse managers. If another warehouse has a surplus, the list offers a transfer instead.
- **CSV export** of stock (today's or that of any past day), bookings and stocktakes (semicolon-separated, UTF-8, Excel-compatible).

### Administration

- **Role-based access control** with global roles (`ADMINISTRATOR`, `OPERATOR`, `USER`) and per-warehouse roles (manager, staff, reader). Every user can read every warehouse; administrators manage every warehouse.
- **Authentication** with local accounts, Active Directory or LDAP, including just-in-time provisioning, periodic directory sync and a connection check. Local users change their own password; administrators can reset it.
- **Audit log**, configurable login and request rate limits, and a database page that shows the migration state and checks schema integrity.
- **REST API** with personal API keys (optionally read-only and expiring) and **webhooks** for Microsoft Teams, Slack or your own services.

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        B[Browser<br/>desktop and phone]
        S[USB hand scanner]
        X[Scripts and tools]
    end

    subgraph stocca["stocca (Node.js 22)"]
        UI[Next.js App Router<br/>React UI]
        T[tRPC API]
        R["REST API<br/>/api/v1"]
        J[Background jobs<br/>daily emails, directory sync,<br/>cleanup]
    end

    DB[(MySQL / MariaDB)]
    DIR[AD / LDAP]
    SMTP[SMTP server]
    WH[Teams / Slack / HTTP]

    S -- keyboard input --> B
    B -- HTTPS --> UI --> T
    X -- Bearer API key --> R
    T --> DB
    R --> DB
    J --> DB
    T -. sign-in, sync .-> DIR
    J --> SMTP
    T --> WH
    R --> WH
```

| Layer | Technology |
|---|---|
| Framework | [Next.js 15](https://nextjs.org) (App Router), [React 19](https://react.dev) |
| API | [tRPC 11](https://trpc.io) for the UI, a versioned REST API at `/api/v1` for integrations |
| Data | [Prisma 6](https://www.prisma.io) on MySQL or MariaDB |
| Authentication | [Better Auth](https://www.better-auth.com) with a credentials plugin, Argon2 password hashing, [ldapts](https://github.com/ldapts/ldapts) |
| UI | [Tailwind CSS 4](https://tailwindcss.com), [Radix UI](https://www.radix-ui.com), [TanStack Table](https://tanstack.com/table) |
| Barcodes and PDF | [ZXing](https://github.com/zxing-js/browser) (camera scanning), [pdf-lib](https://pdf-lib.js.org) (labels) |
| Internationalization | [next-intl](https://next-intl.dev) |
| Tooling | [Bun](https://bun.sh) (package manager and script runner), [Vitest](https://vitest.dev), ESLint, Prettier |

## Quick start

### Docker Compose (recommended)

**Prerequisites:** Docker Engine with the Compose plugin.

The image is published as a multi-architecture build (`linux/amd64`, `linux/arm64`) at `ghcr.io/jqnn/stocca`.

```bash
git clone https://github.com/jqnn/stocca.git
cd stocca
cp .env.example .env
```

Set the required secrets in `.env`:

```bash
AUTH_SECRET="$(openssl rand -base64 32)"
MARIADB_PASSWORD="$(openssl rand -hex 24)"
AUTH_URL="https://stocca.example.com"   # recommended in production
```

Start the stack:

```bash
docker compose up -d
```

stocca waits for the database, applies all pending migrations and listens on port `3000`. Continue with the [first-run setup](#first-run-setup).

### Local installation

**Prerequisites:**

- [Bun](https://bun.sh) 1.3 or newer (package manager and script runner)
- [Node.js](https://nodejs.org) 22 or newer (runtime for Next.js, Prisma and Vitest)
- A MySQL or MariaDB database

```bash
git clone https://github.com/jqnn/stocca.git
cd stocca
bun install                # also runs `prisma generate`
cp .env.example .env       # set AUTH_SECRET and DATABASE_URL
bun run dev
```

Open <http://localhost:3000/setup> to create the first administrator.

## First-run setup

> [!WARNING]
> Until the first user exists, `/setup` is reachable by anyone who can reach the instance. Complete the setup immediately after the first start. Once a user exists, `/setup` is closed permanently.

1. **Create the administrator.** As long as no user exists, stocca redirects every request to **`/setup`**, where you create the first administrator account (user name, password and an optional email address). You are signed in afterwards.

2. **Review the settings** under **Settings**:

   | Section | What to check |
   |---|---|
   | Items & bookings | Barcode prefix (default `IT-`; a new prefix applies to new items only), the reversal window for staff and the address of a ticket in your help desk, e.g. `https://tickets.example.com/{ticket}`. |
   | Labels | Sheet and single-label dimensions. Print a **test sheet** at *Actual size* (100 %) to verify them on your printer. |
   | Notifications and email server | Time of the daily summary email, how many days before their due date reservations are announced, and the SMTP server. Send a test email to verify the connection. |
   | Privacy | After how many days the names of recipients are removed from bookings and closed reservations. Off by default; removed names cannot be restored. |

   To sign users in through Active Directory or LDAP, add a connection under **Authentication methods**. stocca checks it right away; **Check connection** repeats the check at any time, for example after the password of the service account has changed.

3. **Create categories and warehouses.** The *Create warehouses* setting controls which global role may create them (default: `OPERATOR`).

4. **Record the initial stock.** Create items, book the counted quantity per warehouse as *initial stock* and print the labels.

The daily summary email goes to every warehouse manager with an email address. Users can unsubscribe in the user menu.

## Configuration

stocca is configured through environment variables. [`.env.example`](.env.example) documents each of them; application settings such as SMTP, labels and rate limits are managed in the UI under **Settings**.

### Core

| Variable | Required | Default | Description |
|---|:---:|---|---|
| `AUTH_SECRET` | ✅ | – | Secret used to sign session cookies; at least 32 characters in production. Generate with `openssl rand -base64 32`. |
| `DATABASE_URL` | ✅ | – | MySQL/MariaDB connection string, e.g. `mysql://user:password@host:3306/stocca`. URL-encode special characters in the password. |
| `AUTH_URL` | | – | Public base URL, e.g. `https://stocca.example.com`. Recommended in production. `NEXTAUTH_URL` is accepted as a legacy alias. |
| `AUTH_TRUST_HOST` | | `true` | Trust the `X-Forwarded-*` headers of a reverse proxy. Set to `false` if stocca is reachable without a proxy that overwrites them. |
| `TZ` | | `Europe/Berlin` (Compose) | Server time zone, used for the daily email, journal dates and CSV exports. |
| `NODE_EXTRA_CA_CERTS` | | – | PEM file with additional root certificates, e.g. for an SMTP server with a certificate from an internal CA. |

### Startup and migrations

| Variable | Default | Description |
|---|---|---|
| `SKIP_MIGRATIONS` | `false` | Start without applying pending migrations. Apply them later under **Settings → Database**. |
| `DB_WAIT_RETRIES` | `30` | Number of attempts to reach the database on start, 2 seconds apart. |
| `PRISMA_CLI` | `node_modules/prisma` | Path to the Prisma CLI used for migrations. Preset in the Docker image. |

### Docker Compose

| Variable | Required | Description |
|---|:---:|---|
| `MARIADB_PASSWORD` | ✅ | Password of the `stocca` MariaDB user. Compose builds `DATABASE_URL` from it. Use a URL-safe value, e.g. `openssl rand -hex 24`. |

The demo mode variables are described under [Demo mode](#demo-mode).

## Deployment

### Reverse proxy and HTTPS

Run stocca behind a reverse proxy that terminates TLS (for example nginx, Traefik or Caddy).

> [!IMPORTANT]
> **HTTPS is required for phone scanning.** Browsers only grant camera access in a secure context.
>
> The proxy must **overwrite** the `X-Forwarded-For` and `X-Real-IP` headers. The login and request rate limits read the client IP from them, so client-supplied values would let attackers bypass the limits.

The container runs as the unprivileged `node` user and exposes port `3000`. The daily email and directory sync run inside the server process; no external cron job is required.

### Database migrations

stocca applies pending migrations automatically on every start using `prisma migrate deploy`, which never drops data. It only initializes an **empty** database: if the database already contains unrelated tables, nothing is migrated.

**Settings → Database** lists every migration with its state (applied, pending, failed, modified, unknown). **Check integrity** compares the live schema with `prisma/schema.prisma` in read-only mode. When migrations are pending, administrators see a notice in the sidebar and can apply them from there.

To apply migrations without starting the server:

```bash
# Docker
docker compose run --rm web migrate

# Local
bun run db:migrate
```

### Upgrading

1. **Back up the database.**
2. Pull the new image: `docker compose pull`.
3. Restart: `docker compose up -d`. Pending migrations are applied on start.
4. Verify the migration state under **Settings → Database**.

Images are tagged `latest` (branch `main`), `development` (branch `development`) and with the short commit SHA. Pin a SHA tag in production for reproducible deployments.

## Demo mode

> [!CAUTION]
> With `DEMO=true`, stocca **replaces all data with sample data on every start and every reset**. Use it only for a dedicated public demo instance, never with production data.

| Variable | Default | Description |
|---|---|---|
| `DEMO` | `false` | Enables demo mode. |
| `ADMIN_PASSWORD` | – | Password of the demo `admin` account. |
| `DEMO_PASSWORD` | – | Password of the demo `demo` account. |
| `DEMO_RESET_INTERVAL` | `60` | Minutes between automatic resets, aligned to the clock. `0` resets on start only. |
| `DEMO_LOCALE` | `en-US` | Language of the sample data: `en-US` or `de-DE`. |

<details>
<summary><strong>Demo mode behavior</strong></summary>

- **Sample data:** an IT department with three active warehouses and one archived warehouse, categories, consumables and several weeks of bookings (withdrawals, receipts, transfers, a return, corrections and a reversal), a completed stocktake, two kits and two open reservations, one of them partly issued. Some items are below their minimum stock, some are already reordered, and one order has arrived in part.
- **Accounts:** `admin`, `demo` (operator and manager of the main warehouse) and three sample colleagues who cannot sign in. The sign-in page offers one-click login for `admin` and `demo`.
- **Setup:** migrations are applied and the sample data is loaded on start; `/setup` is skipped.
- **Automatic reset:** all data is replaced on start and every `DEMO_RESET_INTERVAL` minutes, unless a migration is pending. Accounts, warehouses and items keep their IDs, so visitors stay signed in. A countdown in the sidebar shows the next reset. Directory sync, the cleanup jobs and the daily emails are disabled.
- **Locked features**, because visitors could misuse them:
  - adding item photos and order links (visible to every visitor); the sample order links remain,
  - SMTP settings and test emails (the server could send mail to arbitrary addresses),
  - adding, editing and checking AD/LDAP connections (the server could connect to arbitrary hosts),
  - creating API keys, enabling the REST API and configuring webhooks (the server could call arbitrary URLs),
  - changing the rate limits (they protect the demo from its own visitors),
  - changing the address of the help desk (ticket numbers could lead visitors to any website),
  - deactivating the `admin` and `demo` accounts or changing their role, email address or password.

</details>

## Integrations

### REST API

External systems such as ticketing, rollout tooling or monitoring access stocca through a versioned REST API at `/api/v1`. It enforces the same permissions, validation and booking rules as the web interface.

```bash
curl -H "Authorization: Bearer stk_…" https://stocca.example.com/api/v1/articles
```

- An administrator enables the API under **Settings → REST API** and sets the rate limit (default: 120 requests per minute per key).
- Users create personal API keys that act with their own permissions, optionally read-only and with an expiry date.
- Keys are shown once; stocca stores only their SHA-256 hash. Administrators can view and revoke every key.

See [`docs/API.md`](docs/API.md) for the endpoint reference and error codes.

### Webhooks

Administrators can send events to Microsoft Teams (Adaptive Card), Slack (Incoming Webhook) or any HTTP endpoint (JSON), optionally scoped to a single warehouse.

| Event | Trigger |
|---|---|
| `booking.created` | Any booking, including kits, stocktakes, reservations and reversals |
| `stock.below_minimum` | A booking takes stock below its minimum |
| `stock.daily_digest` | Daily, per warehouse with items below minimum |
| `stocktake.completed` | A stocktake was completed |
| `reservation.created` / `.due` / `.fulfilled` / `.cancelled` | Reservation lifecycle; `.due` is the reminder before the due date |

## Development

### Scripts

| Command | Description |
|---|---|
| `bun run dev` | Start the development server with Turbopack. |
| `bun run build` | Create a production build. |
| `bun run start` | Serve the production build. |
| `bun run check` | Run lint and type checks. |
| `bun run lint` / `lint:fix` | Run ESLint, optionally with fixes. |
| `bun run typecheck` | Run the TypeScript compiler without emitting. |
| `bun run format:check` / `format:write` | Check or apply Prettier formatting. |
| `bun run test` / `test:watch` | Run the unit tests with Vitest. |
| `bun run db:migrate` | Apply pending migrations (`prisma migrate deploy`). |
| `bun run db:generate` | Create a new migration after changing `prisma/schema.prisma` (development only). |
| `bun run db:studio` | Open Prisma Studio. |

### Project structure

```text
.
├── docs/                  # Functional specification and REST API reference
├── i18n/                  # next-intl locale configuration
├── prisma/
│   ├── migrations/        # SQL migrations, applied on start
│   └── schema.prisma      # Database schema
├── public/                # Static assets and icons
├── scripts/               # Maintenance scripts (e.g. locale consistency check)
├── src/
│   ├── app/               # Next.js routes: dashboard, setup, API route handlers
│   ├── components/        # UI components
│   ├── lib/               # Shared, framework-independent logic (barcodes, CSV, reorder)
│   ├── messages/          # Translations (de-DE, en-US)
│   ├── server/            # Server-side domain logic, auth, jobs, REST and tRPC API
│   └── trpc/              # tRPC client setup
├── Dockerfile             # Multi-stage production image
└── docker-compose.yml     # stocca + MariaDB
```

### Testing

Unit tests run with Vitest. Use `bun run test`, **not** `bun test`, which would start Bun's own test runner.

```bash
bun run test
bun run check
```

Integration tests (`*.integration.test.ts`) run against a real MariaDB with all migrations applied and are skipped unless `TEST_DATABASE_URL` is set. They create test data without cleaning up, so **always use a disposable database**:

```bash
docker run -d --name stocca-test-db \
  -e MARIADB_ROOT_PASSWORD=root -e MARIADB_DATABASE=stocca \
  -p 33079:3306 mariadb:11

DATABASE_URL=mysql://root:root@localhost:33079/stocca bun run db:migrate
TEST_DATABASE_URL=mysql://root:root@localhost:33079/stocca bunx vitest run integration
```

### Continuous integration

| Workflow | Trigger | Purpose |
|---|---|---|
| [`ci.yaml`](.github/workflows/ci.yaml) | Pull requests, pushes to `main` and `development` | Typecheck, lint, unit tests and production build; [Trivy](https://trivy.dev) scan of the Docker image |
| [`build.yaml`](.github/workflows/build.yaml) | Pushes to `main` and `development`; pull requests touching the image | Native multi-arch Docker build, published to GHCR |

The Trivy scan fails on high and critical vulnerabilities that already have a fix. CodeQL analyzes the code through GitHub's default setup, which is configured in the repository settings and has no workflow file. Dependabot opens weekly pull requests for packages, GitHub Actions and Docker base images; the Alpine and Bun versions in the `Dockerfile` are raised by hand.

## Security

- Passwords are hashed with Argon2; API keys are stored as SHA-256 hashes only.
- Changing a password ends the user's other sessions; a reset by an administrator ends all of them.
- Login and request rate limits are configurable by administrators.
- Users are deactivated rather than deleted, and administrative actions are recorded in the audit log.
- The production image runs as a non-root user and contains no package manager.

Please report vulnerabilities privately, never in a public issue. [`SECURITY.md`](SECURITY.md) describes how, and what is in scope.

## Documentation

| Document | Description |
|---|---|
| [`docs/SPEC.md`](docs/SPEC.md) | Functional specification (German) |
| [`docs/API.md`](docs/API.md) | REST API and webhook reference |
| [`SECURITY.md`](SECURITY.md) | Security policy and vulnerability reporting |
| [`.env.example`](.env.example) | Annotated list of all environment variables |

## Contributing

1. Create a branch from `main`.
2. Keep changes focused and follow the existing code style.
3. Run `bun run check` and `bun run test` before opening a pull request.
4. Add a migration with `bun run db:generate` for every schema change.
5. Add translations for both `de-DE` and `en-US` for any new user-facing text.
6. Use [Conventional Commits](https://www.conventionalcommits.org) for commit messages and pull request titles (`feat:`, `fix:`, `build:`, …).

## License

stocca is released under the [MIT License](LICENSE).
