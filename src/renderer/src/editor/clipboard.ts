import { model } from '@coderline/alphatab';
import { checkBar } from './bar-check';
import {
    applyRhythm,
    createGap,
    createRest,
    editableVoice,
    insertBar,
    leavesOpen,
    replaceBeats,
    type Result,
    startTicks
} from './operations';
import { barTicks, beatTicks, fillWithRests, NO_TUPLET, type Rhythm, tupletOf, tupletSpans } from './rhythm';

/*
 * Kopieren und Einfügen. Eingefügtes ersetzt, was an seiner Stelle steht, statt den Rest zu verschieben:
 * So bleibt jeder Takt genau voll, und was dahinter kommt, bleibt auf seiner Zählzeit.
 */

type Refusal = Extract<Result, { ok: false }>;

interface Place {
    bar: number;
    beat: number;
}

/** Ein kopierter Abschnitt einer Spur, beide Enden gehören dazu. */
export interface Clip {
    /** Liefert bei jedem Aufruf einen eigenen Abzug des Tabs, wie er beim Kopieren aussah. */
    score: () => model.Score;
    track: number;
    from: Place;
    to: Place;
    /** Die Takte beim Kopieren, um zu erkennen, ob dort noch dasselbe steht. */
    bars: readonly unknown[];
}

/** Eine Triole oder ein einzelner Schlag. Triolen werden nie getrennt. */
interface Unit {
    beats: model.Beat[];
    ticks: number;
}

const EPSILON = 0.01;

/**
 * Setzt den Abschnitt ab `at` ein, wenn nötig über mehrere Takte und in neue am Ende.
 * @param changedBars Bekommt die Nummern aller geänderten Takte.
 * @returns Bei Erfolg auch die Stelle des letzten eingefügten Schlags.
 */
export function pasteClip(
    score: model.Score,
    track: number,
    at: Place,
    clip: Clip,
    changedBars: number[]
): Refusal | { ok: true; message?: string; last: Place } {
    const staff = score.tracks[track]!.staves[0]!;
    const { beats, strings } = takeBeats(clip);
    const lost = fitStrings(beats, strings, staff.tuning.length);

    const first = editableVoice(staff.bars[at.bar]!).beats;
    const span = tupletSpans(first)[at.beat];
    const fillsSlot = !!span && beats.length === 1;
    if (fillsSlot) {
        // Ein einzelner Schlag nimmt in einer Triole den Platz ein, auf dem der Cursor steht.
        applyRhythm(beats[0]!, first[at.beat]!, tupletOf(first[at.beat]!));
    }

    const queue = unitsOf(beats);
    let replaced = false;
    let last = at;
    // Mitten in einer Triole ersetzt Eingefügtes die ganze Triole.
    const firstIndex = span && !fillsSlot ? span.start : at.beat;
    for (let bar = at.bar, index = firstIndex; queue.length > 0; bar++, index = 0) {
        if (bar === score.masterBars.length) {
            insertBar(score, bar);
        }
        const voice = editableVoice(staff.bars[bar]!);
        const existing = voice.beats;
        const start = startTicks(existing, index);
        const { masterBar } = voice.bar;
        const room = (masterBar.isAnacrusis ? startTicks(existing, existing.length) : barTicks(masterBar)) - start;

        const taken: model.Beat[] = [];
        let used = 0;
        while (queue.length > 0 && used < room - EPSILON) {
            const unit = queue[0]!;
            if (used + unit.ticks <= room + EPSILON) {
                taken.push(...unit.beats);
                used += unit.ticks;
                queue.shift();
                continue;
            }
            const parts = splitAtBarLine(unit, start + used, room - used);
            if (!parts) {
                return { ok: false, message: 'Hier würde eine Triole über den Taktstrich reichen. Setz den Cursor an eine andere Stelle.' };
            }
            taken.push(...parts[0].beats);
            used = room;
            queue[0] = parts[1];
        }
        if (taken.length === 0) {
            return { ok: false, message: 'In diesem Takt stehen schon zu viele Noten.' };
        }

        const spans = tupletSpans(existing);
        let end = index;
        let covered = 0;
        const isInsideTuplet = (beat: number) => !fillsSlot && !!spans[beat] && spans[beat].start < beat;
        while (end < existing.length && (covered < used - EPSILON || isInsideTuplet(end))) {
            covered += beatTicks(existing[end++]!);
        }
        const rests = fillWithRests(start + used, Math.max(0, Math.min(covered, room) - used));
        if (!rests) {
            return { ok: false, message: 'Das passt hier nicht. Setz den Cursor an eine andere Stelle.' };
        }
        replaced ||= existing.slice(index, end).some(beat => !beat.isRest);
        const gap = rests.length > 0 ? createGap(rests, leavesOpen(existing[end - 1]!)) : [];
        replaceBeats(voice, index, end - index, [...taken, ...gap]);
        changedBars.push(bar);
        last = { bar, beat: index + taken.length - 1 };
    }
    return { ok: true, message: describe(replaced, lost), last };
}

