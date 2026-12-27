# Quizi

Eigene Quizze auf deinem PC, eine Alternative zu Kahoot. Alle spielen mit dem Handy mit, ohne App und ohne Konto. Sie kommen per Link oder QR-Code dazu, auch von außerhalb deines WLANs.

**[Zur Download-Seite](https://tobiaqdr.github.io/Quizi/)** · [Direkt herunterladen](https://github.com/TobiaQDR/Quizi/releases/latest/download/Quizi-Setup.exe) · [Alle Versionen](https://github.com/TobiaQDR/Quizi/releases)

<picture>
  <source srcset="docs/host-dark.png" media="(prefers-color-scheme: dark)">
  <img src="docs/host-light.png" alt="Ergebnis einer Umfrage auf dem großen Bildschirm">
</picture>

- Zehn Typen: Single und Multiple Choice, Wahr oder falsch, Reihenfolge, Schätzfrage, Antwort eintippen, Pin setzen, Umfrage, Wortwolke und Info-Folie
- Bilder, GIFs, Videos, YouTube und Musik
- Statistik nach der Siegerehrung: wer am schnellsten, am langsamsten, am treffsichersten oder am häufigsten daneben war, dazu Fotofinish, Seelenverwandte und mehr
- Import öffentlicher Kahoots per Link
- Helles und dunkles Design

## Installieren

Quizi läuft unter Windows 10 und 11 (64 Bit). `Quizi-Setup.exe` herunterladen und doppelklicken, Admin-Rechte sind nicht nötig. Warnt Windows vor einer unbekannten App: „Weitere Informationen“, dann „Trotzdem ausführen“. Quizi ist nicht signiert.

Für ein Update die neue Version einfach darüber installieren, die Quizze bleiben.

Beim Deinstallieren fragt Quizi, ob auch Quizze und Einstellungen gelöscht werden sollen. Bei „Nein“ sind sie nach einer Neuinstallation wieder da.

## Benutzen

Quizi über das Startmenü öffnen. Das App-Fenster ist Edge ohne Adressleiste; ohne Edge öffnet sich der Standardbrowser. Mit dem letzten Fenster beendet sich das Programm, mitten im Spiel erst nach 30 Minuten.

**Quizze weitergeben:** „Exportieren“ erzeugt eine `.quiz`-Datei, ein Doppelklick importiert sie.

**Backup:** den Ordner `%APPDATA%\Quizi\quizzes` kopieren. Er liegt getrennt vom Programm.

**Bei Problemen:** Das Protokoll steht in `%APPDATA%\Quizi\quizi.log`.

### Statistik

Nach der Siegerehrung führt „Statistik“ mit Musik Seite für Seite durch die Auswertung. Der Tonknopf schaltet sie stumm. Den Umfang legst du in der Lobby fest:

- **Ohne:** keine Statistik, auch nicht auf den Handys
- **Klein:** Verlauf, Tempo, Treffer, Serien, Auf- und Abstieg, schwerste und leichteste Frage, Tabelle
- **Mittel:** zusätzlich Fotofinish, Schnellschuss, Einzelkämpfer, Seelenverwandte und der beliebteste Irrtum
- **Groß:** alles, was das Spiel hergibt

Seiten ohne Aussage fallen weg, zum Beispiel wenn alle gleichauf liegen.

### Hell und dunkel

Quizi folgt der Einstellung des Geräts, auch auf den Handys. Für den PC lässt sich das Design in der Übersicht unter „…“, „Einstellungen“ fest wählen, zum Beispiel hell für den Beamer.

### Bilder- und GIF-Suche

In der Übersicht unter „…“, „Einstellungen“ einschalten. Beide Dienste sind kostenlos, brauchen aber einen eigenen Schlüssel. Er liegt in `%APPDATA%\Quizi\settings.json` und wird weder exportiert noch mitgepackt.

- **Pixabay:** Gewählte Bilder werden heruntergeladen und liegen danach im Quiz.
- **KLIPY:** verbietet das Speichern und Weiterleiten. Im Quiz steht deshalb nur die Adresse, und jedes Gerät lädt das GIF beim Spielen direkt von dort.

## Punkte

Alle Regeln stehen in `server/scoring.ts`.

| Typ | Regel |
|---|---|
| Single Choice, Wahr/Falsch | `round((1 − Zeit / Zeitlimit / 2) × 1000)`, unter 0,5 s volle Punkte |
| Multiple Choice | wie Single Choice, nur wenn genau alle richtigen ausgewählt sind |
| Reihenfolge | wie Single Choice, nur wenn alles stimmt |
| Antwort eintippen | wie Single Choice; Schreibweise egal, ab 5 Zeichen ein Tippfehler erlaubt, ab 10 zwei, Zahlen müssen stimmen |
| Pin setzen | wie Single Choice, wenn der Pin im markierten Bereich liegt |
| Umfrage, Wortwolke | keine Punkte, die Serie bleibt bestehen; danach keine Rangliste |
| Info-Folie | keine Punkte, zählt nicht als Frage |
| Schätzfrage | 80 % Genauigkeit, 20 % Geschwindigkeit, außerhalb der Toleranz 0 |

„Doppelt“ verdoppelt, „Keine“ ergibt 0. Sind bei Single Choice mehrere Antworten richtig, genügt eine davon. Anders als bei Kahoot gibt Multiple Choice keine Teilpunkte. Kahoot veröffentlicht nicht jede Einzelheit. Angenommen sind: die 0,5-Sekunden-Regel, der lineare Verlauf der Schätzgenauigkeit und die Reihenfolge-Regel.

## Entwickeln

Benötigt Node 24 oder neuer.

```
npm install
npm run build
npm start
```

`Quiz starten.bat` startet den aktuellen Stand per Doppelklick im Browser.

| Befehl | Zweck |
|---|---|
| `npm run build` | Oberflächen und Server bauen; nach jeder Änderung nötig |
| `npm run check`, `npm test` | Typen und Tests |
| `node scripts/e2e.ts` | Durchlauf im echten Browser (Edge) |
| `node scripts/e2e-types.ts` | Antwort eintippen, Pin setzen, Umfrage, Wortwolke und Info-Folie im Browser |
| `node scripts/e2e-stats.ts` | Statistik nach der Siegerehrung mit zwölf Spielern |
| `node scripts/e2e-search.ts` | Bilder- und GIF-Suche mit nachgebauten Diensten |
| `node scripts/e2e-app.ts` | App-Fenster, Beenden, Doppelklick auf `.quiz` |
| `node scripts/e2e-wlan.ts` | Wechsel vom Tunnel ins WLAN |
| `npm run loadtest` | 50 Spieler über den Tunnel (`-- --transport polling`, `-- --local`) |
| `node scripts/avatars.ts` | Spielerbilder aus `shared/avatars.ts` neu zusammenstellen |
| `node scripts/icon.ts` | Icon-Dateien nach einer Änderung an `web/common/icon.svg` neu erzeugen |

Zwei getrennte Server: Port 3000 (Bibliothek, Editor, Spielleitung) nimmt nur Anfragen von diesem PC an. Port 3001 (Mitspielen) ist über den Tunnel und auf Wunsch im WLAN erreichbar. Neue Funktionen für die Spielleitung gehören deshalb nie auf Port 3001.

### Neue Version veröffentlichen

1. `version` in `package.json` erhöhen.
2. `npm run package` erzeugt `release/Quizi-Setup.exe`.
3. Auf GitHub ein Release mit dem Tag `v<Version>` anlegen und die Datei unter genau diesem Namen anhängen. Die Download-Seite (`docs/`) verlinkt immer das neueste Release.

Bis Version 1.1 hieß das Programm MeinQuiz. Alte Quizze ziehen beim ersten Start von `%APPDATA%\MeinQuiz` nach `%APPDATA%\Quizi` um.
