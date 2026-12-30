import { model } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { TabEditor } from '../src/renderer/src/editor/editor';
import { barTicks } from '../src/renderer/src/editor/rhythm';
import { describeBar, editorFromTex, fillsBar, newEditor, typeFrets } from './helpers';

describe('Bünde eingeben', () => {
    it('gibt Pausen den gewählten Notenwert', () => {
        const editor = newEditor();
        typeFrets(editor, 3);
        expect(describeBar(editor.score)).toBe('8:3 8:r 4:r 2:r');
        editor.moveRight();
        typeFrets(editor, 5);
        expect(describeBar(editor.score)).toBe('8:3 8:5 4:r 2:r');
    });

    it('verbindet schnelle Ziffern und trennt langsame', () => {
        const editor = newEditor();
        editor.typeDigit(1, 0);
        editor.typeDigit(2, 300);
        expect(editor.currentNote!.fret).toBe(12);
        editor.typeDigit(3, 5000);
        expect(editor.currentNote!.fret).toBe(3);
        editor.typeDigit(9, 5100);
        expect(editor.currentNote!.fret).toBe(9);
    });

    it('zählt eine zweistellige Zahl als einen Schritt beim Rückgängigmachen', () => {
        const editor = newEditor();
        typeFrets(editor, 12);
        editor.undo();
        expect(describeBar(editor.score)).toBe('1:r');
        expect(editor.document.canUndo).toBe(false);
        editor.redo();
        expect(editor.currentNote!.fret).toBe(12);
    });

    it('baut Akkorde auf mehreren Saiten', () => {
        const editor = newEditor();
        typeFrets(editor, 3);
        editor.moveString(-1);
        typeFrets(editor, 5);
        expect(describeBar(editor.score)).toBe('8:3+5 8:r 4:r 2:r');
        expect(editor.currentBeat!.notes.map(n => n.string).sort()).toEqual([5, 6]);
    });

    it('überschreibt beim Tippen keine Noten dahinter', () => {
        const editor = editorFromTex('r.16 5.3.16 r.8 r.4 r.2');
        editor.setDuration(4);
        typeFrets(editor, 7);
        expect(describeBar(editor.score)).toBe('16:7 16:5 8:r 4:r 2:r');
    });

    it('setzt Pausen mit dem gewählten Wert und geht weiter', () => {
        const editor = newEditor();
        editor.enterRest();
        typeFrets(editor, 7);
        expect(describeBar(editor.score)).toBe('8:r 8:7 4:r 2:r');
    });

    it('löscht Noten und lässt eine Pause stehen', () => {
        const editor = newEditor();
        typeFrets(editor, 3);
        editor.delete();
        expect(describeBar(editor.score)).toBe('8:r 8:r 4:r 2:r');
    });
});

