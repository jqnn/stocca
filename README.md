# stocca

## 🇩🇪 | Deutsch

### 🛠️ Einführung

**stocca** ist ein Lagersystem für das Verbrauchsmaterial einer IT-Abteilung: Kabel, Adapter, Mäuse, Toner und Ähnliches. Bestände werden pro Artikel und Lager geführt und per Barcode gebucht, mit Handscanner oder Handykamera.

Die fachliche Spezifikation steht in [`docs/SPEC.md`](docs/SPEC.md).

### ✨ Funktionen

- **Artikel:** globaler Katalog mit Kategorie, Einheit, Hersteller, Lieferant, Bestelllink und Bild. Artikel werden deaktiviert, nicht gelöscht.
- **Lager und Rollen:** mehrere Lager mit den Rollen Verwalter, Mitarbeiter und Leser. Jeder Benutzer ist automatisch Leser. Administratoren sind überall Verwalter.
- **Scannen:** Seite *Scannen* für Handscanner (Tastatureingabe) und Handykamera. Modus Entnahme oder Zugang; derselbe Code erhöht die Menge, ein anderer Artikel bucht den vorherigen.
- **Buchungen:** Entnahme, Zugang, Umbuchung, Anfangsbestand, Korrektur/Inventur und Storno. Das Journal ist filterbar. Negativer Bestand ist mit Warnung erlaubt.
- **Nachbestellung:** Mindestbestand pro Lager, Nachbestellliste, Markierung „bestellt“ und eine tägliche E-Mail an die Verwalter.
- **Etiketten:** Code128-Etiketten als PDF, als A4-Bogen (Standard: Avery 3474, 3 × 8) mit Startposition oder als Einzeletikett.
- **Export:** Bestand und Buchungen als CSV (Semikolon, UTF-8, für Excel).

### 🔧 Einrichtung nach dem ersten Start

Als `admin` anmelden und unter **Einstellungen** prüfen:

1. **Artikel & Buchungen:** Barcode-Präfix (Standard `IT-`) und Storno-Zeitfenster für Mitarbeiter. Ein neues Präfix gilt nur für neue Artikel.
2. **Etiketten:** Maße des Bogens und des Einzeletiketts. Mit *Testbogen* lässt sich ein PDF mit Rahmen drucken, um die Maße am Drucker zu prüfen. Im Druckdialog „Tatsächliche Größe“ (100 %) wählen.
3. **Benachrichtigungen und E-Mail-Server:** Uhrzeit der täglichen Mail und SMTP-Server. Mit *Testmail senden* die Verbindung prüfen. Die E-Mail geht an die Verwalter eines Lagers, die eine E-Mail-Adresse haben; jeder kann sie im Benutzermenü abbestellen.

Danach Kategorien und Lager anlegen. Wer Lager anlegen darf, legt die Einstellung *Lager anlegen* fest (Standard: Operator).

### ⚙️ Installation

