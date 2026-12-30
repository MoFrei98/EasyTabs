import { Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex, fillsBar, newEditor, select, shownBar, sounding, typeFrets } from './helpers';

const EIGHTHS = '1.3.8 2.3.8 3.3.8 4.3.8 5.3.8 6.3.8 7.3.8 8.3.8';

describe('Straight | Triolisch', () => {
    it('gilt im leeren Takt für alles, was man danach schreibt, in jedem Notenwert', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        expect(editor.document.canUndo).toBe(false);
        expect(editor.triplets).toBe(true);
        typeFrets(editor, 1, 2, 3);
        editor.setDuration(16);
        typeFrets(editor, 4, 5, 6);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 16t:4 16t:5 16t:6');
        editor.setTriplets(false);
        expect(editor.triplets).toBe(false);
        typeFrets(editor, 7);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 16t:4 16t:5 16t:6 16:7');
    });

    it('gilt auch für Pausen', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        editor.enterRest();
        typeFrets(editor, 1, 2);
        expect(shownBar(editor.score)).toBe('8t:r 8t:1 8t:2');
    });

    it('macht mitten in einer Triole gerade weiter', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        typeFrets(editor, 1, 2, 3, 4);
        expect(editor.triplets).toBe(true);
        editor.setTriplets(false);
        expect(editor.triplets).toBe(false);
        typeFrets(editor, 5);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 8:4 8:5');
    });

    it('stellt nur die markierten Noten um und behält ihre Werte', () => {
        const editor = editorFromTex('1.3.8 2.3.8 3.3.8 4.3.8 5.3.4 6.3.8 7.3.8');
        select(editor, 1, 5);
        editor.setTriplets(true);
        expect(shownBar(editor.score)).toBe('8:1 8t:2 8t:3 8t:4 4t:5 8t:6 8:7');
        expect(editor.triplets).toBe(true);
        editor.setTriplets(false);
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:4 4:5 8:6 8:7');
    });

    it('macht aus der Note am Cursor mit den nächsten beiden eine Triole', () => {
        const editor = editorFromTex(EIGHTHS);
        editor.moveTo({ beat: 2 });
        editor.setTriplets(true);
        expect(shownBar(editor.score)).toBe('8:1 8:2 8t:3 8t:4 8t:5 8:6 8:7 8:8');
        editor.setTriplets(false);
        expect(shownBar(editor.score)).toBe(EIGHTHS.replaceAll(/(\d)\.3\.8/g, '8:$1'));
        expect(editor.cursor.beat).toBe(2);
    });

    it('ändert nichts, wenn es schon so ist', () => {
        const editor = editorFromTex(EIGHTHS);
        editor.setTriplets(false);
        select(editor, 0, 2);
        editor.setTriplets(false);
        expect(editor.document.canUndo).toBe(false);
        editor.setTriplets(true);
        editor.setTriplets(true);
        editor.undo();
        expect(editor.document.canUndo).toBe(false);
        expect(shownBar(editor.score)).toBe(EIGHTHS.replaceAll(/(\d)\.3\.8/g, '8:$1'));
    });

    it('verliert keine Noten, wenn sie straight nicht mehr in den Takt passen', () => {
        const editor = newEditor(4, 4, 1);
        const messages: (string | null)[] = [];
        editor.setTriplets(true);
        typeFrets(editor, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
        const before = describeBar(editor.score);
        editor.onChange = change => messages.push(change.message);
        editor.moveTo({ bar: 0, beat: 0 });
        editor.setTriplets(false);
        expect(describeBar(editor.score)).toBe(before);
        expect(messages.at(-1)).toContain('kürzeren Notenwert');
        // Genau so, wie es die Meldung vorschlägt.
        editor.selectBar(0);
        editor.setTriplets(false);
        expect(describeBar(editor.score)).toBe(before);
        editor.setDuration(16);
        editor.setTriplets(false);
        expect(shownBar(editor.score)).toBe('16:1 16:2 16:3 16:4 16:5 16:6 16:7 16:8 16:9 16:10 16:11 16:12');
        expect(fillsBar(editor.score, 0)).toBe(true);
    });

    it('sagt Bescheid, wenn für eine Triole kein Platz ist', () => {
        const editor = newEditor(4, 4, 1);
        const messages: (string | null)[] = [];
        editor.onChange = change => messages.push(change.message);
        editor.setDuration(1);
        editor.setTriplets(true);
        typeFrets(editor, 5);
        expect(shownBar(editor.score)).toBe('1:5');
        expect(messages.at(-1)).toContain('keine ganze Triole');
    });

    it('klingt triolisch im richtigen Abstand', () => {
        const editor = editorFromTex(EIGHTHS);
        select(editor, 0, 5);
        editor.setTriplets(true);
        expect(sounding(editor.score).map(([start]) => start)).toEqual([0, 320, 640, 960, 1280, 1600, 1920, 2400]);
    });
});

describe('Shuffle', () => {
    const starts = (editor: ReturnType<typeof newEditor>) => sounding(editor.score).map(([start]) => start);
    const feels = (editor: ReturnType<typeof newEditor>) => editor.score.masterBars.map(bar => bar.tripletFeel);

    it('lässt gerade notierte Achtel triolisch klingen und bleibt in der Datei', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS}`);
        editor.moveTo({ bar: 1 });
        editor.toggleShuffle(8);
        expect(shownBar(editor.score, 1)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
        expect(starts(editor).slice(0, 4)).toEqual([0, 480, 960, 1440]);
        expect(starts(editor).slice(8, 12)).toEqual([3840, 3840 + 640, 4800, 4800 + 640]);
        const reopened = readScore('x.gp', writeScore(editor.score, new Settings()), new Settings());
        expect(reopened.masterBars.map(bar => bar.tripletFeel)).toEqual(feels(editor));
    });

    it('gilt bis zum nächsten Wechsel, geht wieder aus und ist unabhängig vom Umschalter', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS} | ${EIGHTHS}`);
        editor.moveTo({ bar: 2 });
        editor.toggleShuffle(16);
        editor.moveTo({ bar: 0 });
        editor.toggleShuffle(8);
        expect(feels(editor)).toEqual([2, 2, 1]);
        editor.setTriplets(false);
        expect(editor.shuffle).toBe(8);
        editor.toggleShuffle(8);
        expect(feels(editor)).toEqual([0, 0, 1]);
        expect(editor.shuffle).toBeNull();
        editor.undo();
        expect(editor.shuffle).toBe(8);
    });
});
