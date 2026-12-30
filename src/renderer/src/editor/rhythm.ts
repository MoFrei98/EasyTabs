import { model } from '@coderline/alphatab';

/** Länge einer ganzen Note in MIDI-Ticks (960 pro Viertel, wie in alphaTab). */
export const WHOLE_TICKS = 3840;

/** Rundungstoleranz: Quintolen und Septolen haben keine ganzzahligen Ticks. */
const EPSILON = 0.01;

export interface Rhythm {
    duration: model.Duration;
    dots: number;
}

export interface Tuplet {
    numerator: number;
    denominator: number;
}

export const NO_TUPLET: Tuplet = { numerator: -1, denominator: -1 };
export const TRIPLET: Tuplet = { numerator: 3, denominator: 2 };

/** Notenwerte, die der Editor anbietet, vom längsten zum kürzesten. */
export const INPUT_DURATIONS: readonly model.Duration[] = [
    model.Duration.Whole,
    model.Duration.Half,
    model.Duration.Quarter,
    model.Duration.Eighth,
    model.Duration.Sixteenth,
    model.Duration.ThirtySecond
];

const REST_DURATIONS: readonly model.Duration[] = [
    ...INPUT_DURATIONS,
    model.Duration.SixtyFourth,
    model.Duration.OneHundredTwentyEighth,
    model.Duration.TwoHundredFiftySixth
];

export function sameTicks(a: number, b: number): boolean {
    return Math.abs(a - b) < EPSILON;
}

/** Geschriebene Länge ohne Triolen-Verkürzung. */
export function nominalTicks({ duration, dots }: Rhythm): number {
    // alphaTab kodiert Noten länger als eine Ganze als negative Zahlen.
    const base = duration < 0 ? WHOLE_TICKS * -duration : WHOLE_TICKS / duration;
    return base * (2 - 1 / 2 ** dots);
}

export function ticksOf(rhythm: Rhythm, tuplet: Tuplet = NO_TUPLET): number {
    const nominal = nominalTicks(rhythm);
    return tuplet.numerator > 0 ? (nominal * tuplet.denominator) / tuplet.numerator : nominal;
}

export function tupletOf(beat: model.Beat): Tuplet {
    return beat.hasTuplet
        ? { numerator: beat.tupletNumerator, denominator: beat.tupletDenominator }
        : NO_TUPLET;
}

/** Zeit, die der Schlag im Takt belegt. Vorschlagnoten belegen keine. */
export function beatTicks(beat: model.Beat): number {
    return beat.graceType === model.GraceType.None ? ticksOf(beat, tupletOf(beat)) : 0;
}

export function barTicks(masterBar: model.MasterBar): number {
    return (WHOLE_TICKS / masterBar.timeSignatureDenominator) * masterBar.timeSignatureNumerator;
}

/**
 * Zerlegt eine Lücke in Pausen, die möglichst auf den Zählzeiten liegen.
 * @param start Position der Lücke ab Taktanfang (bei Triolen ab Anfang der Gruppe).
 * @returns `null`, wenn die Lücke mit den vorhandenen Notenwerten nicht darstellbar ist.
 */
export function fillWithRests(start: number, length: number, tuplet: Tuplet = NO_TUPLET): Rhythm[] | null {
    const scale = tuplet.numerator > 0 ? tuplet.numerator / tuplet.denominator : 1;
    let position = start * scale;
    let remaining = length * scale;
    const rests: Rhythm[] = [];
    while (remaining > EPSILON) {
        const fitting = REST_DURATIONS.filter(d => WHOLE_TICKS / d <= remaining + EPSILON);
        const onBeat = fitting.find(d => isMultiple(position, WHOLE_TICKS / d));
        const duration = onBeat ?? fitting[0];
        if (duration === undefined) {
            return null;
        }
        rests.push({ duration, dots: 0 });
        position += WHOLE_TICKS / duration;
        remaining -= WHOLE_TICKS / duration;
    }
    return rests;
}

function isMultiple(value: number, unit: number): boolean {
    return sameTicks(value / unit, Math.round(value / unit));
}

export interface Span {
    start: number;
    /** Index hinter dem letzten Schlag. */
    end: number;
}

/** Ordnet jedem Schlag seine Triolen- bzw. n-Tolen-Gruppe zu (`null` = keine). */
export function tupletSpans(beats: readonly model.Beat[]): (Span | null)[] {
    const spans: (Span | null)[] = beats.map(() => null);
    let open: { span: Span; tuplet: Tuplet; lengths: number[] } | null = null;

    beats.forEach((beat, index) => {
        if (beat.graceType !== model.GraceType.None) {
            return;
        }
        if (!beat.hasTuplet) {
            open = null;
            return;
        }
        const tuplet = tupletOf(beat);
        if (
            !open ||
            open.tuplet.numerator !== tuplet.numerator ||
            open.tuplet.denominator !== tuplet.denominator
        ) {
            open = { span: { start: index, end: index }, tuplet, lengths: [] };
        }
        open.span.end = index + 1;
        open.lengths.push(beatTicks(beat));
        spans[index] = open.span;
        if (isCompleteTuplet(open.lengths, tuplet)) {
            open = null;
        }
    });
    return spans;
}

/** Ob diese Schläge zusammen eine ganze Gruppe ergeben: `numerator` gleich lange oder zusammen ein glatter Notenwert. */
export function isCompleteTuplet(lengths: readonly number[], tuplet: Tuplet): boolean {
    if (lengths.every(length => sameTicks(length, lengths[0]!))) {
        return lengths.length === tuplet.numerator;
    }
    const total = lengths.reduce((sum, length) => sum + length, 0);
    return REST_DURATIONS.some(d => sameTicks(total, WHOLE_TICKS / d));
}
