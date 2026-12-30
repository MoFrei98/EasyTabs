import { Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import type { TabEditor } from '../src/renderer/src/editor/editor';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex, fillsBar, newEditor, select, shownBar, sounding, typeFrets } from './helpers';

const lastMessage = (editor: TabEditor, action: () => void): string | null => {
    let last: string | null = null;
    editor.onChange = ({ message }) => (last = message);
    action();
    return last;
};
const bars = (editor: TabEditor) => editor.score.masterBars.map((_, bar) => shownBar(editor.score, bar));
const allFull = (editor: TabEditor) => editor.score.masterBars.every((_, bar) => fillsBar(editor.score, bar));

describe('Kopieren und Einfügen', () => {
    it('hängt ein Riff mehrmals an', () => {
        const editor = editorFromTex('5.3.8 7.3.8 8.3.4 r.2 | r.1');
        select(editor, 0, 2);
        expect(lastMessage(editor, () => editor.copy())).toBe('3 Noten kopiert. Strg+V fügt direkt dahinter ein oder dort, wo du den Cursor hinsetzt.');
        expect(editor.selection).not.toBeNull();
        editor.moveTo({ bar: 1, beat: 0 });
        editor.paste();
        editor.paste();
        editor.paste();
        expect(bars(editor)).toEqual(['8:5 8:7 4:8 2:r', '8:5 8:7 4:8 8:5 8:7 4:8', '8:5 8:7 4:8']);
        expect(editor.cursor).toMatchObject({ bar: 2, beat: 3 });
        expect(allFull(editor)).toBe(true);
    });

    it('fügt direkt nach dem Kopieren dahinter ein statt auf sich selbst', () => {
        const editor = editorFromTex('5.3.8 7.3.8 r.4 r.2 | r.1');
        select(editor, 0, 1);
        editor.copy();
        editor.paste();
        expect(shownBar(editor.score)).toBe('8:5 8:7 8:5 8:7 2:r');
        editor.paste();
        expect(shownBar(editor.score)).toBe('8:5 8:7 8:5 8:7 8:5 8:7 4:r');
        // Auch wenn die Markierung vorher aufgehoben wird, egal an welchem Ende der Cursor steht.
        for (const beat of [0, 1]) {
            const other = editorFromTex('5.3.8 7.3.8 r.4 r.2 | r.1');
            select(other, 1 - beat, beat);
            other.copy();
            other.clearSelection();
            other.paste();
            expect(shownBar(other.score)).toBe('8:5 8:7 8:5 8:7 2:r');
        }
    });

    it('kopiert einen Takt mit Vierteltriolen in den nächsten und am Ende in einen neuen', () => {
        const bar = Array(6).fill('(0.6 5.5).4{tu 3}').join(' ');
        const editor = editorFromTex(`${bar} | r.1`);
        editor.selectBar(0);
        editor.copy();
        editor.paste();
        expect(shownBar(editor.score, 1)).toBe(shownBar(editor.score, 0));
        editor.selectBar(1);
        editor.copy();
        editor.paste();
        expect(shownBar(editor.score, 2)).toBe(shownBar(editor.score, 0));
        // Zwei Noten einer Triole nehmen die dritte mit, also geht es hinter der ganzen Triole weiter.
        select(editor, 0, 1);
        editor.copy();
        editor.paste();
        expect(editor.cursor).toMatchObject({ bar: 1, beat: 0 });
    });

    it('kopiert eine einzelne Triolennote auf den nächsten Platz', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        typeFrets(editor, 5, 6, 7);
        editor.moveTo({ bar: 0, beat: 0 });
        editor.copy();
        editor.paste();
        expect(shownBar(editor.score)).toBe('8t:5 8t:5 8t:7');
    });

    it('ist ein einziger Schritt beim Rückgängigmachen', () => {
        const editor = editorFromTex('1.3.4*4 | 2.3.4*4 | 3.3.4*4');
        select(editor, 0, 3, 0, 1);
        editor.copy();
        editor.moveTo({ bar: 2, beat: 0 });
        editor.paste();
        // Der Cursor steht dahinter, dafür kommt noch ein leerer Takt dazu.
        expect(bars(editor)).toEqual(['4:1 4:1 4:1 4:1', '4:2 4:2 4:2 4:2', '4:1 4:1 4:1 4:1', '4:2 4:2 4:2 4:2', '1:r']);
        editor.undo();
        expect(bars(editor)).toEqual(['4:1 4:1 4:1 4:1', '4:2 4:2 4:2 4:2', '4:3 4:3 4:3 4:3']);
    });

    it('ersetzt, was an der Stelle steht, und lässt den Rest auf seiner Zählzeit', () => {
        const editor = editorFromTex('5.3.8 | 1.3.4 2.3.4 3.3.4 4.3.4');
        editor.copy();
        editor.moveTo({ bar: 1, beat: 1 });
        expect(lastMessage(editor, () => editor.paste())).toContain('ersetzt');
        expect(describeBar(editor.score, 1)).toBe('4:1 8:5 8:r 4:3 4:4');
    });

    it('nimmt Akkorde, Spieltechniken und Lautstärke mit', () => {
        const editor = editorFromTex('(3.5{pm} 5.4{pm}).8{dy ff} 7.3{b (0 4)}.8 r.4 r.2 | r.1');
        select(editor, 0, 1);
        editor.copy();
        editor.moveTo({ bar: 1, beat: 0 });
        editor.paste();
        const [chord, bend] = editor.staff.bars[1]!.voices[0]!.beats;
        expect(chord!.notes.map(({ fret, isPalmMute }) => [fret, isPalmMute])).toEqual([[3, true], [5, true]]);
        expect(chord!.dynamics).toBe(editor.staff.bars[0]!.voices[0]!.beats[0]!.dynamics);
        expect(bend!.notes[0]!.hasBend).toBe(true);
    });

    it('kopiert Triolen immer als Ganzes', () => {
        const editor = newEditor();
        editor.setTriplets(true);
        typeFrets(editor, 5, 6, 7);
        select(editor, 0, 1);
        editor.copy();
        editor.moveTo({ bar: 1, beat: 0 });
        editor.paste();
        expect(shownBar(editor.score, 1)).toBe('8t:5 8t:6 8t:7');
        // Steht der Cursor in einer Triole, wird sie als Ganzes ersetzt.
        editor.moveTo({ bar: 1, beat: 1 });
        expect(lastMessage(editor, () => editor.paste())).toContain('ersetzt');
        expect(shownBar(editor.score, 1)).toBe('8t:5 8t:6 8t:7');
        expect(allFull(editor)).toBe(true);
    });

    it('setzt einen einzelnen Schlag auf einen Platz in der Triole und umgekehrt', () => {
        const editor = editorFromTex('9.3.4 r.4 r.2 | 5.3{tu 3}.8 6.3{tu 3}.8 7.3{tu 3}.8 r.4 r.2 | r.1');
        editor.copy();
        editor.moveTo({ bar: 1, beat: 1 });
        editor.paste();
        expect(describeBar(editor.score, 1)).toBe('8t:5 8t:9 8t:7 4:r 2:r');
        editor.moveTo({ bar: 1, beat: 2 });
        editor.copy();
        editor.moveTo({ bar: 2, beat: 0 });
        editor.paste();
        expect(shownBar(editor.score, 2)).toBe('8:7');
        expect(allFull(editor)).toBe(true);
    });

    it('zerschneidet beim Ersetzen keine Triole', () => {
        const editor = editorFromTex('9.3{d}.4 r.8 r.2 | 1.3.4 5.3{tu 3}.8 6.3{tu 3}.8 7.3{tu 3}.8 2.3.2');
        editor.copy();
        editor.moveTo({ bar: 1, beat: 0 });
        editor.paste();
        expect(describeBar(editor.score, 1)).toBe('4.:9 8:r 2:2');
    });

    it('bindet Noten über den Taktstrich und verlängert den Tab', () => {
        const editor = editorFromTex('5.3.2 7.3.2 | 1.3.4 1.3.4 1.3.4 r.4');
        select(editor, 0, 1);
        editor.copy();
        editor.moveTo({ bar: 1, beat: 1 });
        editor.paste();
        expect(shownBar(editor.score, 1)).toBe('4:1 2:5 4:7');
        expect(shownBar(editor.score, 2)).toBe('4:7');
        expect(editor.staff.bars[2]!.voices[0]!.beats[0]!.notes[0]!.isTieDestination).toBe(true);
        expect(allFull(editor)).toBe(true);
        // Die gebundene Note klingt einmal und so lange wie das Original.
        expect(sounding(editor.score).at(-1)![0]).toBe(3840 + 3 * 960);
        const again = readScore('a.gp', writeScore(editor.score, new Settings()), new Settings());
        expect(shownBar(again, 2)).toBe('4:7');
        expect(again.tracks[0]!.staves[0]!.bars[2]!.voices[0]!.beats[0]!.notes[0]!.isTieDestination).toBe(true);
    });

    it('lehnt ab, wenn eine Triole über den Taktstrich reichen würde', () => {
        const editor = editorFromTex('5.3{tu 3}.4 6.3{tu 3}.4 7.3{tu 3}.4 r.2 | 1.3.4*4');
        select(editor, 0, 2);
        editor.copy();
        editor.moveTo({ bar: 1, beat: 3 });
        expect(lastMessage(editor, () => editor.paste())).toContain('über den Taktstrich');
        expect(shownBar(editor.score, 1)).toBe('4:1 4:1 4:1 4:1');
    });

    it('fügt in andere Dateien und Spuren mit weniger Saiten ein', () => {
        const from = editorFromTex('\\tuning (E4 B3 G3 D3 A2 E2 B1) (0.7 2.6 3.1).4 r.4 r.2');
        from.copy();
        const to = newEditor();
        to.clip = from.clip;
        expect(lastMessage(to, () => to.paste())).toContain('1 Note fehlt');
        expect(to.staff.bars[0]!.voices[0]!.beats[0]!.notes.map(({ string, fret }) => [string, fret]).sort()).toEqual([[1, 2], [6, 3]]);
    });

    it('schneidet Takte und einzelne Noten aus', () => {
        const editor = editorFromTex('1.3.8*8 | 2.3.8*8 | 3.3.4*4');
        editor.selectBar(1);
        expect(lastMessage(editor, () => editor.cut())).toContain('8 Noten ausgeschnitten');
        expect(bars(editor)[1]).toBe('1:r');
        expect(editor.cursor).toMatchObject({ bar: 1, beat: 0 });
        editor.paste();
        expect(bars(editor)[1]).toBe(Array(8).fill('8:2').join(' '));
        editor.moveTo({ bar: 2, beat: 1 });
        editor.cut();
        expect(bars(editor)[2]).toBe('4:3 4:r 4:3 4:3');
        editor.moveTo({ bar: 2, beat: 1 });
        expect(lastMessage(editor, () => editor.cut())).toContain('keine Noten');
    });

    it('sagt, wenn nichts zu kopieren oder einzufügen ist', () => {
        const editor = newEditor();
        expect(lastMessage(editor, () => editor.paste())).toContain('Noch nichts kopiert');
        expect(lastMessage(editor, () => editor.copy())).toBe('Hier steht nichts zum Kopieren.');
        expect(editor.document.canUndo).toBe(false);
    });
});
