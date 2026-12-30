# EasyTabs

Einfacher Gitarren-Tab-Editor für den Desktop: Dateien aus Guitar Pro und TuxGuitar öffnen, Tabs schnell schreiben, Triolen ohne Umwege. Läuft ohne Internet und ohne Konto.

Der Aufbau folgt Guitar Pro: links die Werkzeuge, in der Mitte das Notenblatt, rechts die Angaben zu Song und Spur, unten alle Spuren mit Mixer und Taktübersicht. Die drei Leisten lassen sich mit `F2` bis `F4` ausblenden.

Das Aussehen ist ein alter Konzertsaal: Samtvorhang, Mahagoni, Messing und vergilbtes Notenpapier. Farben, Schriften und Zierformen stammen aus [EasyBooks](https://github.com/MoFrei98/EasyBooks).

## Starten

Voraussetzung ist [Node.js](https://nodejs.org) ab Version 22.12.

```
npm install
npm start
```

`npm start` baut die App und öffnet sie. Beim Entwickeln lädt `npm run dev` Änderungen an der Oberfläche automatisch neu.

### Als Windows-Programm

`npm run dist` packt alles in eine einzelne Datei, `dist/EasyTabs.exe`. Sie startet ohne Installation und ohne Node.js. Beim Start entpackt sie sich kurz, solange zeigt sie ein Startbild. Die Datei ist nicht signiert, deshalb kann Windows auf anderen Rechnern beim ersten Start warnen.

## Triolen schreiben

### Vorhandene Noten markieren

1. Mit der Maus über die Noten ziehen, oder `Umschalt` halten und die Pfeiltasten benutzen.
2. `T` drücken oder oben links auf „Noten → Triolen“ klicken.
3. `Leertaste` spielt ab der Markierung, so hört man die Triolen sofort.

Je drei markierte Noten werden eine Triole, auch über mehrere Takte. Verschiedene Werte gehen auch, etwa Viertel und Achtel für Shuffle. Bleiben am Ende ein oder zwei Noten übrig, füllt EasyTabs ihre Triole mit Pausen auf. Die Noten dahinter rücken auf, die frei gewordene Zeit wird zur nächsten Pause. Nochmal `T` macht alles rückgängig.

### Neu eintippen

1. Notenwert wählen, zum Beispiel `1/8`.
2. `T` drücken. Am Cursor entsteht eine Triole, also drei Noten in der Zeit von zweien.
3. Drei Bünde tippen. Der Cursor springt von selbst weiter.

- **Ganze Läufe:** `Umschalt+T` schaltet Dauer-Triolen ein. Dann reicht es, nur noch Bünde zu tippen.
- **Auflösen:** `T` innerhalb einer Triole macht wieder normale Noten daraus. Ist dahinter keine Pause frei, fällt die dritte Note weg.
- **Bünde ab 10:** Beide Ziffern schnell hintereinander tippen. Sollen `1` und `2` zwei einzelne Noten werden, dazwischen `Enter` drücken.

## Tasten

| Taste | Wirkung |
|---|---|
| `0` – `9` | Bund eingeben (0 bis 24) |
| `Enter` | Eingabe abschließen und zur nächsten Note |
| Pfeiltasten | Schlag und Saite wechseln, am Ende entsteht ein neuer Takt |
| `Strg+←` / `Strg+→` | Einen Takt zurück / vor |
| `Umschalt` + Pfeiltasten | Noten markieren, mit `Strg` ganze Takte |
| `Strg+A` / `Esc` | Ganze Spur markieren / Markierung aufheben |
| `T` / `Umschalt+T` | Triole / Dauer-Triolen |
| `+` / `−` | Notenwert länger / kürzer |
| `.` | Punktierung |
| `R` | Pause setzen und weitergehen |
| `Entf` | Note löschen |
| `H` `S` `B` `V` `P` `I` | Hammer-on/Pull-off, Slide, Bend, Vibrato, Palm Mute, Let Ring |
| `X` `O` `A` | Dead Note, Ghost Note, Akzent |
| `Leertaste` | Wiedergabe ab dem Cursor |
| `Strg+I` / `Strg+Entf` | Takt einfügen / löschen |
| `Strg+Z` / `Strg+Y` | Rückgängig / Wiederholen |
| `F1` | Hilfe |

Notenwert, Punktierung, Lautstärke, Spieltechniken und `Entf` wirken auf alle markierten Noten. Ein Doppelklick markiert den ganzen Takt.

EasyTabs hält jeden Takt genau voll und füllt freie Zeit mit Pausen auf.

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
- Spuren hinzufügen, Taktart nachträglich ändern sowie Kopieren und Einfügen geht noch nicht.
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
src/preload/           Schmale Brücke zwischen Fenster und Dateizugriff
src/renderer/src/
  editor/rhythm.ts     Notenlängen, Pausen, Triolengruppen
  editor/operations.ts Änderungen am Tab
  editor/triplets.ts   Triolen setzen und auflösen
  editor/document.ts   Verlauf für Rückgängig und Wiederholen
  editor/editor.ts     Cursor und Befehle, ohne Oberfläche testbar
  editor/tuxguitar.ts  Import von TuxGuitar-Dateien
  view.ts              Notenbild, Cursor, Markierung und Wiedergabe mit alphaTab
  inspector.ts         Angaben zu Song und Spur
  tracks.ts            Spuren, Mixer und Taktübersicht
  style.css            Farbschema und Gestaltung, jede Farbe steht für ein Material
  assets/              Schriften und selbst gezeichnete Kulisse (SVG)
```

## Verwendete Software

Notenbild, Wiedergabe und Guitar-Pro-Formate stammen von [alphaTab](https://alphatab.net) (MPL-2.0). Zum Entpacken von `.tg`-Dateien dient [fflate](https://github.com/101arrowz/fflate) (MIT). Die Notenschrift Bravura und die Textschriften Tangerine, IM Fell English und Alegreya stehen unter der SIL Open Font License, die Lizenztexte der Textschriften liegen in `src/renderer/src/assets/fonts/`. Die Lizenz der mitgelieferten Klänge liegt nach dem Bauen in `out/renderer/soundfont/`.
