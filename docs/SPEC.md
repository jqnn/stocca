# stocca – Spezifikation

Lagersystem für **Verbrauchsmaterial** der IT-Abteilung (Kabel, Adapter, Mäuse, Toner, …).
Keine Seriennummern, kein Asset-Management: Bestand ist eine Menge pro Artikel und Lager.

Stand: 2026-12-13, Ergebnis der Anforderungsklärung.

---

## 1. Technik & Betrieb

- Stack wie **tasca** (`origin/main`): Next.js 15, tRPC, Prisma, **Better Auth**, **MySQL**, numerische IDs.
- Betrieb wie tasca: Docker-Image, `docker-compose.yml` mit MySQL, `docker-entrypoint.sh` führt Migrationen aus, Konfiguration über `.env`.
- Läuft **hinter dem Reverse Proxy mit HTTPS**. Das ist Pflicht, weil die Handykamera nur in einem sicheren Kontext freigegeben wird. Diensthandys sind im internen WLAN und vertrauen der internen CA.
- Sprachen: **Deutsch (Standard) und Englisch**, i18n-Setup wie in tasca.

## 2. Authentifizierung & Benutzer (aus tasca übernehmen)

- Better Auth mit eigenem **Credentials-Plugin** (Benutzername und Passwort, kein E-Mail-Login, kein GitHub).
- Anmeldemethoden **LOCAL / AD / LDAP** als `AuthMethod`, vom Admin verwaltet.
- Automatisches Anlegen von Benutzern beim ersten Login über das Verzeichnis, periodischer Verzeichnis-Sync.
- Benutzer werden **deaktiviert statt gelöscht** (`active`).
- Begrenzung für Logins und Anfragen, vom Admin einstellbar.
- Audit-Log, `Setting`-Tabelle (Key/Value, validiert per zod-Schema).
- `email` am Benutzer optional (lokal: vom Admin gepflegt, LDAP/AD: aus `mail`).
- **Demo-Modus** wie in tasca (`DEMO=true`): Beispieldaten, periodischer Reset, Anmeldung per Klick; Artikelfotos/-links, E-Mail, AD/LDAP, Anfragebegrenzung und die Demokonten sind gesperrt.
- **Nicht übernommen:** Teams, Team-Rollen, Team-Einladungen, Avatar-Upload.
- **Persönliche API-Keys und REST-API** (`/api/v1`, siehe [API.md](API.md)): Schlüssel handeln mit den Rechten ihres Benutzers, optional nur lesend und mit Ablaufdatum; der Admin schaltet die API ein und sieht und widerruft alle Schlüssel.

### Globale Rollen

| Rolle | Rechte |
|---|---|
| **ADMINISTRATOR** | Einstellungen, Benutzer, Anmeldemethoden, SMTP, Etikettenformate. In **jedem Lager automatisch Verwalter**. |
| **OPERATOR** | Artikelkatalog und Kategorien pflegen, Lager anlegen (Standard der Einstellung „Lager anlegen ab Rolle“) |
| **USER** | Basisrolle |

## 3. Lager & Lagerrollen

- Es gibt **mehrere Lager** (z. B. Hauptlager, Standort Süd, Serverraum).
- Lagerrollen mit Rangfolge, Prüfung über `assertWarehouseRole(ctx, lagerId, minRole)` nach dem Muster von `assertTeamRole` in tasca:

| Lagerrolle | darf |
|---|---|
| **Verwalter** | Mitglieder und Rollen verwalten, Mindestbestände, Inventur/Korrektur, Storno, Lager bearbeiten und archivieren |
| **Mitarbeiter** | scannen, ein-, aus- und umbuchen |
| **Leser** | Bestände und Buchungen ansehen |