describe('Notenwerte', () => {
    it('verlängern in die Pausen dahinter und kürzen mit Pausen auf', () => {
        const editor = newEditor();
        typeFrets(editor, 3);
        editor.setDuration(2);
        expect(describeBar(editor.score)).toBe('2:3 2:r');
        editor.toggleDot();
        expect(describeBar(editor.score)).toBe('2.:3 4:r');
        editor.setDuration(16);
        expect(describeBar(editor.score)).toBe('16:3 16:r 8:r 4:r 4:r 4:r');
    });

    it('lehnen Werte ab, die über den Takt hinausgehen', () => {
        const editor = editorFromTex('1.3.2 2.3.4 3.3.4');
        editor.moveTo({ beat: 2 });
        editor.setDuration(2);
        expect(describeBar(editor.score)).toBe('2:1 4:2 4:3');
    });

    it('melden jede geschriebene oder geänderte Note zum Anhören, sonst nichts', () => {
        const editor = newEditor();
        const heard: string[] = [];
        editor.onNotesWritten = notes => heard.push(notes.map(note => `${note.fret}/${note.string}`).join(' '));
        typeFrets(editor, 5);
        editor.moveRight();
        editor.moveString(-1);
        // Bei 12 klingt erst die 1, mit der zweiten Ziffer dann die 12.
        typeFrets(editor, 12);
        editor.delete();
        editor.undo();
        editor.moveTo({});
        editor.toggleEffect('vibrato');
        editor.setDynamics(model.DynamicValue.PP);
        editor.setDuration(4);
        editor.moveTo({ string: 1 });
        // Auf dieser Saite steht nichts, was sich ändern ließe.
        editor.toggleEffect('vibrato');
        editor.enterRest();
        // In Triolen springt der Cursor weiter, gemeint ist trotzdem die getippte Note.
        editor.moveTo({ bar: 1, beat: 0, string: 6 });
        editor.setTriplets(true);
        typeFrets(editor, 7, 8);
        expect(heard).toEqual(['5/6', '1/5', '12/5', '12/5', '12/5', '12/5', '7/6', '8/6']);
    });

    it('halten den Takt bei beliebigen Eingaben immer genau voll', () => {
        let seed = 42;
        const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
        const editor = newEditor(4, 4, 3);
        const durations = [1, 2, 4, 8, 16, 32];
        for (let step = 0; step < 1500; step++) {
            [
                () => typeFrets(editor, random(25)),
                () => typeFrets(editor, random(25)),
                () => editor.setDuration(durations[random(6)]!),
                () => editor.toggleDot(),
                () => editor.toggleTriplet(),
                () => editor.setTriplets(!editor.triplets),
                () => editor.moveLeft(),
                () => editor.moveRight(),
                () => editor.moveBar(random(2) ? 1 : -1),
                () => editor.moveString(random(2) ? 1 : -1),
                () => editor.enterRest(),
                () => editor.delete(),
                () => editor.deleteBack(),
                () => editor.moveLeft(true),
                () => editor.setTriplets(random(2) === 0),
                () => editor.toggleShuffle(random(2) ? 8 : 16),
                () => editor.undo(),
                () => editor.redo(),
                () => editor.toggleEffect((['hammer', 'slide', 'bend', 'vibrato', 'palmMute', 'dead'] as const)[random(6)]!),
                () => random(4) === 0 && editor.insertBar(),
                () => random(4) === 0 && editor.deleteBar()
            ][random(21)]!();
            const broken = editor.score.masterBars.findIndex((_, bar) => !fillsBar(editor.score, bar));
            expect(broken, `Schritt ${step}: ${broken >= 0 ? describeBar(editor.score, broken) : ''}`).toBe(-1);
            expect(editor.currentBeat).not.toBeNull();
            // Offene Zeit gibt es nur am Taktende, ganz leere Takte zeigen ihre Pause.
            for (const { voices } of editor.staff.bars) {
                expect(voices[0]!.beats.map(beat => (beat.isEmpty ? 'o' : 'x')).join('')).toMatch(/^x+o*$/);
            }
        }
    }, 30_000);
});

describe('Takte und Stück', () => {
    it('hängt am Ende einen Takt an', () => {
        const editor = newEditor(3, 4, 1);
        editor.moveRight();
        editor.moveRight();
        expect(editor.score.masterBars).toHaveLength(2);
        expect(barTicks(editor.score.masterBars[1]!)).toBe(2880);
        expect(editor.cursor).toMatchObject({ bar: 1, beat: 0 });
    });

    it('fügt Takte in allen Spuren ein und löscht sie wieder', () => {
        const editor = editorFromTex('1.3.1 | 2.3.1 \\track \\staff{tabs} 3.3.1 | 4.3.1');
        editor.moveTo({ bar: 1 });
        editor.insertBar();
        expect([0, 1, 2].map(bar => describeBar(editor.score, bar))).toEqual(['1:1', '1:r', '1:2']);
        expect([0, 1, 2].map(bar => describeBar(editor.score, bar, 1))).toEqual(['1:3', '1:r', '1:4']);
        editor.deleteBar();
        expect([0, 1].map(bar => describeBar(editor.score, bar, 1))).toEqual(['1:3', '1:4']);
    });

    it('behält das Tempo, wenn vorne ein Takt dazukommt oder wegfällt', () => {
        const editor = newEditor();
        editor.setTempo(97);
        editor.insertBar();
        expect(editor.score.tempo).toBe(97);
        editor.deleteBar();
        expect(editor.score.tempo).toBe(97);
    });

    it('merkt sich, ob es ungespeicherte Änderungen gibt', () => {
        const editor = newEditor();
        expect(editor.document.isDirty).toBe(false);
        typeFrets(editor, 3);
        expect(editor.document.isDirty).toBe(true);
        editor.document.markSaved();
        expect(editor.document.isDirty).toBe(false);
        editor.undo();
        expect(editor.document.isDirty).toBe(true);
        editor.redo();
        expect(editor.document.isDirty).toBe(false);
    });

    it('lässt Schlagzeugspuren unverändert', () => {
        const { score } = editorFromTex('1.3.1 \\track \\staff{tabs} 2.3.1');
        score.tracks[1]!.staves[0]!.isPercussion = true;
        const editor = new TabEditor(score);
        editor.moveTo({ track: 1 });
        const messages: (string | null)[] = [];
        editor.onChange = change => messages.push(change.message);
        typeFrets(editor, 5);
        expect(messages.at(-1)).toContain('nur ansehen');
        expect(editor.document.canUndo).toBe(false);
    });
});
