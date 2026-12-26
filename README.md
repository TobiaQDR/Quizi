# Quizi

Quizabende ohne Kahoot: Das Programm läuft auf deinem PC, Mitspieler kommen per Link oder QR-Code dazu, auch von außerhalb deines WLANs.

## Benutzen

`release/Quizi-Setup.exe` installieren und Quizi über das Startmenü öffnen. Das App-Fenster ist Edge ohne Adressleiste; ohne Edge öffnet sich der Standardbrowser. Mit dem letzten Fenster beendet sich das Programm, mitten im Spiel erst nach 30 Minuten. Protokoll: `%APPDATA%\Quizi\quizi.log`.

Aus dem Projektordner startet `Quiz starten.bat` den aktuellen Stand im Browser.

Quizze liegen in `%APPDATA%\Quizi\quizzes`, getrennt vom Programm. Backup: diesen Ordner kopieren.

## Hell und dunkel

Quizi folgt der Einstellung des Geräts, auch auf den Handys. Für den PC lässt sich das Design in der Übersicht unter „…“, „Einstellungen“ fest wählen, zum Beispiel hell für den Beamer.

## Bilder- und GIF-Suche

In der Übersicht unter „…“, „Einstellungen“ einschalten. Beide Dienste sind kostenlos, brauchen aber einen eigenen Schlüssel. Er liegt in `%APPDATA%\Quizi\settings.json` und wird weder exportiert noch mitgepackt.

- **Pixabay:** Gewählte Bilder werden heruntergeladen und liegen danach im Quiz.
- **KLIPY:** verbietet das Speichern und Weiterleiten. Im Quiz steht deshalb nur die Adresse, und jedes Gerät lädt das GIF beim Spielen direkt von dort.

## An Freunde weitergeben

```
npm run package
```

erzeugt `release/Quizi-Setup.exe`. Dein Freund klickt sie doppelt an, Admin-Rechte sind nicht nötig. Ein Update ist dieselbe Datei in neu, die Quizze bleiben. Vor einer Weitergabe `version` in `package.json` erhöhen. Einzelne Quizze verschickst du über „Exportieren“ als `.quiz`-Datei; ein Doppelklick importiert sie.

Bis Version 1.1 hieß das Programm MeinQuiz. Alte Quizze ziehen beim ersten Start von `%APPDATA%\MeinQuiz` nach `%APPDATA%\Quizi` um.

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

| Befehl | Zweck |
|---|---|
| `npm run build` | Oberflächen und Server bauen; nach jeder Änderung nötig |
| `npm start` | Programm starten |
| `npm run check`, `npm test` | Typen und Tests |
| `node scripts/e2e.ts` | Durchlauf im echten Browser (Edge) |
| `node scripts/avatars.ts` | Spielerbilder aus `shared/avatars.ts` neu zusammenstellen |
| `node scripts/e2e-types.ts` | Antwort eintippen, Pin setzen, Umfrage, Wortwolke und Info-Folie im Browser |
| `node scripts/e2e-search.ts` | Bilder- und GIF-Suche mit nachgebauten Diensten |
| `node scripts/e2e-app.ts` | App-Fenster, Beenden, Doppelklick auf `.quiz` |
| `node scripts/icon.ts` | Icon-Dateien nach einer Änderung an `web/common/icon.svg` neu erzeugen |
| `npm run loadtest` | 50 Spieler über den Tunnel (`-- --transport polling`, `-- --local`) |

Zwei getrennte Server: Port 3000 (Bibliothek, Editor, Spielleitung) nimmt nur Anfragen von diesem PC an. Port 3001 (Mitspielen) ist über den Tunnel und auf Wunsch im WLAN erreichbar. Neue Funktionen für die Spielleitung gehören deshalb nie auf Port 3001.