- **Jeder Benutzer ist automatisch Leser in jedem Lager.** Das ist implizit: Ohne Mitgliedseintrag gilt Leser. Die Mitgliedstabelle enthält nur Hochstufungen.
- Verwalter setzen die Rollen direkt, ohne Einladungen.
- Der **letzte Verwalter** eines Lagers kann sich nicht selbst herabstufen.
- Lager werden **archiviert statt gelöscht**. Das geht nur, wenn alle Bestände 0 sind. Danach werden keine Buchungen mehr angenommen, die Historie bleibt.

## 4. Artikelkatalog (global)

Ein gemeinsamer Katalog für alle Lager. Der Bestand wird pro Artikel und Lager geführt.

| Feld | Pflicht | Anmerkung |
|---|---|---|
| Code | automatisch | `Präfix` + fortlaufende Nummer, beim Anlegen fest gespeichert, **unveränderlich** |
| Name | ✔ | |
| Kategorie | ✔ | **flache Liste**, gepflegt von OPERATOR+ |
| Einheit | ✔ | Stück (Standard), Packung, Rolle, Meter. Nur eine Bezeichnung, **keine Umrechnung** |
| Beschreibung | – | |
| Hersteller, Herstellernummer | – | |
| Lieferant, Bestelllink | – | Freitext bzw. URL, keine Bestellabwicklung |
| Bild | – | ein Foto, als verkleinerte Data-URL in der DB (wie der Avatar in tasca) |
| aktiv | automatisch | **deaktivieren statt löschen**, auch mit Restbestand möglich, reaktivierbar |

- Katalogpflege durch **OPERATOR+**.
- Deaktivierte Artikel erscheinen nicht in Scan und Nachbestellliste. Ein Scan meldet „Artikel deaktiviert“.

**Pro Artikel und Lager:** Bestand (aus Buchungen berechnet), Mindestbestand (setzt der Verwalter), Lagerplatz (**Freitext**, z. B. „Regal 3, Fach B“), Bestellstatus.

## 5. Barcodes & Etiketten

- Nur **eigene Etiketten**, keine Hersteller-EANs. Code128 mit Code in Klarschrift, Artikelname, optional Lagerplatz. Kein Lager-Bezug, das Etikett gilt in jedem Lager.
- **Präfix** in den Admin-Einstellungen. Eine Änderung gilt **nur für neue Artikel**.
- Druck als **PDF**. Zwei vorgegebene Formate, die Admins anpassen können:
  - A4-Etikettenbogen (Standard Avery Zweckform 3474, 70 × 37 mm, 24 pro Blatt) mit einstellbarer Startposition
  - Einzeletikett für Etikettendrucker, Druck über den Systemtreiber
- Button „Etikett drucken“ direkt nach dem Anlegen, Sammeldruck aus der Artikelliste, Filter „Etikett noch nicht gedruckt“.
- Kein Direktdruck über ZPL oder Netzwerk.

## 6. Buchungen

Der Bestand wird **nie direkt überschrieben**. Jede Änderung ist eine Buchung mit Benutzer, Zeitpunkt, Lager, Artikel, Menge und **optionalem Kommentar**.

| Art | Lagerrolle | Wirkung |
|---|---|---|
| Entnahme | Mitarbeiter+ | −n |
| Wareneingang | Mitarbeiter+ | +n (schließt einen offenen Bestellstatus ab) |
| Umbuchung | Mitarbeiter+ in Quell- **und** Ziellager | −n in A, +n in B, als ein Vorgang |
| Anfangsbestand | Mitarbeiter+ | +n, bei der Erst-Inventur |
| Korrektur/Inventur | Verwalter | „Gezählt: x“, das System bucht die Differenz, **Kommentar Pflicht** |
| Storno | Verwalter immer; Mitarbeiter bei **eigenen** Buchungen innerhalb von *n* Minuten | Gegenbuchung, nichts wird gelöscht |

