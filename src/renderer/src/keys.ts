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

export const HELP: readonly (readonly [keys: string, description: string])[] = [
    ['0 – 9', 'Bund eingeben, zwei Ziffern schnell hintereinander für 10 bis 24'],
    ['Enter', 'Eingabe abschließen und zur nächsten Note, auch in Triolen (1 Enter 2 Enter 3)'],
    ['Pfeiltasten', 'Schlag und Saite wechseln, am Ende entsteht ein neuer Takt'],
    ['Strg + ← / →', 'Einen Takt zurück / vor'],
    ['Umschalt + ← / →', 'Noten markieren, mit Strg ganze Takte. Mit der Maus: über die Noten ziehen'],
    ['Strg + A / Esc', 'Ganze Spur markieren / Markierung aufheben'],
    ['T', 'Markierte Noten zu Triolen machen. Ohne Markierung: Triole am Cursor. Nochmal T: auflösen'],
    ['Umschalt + T', 'Fortlaufend Triolen schreiben ein/aus'],
    ['+ / −', 'Notenwert länger / kürzer'],
    ['. (Punkt)', 'Punktierung ein/aus'],
    ['R', 'Pause setzen und weitergehen'],
    ['Entf', 'Note löschen'],
    ...EFFECTS.flatMap(({ key, description }) => (key ? [[key.toUpperCase(), description] as const] : [])),
    ['Leertaste', 'Wiedergabe ab dem Cursor starten / pausieren'],
    ['Strg + I', 'Takt vor dem Cursor einfügen'],
    ['Strg + Entf', 'Takt löschen'],
    ['Strg + Z / Y', 'Rückgängig / Wiederholen']
];

/** Führt eine Taste im Editor aus. Gibt `false` zurück, wenn sie dort keine Bedeutung hat. */
export function handleEditorKey(editor: TabEditor, event: KeyboardEvent): boolean {
    if (event.altKey || event.metaKey) {
        return false;
    }
    if (event.ctrlKey) {
        switch (event.key) {
            case 'ArrowLeft':
                editor.moveBar(-1, event.shiftKey);
                return true;
            case 'ArrowRight':
                editor.moveBar(1, event.shiftKey);
                return true;
            case 'a':
                editor.selectAll();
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
            editor.toggleTripletLock();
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
        case 'Backspace':
            editor.deleteNote();
            return true;
        default:
            return false;
    }
}