Voraussetzungen: [Bun](https://bun.sh) (Paketmanager) und Node.js 22 oder neuer (Laufzeit).

```bash
git clone https://github.com/jqnn/stocca
cd stocca
bun install
cp .env.example .env   # AUTH_SECRET, DATABASE_URL und ADMIN_PASSWORD setzen
bun run db:migrate
bun run db:seed
bun run dev
```

#### 🧾 Umgebungsvariablen

| **Variable**       | **Pflicht**  | Beschreibung                                                                                                   | Beispiel                                   |
|--------------------|:------------:|----------------------------------------------------------------------------------------------------------------|--------------------------------------------|
| `AUTH_SECRET`      |      ✅      | Schlüssel zum Signieren der Session-Cookies. Erzeugen mit `openssl rand -base64 32`.                            | `kq7…` (zufällig, 32+ Bytes)               |
| `DATABASE_URL`     |      ✅      | Verbindung zur MySQL/MariaDB-Datenbank (Sonderzeichen im Passwort URL-kodieren).                               | `mysql://user:passwort@host:port/stocca`   |
| `AUTH_URL`         |      ❌      | Öffentliche Basis-URL von stocca. In Produktion empfohlen.                                                      | `https://stocca.example.com`               |
| `AUTH_TRUST_HOST`  |      ❌      | `X-Forwarded-*`-Headern eines Reverse Proxys vertrauen.                                                         | `true`                                     |
| `ADMIN_PASSWORD`   |      ❌      | Passwort des Kontos `admin`. Beim ersten Start nötig, um es anzulegen; wenn gesetzt, bei jedem Start zurückgesetzt. | `sehr_sicheres_passwort`               |
| `TZ`               |      ❌      | Zeitzone des Servers. Gilt für die Uhrzeit der täglichen E-Mail, Journaldaten und CSV-Exporte. Compose-Standard: `Europe/Berlin`. | `Europe/Berlin` |
| `NODE_EXTRA_CA_CERTS` |   ❌      | PEM-Datei mit zusätzlichen Stammzertifikaten, z. B. wenn der SMTP-Server ein Zertifikat einer internen CA nutzt. | `/certs/internal-ca.pem` |
| `MARIADB_PASSWORD` | ✅ (Compose) | Nur für `docker-compose.yml`: Passwort des MariaDB-Benutzers, daraus wird `DATABASE_URL` gebaut.               | Ausgabe von `openssl rand -hex 24`         |

#### 🗄️ Datenbankschema & Migrationen

| Befehl                | Zweck                                                                                       |
|-----------------------|---------------------------------------------------------------------------------------------|
| `bun run db:migrate`  | Ausstehende Migrationen anwenden (`prisma migrate deploy`). Für Produktion geeignet.        |
| `bun run db:generate` | Nach einer Änderung an `prisma/schema.prisma` eine neue Migration erzeugen. Nur Entwicklung. |
| `bun run db:seed`     | Lokale Anmeldemethode und Konto `admin` anlegen.                                            |

#### 🐳 Docker

```bash
cp .env.example .env   # AUTH_SECRET, MARIADB_PASSWORD, ADMIN_PASSWORD (und AUTH_URL) setzen
docker compose up -d
```

Bei jedem Start wendet der Container ausstehende Migrationen an, führt den Seed aus und startet dann `node server.js`. Mit `SKIP_MIGRATIONS=true` bzw. `SKIP_SEED=true` lässt sich ein Schritt überspringen.

Die tägliche E-Mail verschickt der laufende Server selbst; ein Cronjob ist nicht nötig.

> **HTTPS ist Pflicht für das Scannen mit dem Handy.** Browser geben die Kamera nur in einem sicheren Kontext frei. Betreibe stocca deshalb hinter einem Reverse Proxy mit HTTPS. Der Proxy muss außerdem `X-Forwarded-For` / `X-Real-IP` überschreiben, weil die Anmelde- und Anfragebegrenzung die Client-IP daraus liest.

#### 🧪 Tests

```bash
bun run test   # Unit-Tests (Vitest; nicht `bun test`)
bun run lint
```

Der Integrationstest für Buchungen läuft gegen eine echte MariaDB mit angewendeten Migrationen und wird ohne `TEST_DATABASE_URL` übersprungen. Er legt Testdaten an und räumt sie nicht weg, also nur eine Wegwerf-Datenbank verwenden:

```bash
docker run -d --name stocca-test-db -e MARIADB_ROOT_PASSWORD=root -e MARIADB_DATABASE=stocca -p 33079:3306 mariadb:11
DATABASE_URL=mysql://root:root@localhost:33079/stocca bun run db:migrate
TEST_DATABASE_URL=mysql://root:root@localhost:33079/stocca bunx vitest run bookings.integration
```

---

## 🇬🇧 | English

### 🛠️ Introduction

**stocca** is an inventory system for an IT department's consumables: cables, adapters, mice, toner and the like. Stock is kept per item and warehouse and booked by barcode, with a hand scanner or a phone camera.

The functional specification (in German) is in [`docs/SPEC.md`](docs/SPEC.md).

### ✨ Features

- **Items:** a global catalog with category, unit, manufacturer, supplier, order link and image. Items are deactivated, never deleted.
- **Warehouses and roles:** several warehouses with the roles manager, staff and reader. Every user is a reader automatically. Admins are managers everywhere.
- **Scanning:** the *Scan* page works with a hand scanner (keyboard input) and a phone camera. Withdrawal or receipt mode; the same code raises the quantity, another item books the previous one.
- **Bookings:** withdrawal, receipt, transfer, initial stock, correction/stocktaking and reversal. The journal can be filtered. Negative stock is allowed with a warning.
- **Reordering:** minimum stock per warehouse, a reorder list, an "ordered" mark and a daily email to the managers.
- **Labels:** Code128 labels as PDF, on an A4 sheet (default: Avery 3474, 3 × 8) with a start position or as single labels.
- **Export:** stock and bookings as CSV (semicolon, UTF-8, for Excel).

### 🔧 Setup after the first start

Sign in as `admin` and check **Settings**:

1. **Items & bookings:** barcode prefix (default `IT-`) and the undo window for staff. A new prefix applies only to new items.
2. **Labels:** sizes of the sheet and the single label. *Test sheet* prints a PDF with frames so you can check the sizes on your printer. Print at "Actual size" (100 %).
3. **Notifications and Email server:** time of the daily email and the SMTP server. A test email checks the connection. The email goes to the managers of a warehouse who have an email address; each user can turn it off in the user menu.

Then create categories and warehouses. The setting *Create warehouses* controls who may create them (default: operator).

### ⚙️ Installation

Requires [Bun](https://bun.sh) (package manager) and Node.js 22 or newer (runtime).

```bash
git clone https://github.com/jqnn/stocca
cd stocca
bun install
cp .env.example .env   # set AUTH_SECRET, DATABASE_URL and ADMIN_PASSWORD
bun run db:migrate
bun run db:seed
bun run dev
```

The environment variables, database commands and Docker setup are the same as in the German section above. `.env.example` describes every variable. Two of them matter for the inventory features:

- `TZ` sets the server time zone. The daily email time, journal dates and CSV exports use it. Compose defaults to `Europe/Berlin`.
- `NODE_EXTRA_CA_CERTS` points to a PEM file with extra root certificates, for example when the SMTP server uses a certificate from an internal CA.

The running server sends the daily email itself; no cron job is needed.

The booking integration test runs against a real MariaDB with the migrations applied and is skipped without `TEST_DATABASE_URL`. It creates test data and does not remove it, so use a throwaway database only (commands in the German section).

> **Phone scanning needs HTTPS.** Browsers only allow camera access in a secure context, so run stocca behind a reverse proxy with HTTPS. The proxy must also overwrite `X-Forwarded-For` / `X-Real-IP`, because the login and request limits read the client IP from them.
