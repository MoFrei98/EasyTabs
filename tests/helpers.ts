import { importer, midi, model, Settings } from '@coderline/alphatab';
import { TabEditor } from '../src/renderer/src/editor/editor';
import { createScore, TUNINGS } from '../src/renderer/src/editor/new-score';
import { barTicks, beatTicks } from '../src/renderer/src/editor/rhythm';

export function newEditor(numerator = 4, denominator = 4, barCount = 4): TabEditor {
    return new TabEditor(
        createScore(
            { title: 'Test', tempo: 120, timeSignature: { numerator, denominator }, tuning: TUNINGS[0]! },
            barCount
        )
    );
}

export function editorFromTex(bars: string): TabEditor {
    return new TabEditor(importer.ScoreLoader.loadAlphaTex(`\\staff{tabs} ${bars}`));
}

/** Kurzschrift eines Takts: `8t:5` = Achteltriole mit Bund 5, `4:r` = Viertelpause, `8.:3+5` = punktiert, Akkord. */
export function describeBar(score: model.Score, bar = 0, track = 0): string {
    return score.tracks[track]!.staves[0]!.bars[bar]!.voices[0]!.beats.map(beat => {
        const tuplet = beat.hasTuplet ? (beat.tupletNumerator === 3 ? 't' : `(${beat.tupletNumerator})`) : '';
        const frets = beat.notes.map(note => note.fret).join('+') || 'r';
        return `${beat.duration}${'.'.repeat(beat.dots)}${tuplet}:${frets}`;
    }).join(' ');
}

/** Wie `describeBar`, aber ohne die offene Zeit am Taktende: So steht der Takt auf dem Blatt. */
export function shownBar(score: model.Score, bar = 0): string {
    const { beats } = score.tracks[0]!.staves[0]!.bars[bar]!.voices[0]!;
    return describeBar(score, bar).split(' ').filter((_, index) => !beats[index]!.isEmpty).join(' ');
}

/** Startzeit und Länge aller Töne in Ticks, 960 pro Viertel. */
export function sounding(score: model.Score): [start: number, length: number][] {
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const events = file.events.filter(event => event instanceof midi.NoteEvent);
    const ends = events.filter(event => event.type === midi.MidiEventType.NoteOff);
    return events
        .filter(event => event.type === midi.MidiEventType.NoteOn && event.channel === 0)
        .map(on => [on.tick, ends.find(off => off.noteKey === on.noteKey && off.tick > on.tick)!.tick - on.tick]);
}

export function select(editor: TabEditor, from: number, to: number, fromBar = 0, toBar = fromBar): void {
    editor.moveTo({ bar: fromBar, beat: from });
    editor.moveTo({ bar: toBar, beat: to }, true);
}

export function fillsBar(score: model.Score, bar: number): boolean {
    const ticks = score.tracks[0]!.staves[0]!.bars[bar]!.voices[0]!.beats.reduce((sum, b) => sum + beatTicks(b), 0);
    return Math.abs(ticks - barTicks(score.masterBars[bar]!)) < 0.01;
}

/** Tippt Bünde mit genug Abstand, damit sie nicht zu zweistelligen Zahlen verschmelzen. */
export function typeFrets(editor: TabEditor, ...frets: number[]): void {
    for (const fret of frets) {
        clock += 5000;
        for (const digit of String(fret)) {
            editor.typeDigit(Number(digit), (clock += 100));
        }
    }
}
let clock = 0;
