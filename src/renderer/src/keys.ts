import type { TabEditor } from './editor/editor';
import type { Effect } from './editor/operations';

export interface EffectInfo {
    effect: Effect;
    key?: string;
    label: string;
    description: string;
}

export const EFFECTS: readonly EffectInfo[] = [
    { effect: 'hammer', key: 'h', label: 'H/P', description: 'Hammer-on / Pull-off' },
    { effect: 'slide', key: 's', label: 'Slide', description: 'Slide zur nächsten Note' },
    { effect: 'bend', key: 'b', label: 'Bend', description: 'Bending um einen Ganzton' },
    { effect: 'vibrato', key: 'v', label: 'Vibrato', description: 'Vibrato' },
    { effect: 'palmMute', key: 'p', label: 'P.M.', description: 'Palm Mute' },
    { effect: 'letRing', key: 'i', label: 'let ring', description: 'Klingen lassen (Let Ring)' },
    { effect: 'dead', key: 'x', label: 'X', description: 'Abgedämpfte Note (Dead Note)' },
    { effect: 'ghost', key: 'o', label: '( )', description: 'Geisternote (Ghost Note)' },
    { effect: 'accent', key: 'a', label: '>', description: 'Betonte Note' },
    { effect: 'heavyAccent', label: '^', description: 'Stark betonte Note' },
    { effect: 'staccato', label: 'stacc.', description: 'Staccato' }
];

type HelpEntry = readonly [keys: string, description: string];

/** Die Tastenkürzel, geordnet nach dem, was man vorhat. */
export const HELP: readonly (readonly [title: string, entries: readonly HelpEntry[]])[] = [
    [
        'Schreiben',
        [
            ['0 – 9', 'Bund eingeben, zwei Ziffern schnell hintereinander für 10 bis 24'],
            ['Enter', 'Eingabe abschließen und zur nächsten Note'],
            ['+ / −', 'Notenwert länger / kürzer'],
            ['Umschalt + T', 'Straight / Triolisch umschalten, für markierte Noten und alles, was man danach schreibt'],
            ['T', 'Nur markierte Noten zu Triolen machen, ohne Markierung eine Triole am Cursor. Nochmal T: auflösen'],
            ['. (Punkt)', 'Punktierung ein/aus'],
            ['R', 'Pause setzen und weitergehen'],
            ['Strg + Z / Y', 'Rückgängig / Wiederholen']
        ]
    ],
    [
        'Löschen',
        [
            ['Entf', 'Note löschen, es bleibt eine Pause. Nochmal Entf: Die Pause verschwindet, der Rest rückt auf'],
            ['Rücktaste', 'Letzte Eingabe vor dem Cursor zurücknehmen'],
            ['Strg + Entf', 'Ganzen Takt löschen. Strg + I fügt einen ein']
        ]
    ],
    [
        'Bewegen und markieren',
        [
            ['Pfeiltasten', 'Schlag und Saite wechseln, am Ende entsteht ein neuer Takt'],
            ['Strg + ← / →', 'Einen Takt zurück / vor'],
            ['Pos1 / Ende', 'Zum Anfang / zum letzten Takt'],
            ['Umschalt + ← / →', 'Noten markieren, mit Strg ganze Takte. Mit der Maus: über die Noten ziehen'],
            ['Strg + A / Esc', 'Ganze Spur markieren / Markierung aufheben']
        ]
    ],
    [
        'Kopieren',
        [
            ['Strg + C / X', 'Markierte Noten kopieren / ausschneiden, ohne Markierung die am Cursor'],
            ['Strg + V', 'Direkt hinter dem Kopierten einfügen oder dort, wo der Cursor steht, auch mehrmals und in anderen Dateien. Ersetzt, was dort steht']
        ]
    ],
    [
        'Spieltechnik',
        EFFECTS.flatMap(({ key, description }) => (key ? [[key.toUpperCase(), description] as const] : []))
    ],
    [
        'Dateien',
        [
            ['Strg + N / O', 'Neuer Tab / Datei öffnen'],
            ['Strg + Umschalt + O', 'Zuletzt geöffnete Dateien zeigen'],
            ['Strg + S', 'Speichern, mit Umschalt unter neuem Namen']
        ]
    ],
    [
        'Anhören und ansehen',
        [
            ['Leertaste', 'Ab dem Cursor abspielen / anhalten'],
            ['F2 / F3 / F4', 'Werkzeuge / Spuren / Songinfo ein- und ausblenden'],
            ['F6', 'Zwei Seiten nebeneinander ein/aus'],
            ['Strg + L', 'Notenzeile ein/aus']
        ]
    ]
];

/** Führt eine Taste im Editor aus. Gibt `false` zurück, wenn sie dort keine Bedeutung hat. */
export function handleEditorKey(editor: TabEditor, event: KeyboardEvent): boolean {
    if (event.altKey || event.metaKey) {
        return false;
    }
    if (event.ctrlKey) {
        // Mit Feststelltaste kommen Großbuchstaben an.
        switch (event.key.length === 1 ? event.key.toLowerCase() : event.key) {
            case 'ArrowLeft':
                editor.moveBar(-1, event.shiftKey);
                return true;
            case 'ArrowRight':
                editor.moveBar(1, event.shiftKey);
                return true;
            case 'a':
                editor.selectAll();
                return true;
            case 'c':
                editor.copy();
                return true;
            case 'x':
                editor.cut();
                return true;
            case 'v':
                editor.paste();
                return true;
            default:
                return false;
        }
    }
    if (/^[0-9]$/.test(event.key)) {
        if (!event.repeat) {
            editor.typeDigit(Number(event.key), event.timeStamp);
        }
        return true;
    }
    const effect = EFFECTS.find(({ key }) => key === event.key.toLowerCase());
    if (effect) {
        editor.toggleEffect(effect.effect);
        return true;
    }
    switch (event.key) {
        case 'ArrowLeft':
            editor.moveLeft(event.shiftKey);
            return true;
        case 'ArrowRight':
            editor.moveRight(event.shiftKey);
            return true;
        case 'Enter':
            editor.confirm();
            return true;
        case 'ArrowUp':
            editor.moveString(1);
            return true;
        case 'ArrowDown':
            editor.moveString(-1);
            return true;
        case 'Escape':
            editor.clearSelection();
            return true;
        case 't':
        case '/': // wie in Guitar Pro
            editor.toggleTriplet();
            return true;
        case 'T':
            editor.setTriplets(!editor.triplets);
            return true;
        case 'r':
        case 'R':
            editor.enterRest();
            return true;
        case '+':
            editor.changeDuration(-1);
            return true;
        case '-':
            editor.changeDuration(1);
            return true;
        case '.':
        case ',':
            editor.toggleDot();
            return true;
        case 'Delete':
            editor.delete();
            return true;
        case 'Backspace':
            editor.deleteBack();
            return true;
        case 'Home':
            editor.moveTo({ bar: 0, beat: 0 });
            return true;
        case 'End':
            editor.moveTo({ bar: Number.MAX_SAFE_INTEGER, beat: 0 });
            return true;
        default:
            return false;
    }
}
