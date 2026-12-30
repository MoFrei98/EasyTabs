import { Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { TabEditor } from '../src/renderer/src/editor/editor';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex, fillsBar, newEditor, select, shownBar, typeFrets } from './helpers';

const EIGHTHS = '1.3.8 2.3.8 3.3.8 4.3.8 5.3.8 6.3.8 7.3.8 8.3.8';

function watch(editor: TabEditor): () => string | null {
    let last: string | null = null;
    editor.onChange = ({ message }) => (last = message);
    return () => last;
}

describe('Offenes Taktende', () => {
    it('zeigt nach der ersten Note keine Pausen, die niemand gesetzt hat', () => {
        const editor = newEditor();
        expect(shownBar(editor.score)).toBe('1:r');
        typeFrets(editor, 3);
        expect(shownBar(editor.score)).toBe('8:3');
        expect(fillsBar(editor.score, 0)).toBe(true);
        editor.moveRight();
        editor.enterRest();
        typeFrets(editor, 5);
        expect(shownBar(editor.score)).toBe('8:3 8:r 8:5');
    });

    it('zeigt eine Lücke zwischen Noten als Pause', () => {
        const editor = newEditor();
        typeFrets(editor, 3);
        editor.moveTo({ beat: 2 });
        typeFrets(editor, 5);
        expect(shownBar(editor.score)).toBe('8:3 8:r 8:5');
    });

    it('lässt gesetzte Pausen stehen, wenn Triolen davor Zeit freigeben oder brauchen', () => {
        const editor = newEditor();
        typeFrets(editor, 1);
        for (const fret of [2, 3]) {
            editor.moveRight();
            typeFrets(editor, fret);
        }
        editor.moveRight();
        editor.enterRest();
        select(editor, 0, 2);
        editor.toggleTriplet();
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:3 8:r');
        editor.toggleTriplet();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:r');
    });

    it('bleibt nach Speichern und Öffnen offen', () => {
        const editor = newEditor(4, 4, 2);
        typeFrets(editor, 3);
        const bytes = writeScore(editor.score, new Settings());
        const reopened = new TabEditor(readScore('x.gp', bytes, new Settings()));
        expect(describeBar(reopened.score)).toBe(describeBar(editor.score));
        expect(shownBar(reopened.score)).toBe('8:3');
        expect(shownBar(reopened.score, 1)).toBe('1:r');
        reopened.moveRight();
        typeFrets(reopened, 5);
        expect(shownBar(reopened.score)).toBe('8:3 8:5');
    });

    it('lässt Pausen aus geöffneten Dateien sichtbar', () => {
        const editor = editorFromTex('1.3.4 r.4 r.2');
        editor.moveTo({ beat: 0 });
        editor.setDuration(8);
        expect(shownBar(editor.score)).toBe('8:1 8:r 4:r 2:r');
    });
});

describe('Entf', () => {
    it('macht aus der Note eine Pause und entfernt beim zweiten Mal auch die', () => {
        const editor = editorFromTex(EIGHTHS);
        const message = watch(editor);
        editor.moveTo({ beat: 2 });
        editor.delete();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:r 8:4 8:5 8:6 8:7 8:8');
        expect(message()).toContain('Nochmal Entf');
        editor.delete();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:4 8:5 8:6 8:7 8:8');
        expect(fillsBar(editor.score, 0)).toBe(true);
        expect(editor.cursor.beat).toBe(2);
        editor.undo();
        editor.undo();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
    });

    it('entfernt gesetzte Pausen, auch die letzte im Takt', () => {
        const editor = editorFromTex('1.3.4 r.8 2.3.8 r.4 r.4');
        editor.moveTo({ beat: 1 });
        editor.delete();
        expect(shownBar(editor.score)).toBe('4:1 8:2 4:r 4:r');
        editor.moveTo({ beat: 2 });
        editor.delete();
        editor.delete();
        expect(shownBar(editor.score)).toBe('4:1 8:2');
        expect(fillsBar(editor.score, 0)).toBe(true);
    });

    it('findet eine einzelne Note auf jeder Saite, im Akkord zählt die Saite', () => {
        const editor = editorFromTex('1.3.2 (2.3 4.4).2');
        editor.moveTo({ beat: 0, string: 6 });
        editor.delete();
        expect(describeBar(editor.score)).toBe('2:r 2:2+4');
        const message = watch(editor);
        editor.moveTo({ beat: 1, string: 6 });
        editor.delete();
        expect(message()).toContain('Auf dieser Saite');
        editor.moveTo({ beat: 1, string: 3 });
        editor.delete();
        expect(editor.currentBeat!.notes).toHaveLength(1);
    });

    it('löscht markierte Noten und danach die markierten Pausen', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS}`);
        select(editor, 6, 1, 0, 1);
        editor.delete();
        expect(shownBar(editor.score, 0)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:r 8:r');
        editor.delete();
        expect(shownBar(editor.score, 0)).toBe('8:1 8:2 8:3 8:4 8:5 8:6');
        expect(shownBar(editor.score, 1)).toBe('8:3 8:4 8:5 8:6 8:7 8:8');
        expect([0, 1].every(bar => fillsBar(editor.score, bar))).toBe(true);
        expect(editor.selection).toBeNull();
        editor.selectAll();
        editor.delete();
        editor.selectAll();
        editor.delete();
        expect([shownBar(editor.score, 0), shownBar(editor.score, 1)]).toEqual(['1:r', '1:r']);
    });

    it('entfernt Triolen aus Pausen ganz, einzelne Pausen darin aber nicht', () => {
        const editor = newEditor();
        const message = watch(editor);
        editor.toggleTriplet();
        typeFrets(editor, 1);
        editor.delete();
        expect(message()).toContain('Triole');
        editor.moveTo({ beat: 0 });
        editor.delete();
        editor.delete();
        expect(shownBar(editor.score)).toBe('1:r');
    });

    it('sagt, wenn es nichts zu löschen gibt', () => {
        const editor = newEditor();
        const message = watch(editor);
        editor.delete();
        expect(message()).toContain('leer');
        typeFrets(editor, 3);
        editor.moveRight();
        editor.delete();
        expect(message()).toContain('nichts');
        expect(shownBar(editor.score)).toBe('8:3');
    });
});

describe('Rücktaste', () => {
    it('nimmt die letzte Eingabe zurück, auch über den Taktstrich', () => {
        const editor = editorFromTex(`${EIGHTHS} | r.1`);
        editor.moveTo({ bar: 1, beat: 0 });
        editor.deleteBack();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7');
        expect(editor.cursor).toMatchObject({ bar: 0, beat: 7 });
        editor.deleteBack();
        expect(shownBar(editor.score)).toBe('8:1 8:2 8:3 8:4 8:5 8:6');
        editor.undo();
        expect(editor.cursor).toMatchObject({ bar: 0, beat: 7 });
    });

    it('lässt in Triolen den Platz frei, damit man neu tippen kann', () => {
        const editor = newEditor();
        editor.toggleTriplet();
        typeFrets(editor, 1, 2, 3);
        editor.deleteBack();
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:r');
        typeFrets(editor, 4);
        expect(shownBar(editor.score)).toBe('8t:1 8t:2 8t:4');
    });
});
