import { midi, Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import type { TabEditor } from '../src/renderer/src/editor/editor';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex, fillsBar, newEditor, typeFrets } from './helpers';

function select(editor: TabEditor, from: number, to: number, fromBar = 0, toBar = fromBar): void {
    editor.moveTo({ bar: fromBar, beat: from });
    editor.moveTo({ bar: toBar, beat: to }, true);
}

/** Markiert Schläge im ersten Takt, drückt T und beschreibt das Ergebnis. */
function mark(bar: string, from: number, to: number): string {
    const editor = editorFromTex(bar);
    select(editor, from, to);
    editor.toggleTriplet();
    expect(fillsBar(editor.score, 0)).toBe(true);
    for (const beat of editor.score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats) {
        // So erkennt auch alphaTab jede Gruppe als vollständig und zeichnet eine Klammer mit 3.
        expect(beat.tupletGroup?.isFull ?? true).toBe(true);
    }
    return describeBar(editor.score);
}

const EIGHTHS = '1.3.8 2.3.8 3.3.8 4.3.8 5.3.8 6.3.8 7.3.8 8.3.8';

describe('Markierte Noten', () => {
    it('werden zur Triole, die Noten dahinter rücken auf', () => {
        expect(mark(EIGHTHS, 0, 2)).toBe('8t:1 8t:2 8t:3 8:4 8:5 8:6 8:7 8:8 8:r');
        expect(mark(EIGHTHS, 2, 4)).toBe('8:1 8:2 8t:3 8t:4 8t:5 8:6 8:7 8:8 8:r');
        expect(mark('1.3.4 2.3.4 3.3.4 4.3.4', 0, 2)).toBe('4t:1 4t:2 4t:3 4:4 4:r');
        expect(mark('1.3.16 2.3.16 3.3.16 4.3.16 r.4 r.2', 0, 2)).toBe('16t:1 16t:2 16t:3 16:4 16:r 4:r 2:r');
    });

    it('werden zu mehreren Triolen auf einmal', () => {
        expect(mark(EIGHTHS, 0, 5)).toBe('8t:1 8t:2 8t:3 8t:4 8t:5 8t:6 8:7 8:8 4:r');
    });

    it('füllen eine angefangene Triole mit Pausen auf', () => {
        expect(mark(EIGHTHS, 0, 7)).toBe('8t:1 8t:2 8t:3 8t:4 8t:5 8t:6 8t:7 8t:8 8t:r 4:r');
        expect(mark('1.3.8 2.3.8 r.4 r.2', 0, 1)).toBe('8t:1 8t:2 8t:r 4:r 2:r');
        expect(mark('1.3.8 2.3.8 3.3.8 4.3.8 5.3.2', 0, 3)).toBe('8t:1 8t:2 8t:3 8t:4 8t:r 8t:r 2:5');
    });

    it('lassen Pausen am Rand und dazwischen liegen, Pausen in der Triole zählen mit', () => {
        expect(mark('r.4 1.3.8 2.3.8 3.3.8 r.8 r.4', 0, 5)).toBe('4:r 8t:1 8t:2 8t:3 2:r');
        expect(mark('1.3.8 2.3.8 3.3.8 r.8 4.3.8 5.3.8 6.3.8 r.8', 0, 7)).toBe('8t:1 8t:2 8t:3 4:r 8t:4 8t:5 8t:6 4:r');
        expect(mark('1.3.8 r.8 3.3.8 r.8 r.2', 0, 2)).toBe('8t:1 8t:r 8t:3 4:r 2:r');
    });

    it('dürfen verschieden lang sein (Shuffle)', () => {
        expect(mark('1.3.4 2.3.8 3.3.4 4.3.8 r.4', 0, 3)).toBe('4t:1 8t:2 4t:3 8t:4 2:r');
    });

    it('lassen vorhandene Triolen in der Markierung unverändert', () => {
        const triplet = '1.3.8{tu 3} 2.3.8{tu 3} 3.3.8{tu 3}';
        expect(mark(`${triplet} 4.3.8 5.3.8 6.3.8 r.8 r.4`, 0, 5)).toBe('8t:1 8t:2 8t:3 8t:4 8t:5 8t:6 2:r');
    });

    it('werden über Taktgrenzen hinweg je Takt zusammengefasst', () => {
        const editor = editorFromTex(`${EIGHTHS} | ${EIGHTHS} | ${EIGHTHS}`);
        select(editor, 5, 2, 0, 1);
        editor.toggleTriplet();
        expect(describeBar(editor.score, 0)).toBe('8:1 8:2 8:3 8:4 8:5 8t:6 8t:7 8t:8 8:r');
        expect(describeBar(editor.score, 1)).toBe('8t:1 8t:2 8t:3 8:4 8:5 8:6 8:7 8:8 8:r');
        expect(describeBar(editor.score, 2)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
        expect(editor.selection).toEqual({ start: { bar: 0, beat: 5 }, end: { bar: 1, beat: 2 } });

        editor.undo();
        expect(describeBar(editor.score, 0)).toBe('8:1 8:2 8:3 8:4 8:5 8:6 8:7 8:8');
    });

    it('sind nach zweimal T wieder wie vorher', () => {
        for (const [bar, from, to] of [
            [EIGHTHS, 0, 7],
            [EIGHTHS, 0, 2],
            ['1.3.8 r.8 3.3.8 r.8 r.2', 0, 2],
            ['1.3.4 2.3.8 3.3.4 4.3.8 r.4', 0, 3]
        ] as const) {
            const editor = editorFromTex(bar);
            const before = describeBar(editor.score);
            select(editor, from, to);
            editor.toggleTriplet();
            expect(describeBar(editor.score)).toContain('t:');
            editor.toggleTriplet();
            expect(describeBar(editor.score)).toBe(before);
        }
    });

    it('bleiben unverändert, wenn keine Triole möglich ist', () => {
        const editor = editorFromTex(`${EIGHTHS} | r.1`);
        const messages: (string | null)[] = [];
        editor.onChange = change => messages.push(change.message);
        editor.moveTo({ bar: 1 });
        editor.selectBar(1);
        expect(editor.selection).toBeNull();
        select(editor, 0, 0, 0, 0);
        expect(editor.selection).toBeNull();

        const rests = editorFromTex('r.2 r.2');
        rests.onChange = change => messages.push(change.message);
        rests.selectAll();
        rests.toggleTriplet();
        expect(messages.at(-1)).toContain('keine Noten');
        expect(rests.document.canUndo).toBe(false);
        expect(rests.selection).not.toBeNull();
    });

    it('nehmen Notenwert, Punktierung, Spieltechnik und Löschen gemeinsam an', () => {
        const editor = editorFromTex(EIGHTHS);
        select(editor, 0, 3);
        editor.setDuration(16);
        expect(describeBar(editor.score)).toBe('16:1 16:2 16:3 16:4 8:5 8:6 8:7 8:8 4:r');
        editor.toggleDot();
        expect(describeBar(editor.score)).toBe('16.:1 16.:2 16.:3 16.:4 8:5 8:6 8:7 8:8 8:r');
        editor.toggleDot();
        editor.toggleEffect('palmMute');
        expect(editor.selectedNotes).toHaveLength(4);
        expect(editor.selectedNotes.every(note => note.isPalmMute)).toBe(true);
        editor.toggleEffect('palmMute');
        expect(editor.selectedNotes.some(note => note.isPalmMute)).toBe(false);
        editor.deleteNote();
        expect(describeBar(editor.score)).toBe('16:r 16:r 16:r 16:r 8:5 8:6 8:7 8:8 4:r');
        expect(fillsBar(editor.score, 0)).toBe(true);
    });

    it('ändern den Wert ganzer Triolen, aber nicht den einer halben', () => {
        const editor = editorFromTex(EIGHTHS);
        select(editor, 0, 2);
        editor.toggleTriplet();
        editor.setDuration(16);
        expect(describeBar(editor.score)).toBe('16t:1 16t:2 16t:3 8:4 8:5 8:6 8:7 8:8 4:r');
        select(editor, 0, 1);
        editor.setDuration(8);
        expect(describeBar(editor.score)).toBe('16t:1 16t:2 16t:3 8:4 8:5 8:6 8:7 8:8 4:r');
    });

    it('verlieren die Markierung beim Bewegen und Tippen', () => {
        const editor = newEditor();
        typeFrets(editor, 1);
        editor.moveRight(true);
        expect(editor.selection).not.toBeNull();
        editor.moveRight();
        expect(editor.selection).toBeNull();
        editor.moveLeft(true);
        typeFrets(editor, 5);
        expect(editor.selection).toBeNull();
    });
});

describe('Triolen in der Wiedergabe', () => {
    /** Startzeit und Länge aller Töne in Ticks, 960 pro Viertel. */
    function sounding(editor: TabEditor): [start: number, length: number][] {
        const file = new midi.MidiFile();
        const handler = new midi.AlphaSynthMidiFileHandler(file);
        new midi.MidiFileGenerator(editor.score, new Settings(), handler).generate();
        const events = file.events.filter(event => event instanceof midi.NoteEvent);
        const ends = events.filter(event => event.type === midi.MidiEventType.NoteOff);
        return events
            .filter(event => event.type === midi.MidiEventType.NoteOn && event.channel === 0)
            .map(on => [on.tick, ends.find(off => off.noteKey === on.noteKey && off.tick > on.tick)!.tick - on.tick]);
    }

    it('klingen drei Noten in der Zeit von zweien', () => {
        const editor = editorFromTex(EIGHTHS);
        const straight = sounding(editor).map(([start]) => start);
        expect(straight.slice(0, 4)).toEqual([0, 480, 960, 1440]);

        select(editor, 0, 5);
        editor.toggleTriplet();
        const starts = sounding(editor).map(([start]) => start);
        expect(starts).toEqual([0, 320, 640, 960, 1280, 1600, 1920, 2400]);
        expect(sounding(editor).slice(0, 6).every(([, length]) => length > 250 && length <= 320)).toBe(true);
    });

    it('klingen nach Speichern und Öffnen gleich', () => {
        const editor = editorFromTex(EIGHTHS);
        select(editor, 0, 7);
        editor.toggleTriplet();
        const reopened = readScore('x.gp', writeScore(editor.score, new Settings()), new Settings());
        expect(describeBar(reopened)).toBe(describeBar(editor.score));
        expect(reopened.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats.map(beat => beat.playbackStart).slice(0, 9)).toEqual(
            [0, 320, 640, 960, 1280, 1600, 1920, 2240, 2560]
        );
    });
});
