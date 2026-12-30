import { describe, expect, it } from 'vitest';
import { checkBar } from '../src/renderer/src/editor/bar-check';
import type { TabEditor } from '../src/renderer/src/editor/editor';
import { editorFromTex, newEditor, typeFrets } from './helpers';

const check = (editor: TabEditor, bar = 0) => {
    const { state, text } = checkBar(editor.staff.bars[bar]!);
    return `${state}: ${text}`;
};

describe('Anzeige, ob der Takt aufgeht', () => {
    it('zählt beim Schreiben herunter, bis der Takt voll ist', () => {
        const editor = newEditor();
        expect(check(editor)).toBe('empty: leer');
        const seen: string[] = [];
        for (let i = 0; i < 8; i++) {
            typeFrets(editor, 5);
            seen.push(check(editor));
            editor.moveRight();
        }
        expect(seen).toEqual([
            'short: fehlt noch Achtel + Viertel + Halbe',
            'short: fehlt noch Viertel + Halbe',
            'short: fehlt noch Achtel + Halbe',
            'short: fehlt noch Halbe',
            'short: fehlt noch Achtel + Viertel',
            'short: fehlt noch Viertel',
            'short: fehlt noch Achtel',
            'full: voll'
        ]);
    });

    it('rechnet Triolen und Punktierungen genau', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        typeFrets(editor, 5, 6, 7);
        expect(check(editor)).toBe('short: fehlt noch Viertel + Halbe');
        editor.setTriplets(false);
        editor.toggleDot();
        typeFrets(editor, 8);
        expect(check(editor)).toBe('short: fehlt noch 16tel + Halbe');
        // Eine angefangene Triole aus einer Datei wird zuerst fertig, dann geht es gerade weiter.
        expect(check(editorFromTex('5.3{tu 3}.8 5.3{tu 3}.8 5.3.4 5.3.2'))).toBe('short: fehlt noch Triolen-Achtel');
        expect(check(editorFromTex('5.3{tu 3}.8 5.3.2 5.3.4'))).toBe('short: fehlt noch Triolen-Achtel + Triolen-Achtel');
        expect(check(editorFromTex('5.3.2 5.3{tu 3}.8 5.3{tu 3}.8'))).toBe('short: fehlt noch Triolen-Achtel + Viertel');
    });

    it('meldet Takte mit zu vielen Noten', () => {
        expect(check(editorFromTex('5.3.4*4 5.3.16 | 5.3.1'))).toBe('long: 16tel zu viel');
    });

    it('kennt andere Taktarten, Pausen und leere Takte', () => {
        const editor = newEditor(3, 4);
        expect(check(editor)).toBe('empty: leer');
        editor.setDuration(4);
        typeFrets(editor, 1);
        editor.moveRight();
        editor.enterRest();
        expect(check(editor)).toBe('short: fehlt noch Viertel');
        editor.enterRest();
        expect(check(editor)).toBe('full: voll');
        expect(check(editorFromTex('\\ts 3 4 r.1 | 5.3.2{d}'))).toBe('empty: leer');
        expect(check(editorFromTex('\\ts 7 8 5.3.4*3 | 5.3.1'))).toBe('short: fehlt noch Achtel');
    });

    it('lässt einen Auftakt kürzer sein', () => {
        const editor = editorFromTex('\\ac 5.3.4 | 5.3.1');
        expect(editor.score.masterBars[0]!.isAnacrusis).toBe(true);
        expect(check(editor)).toBe('full: Auftakt');
    });

    it('zeigt den Takt am Cursor', () => {
        const editor = editorFromTex('5.3.1 | 5.3.2');
        expect(editor.barCheck!.state).toBe('full');
        editor.moveBar(1);
        expect(editor.barCheck!.text).toBe('fehlt noch Halbe');
    });

    it('meldet einen Takt genau einmal, wenn er voll wird', () => {
        const editor = newEditor();
        const filled: number[][] = [];
        editor.onChange = ({ filledBars }) => filled.push([...filledBars]);
        const filledBy = (action: () => void) => {
            filled.length = 0;
            action();
            return filled.flat();
        };
        editor.setDuration(2);
        expect(filledBy(() => typeFrets(editor, 5))).toEqual([]);
        editor.moveRight();
        // Bei 12 ist der Takt schon mit der 1 voll, die 2 meldet ihn nicht noch einmal.
        expect(filledBy(() => typeFrets(editor, 12))).toEqual([0]);
        expect(filledBy(() => typeFrets(editor, 7))).toEqual([]);
        expect(filledBy(() => editor.toggleEffect('vibrato'))).toEqual([]);
        expect(filledBy(() => editor.moveBar(1))).toEqual([]);
        // Beim Löschen rückt ein anderer voller Takt nach, den hat man aber nicht gerade erst gefüllt.
        editor.moveBar(-1);
        editor.insertBar();
        expect(filledBy(() => editor.deleteBar())).toEqual([]);
        editor.selectBar(0);
        editor.copy();
        expect(filledBy(() => editor.paste())).toEqual([1]);
    });
});