- Das Storno-Fenster für Mitarbeiter stellt der Admin ein. `0` bedeutet aus.
- **Empfänger und Ticket:** Entnahmen haben optional einen Empfänger (Benutzer aus der Liste oder Freitext, z. B. eine Abteilung) und eine Ticketnummer. Das Journal durchsucht Empfänger, Ticket und Kommentar.
- **Negativer Bestand ist erlaubt**, wird aber mit Warnung und roter Markierung angezeigt.

## 7. Scan-Ansicht

Für USB- oder Bluetooth-Scanner (Tastatureingabe, immer fokussiertes Feld) und die Handykamera im Browser (z. B. ZXing).

1. **Aktives Lager** wird pro Benutzer gespeichert. Zur Auswahl stehen nur Lager mit Rolle Mitarbeiter+.
2. **Modus** `Entnahme` (Standard) oder `Wareneingang`, optisch klar unterschieden (rot/grün).
3. **Scan** zeigt die Artikelkarte (Name, Lagerplatz, Bestand) mit **Menge 1**. Ein erneuter Scan desselben Codes erhöht die Menge um 1. Die Menge lässt sich auch eintippen, dazu gibt es ein optionales Kommentarfeld.
4. **Buchen** mit Enter oder Button, oder **automatisch, wenn ein anderer Artikel gescannt wird**.
5. **Rückmeldung** wie „3× HDMI-Kabel entnommen, Bestand 9“ mit **Rückgängig**, solange das Storno-Fenster offen ist. Warnung bei Unterschreitung des Mindestbestands oder negativem Bestand.
6. **Unbekannter Code** zeigt eine Fehlermeldung. OPERATOR+ bekommen zusätzlich „Artikel mit diesem Code anlegen“.

7. **Empfänger und Ticket** stehen im Entnahme-Modus oben und bleiben für mehrere Scans gesetzt, bis man sie zurücksetzt.
8. **Sets:** Der Code eines Sets (`SET-00001`) bucht alle Artikel des Sets auf einmal.

Umbuchungen gibt es nur auf der Artikelseite, nicht in der Scan-Ansicht.

## 7a. Inventur per Scan

- Ein Verwalter startet eine Inventur für ein Lager; pro Lager ist höchstens eine offen.
- Mitarbeiter scannen und zählen (Menge setzen oder addieren). Zu jeder Zählung wird der Bestand in diesem Moment gemerkt.
- Beim Abschluss (Verwalter, Kommentar Pflicht) bucht stocca je Artikel `gezählt − Bestand bei Zählung` als Korrektur. Buchungen zwischen Zählung und Abschluss bleiben so erhalten. Optional werden nicht gezählte Artikel auf 0 gesetzt.

## 7b. Sets

- Ein Set (z. B. „Arbeitsplatz-Set“) ist eine Liste von Artikeln mit Stückzahl und hat einen eigenen Barcode `SET-xxxxx`. Gepflegt von OPERATOR+.
- Entnahme oder Zugang eines Sets erzeugt eine Buchung pro Artikel; die Seite zeigt, wie viele komplette Sets je Lager verfügbar sind.

## 7c. Reservierungen

- Für geplante Rollouts: Titel, Lager, Empfänger, Ticket, Fälligkeitsdatum und Artikel (auch über Sets). Anlegen und Ausgeben ab Mitarbeiter.
- Reservierte Mengen zählen weiter zum Bestand, sind aber nicht mehr verfügbar. Entnahmen bleiben erlaubt und warnen, wenn sie Reserviertes angreifen.
- **Ausgeben** bucht die ganze Reservierung als Entnahmen auf einmal; Stornieren gibt die Mengen frei.

## 8. Mindestbestand, Bestellstatus & Benachrichtigung

