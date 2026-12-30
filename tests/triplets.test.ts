import { describe, expect, it } from 'vitest';
import { describeBar, editorFromTex, fillsBar, newEditor, typeFrets } from './helpers';

describe('Triolen', () => {
    it('entstehen mit T und drei Bünden', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        typeFrets(editor, 5, 7, 8);

        expect(describeBar(editor.score)).toBe('8t:5 8t:7 8t:8 4:r 2:r');
        expect(editor.cursor).toMatchObject({ bar: 0, beat: 3 });
        const group = editor.score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!.tupletGroup!;
        expect(group.beats).toHaveLength(3);
        expect(group.isFull).toBe(true);
    });

    it('richten sich nach dem gewählten Notenwert', () => {
        const editor = newEditor();
        editor.setDuration(4);
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('4t:r 4t:r 4t:r 2:r');
        editor.undo();
        editor.setDuration(16);
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('16t:r 16t:r 16t:r 8:r 4:r 2:r');
    });

    it('nehmen zweistellige Bünde an, obwohl der Cursor weiterspringt', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        typeFrets(editor, 12, 15, 12);
        expect(describeBar(editor.score)).toBe('8t:12 8t:15 8t:12 4:r 2:r');
        expect(editor.cursor.beat).toBe(3);
    });

    it('trennen zügig getippte einzelne Bünde', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        [1, 2, 3].forEach((fret, i) => editor.typeDigit(fret, i * 400));
        expect(describeBar(editor.score)).toBe('8t:1 8t:2 8t:3 4:r 2:r');
    });

    it('nehmen mit Enter jeden Bund einzeln, egal wie schnell', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        [1, 2, 3].forEach((fret, i) => {
            editor.typeDigit(fret, i * 50);
            editor.confirm();
        });
        expect(describeBar(editor.score)).toBe('8t:1 8t:2 8t:3 4:r 2:r');
        expect(editor.cursor.beat).toBe(3);
        editor.typeDigit(5, 1000);
        editor.confirm();
        expect(editor.cursor.beat).toBe(4);
    });

    it('füllen im Dauermodus ganze Takte und legen neue an', () => {
        const editor = newEditor(4, 4, 1);
        editor.toggleTripletLock();
        typeFrets(editor, 1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4);
        expect(describeBar(editor.score, 0)).toBe(
            '8t:1 8t:2 8t:3 8t:4 8t:5 8t:6 8t:7 8t:8 8t:9 8t:1 8t:2 8t:3'
        );
        expect(describeBar(editor.score, 1)).toBe('8t:4 8t:r 8t:r 4:r 2:r');
    });

    it('machen aus drei vorhandenen Achteln eine Triole, spätere Noten rücken auf', () => {
        const editor = editorFromTex('5.3.8 7.3.8 8.3.8 1.3.8 2.3.2');
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('8t:5 8t:7 8t:8 8:1 2:2 8:r');
        expect(fillsBar(editor.score, 0)).toBe(true);
    });

    it('übernehmen vorhandene Noten, wenn weniger als drei da sind', () => {
        const editor = editorFromTex('5.3.8 7.3.8 r.4 r.2');
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('8t:5 8t:7 8t:r 4:r 2:r');
    });

    it('verändern nichts, wenn kein Platz ist', () => {
        const editor = editorFromTex('1.3.2 2.3.4 3.3.8 4.3.8');
        const messages: (string | null)[] = [];
        editor.onChange = change => messages.push(change.message);
        editor.moveTo({ beat: 3 });
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('2:1 4:2 8:3 8:4');
        expect(messages.at(-1)).toContain('kein Platz');
        expect(editor.document.canUndo).toBe(false);
    });

    it('verdrängen keine Noten, wenn mehr als drei im Weg stehen', () => {
        const editor = editorFromTex('1.3.16 2.3.16 3.3.16 4.3.16 r.4 r.2');
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('16:1 16:2 16:3 16:4 4:r 2:r');
    });

    it('lassen sich mit T wieder auflösen', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        typeFrets(editor, 5, 7);
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('8:5 8:7 4:r 2:r');
        expect(editor.cursor.beat).toBe(0);
    });

    it('erlauben ungleiche Werte in der Gruppe (Shuffle)', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        typeFrets(editor, 5);
        editor.moveTo({ beat: 0 });
        editor.setDuration(4);
        expect(describeBar(editor.score)).toBe('4t:5 8t:r 4:r 2:r');
        editor.setDuration(2);
        expect(describeBar(editor.score)).toBe('4t:5 8t:r 4:r 2:r');
        expect(fillsBar(editor.score, 0)).toBe(true);
    });

    it('funktionieren auch in 3/4 und 6/8', () => {
        for (const [numerator, denominator] of [[3, 4], [6, 8]] as const) {
            const editor = newEditor(numerator, denominator, 1);
            editor.toggleTriplet();
            typeFrets(editor, 1, 2, 3);
            expect(describeBar(editor.score)).toMatch(/^8t:1 8t:2 8t:3 /);
            expect(fillsBar(editor.score, 0)).toBe(true);
        }
    });
});
