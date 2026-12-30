# EasyTabs

Einfacher Gitarren-Tab-Editor für den Desktop: Dateien aus Guitar Pro und TuxGuitar öffnen, Tabs schnell schreiben, Triolen ohne Umwege. Läuft ohne Internet und ohne Konto.

Der Aufbau folgt Guitar Pro: links die Werkzeuge, in der Mitte das Notenblatt, rechts die Songinfo (Angaben zu Song und Spur), unten alle Spuren mit Mixer und Taktübersicht. Die drei Leisten lassen sich mit `F2` bis `F4` ausblenden.

Weiße Notenblätter stehen auf einem alten Notenständer aus Mahagoni, die Songinfo klemmt als Formular an einem Klemmbrett. Farben, Schriften, Zierformen und das Klemmbrett stammen aus [EasyBooks](https://github.com/MoFrei98/EasyBooks).

## Starten

Das fertige Programm für Windows liegt unter [Releases](https://github.com/MoFrei98/EasyTabs/releases): `EasyTabs.exe` herunterladen und starten, eine Installation ist nicht nötig. Die Datei ist nicht signiert, deshalb kann Windows beim ersten Start warnen.

### Aus dem Quelltext

Voraussetzung ist [Node.js](https://nodejs.org) ab Version 22.12.

```
npm install
npm start
```

`npm start` baut die App und öffnet sie. Beim Entwickeln lädt `npm run dev` Änderungen an der Oberfläche automatisch neu.

### Als Windows-Programm packen

`npm run dist` packt alles in eine einzelne Datei, `dist/EasyTabs.exe`. Sie startet ohne Installation und ohne Node.js. Beim Start entpackt sie sich kurz, solange zeigt sie ein Startbild.

## Zuletzt geöffnet

Die letzten zehn Dateien stehen unter „Datei → Zuletzt geöffnet“, hinter dem Uhr-Knopf neben „Öffnen“ und auf `Strg+Umschalt+O`. EasyTabs merkt sich nur Dateien, die sich öffnen oder speichern ließen. Verschobene und gelöschte Dateien verschwinden beim Anklicken aus der Liste.

## Seiten

Die Noten stehen auf Seiten im Format A4. Der Knopf mit den zwei Blättern oben rechts oder `F6` legt zwei Seiten nebeneinander. Die Noten werden dabei kleiner. Wird es im Fenster zu eng, helfen `F2` bis `F4`.

## Beim Schreiben mithören

Jeder getippte Bund klingt sofort, so lang wie sein Notenwert und mit Instrument, Lautstärke und Spieltechnik wie im Song. Auch wer Länge, Lautstärke oder Spieltechnik einer Note ändert, hört sie gleich neu, Hammer-ons und Slides zusammen mit der Zielnote. Neue Noten übernehmen die Lautstärke der Note davor. Ist die Spur unten stumm geschaltet, bleibt auch das Schreiben still.

## Geht der Takt auf?

Takte, die nicht aufgehen, sind auf dem Blatt rot hinterlegt. Darunter steht in Notenzeichen, was fehlt oder zu viel ist, zum Beispiel „fehlt ♪ ♩“. Schreibt man genau diese Noten, geht der Takt auf. Für den Takt am Cursor steht dasselbe unten in der Statuszeile in Worten. Wird ein Takt voll, erscheint für ein paar Sekunden ein grünes Häkchen. In der Taktübersicht der Spuren haben solche Takte einen roten Strich, so findet man sie auch in anderen Spuren. Leere Takte und Auftakte gelten nicht als Fehler.

## Kopieren und Einfügen

- **`Strg+C`** kopiert die markierten Noten, ohne Markierung den Schlag am Cursor. **`Strg+X`** schneidet sie aus, an ihrer Stelle bleiben Pausen.
- **`Strg+V`** direkt nach dem Kopieren fügt hinter dem Kopierten ein, sonst dort, wo der Cursor steht. Danach steht er hinter dem Eingefügten. Mehrmals `Strg+V` hängt ein Riff also mehrmals an, am Ende entstehen neue Takte.
- Eingefügtes ersetzt, was an der Stelle steht. Alles dahinter bleibt auf seiner Zählzeit.
- Reicht eine Note über den Taktstrich, wird sie gebunden. Triolen bleiben immer ganz: Steht der Cursor in einer, ersetzt das Eingefügte die ganze Triole.
- Das geht auch in andere Spuren und in andere Dateien, die man danach öffnet. Hat die Spur weniger Saiten, sagt EasyTabs, wie viele Noten fehlen.

## Löschen

- **`Entf`** löscht die Note am Cursor, es bleibt eine Pause. Nochmal `Entf` entfernt auch die Pause, und der Rest des Takts rückt auf. Dasselbe macht der Knopf „Löschen“.
- **Rücktaste** nimmt die letzte Eingabe vor dem Cursor zurück.
- Sind Noten markiert, löscht das erste `Entf` alle markierten Noten und das zweite die markierten Pausen.
- **`Strg+Entf`** löscht den ganzen Takt.

## Straight oder triolisch

Beim Notenwert steht der Umschalter **Straight | Triolisch**. Er gilt für alle Werte darunter: Triolisch macht aus `1/8` Achteltriolen, also drei Noten in der Zeit von zweien. `Umschalt+T` schaltet genauso um.

Wie jeder Notenwert wirkt er auf die markierten Noten, sonst auf die Note am Cursor, und auf alles, was man danach schreibt. Passen Triolen straight nicht mehr in den Takt, bleibt alles, wie es war. Dann die Noten markieren, zuerst einen kürzeren Wert wählen und danach umschalten.

### Vorhandene Noten zu Triolen machen

1. Mit der Maus über die Noten ziehen, oder `Umschalt` halten und die Pfeiltasten benutzen.
2. „Triolisch“ anklicken oder `T` drücken. `T` ändert nur diese Noten und lässt den Umschalter für neue Noten, wie er ist.
3. `Leertaste` spielt ab der Markierung, so hört man die Triolen sofort.

Je drei markierte Noten werden eine Triole, auch über mehrere Takte. Verschiedene Werte gehen auch, etwa Viertel und Achtel. Bleiben am Ende ein oder zwei Noten übrig, füllt EasyTabs ihre Triole mit Pausen auf. Die Noten dahinter rücken auf.

### Triolen neu eintippen

- **Ganze Läufe:** „Triolisch“ wählen und nur noch Bünde tippen, der Cursor springt von selbst weiter. Passt am Taktende keine ganze Triole mehr, wird die Note gerade.
- **Eine einzelne Triole:** `T` drücken und drei Bünde tippen, danach geht es straight weiter.
- **Auflösen:** `T` innerhalb einer Triole macht wieder normale Noten daraus. Ist dahinter keine Pause frei, fällt die dritte Note weg.
- **Bünde ab 10:** Beide Ziffern schnell hintereinander tippen. Sollen `1` und `2` zwei einzelne Noten werden, dazwischen `Enter` drücken.

### Shuffle

Unter „Takt“ steht der Shuffle für Achtel oder 16tel: Die Noten bleiben gerade geschrieben, klingen aber triolisch. Das gilt für die markierten Takte, ohne Markierung ab dem Cursor bis zum nächsten Wechsel. Nochmal klicken schaltet ihn aus.

## Tasten

| Taste | Wirkung |
|---|---|
| `0` – `9` | Bund eingeben (0 bis 24) |
| `Enter` | Eingabe abschließen und zur nächsten Note |
| Pfeiltasten | Schlag und Saite wechseln, am Ende entsteht ein neuer Takt |
| `Strg+←` / `Strg+→` | Einen Takt zurück / vor |
| `Umschalt` + Pfeiltasten | Noten markieren, mit `Strg` ganze Takte |
| `Strg+A` / `Esc` | Ganze Spur markieren / Markierung aufheben |
| `Pos1` / `Ende` | Zum Anfang / zum letzten Takt |
| `T` | Markierte Noten oder den Cursor zur Triole machen, nochmal: auflösen |
| `Umschalt+T` | Straight / Triolisch umschalten |
| `+` / `−` | Notenwert länger / kürzer |
| `.` | Punktierung |
| `R` | Pause setzen und weitergehen |
| `Entf` | Note löschen, nochmal: auch die Pause |
| `Rücktaste` | Letzte Eingabe zurücknehmen |
| `H` `S` `B` `V` `P` `I` | Hammer-on/Pull-off, Slide, Bend, Vibrato, Palm Mute, Let Ring |
| `X` `O` `A` | Dead Note, Ghost Note, Akzent |
| `Leertaste` | Wiedergabe ab dem Cursor |
| `Strg+O` / `Strg+Umschalt+O` | Datei öffnen / zuletzt geöffnete zeigen |
| `Strg+C` / `Strg+X` / `Strg+V` | Kopieren / Ausschneiden / Einfügen |
| `Strg+I` / `Strg+Entf` | Takt einfügen / löschen |
| `Strg+Z` / `Strg+Y` | Rückgängig / Wiederholen |
| `F1` / `F6` | Hilfe / zwei Seiten nebeneinander |

Notenwert, Punktierung, Lautstärke, Spieltechniken und `Entf` wirken auf alle markierten Noten. Ein Doppelklick markiert den ganzen Takt.

Beim Schreiben wird ein Takt nie zu voll. Lücken zwischen Noten zeigt EasyTabs als Pausen, hinter der letzten Eingabe bleibt der Takt offen. Wer einen offenen Takt speichert, sieht ihn in anderen Programmen als unvollständig.

## Dateiformate

| Format | Öffnen | Speichern |
|---|---|---|
| Guitar Pro 7/8 (`.gp`) | ja | ja |
| Guitar Pro 6 (`.gpx`), Guitar Pro 3–5 (`.gp3`, `.gp4`, `.gp5`) | ja | als `.gp` |
| TuxGuitar 2 (`.tg`) | ja | als `.gp` |

Dateien aus TuxGuitar 1.x zuerst in TuxGuitar 2 öffnen und neu speichern. Aus `.tg`-Dateien nicht übernommen werden feste Zeilenumbrüche, Farben von Markern und die Effektregler der Kanäle (Chorus, Hall, Phaser, Tremolo).

Bevor EasyTabs eine fremde Datei zum ersten Mal überschreibt, legt es das Original als `<Datei>.bak` daneben.

### Was beim Speichern verloren geht

Diese Angaben aus Guitar Pro kennt EasyTabs nicht. Sie fehlen nach dem Speichern:

- Klangeinstellungen der RSE-Engine (Effekte, Verstärker, Automationen im Mixer)
- Lautstärke- und Tonregler der Tonabnehmer
- Sammlungen von Akkorddiagrammen
- Programmeinstellungen, die in der Datei liegen (`Preferences.json`)

Bei künstlichen und natürlichen Obertönen fehlt eine Markierung, die Guitar Pro selbst schreibt. Art und Bund des Obertons bleiben erhalten. Ob Guitar Pro sie so noch anzeigt, ist nicht geprüft.

## Weitere Grenzen

- Bearbeitet wird die erste Stimme des ersten Systems einer Spur. Weitere Stimmen bleiben erhalten.
- Schlagzeug und andere Spuren ohne Saiten lassen sich nur ansehen und abspielen.
- Spuren hinzufügen und die Taktart nachträglich ändern geht noch nicht.
- Beim Umstimmen einer Spur behalten die Noten ihre Bünde und klingen dadurch anders.

## Entwicklung

| Befehl | Zweck |
|---|---|
| `npm run typecheck` | Typen prüfen |
| `npm test` | Tests der Editor-Logik und der Dateizugriffe |
| `npm run test:e2e` | Startet die gebaute App und schreibt, speichert, öffnet und spielt einen Tab |
| `node e2e/smoke.mjs dist/win-unpacked/EasyTabs.exe` | Derselbe Test mit dem fertig gepackten Programm |

```
src/main/              Fenster, Menü, Dateizugriff (Electron)
  recent.ts            Liste der zuletzt geöffneten Dateien
src/preload/           Schmale Brücke zwischen Fenster und Dateizugriff
src/renderer/src/
  editor/rhythm.ts     Notenlängen, Pausen, Triolengruppen
  editor/operations.ts Änderungen am Tab
  editor/triplets.ts   Triolen setzen und auflösen
  editor/bar-check.ts  Prüft, ob ein Takt aufgeht, und welche Noten noch fehlen
  editor/clipboard.ts  Kopieren und Einfügen
  editor/document.ts   Verlauf für Rückgängig und Wiederholen
  editor/editor.ts     Cursor und Befehle, ohne Oberfläche testbar
  editor/tuxguitar.ts  Import von TuxGuitar-Dateien
  pages.ts             Verteilt die Notenzeilen auf Seiten
  view.ts              Notenbild, Cursor, Markierung und Wiedergabe mit alphaTab
  limiter.ts           Verhindert, dass dichte Stellen übersteuern
  preview.ts           Der Ton, den man beim Schreiben hört
  inspector.ts         Angaben zu Song und Spur
  tracks.ts            Spuren, Mixer und Taktübersicht
  style.css            Farbschema und Gestaltung, jede Farbe steht für ein Material
  assets/              Schriften und selbst gezeichnete Ausstattung (SVG)
```

## Verwendete Software

Notenbild, Wiedergabe und Guitar-Pro-Formate stammen von [alphaTab](https://alphatab.net) (MPL-2.0). Zum Entpacken von `.tg`-Dateien dient [fflate](https://github.com/101arrowz/fflate) (MIT). Die Notenschrift Bravura und die Textschriften Tangerine, IM Fell English, Alegreya, Cutive Mono und Dancing Script stehen unter der SIL Open Font License, die Lizenztexte der Textschriften liegen in `src/renderer/src/assets/fonts/`. Die Lizenz der mitgelieferten Klänge liegt nach dem Bauen in `out/renderer/soundfont/`.
