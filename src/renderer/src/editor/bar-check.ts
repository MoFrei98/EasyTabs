import type { model } from '@coderline/alphatab';
import { NOTE_VALUES } from './note-values';
import { isBlank } from './operations';
import { barTicks, beatTicks, fillWithRests, INPUT_DURATIONS, sameTicks, ticksOf, TRIPLET, WHOLE_TICKS } from './rhythm';

/** Ein Notenwert, der im Takt fehlt oder zu viel ist. */
export interface MissingNote {
    duration: model.Duration;
    isTriplet: boolean;
}

/** Ob ein Takt aufgeht. */
export interface BarCheck {
    state: 'empty' | 'full' | 'short' | 'long';
    /** Dasselbe in Worten: „fehlt noch Achtel + Viertel“. */
    text: string;
    /** Was fehlt oder zu viel ist, in der Reihenfolge, in der man es schreiben würde. */
    notes: readonly MissingNote[];
}

const EMPTY: BarCheck = { state: 'empty', text: 'leer', notes: [] };
const FULL: BarCheck = { state: 'full', text: 'voll', notes: [] };

/** Vergleicht, was im Takt geschrieben steht, mit seiner Taktart. Offene Zeit am Ende fehlt noch. */
export function checkBar(bar: model.Bar): BarCheck {
    const voice = bar.voices[0];
    const written = voice?.beats.filter(beat => !beat.isEmpty) ?? [];
    // Eine ganze Pause allein füllt jeden Takt, auch im 3/4- oder 6/8-Takt.
    if (!voice || written.length === 0 || voice.beats[0]!.isFullBarRest) {
        return EMPTY;
    }
    const length = written.reduce((sum, beat) => sum + beatTicks(beat), 0);
    const unit = written.findLast(beat => beat.hasTuplet)?.duration;
    const difference = length - barTicks(bar.masterBar);
    if (sameTicks(difference, 0)) {
        return written.every(beat => beat.isRest) && isBlank(voice) ? EMPTY : FULL;
    }
    if (difference > 0) {
        const notes = asNotes(0, difference, unit);
        return { state: 'long', text: `${describe(notes)} zu viel`, notes };
    }
    // Ein Auftakt ist absichtlich kürzer.
    if (bar.masterBar.isAnacrusis) {
        return { state: 'full', text: 'Auftakt', notes: [] };
    }
    const notes = asNotes(length, -difference, unit);
    return { state: 'short', text: `fehlt noch ${describe(notes)}`, notes };
}

function describe(notes: readonly MissingNote[]): string {
    return notes.map(({ duration, isTriplet }) => (isTriplet ? 'Triolen-' : '') + NOTE_VALUES[duration]!.name).join(' + ');
}

/**
 * Zerlegt eine Länge ab `start` in Notenwerte. Eine angefangene Triole wird zuerst fertig, dann geht es gerade weiter.
 * @param unit Notenwert der angefangenen Triole. Sie wird möglichst mit demselben fertig.
 */
function asNotes(start: number, length: number, unit?: model.Duration): MissingNote[] {
    const plain = fillWithRests(start, length);
    const options = plain ? [straight(plain)] : [];
    for (const duration of plain ? [] : INPUT_DURATIONS) {
        for (const count of [1, 2]) {
            const ticks = count * ticksOf({ duration, dots: 0 }, TRIPLET);
            const rest = ticks < length || sameTicks(ticks, length) ? fillWithRests(start + ticks, length - ticks) : null;
            if (rest) {
                options.push([...Array(count).fill({ duration, isTriplet: true }), ...straight(rest)]);
            }
        }
    }
    const isOther = ([first]: MissingNote[]) => Number(first?.isTriplet === true && first.duration !== unit);
    // Krumme Reste entstehen nur in angefangenen Quintolen und Ähnlichem, dort reicht ein Ungefähr.
    const step = WHOLE_TICKS / 64;
    return (
        options.sort((a, b) => isOther(a) - isOther(b) || a.length - b.length)[0] ??
        straight(fillWithRests(0, Math.max(1, Math.round(length / step)) * step) ?? [])
    );
}

function straight(rhythms: readonly { duration: model.Duration }[]): MissingNote[] {
    return rhythms.map(({ duration }) => ({ duration, isTriplet: false }));
}
