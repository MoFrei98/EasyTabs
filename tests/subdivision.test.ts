import { Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex, fillsBar, newEditor, select, shownBar, sounding, typeFrets } from './helpers';

const EIGHTHS = '1.3.8 2.3.8 3.3.8 4.3.8 5.3.8 6.3.8 7.3.8 8.3.8';

describe('Unterteilung', () => {
    it('gilt im leeren Takt für alles, was man danach schreibt', () => {
        const editor = newEditor();
        editor.setSubdivision({ duration: 8, triplet: true });
        expect(editor.document.canUndo).toBe(false);
        expect(editor.subdivision).toEqual({ duration: 8, triplet: true });
        typeFrets(editor, 1, 2, 3, 4);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 8t:4 8t:r 8t:r');

        editor.moveTo({ beat: 6 });
        editor.setSubdivision({ duration: 16, triplet: false });
        typeFrets(editor, 5);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 8t:4 8t:r 8t:r 16:5');
        expect(editor.subdivision).toEqual({ duration: 16, triplet: false });
    });

    it('stellt vorhandene Noten ab dem Cursor um, davor bleibt alles', () => {
        const editor = editorFromTex(`1.3.4 2.3.8 3.3.8 4.3.8 5.3.8 6.3.4`);
        editor.moveTo({ beat: 1 });
        editor.setSubdivision({ duration: 8, triplet: true });
        expect(shownBar(editor.score)).toBe('4:1 8t:2 8t:3 8t:4 8t:5 8t:6 8t:r');
        expect(fillsBar(editor.score, 0)).toBe(true);
        editor.setSubdivision({ duration: 8, triplet: false });
        expect(shownBar(editor.score)).toBe('4:1 8:2 8:3 8:4 8:5 8:6');
    });

    it('stellt nur die markierten Noten um', () => {
        const editor = editorFromTex(EIGHTHS);
        select(editor, 2, 4);
        editor.setSubdivision({ duration: 8, triplet: true });
        expect(shownBar(editor.score)).toBe('8:1 8:2 8t:3 8t:4 8t:5 8:6 8:7 8:8');
        expect(editor.subdivision).toEqual({ duration: 8, triplet: true });
        editor.setSubdivision({ duration: 16, triplet: true });
        expect(shownBar(editor.score)).toBe('8:1 8:2 16t:3 16t:4 16t:5 8:6 8:7 8:8');
        editor.setSubdivision({ duration: 8, triplet: false });
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
    });

    it('ändert nichts, wenn die Noten nicht mehr in den Takt passen', () => {
        const editor = newEditor(4, 4, 1);
        const messages: (string | null)[] = [];
        editor.setSubdivision({ duration: 8, triplet: true });
        typeFrets(editor, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
        editor.moveTo({ bar: 0, beat: 0 });
        const before = describeBar(editor.score);
        editor.onChange = change => messages.push(change.message);
        editor.setSubdivision({ duration: 8, triplet: false });
        expect(describeBar(editor.score)).toBe(before);
        expect(messages.at(-1)).toContain('kürzeren Notenwert');
        editor.setSubdivision({ duration: 16, triplet: false });
        expect(shownBar(editor.score)).toBe('16:1 16:2 16:3 16:4 16:5 16:6 16:7 16:8 16:9 16:10 16:11 16:12');
    });

    it('klingt triolisch im richtigen Abstand', () => {
        const editor = editorFromTex(EIGHTHS);
        editor.setSubdivision({ duration: 8, triplet: true });
        expect(sounding(editor.score).map(([start]) => start)).toEqual([0, 320, 640, 960, 1280, 1600, 1920, 2240]);
    });
});

describe('Shuffle', () => {
    const starts = (editor: ReturnType<typeof newEditor>) => sounding(editor.score).map(([start]) => start);

    it('lässt gerade notierte Achtel triolisch klingen und bleibt in der Datei', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS}`);
        editor.moveTo({ bar: 1 });
        editor.toggleShuffle(8);
        expect(shownBar(editor.score, 1)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
        expect(starts(editor).slice(0, 4)).toEqual([0, 480, 960, 1440]);
        expect(starts(editor).slice(8, 12)).toEqual([3840, 3840 + 640, 4800, 4800 + 640]);
        const reopened = readScore('x.gp', writeScore(editor.score, new Settings()), new Settings());
        expect(reopened.masterBars.map(bar => bar.tripletFeel)).toEqual(editor.score.masterBars.map(bar => bar.tripletFeel));
    });

    it('gilt bis zum nächsten Wechsel und geht mit Straight wieder aus', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS} | ${EIGHTHS}`);
        editor.moveTo({ bar: 2 });
        editor.toggleShuffle(16);
        editor.moveTo({ bar: 0 });
        editor.toggleShuffle(8);
        expect(editor.score.masterBars.map(bar => bar.tripletFeel)).toEqual([2, 2, 1]);
        expect(editor.shuffle).toBe(8);
        editor.setSubdivision({ duration: 8, triplet: false });
        expect(editor.score.masterBars.map(bar => bar.tripletFeel)).toEqual([0, 0, 1]);
        expect(editor.shuffle).toBeNull();
        editor.undo();
        expect(editor.shuffle).toBe(8);
    });
});