function describe(replaced: boolean, lost: number): string {
    return [
        replaced ? 'Eingefügt, die Noten an dieser Stelle wurden ersetzt.' : 'Eingefügt.',
        ...(lost > 0 ? [`${lost} ${lost === 1 ? 'Note fehlt' : 'Noten fehlen'}, weil diese Spur weniger Saiten hat.`] : [])
    ].join(' ');
}

/** Holt frische Schläge aus dem Abzug, damit man denselben Abschnitt mehrmals einfügen kann. */
function takeBeats({ score, track, from, to }: Clip): { beats: model.Beat[]; strings: number } {
    const staff = score().tracks[track]!.staves[0]!;
    const isSingle = from.bar === to.bar && from.beat === to.beat;
    const beats: model.Beat[] = [];
    for (let index = from.bar; index <= to.bar; index++) {
        const bar = staff.bars[index]!;
        const all = bar.voices[0]!.beats;
        let start = index === from.bar ? from.beat : 0;
        let end = index === to.bar ? to.beat + 1 : all.length;
        if (checkBar(bar).state === 'empty' && start === 0 && end === all.length) {
            beats.push(...createGap(fillWithRests(0, barTicks(bar.masterBar)) ?? [], true));
            continue;
        }
        if (!isSingle) {
            // Angeschnittene Triolen kommen ganz mit, sonst ginge ihre Zeit nicht auf.
            const spans = tupletSpans(all);
            start = spans[start]?.start ?? start;
            end = spans[end - 1]?.end ?? end;
        }
        beats.push(...all.slice(start, end));
    }
    if (isSingle && beats[0]!.hasTuplet) {
        applyRhythm(beats[0]!, beats[0]!, NO_TUPLET);
    }
    // Was hinter der letzten Eingabe noch frei war, soll am Ziel nichts überschreiben.
    const written = beats.slice(0, beats.findLastIndex(beat => !beat.isEmpty) + 1);
    for (const beat of written) {
        // Tempo- und Klangwechsel gehören zum Song und nicht zu den Noten.
        beat.automations = [];
        for (const note of beat.notes) {
            // Die Note, an der dieser Bogen hängt, wurde nicht mitkopiert.
            note.isTieDestination &&= !!note.tieOrigin && written.includes(note.tieOrigin.beat);
        }
    }
    return { beats: written, strings: staff.tuning.length };
}

/** Passt die Saiten an eine Spur mit anderer Saitenzahl an, gezählt von der höchsten. Gibt die Zahl der verlorenen Noten zurück. */
function fitStrings(beats: readonly model.Beat[], from: number, to: number): number {
    let lost = 0;
    for (const beat of from === to ? [] : beats) {
        const notes = [...beat.notes];
        notes.forEach(note => beat.removeNote(note));
        for (const note of notes) {
            note.string += to - from;
            if (note.string >= 1) {
                beat.addNote(note);
            } else {
                lost++;
            }
        }
    }
    return lost;
}

function unitsOf(beats: readonly model.Beat[]): Unit[] {
    const spans = tupletSpans(beats);
    const units: Unit[] = [];
    beats.forEach((beat, index) => {
        const span = spans[index];
        if (span && span.start < index) {
            units.at(-1)!.beats.push(beat);
            units.at(-1)!.ticks += beatTicks(beat);
        } else {
            units.push({ beats: [beat], ticks: beatTicks(beat) });
        }
    });
    return units;
}

/** Teilt einen Schlag am Taktstrich. Seine Noten klingen als gebundene Noten im nächsten Takt weiter. */
function splitAtBarLine({ beats, ticks }: Unit, position: number, room: number): [Unit, Unit] | null {
    const [beat] = beats;
    const before = fillWithRests(position, room);
    const after = fillWithRests(0, ticks - room);
    if (beats.length > 1 || !beat || beat.hasTuplet || !before || !after) {
        return null;
    }
    const isOpen = beat.isEmpty;
    applyRhythm(beat, before[0]!, NO_TUPLET);
    beat.isEmpty = isOpen;
    const tied = (rhythm: Rhythm) => continueBeat(beat, rhythm);
    const rest = after.map(tied);
    const parts: [Unit, Unit] = [
        { beats: [beat, ...before.slice(1).map(tied)], ticks: room },
        { beats: rest, ticks: ticks - room }
    ];
    // Slides und Hammer-ons führen vom Ende der Note weiter, nicht von ihrem Anfang.
    for (const note of beat.notes) {
        const end = rest.at(-1)!.getNoteOnString(note.string);
        if (end) {
            end.slideOutType = note.slideOutType;
            end.isHammerPullOrigin = note.isHammerPullOrigin;
            note.slideOutType = model.SlideOutType.None;
            note.isHammerPullOrigin = false;
        }
    }
    return parts;
}

function continueBeat(beat: model.Beat, rhythm: Rhythm): model.Beat {
    const next = createRest(rhythm);
    next.isEmpty = beat.isEmpty;
    next.dynamics = beat.dynamics;
    for (const { string, fret, isDead, isPalmMute, isLetRing, dynamics } of beat.notes) {
        // Abgedämpfte Noten klingen nicht nach.
        if (!isDead) {
            const note = new model.Note();
            Object.assign(note, { string, fret, isPalmMute, isLetRing, dynamics, isTieDestination: true });
            next.addNote(note);
        }
    }
    return next;
}
