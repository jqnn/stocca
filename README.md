# stocca

## 🇩🇪 | Deutsch

### 🛠️ Einführung

**stocca** ist ein Lagersystem für das Verbrauchsmaterial einer IT-Abteilung: Kabel, Adapter, Mäuse, Toner und Ähnliches. Bestände werden pro Artikel und Lager geführt und per Barcode gebucht, mit Handscanner oder Handykamera.

Die fachliche Spezifikation steht in [`docs/SPEC.md`](docs/SPEC.md).

🚀 **Demo:** [stocca.alytic.de](https://stocca.alytic.de) (Anmeldung per Klick, die Daten werden regelmäßig zurückgesetzt)

### ✨ Funktionen

- **Artikel:** globaler Katalog mit Kategorie, Einheit, Hersteller, Lieferant, Bestelllink und Bild. Artikel werden deaktiviert, nicht gelöscht.
- **Lager und Rollen:** mehrere Lager mit den Rollen Verwalter, Mitarbeiter und Leser. Jeder Benutzer ist automatisch Leser. Administratoren sind überall Verwalter.
- **Scannen:** Seite *Scannen* für Handscanner (Tastatureingabe) und Handykamera. Modus Entnahme oder Zugang; derselbe Code erhöht die Menge, ein anderer Artikel bucht den vorherigen.
- **Buchungen:** Entnahme, Zugang, Umbuchung, Anfangsbestand, Korrektur/Inventur und Storno. Das Journal ist filterbar. Negativer Bestand ist mit Warnung erlaubt.
- **Nachbestellung:** Mindestbestand pro Lager, Nachbestellliste, Markierung „bestellt“ und eine tägliche E-Mail an die Verwalter.
- **Etiketten:** Code128-Etiketten als PDF, als A4-Bogen (Standard: Avery 3474, 3 × 8) mit Startposition oder als Einzeletikett.
- **Export:** Bestand und Buchungen als CSV (Semikolon, UTF-8, für Excel).
- **Empfänger und Ticket:** Entnahmen mit Empfänger (Benutzer oder Freitext) und Ticketnummer, im Journal durchsuchbar.
- **Inventur per Scan:** Lager zählen mit dem Scanner, Differenzen werden beim Abschluss gebucht.
- **Sets:** mehrere Artikel unter einem Barcode (`SET-…`), z. B. ein Arbeitsplatz-Set, mit einem Scan gebucht.
- **Reservierungen:** Material für geplante Rollouts zurücklegen und später in einem Schritt ausgeben.
- **Zielbestand:** die Nachbestellliste schlägt eine Bestellmenge vor.
- **Webhooks:** Benachrichtigungen an Microsoft Teams, Slack oder eigene Dienste.
- **REST-API:** persönliche API-Schlüssel, siehe [docs/API.md](docs/API.md).

### 🔧 Einrichtung nach dem ersten Start

Beim Start wendet stocca ausstehende Migrationen automatisch an und legt so beim ersten Start alle Tabellen an. stocca richtet nur eine leere Datenbank ein; enthält sie schon fremde Tabellen, wird nichts migriert.

Solange es noch keinen Benutzer gibt, leitet stocca auf die Seite **`/setup`** weiter. Dort legt man das erste Administratorkonto an (Benutzername, Passwort und optional E-Mail) und ist danach angemeldet. Im Demo-Modus entfällt das: die Demodaten werden beim Start geladen, und man landet direkt auf der Anmeldeseite.

Sobald ein Benutzer existiert, ist `/setup` dauerhaft geschlossen. Bis dahin ist die Seite für jeden erreichbar, der die Instanz erreicht: die Einrichtung also direkt nach dem Start abschließen.

Danach unter **Einstellungen** prüfen:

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
cp .env.example .env   # AUTH_SECRET und DATABASE_URL setzen
bun run dev            # danach http://localhost:3000/setup öffnen
```

#### 🧾 Umgebungsvariablen

| **Variable**       | **Pflicht**  | Beschreibung                                                                                                   | Beispiel                                   |
|--------------------|:------------:|----------------------------------------------------------------------------------------------------------------|--------------------------------------------|
| `AUTH_SECRET`      |      ✅      | Schlüssel zum Signieren der Session-Cookies. Erzeugen mit `openssl rand -base64 32`.                            | `kq7…` (zufällig, 32+ Bytes)               |
| `DATABASE_URL`     |      ✅      | Verbindung zur MySQL/MariaDB-Datenbank (Sonderzeichen im Passwort URL-kodieren).                               | `mysql://user:passwort@host:port/stocca`   |
| `AUTH_URL`         |      ❌      | Öffentliche Basis-URL von stocca. In Produktion empfohlen.                                                      | `https://stocca.example.com`               |
| `AUTH_TRUST_HOST`  |      ❌      | `X-Forwarded-*`-Headern eines Reverse Proxys vertrauen.                                                         | `true`                                     |
| `ADMIN_PASSWORD`   |      ❌      | Nur mit `DEMO=true`: Passwort des Kontos `admin` der Demodaten. Sonst wird der Administrator auf `/setup` angelegt. | `admin1234`                            |
| `DEMO`             |      ❌      | Demo-Modus. ⚠️ `true` **ersetzt bei jedem Start und jedem Reset alle Daten durch Beispieldaten** – nur für öffentliche Demos! Siehe „Demo-Modus“ unten. | `false` |
| `DEMO_PASSWORD`    |      ❌      | Passwort des Kontos `demo` (nur mit `DEMO=true`).                                                               | `demo1234`                                 |
| `SKIP_MIGRATIONS`  |      ❌      | `true` startet ohne ausstehende Migrationen anzuwenden (dann unter Einstellungen → Datenbank anwenden).        | `false`                                    |
| `DB_WAIT_RETRIES`  |      ❌      | Wie oft stocca beim Start versucht, die Datenbank zu erreichen (alle 2 s).                                     | `30`                                       |
| `PRISMA_CLI`       |      ❌      | Pfad zur Prisma-CLI (`prisma/build/index.js`), mit der stocca Migrationen anwendet. Im Docker-Image gesetzt; lokal wird `node_modules/prisma` genutzt. | `/opt/prisma-cli/node_modules/prisma/build/index.js` |
| `DEMO_RESET_INTERVAL` |   ❌      | Minuten zwischen zwei automatischen Resets der Demodaten (nur mit `DEMO=true`, `0` = nur beim Start).           | `60`                                       |
| `DEMO_LOCALE`      |      ❌      | Sprache der Beispieldaten: `en-US` oder `de-DE` (nur mit `DEMO=true`).                                          | `de-DE`                                    |
| `TZ`               |      ❌      | Zeitzone des Servers. Gilt für die Uhrzeit der täglichen E-Mail, Journaldaten und CSV-Exporte. Compose-Standard: `Europe/Berlin`. | `Europe/Berlin` |
| `NODE_EXTRA_CA_CERTS` |   ❌      | PEM-Datei mit zusätzlichen Stammzertifikaten, z. B. wenn der SMTP-Server ein Zertifikat einer internen CA nutzt. | `/certs/internal-ca.pem` |
| `MARIADB_PASSWORD` | ✅ (Compose) | Nur für `docker-compose.yml`: Passwort des MariaDB-Benutzers, daraus wird `DATABASE_URL` gebaut.               | Ausgabe von `openssl rand -hex 24`         |

#### 🗄️ Datenbankschema & Migrationen

stocca wendet ausstehende Migrationen bei jedem Start automatisch an (`prisma migrate deploy`, löscht nie Daten) und wartet dafür bis zu `DB_WAIT_RETRIES` × 2 s auf die Datenbank. Mit `SKIP_MIGRATIONS=true` startet stocca ohne zu migrieren. Unter **Einstellungen → Datenbank** zeigt stocca jede Migration mit ihrem Zustand (angewendet, ausstehend, fehlgeschlagen, verändert, unbekannt), und **Integrität prüfen** vergleicht die tatsächlichen Tabellen mit `prisma/schema.prisma` (`prisma migrate diff`, nur lesend). Stehen Migrationen aus (z. B. mit `SKIP_MIGRATIONS=true`), weist die Seitenleiste Administratoren darauf hin, und sie lassen sich dort anwenden. Vor Updates eine Sicherung der Datenbank anlegen.

| Befehl                | Zweck                                                                                       |
|-----------------------|---------------------------------------------------------------------------------------------|
| `bun run db:migrate`  | Ausstehende Migrationen von der Kommandozeile anwenden (`prisma migrate deploy`).           |
| `bun run db:generate` | Nach einer Änderung an `prisma/schema.prisma` eine neue Migration erzeugen. Nur Entwicklung. |

#### 🐳 Docker

```bash
cp .env.example .env   # AUTH_SECRET, MARIADB_PASSWORD (und AUTH_URL) setzen
docker compose up -d
```

Danach `/setup` im Browser öffnen und den Administrator anlegen. Beim Start wartet der Server auf die Datenbank und wendet ausstehende Migrationen an. Nur die Migrationen, ohne den Server zu starten:

```bash
docker compose run --rm web migrate
```

Die tägliche E-Mail verschickt der laufende Server selbst; ein Cronjob ist nicht nötig.

> **HTTPS ist Pflicht für das Scannen mit dem Handy.** Browser geben die Kamera nur in einem sicheren Kontext frei. Betreibe stocca deshalb hinter einem Reverse Proxy mit HTTPS. Der Proxy muss außerdem `X-Forwarded-For` / `X-Real-IP` überschreiben, weil die Anmelde- und Anfragebegrenzung die Client-IP daraus liest.

#### 🧪 Demo-Modus

Mit `DEMO=true` läuft stocca als öffentliche Demo:

- **Beispieldaten:** eine IT-Abteilung mit drei Lagern (plus einem archivierten), Kategorien, IT-Verbrauchsmaterial und einigen Wochen Buchungen (Entnahmen, Wareneingänge, Umbuchungen, eine Inventurkorrektur und ein Storno), zwei Sets und eine offene Reservierung. Einige Bestände liegen unter dem Mindestbestand, zum Teil schon nachbestellt. Dazu die Konten `admin`, `demo` (Operator, Lagerverwalter im Hauptlager) und drei Beispiel-Kolleg/innen ohne Anmeldung. Die Sprache wird über `DEMO_LOCALE` gesetzt.
- **Einrichtung:** beim Start werden die Migrationen angewendet und die Demodaten geladen; man landet direkt auf der Anmeldeseite, ohne `/setup`.
- **Automatischer Reset:** alle Daten werden bei jedem Start und alle `DEMO_RESET_INTERVAL` Minuten ersetzt (nur, wenn keine Migration aussteht) (an der Uhrzeit ausgerichtet, z. B. zu jeder vollen Stunde). Konten, Lager und Artikel behalten ihre IDs, Besucher bleiben also angemeldet. Verzeichnis-Sync, Audit-Aufräumen und die tägliche E-Mail laufen in der Demo nicht.
- **Anmeldung per Klick:** die Login-Seite zeigt die Konten `demo` und `admin` mit Passwort. In der Seitenleiste läuft ein Countdown bis zum nächsten Reset.
- **Gesperrt**, weil Besucher es missbrauchen könnten:
  - Artikelfotos und Bestelllinks hinzufügen (wären für alle Besucher sichtbar); die Bestelllinks der Beispieldaten bleiben.
  - E-Mail: SMTP-Einstellungen und Testmail (sonst könnte der Server Mails an beliebige Adressen schicken).
  - AD-/LDAP-Anbindungen anlegen (sonst könnten Besucher den Server beliebige Hosts ansprechen lassen).
  - Anfragebegrenzung ändern (schützt die Demo vor ihren eigenen Besuchern).
  - API-Schlüssel anlegen, die REST-API einschalten und Webhooks einrichten (sonst könnte der Server beliebige URLs aufrufen).
  - Die Konten `admin` und `demo` deaktivieren oder ihre Rolle bzw. E-Mail-Adresse ändern.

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

🚀 **Demo:** [stocca.alytic.de](https://stocca.alytic.de) (one-click sign-in, the data is reset regularly)

### ✨ Features

- **Items:** a global catalog with category, unit, manufacturer, supplier, order link and image. Items are deactivated, never deleted.
- **Warehouses and roles:** several warehouses with the roles manager, staff and reader. Every user is a reader automatically. Admins are managers everywhere.
- **Scanning:** the *Scan* page works with a hand scanner (keyboard input) and a phone camera. Withdrawal or receipt mode; the same code raises the quantity, another item books the previous one.
- **Bookings:** withdrawal, receipt, transfer, initial stock, correction/stocktaking and reversal. The journal can be filtered. Negative stock is allowed with a warning.
- **Reordering:** minimum stock per warehouse, a reorder list, an "ordered" mark and a daily email to the managers.
- **Labels:** Code128 labels as PDF, on an A4 sheet (default: Avery 3474, 3 × 8) with a start position or as single labels.
- **Export:** stock and bookings as CSV (semicolon, UTF-8, for Excel).
- **Recipient and ticket:** withdrawals record a recipient (user or free text) and a ticket number, searchable in the journal.
- **Stocktaking by scan:** count a warehouse with the scanner; differences are booked on completion.
- **Kits:** several items under one barcode (`SET-…`), e.g. a workstation kit, booked with one scan.
- **Reservations:** set stock aside for planned rollouts and issue it in one step later.
- **Target stock:** the reorder list suggests an order quantity.
- **Webhooks:** notifications to Microsoft Teams, Slack or your own services.
- **REST API:** personal API keys, see [docs/API.md](docs/API.md).

### 🔧 Setup after the first start

On start, stocca applies pending migrations automatically, so the first start creates all tables. stocca only sets up an empty database; if it already has other tables, nothing is migrated.

While there is no user yet, stocca redirects to **`/setup`**. There you create the first administrator account (user name, password and optionally an email) and are signed in afterwards. Demo mode skips this: the demo data is loaded on start and you land on the sign-in page right away.

As soon as a user exists, `/setup` is closed for good. Until then anyone who can reach the instance can open it, so finish the setup right after the first start.

Then check **Settings**:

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
cp .env.example .env   # set AUTH_SECRET and DATABASE_URL
bun run dev            # then open http://localhost:3000/setup
```

stocca applies pending migrations on every start (`prisma migrate deploy`, never drops data) and waits up to `DB_WAIT_RETRIES` × 2 s for the database. `SKIP_MIGRATIONS=true` starts without migrating. **Settings → Database** lists every migration with its state (applied, pending, failed, modified, unknown), and **Check integrity** compares the actual tables with `prisma/schema.prisma` (`prisma migrate diff`, read-only). If migrations are pending (e.g. with `SKIP_MIGRATIONS=true`), the sidebar tells administrators and they can apply them there. Back up the database before updates. With Docker, `docker compose run --rm web migrate` only applies the migrations.

The environment variables, database commands and Docker setup are the same as in the German section above. `.env.example` describes every variable. Two of them matter for the inventory features:

- `TZ` sets the server time zone. The daily email time, journal dates and CSV exports use it. Compose defaults to `Europe/Berlin`.
- `NODE_EXTRA_CA_CERTS` points to a PEM file with extra root certificates, for example when the SMTP server uses a certificate from an internal CA.

The running server sends the daily email itself; no cron job is needed.

#### 🧪 Demo mode

With `DEMO=true`, stocca runs as a public demo. ⚠️ It **replaces all data with sample data on every start and every reset**, so use it for a public demo instance only.

| Variable              | Description                                                                          | Example    |
|-----------------------|--------------------------------------------------------------------------------------|------------|
| `DEMO`                | Turns demo mode on.                                                                  | `false`    |
| `DEMO_PASSWORD`       | Password of the `demo` account.                                                      | `demo1234` |
| `ADMIN_PASSWORD`      | Password of the `admin` account.                                                     | `admin1234`|
| `DEMO_RESET_INTERVAL` | Minutes between two automatic resets, aligned to the clock. `0` resets on start only. | `60`       |
| `DEMO_LOCALE`         | Language of the sample data: `en-US` or `de-DE`.                                     | `en-US`    |

- **Sample data:** an IT department with three warehouses (plus an archived one), categories, IT consumables and a few weeks of bookings (withdrawals, receipts, transfers, a stocktaking correction and a reversal), two kits and an open reservation. Some stock is below its minimum, part of it already reordered. The accounts are `admin`, `demo` (operator, manager of the main store) and three sample colleagues who cannot sign in.
- **Setup:** the migrations are applied and the demo data is loaded on start; you land on the sign-in page right away, without `/setup`.
- **Automatic reset:** all data is replaced on every start and every `DEMO_RESET_INTERVAL` minutes (unless a migration is pending). Accounts, warehouses and articles keep their ids, so visitors stay signed in. Directory sync, audit log cleanup and the daily email do not run.
- **One-click sign-in:** the login page shows the `demo` and `admin` accounts with their passwords. The sidebar counts down to the next reset.
- **Locked**, because visitors could misuse it:
  - adding article photos and order links (every visitor would see them); the order links of the sample data stay,
  - email: the SMTP settings and the test mail (the server could otherwise send mail to any address),
  - adding AD/LDAP connections (visitors could otherwise make the server connect to any host),
  - creating API keys, switching on the REST API and setting up webhooks (the server could otherwise call any URL),
  - changing the rate limits (they protect the demo from its own visitors),
  - deactivating the `admin` and `demo` accounts or changing their role or email address.

The booking integration test runs against a real MariaDB with the migrations applied and is skipped without `TEST_DATABASE_URL`. It creates test data and does not remove it, so use a throwaway database only (commands in the German section).

> **Phone scanning needs HTTPS.** Browsers only allow camera access in a secure context, so run stocca behind a reverse proxy with HTTPS. The proxy must also overwrite `X-Forwarded-For` / `X-Real-IP`, because the login and request limits read the client IP from them.