- **Nachbestellliste** pro Lager: Artikel, deren **verfügbarer** Bestand (Bestand − reserviert) unter dem Mindestbestand liegt.
- **Zielbestand** (optional, mindestens der Mindestbestand): Die Liste schlägt `Zielbestand − verfügbar` als Bestellmenge vor (ohne Zielbestand: bis zum Mindestbestand).
- **Bestellstatus**: Ein Artikel lässt sich pro Lager als „bestellt“ markieren, mit Menge, Datum und Benutzer. Er gilt dann nicht mehr als dringend. Der Wareneingang schließt den Status ab.
- **E-Mail**: eine **tägliche Zusammenfassung** zu einer einstellbaren Uhrzeit (Standard 07:00) an die **Verwalter des Lagers**, die eine E-Mail-Adresse haben. Gemeint sind die ausdrücklich eingetragenen Verwalter; Administratoren, die nur implizit Verwalter sind, bekommen die Mail nicht. Enthalten sind nur Artikel unter Mindestbestand, die **nicht** als bestellt markiert sind. An leeren Tagen geht keine Mail raus.
- Jeder Benutzer kann die Mail in seinen eigenen Einstellungen abbestellen.
- **SMTP** wird im Admin-Bereich eingerichtet (Host, Port, TLS, Benutzer, Passwort, Absender), mit Button für eine Testmail. Das Passwort wird gespeichert wie das LDAP-Bind-Passwort.
- Versand über den periodischen Hintergrundjob (wie `maintenance.ts` bzw. Verzeichnis-Sync in tasca).
- **Webhooks** (Admin): Ereignisse wie Buchung, Unterschreitung des Mindestbestands, täglicher Bericht, Inventur und Reservierungen gehen an Microsoft Teams (Adaptive Card), Slack oder als signiertes JSON an eigene Dienste, optional nur für ein Lager. In der Demo gesperrt. Details in [API.md](API.md).

## 9. Übersichten

| Ansicht | Inhalt |
|---|---|
| Dashboard | pro zugänglichem Lager: Artikel unter Mindestbestand, negative Bestände, offene Bestellungen, letzte Buchungen |
| Bestandsliste | Artikel × Lager, Suche, Filter nach Kategorie, „unter Mindestbestand“ und „negativ“ |
| Artikelseite | Stammdaten, Bestand in allen Lagern, Buchungshistorie, Umbuchung |
| Buchungsjournal | alle Buchungen, Filter nach Lager, Artikel, Benutzer, Buchungsart und Zeitraum |
| Nachbestellliste | pro Lager, mit Bestellstatus |
| CSV-Export | aus Bestandsliste und Journal |

**Audit-Log und Buchungsjournal sind getrennt.** Das Journal enthält die Bestandsbewegungen. Das Audit-Log enthält Verwaltungsvorgänge: Rollen, Artikel bearbeitet oder deaktiviert, Einstellungen, Präfix, Lager angelegt oder archiviert, Benutzer.

## 10. Ersteinrichtung

Kein Import. Die **Erst-Inventur** läuft am PC: Artikel über das normale Formular anlegen, die gezählte Menge pro Lager als **Anfangsbestand** buchen, das Etikett direkt drucken (oder per Sammeldruck) und kleben.

## 11. Admin-Einstellungen (zusätzlich zu tasca)

| Einstellung | Standard |
|---|---|
| Barcode-Präfix | z. B. `IT-` |
| Lager anlegen ab Rolle | OPERATOR |
| Storno-Fenster für Mitarbeiter (Minuten, 0 = aus) | z. B. 10 |
| Uhrzeit der täglichen Zusammenfassung | 07:00 |
| REST-API eingeschaltet / Anfragen pro Minute und Schlüssel | aus / 120 |
| SMTP-Konfiguration | – |
| Etikettenformate (A4-Bogen, Einzeletikett) | Avery 3474 / – |

## 12. Bewusst nicht enthalten

Seriennummern und Asset-Management · Hersteller-EANs als Alias · Lagerplätze als eigene Objekte · Bestellabwicklung mit Lieferanten und Preisen · Einheiten-Umrechnung · Kategorie-Hierarchie · Diagramme und Verbrauchsstatistik · Direktdruck per ZPL · Self-Service für Nicht-IT-Mitarbeitende · CSV-Import
