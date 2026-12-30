import { midi, model, Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import type { TabEditor } from '../src/renderer/src/editor/editor';
import { createPreview } from '../src/renderer/src/preview';
import { editorFromTex, newEditor, typeFrets } from './helpers';

interface Tone {
    start: number;
    length: number;
    key: number;
    velocity: number;
}

function tonesOf(file: midi.MidiFile): Tone[] {
    const events = file.events.filter(event => event instanceof midi.NoteEvent);
    return events
        .filter(({ type }) => type === midi.MidiEventType.NoteOn)
        .map(on => {
            const off = events.find(e => e.type === midi.MidiEventType.NoteOff && e.noteKey === on.noteKey && e.tick > on.tick)!;
            return { start: on.tick, length: off.tick - on.tick, key: on.noteKey, velocity: on.noteVelocity };
        });
}

/** Alle Töne, die beim Ausführen zu hören sind. */
function heard(editor: TabEditor, action: () => void): Tone[] {
    let tones: Tone[] = [];
    editor.onNotesWritten = notes => (tones = tonesOf(createPreview(notes, new Settings())));
    action();
    return tones;
}

/** Dieselbe Note in der Wiedergabe des ganzen Songs. */
function inSong(editor: TabEditor): Tone[] {
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(editor.score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    return tonesOf(file);
}

describe('Ton beim Schreiben', () => {
    it.each([
        [1, 3840],
        [2, 1920],
        [4, 960],
        [8, 480],
        [16, 240],
        [32, 120]
    ])('ist mit dem Notenwert 1/%i genau %i Ticks lang', (duration, ticks) => {
        const lengthWith = (prepare: (editor: TabEditor) => void) => {
            const editor = newEditor();
            editor.setDuration(duration);
            prepare(editor);
            return heard(editor, () => typeFrets(editor, 5))[0]!.length;
        };
        expect(lengthWith(() => {})).toBe(ticks);
        if (duration > 1) {
            expect(lengthWith(editor => editor.toggleDot())).toBe(ticks * 1.5);
            expect(lengthWith(editor => editor.setTriplets(true))).toBe((ticks * 2) / 3);
        }
    });

    it('endet immer vor dem Ende der Aufnahme, sonst verschluckt alphaTab das Notenende', () => {
        const editor = newEditor();
        editor.setDuration(4);
        typeFrets(editor, 5);
        const { events } = createPreview(editor.currentBeat!.notes, new Settings());
        const ends = events.filter(({ type }) => type === midi.MidiEventType.NoteOff).map(({ tick }) => tick);
        expect(Math.max(...events.map(({ tick }) => tick))).toBeGreaterThan(Math.max(...ends));
    });

    it('klingt neu, wenn man Länge, Lautstärke oder Spieltechnik ändert, und zwar wie im Song', () => {
        const editor = newEditor();
        typeFrets(editor, 5);
        const plain = inSong(editor)[0]!;
        expect(heard(editor, () => editor.setDuration(4))).toEqual([{ ...plain, length: 960 }]);
        for (const effect of ['palmMute', 'staccato', 'ghost', 'accent', 'heavyAccent', 'dead', 'letRing'] as const) {
            const tones = heard(editor, () => editor.toggleEffect(effect));
            expect(tones, effect).toEqual(inSong(editor));
            expect(tones, effect).toHaveLength(1);
            editor.toggleEffect(effect);
        }
        const quiet = heard(editor, () => editor.setDynamics(model.DynamicValue.PP));
        expect(quiet).toEqual(inSong(editor));
        expect(quiet[0]!.velocity).toBeLessThan(plain.velocity);
    });

    it('spielt Hammer-on und Slide zusammen mit der Zielnote', () => {
        for (const effect of ['hammer', 'slide'] as const) {
            const editor = newEditor();
            typeFrets(editor, 5);
            editor.moveRight();
            typeFrets(editor, 7);
            editor.moveTo({ bar: 0, beat: 0 });
            const tones = heard(editor, () => editor.toggleEffect(effect));
            expect(tones, effect).toEqual(inSong(editor));
            expect(tones, effect).toHaveLength(2);
            // Die Zielnote allein klingt für sich, beim Hammer-on leiser als angeschlagen.
            editor.moveTo({ bar: 0, beat: 1 });
            const target = heard(editor, () => typeFrets(editor, 8));
            expect(target, effect).toEqual([{ ...inSong(editor)[1]!, start: 0 }]);
        }
    });

    it('spielt bei gebundenen Noten und Legato-Slides die Note, die dort wirklich klingt', () => {
        const tied = editorFromTex('5.3.4 -.3.4 r.2');
        expect(tonesOf(createPreview(tied.staff.bars[0]!.voices[0]!.beats[1]!.notes, new Settings()))).toEqual(inSong(tied));
        const legato = editorFromTex('5.3{sl}.4 7.3.4 r.2');
        const target = legato.staff.bars[0]!.voices[0]!.beats[1]!.notes;
        expect(tonesOf(createPreview(target, new Settings()))).toEqual(inSong(legato));
    });

    it('spielt einen Akkord ganz, wenn sich seine Lautstärke ändert', () => {
        const editor = newEditor();
        typeFrets(editor, 5);
        editor.moveString(-1);
        typeFrets(editor, 7);
        expect(heard(editor, () => editor.setDynamics(model.DynamicValue.P))).toHaveLength(2);
    });

    it('übernimmt die Lautstärke der Note davor, auch über den Taktstrich', () => {
        const editor = newEditor();
        editor.setDuration(1);
        typeFrets(editor, 5);
        expect(editor.currentBeat!.dynamics).toBe(model.DynamicValue.F);
        editor.setDynamics(model.DynamicValue.PP);
        editor.moveBar(1);
        const tones = heard(editor, () => typeFrets(editor, 7));
        expect(editor.currentBeat!.dynamics).toBe(model.DynamicValue.PP);
        expect(tones[0]!.velocity).toBe(inSong(editor)[0]!.velocity);
    });
});
