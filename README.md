# stocca

## 🇩🇪 | Deutsch

### 🛠️ Einführung

**stocca** ist ein Lagersystem für das Verbrauchsmaterial einer IT-Abteilung: Kabel, Adapter, Mäuse, Toner und Ähnliches. Bestände werden pro Artikel und Lager geführt und per Barcode gebucht, mit Handscanner oder Handykamera.

Die fachliche Spezifikation steht in [`docs/SPEC.md`](docs/SPEC.md).

### ⚙️ Installation

```bash
git clone https://github.com/jqnn/stocca
cd stocca
npm install
cp .env.example .env   # AUTH_SECRET, DATABASE_URL und ADMIN_PASSWORD setzen
npm run db:migrate
npm run db:seed
npm run dev
```

#### 🧾 Umgebungsvariablen

| **Variable**       | **Pflicht**  | Beschreibung                                                                                                   | Beispiel                                   |
|--------------------|:------------:|----------------------------------------------------------------------------------------------------------------|--------------------------------------------|
| `AUTH_SECRET`      |      ✅      | Schlüssel zum Signieren der Session-Cookies. Erzeugen mit `openssl rand -base64 32`.                            | `kq7…` (zufällig, 32+ Bytes)               |
| `DATABASE_URL`     |      ✅      | Verbindung zur MySQL/MariaDB-Datenbank (Sonderzeichen im Passwort URL-kodieren).                               | `mysql://user:passwort@host:port/stocca`   |
| `AUTH_URL`         |      ❌      | Öffentliche Basis-URL von stocca. In Produktion empfohlen.                                                      | `https://stocca.example.com`               |
| `AUTH_TRUST_HOST`  |      ❌      | `X-Forwarded-*`-Headern eines Reverse Proxys vertrauen.                                                         | `true`                                     |
| `ADMIN_PASSWORD`   |      ❌      | Passwort des Kontos `admin`. Beim ersten Start nötig, um es anzulegen; wenn gesetzt, bei jedem Start zurückgesetzt. | `sehr_sicheres_passwort`               |
| `MARIADB_PASSWORD` | ✅ (Compose) | Nur für `docker-compose.yml`: Passwort des MariaDB-Benutzers, daraus wird `DATABASE_URL` gebaut.               | Ausgabe von `openssl rand -hex 24`         |

#### 🗄️ Datenbankschema & Migrationen

| Befehl                | Zweck                                                                                       |
|-----------------------|---------------------------------------------------------------------------------------------|
| `npm run db:migrate`  | Ausstehende Migrationen anwenden (`prisma migrate deploy`). Für Produktion geeignet.        |
| `npm run db:generate` | Nach einer Änderung an `prisma/schema.prisma` eine neue Migration erzeugen. Nur Entwicklung. |
| `npm run db:seed`     | Lokale Anmeldemethode und Konto `admin` anlegen.                                            |

#### 🐳 Docker

```bash
cp .env.example .env   # AUTH_SECRET, MARIADB_PASSWORD, ADMIN_PASSWORD (und AUTH_URL) setzen
docker compose up -d
```

Bei jedem Start wendet der Container ausstehende Migrationen an, führt den Seed aus und startet dann `node server.js`. Mit `SKIP_MIGRATIONS=true` bzw. `SKIP_SEED=true` lässt sich ein Schritt überspringen.

> **HTTPS ist Pflicht für das Scannen mit dem Handy.** Browser geben die Kamera nur in einem sicheren Kontext frei. Betreibe stocca deshalb hinter einem Reverse Proxy mit HTTPS. Der Proxy muss außerdem `X-Forwarded-For` / `X-Real-IP` überschreiben, weil die Anmelde- und Anfragebegrenzung die Client-IP daraus liest.

---

## 🇬🇧 | English

### 🛠️ Introduction

**stocca** is an inventory system for an IT department's consumables: cables, adapters, mice, toner and the like. Stock is kept per item and warehouse and booked by barcode, with a hand scanner or a phone camera.

The functional specification (in German) is in [`docs/SPEC.md`](docs/SPEC.md).

### ⚙️ Installation

```bash
git clone https://github.com/jqnn/stocca
cd stocca
npm install
cp .env.example .env   # set AUTH_SECRET, DATABASE_URL and ADMIN_PASSWORD
npm run db:migrate
npm run db:seed
npm run dev
```

The environment variables, database commands and Docker setup are the same as in the German section above. `.env.example` describes every variable.

> **Phone scanning needs HTTPS.** Browsers only allow camera access in a secure context, so run stocca behind a reverse proxy with HTTPS. The proxy must also overwrite `X-Forwarded-For` / `X-Real-IP`, because the login and request limits read the client IP from them.
