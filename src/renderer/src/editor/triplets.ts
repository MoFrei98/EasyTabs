import { model } from '@coderline/alphatab';
import {
    applyRhythm,
    createGap,
    createRest,
    DONE,
    findRegion,
    leavesOpen,
    refuse,
    replaceBeats,
    type Result,
    startTicks
} from './operations';
import {
    beatTicks,
    fillWithRests,
    isCompleteTuplet,
    nominalTicks,
    NO_TUPLET,
    type Rhythm,
    sameTicks,
    type Span,
    ticksOf,
    TRIPLET,
    tupletOf,
    tupletSpans
} from './rhythm';

/*
 * Triolen setzen und auflösen. Auch hier bleibt der Takt immer genau voll:
 * Noten rücken auf, und die nächste Pause nimmt die freie Zeit auf oder gibt sie ab.
 */

const NO_ROOM = 'Dafür ist im Takt kein Platz mehr.';

const isGrace = (beat: model.Beat) => beat.graceType !== model.GraceType.None;
const isPlainRest = (beat: model.Beat) => beat.isRest && !beat.hasTuplet && !isGrace(beat);
const totalTicks = (beats: readonly model.Beat[]) => beats.reduce((sum, beat) => sum + beatTicks(beat), 0);

/**
 * Gleicht die Länge des Takts aus, nachdem sich Schläge vor `from` geändert haben.
 * @param freed Frei gewordene Zeit, negativ bei fehlender Zeit.
 * @returns `false`, wenn dafür nicht genug Pausen da sind.
 */
function absorb(voice: model.Voice, from: number, freed: number): boolean {
    let left = freed;
    let index = from;
    while (!sameTicks(left, 0)) {
        const { beats } = voice;
        let start = index;
        while (start < beats.length && !isPlainRest(beats[start]!)) {
            start++;
        }
        let end = start;
        while (end < beats.length && isPlainRest(beats[end]!)) {
            end++;
        }
        if (start === end && left < 0) {
            return false;
        }
        const isOpen = end === beats.length && (start === end || beats[end - 1]!.isEmpty);
        if (isOpen && start < end) {
            // Gesetzte Pausen bleiben stehen, solange die offene Zeit dahinter reicht.
            const firstOpen = beats.findLastIndex(beat => !beat.isEmpty) + 1;
            if (totalTicks(beats.slice(firstOpen)) + left >= -0.01) {
                start = Math.max(start, firstOpen);
            }
        }
        const available = totalTicks(beats.slice(start, end)) + left;
        const rests = fillWithRests(startTicks(beats, start), Math.max(0, available));
        if (!rests) {
            return false;
        }
        replaceBeats(voice, start, end - start, createGap(rests, isOpen));
        left = Math.min(0, available);
        index = start + rests.length;
    }
    return true;
}

// --- Markierte Noten ---------------------------------------------------------------------------

interface Group {
    beats: model.Beat[];
    /** Pausen, die eine angefangene Triole vervollständigen. */
    padding: Rhythm[];
}

interface Plan {
    cost: number;
    groups: Group[];
}

// Kosten einer Aufteilung: Pausen bleiben lieber draußen, und unvollständige Triolen sind die letzte Wahl.
const SKIPPED_REST = 1;
const REST_AT_EDGE = 10;
const INCOMPLETE_GROUP = 100;

/** Macht aus den markierten Schlägen eines Takts Triolen, je drei gleich lange oder z. B. Viertel + Achtel. */
export function markTriplets(voice: model.Voice, selected: readonly model.Beat[]): Result {
    const plan = planGroups(selected.filter(beat => !isGrace(beat)));
    if (!plan) {
        return refuse('Aus diesen Notenwerten entsteht keine Triole. Markiere zum Beispiel drei gleich lange Noten.');
    }
    if (plan.groups.length === 0) {
        return refuse('In der Markierung stehen keine Noten, aus denen Triolen werden können.');
    }
    const freed = new Map<model.Beat, number>();
    for (const { beats, padding } of plan.groups) {
        const before = totalTicks(beats);
        beats.forEach(beat => applyRhythm(beat, { duration: beat.duration, dots: beat.dots }, TRIPLET));
        const rests = padding.map(rest => createRest(rest, TRIPLET));
        const last = beats.at(-1)!;
        replaceBeats(voice, voice.beats.indexOf(last) + 1, 0, rests);
        freed.set(rests.at(-1) ?? last, before - totalTicks([...beats, ...rests]));
    }
    return absorbAll(voice, freed) ? DONE : refuse(NO_ROOM);
}

/** Gleicht mehrere Änderungen aus. Zuerst wird Zeit frei, dann verbraucht. */
function absorbAll(voice: model.Voice, freedAfter: ReadonlyMap<model.Beat, number>): boolean {
    return [...freedAfter]
        .sort(([, a], [, b]) => b - a)
        .every(([beat, freed]) => absorb(voice, voice.beats.indexOf(beat) + 1, freed));
}

/**
 * Teilt die Schläge so in Triolen auf, dass möglichst wenige unvollständig bleiben.
 * Pausen zwischen den Gruppen und schon vorhandene Triolen bleiben, wie sie sind.
 */
function planGroups(beats: readonly model.Beat[]): Plan | null {
    // best[i] ist die günstigste Aufteilung ab Schlag i, deshalb von hinten nach vorn.
    const best: (Plan | null)[] = [...beats.map(() => null), { cost: 0, groups: [] }];
    for (let start = beats.length - 1; start >= 0; start--) {
        const offer = (after: Plan | null | undefined, cost: number, group?: Group) => {
            // Bei Gleichstand gewinnt die längere erste Gruppe, aufgefüllt wird also möglichst am Ende.
            if (after && after.cost + cost <= (best[start]?.cost ?? Infinity)) {
                best[start] = { cost: after.cost + cost, groups: group ? [group, ...after.groups] : after.groups };
            }
        };
        for (let end = start + 1; end <= beats.length && !beats[end - 1]!.hasTuplet; end++) {
            const group = beats.slice(start, end);
            const lengths = group.map(beat => ticksOf(beat, TRIPLET));
            const complete = isCompleteTuplet(lengths, TRIPLET);
            if (group.some(beat => !beat.isRest)) {
                const padding = complete ? [] : paddingFor(group);
                if (padding) {
                    const edge = group[0]!.isRest || group.at(-1)!.isRest ? REST_AT_EDGE : 0;
                    const cost = edge + (complete ? 0 : INCOMPLETE_GROUP + padding.length);
                    offer(best[end], cost, { beats: group, padding });
                }
            }
            if (complete) {
                break;
            }
        }
        if (beats[start]!.hasTuplet || beats[start]!.isRest) {
            offer(best[start + 1], beats[start]!.hasTuplet ? 0 : SKIPPED_REST);
        }
    }
    return best[0] ?? null;
}

/** Sucht Pausen, mit denen die Schläge zusammen eine ganze Triole ergeben. */
function paddingFor(beats: readonly model.Beat[]): Rhythm[] | null {
    const lengths = beats.map(beat => ticksOf(beat, TRIPLET));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const shortest = Math.min(...beats.map(({ duration }) => ticksOf({ duration, dots: 0 }, TRIPLET)));
    for (let target = 3 * shortest; target <= 4 * total; target *= 2) {
        const rests = target > total ? fillWithRests(total, target - total, TRIPLET) : null;
        if (rests && isCompleteTuplet([...lengths, ...rests.map(rest => ticksOf(rest, TRIPLET))], TRIPLET)) {
            return rests;
        }
    }
    return null;
}

/** Löst alle Triolen auf, zu denen einer der Schläge gehört. */
export function dissolveTuplets(voice: model.Voice, selected: readonly model.Beat[]): Result {
    let message: string | undefined;
    for (const beat of selected) {
        // Ein Schlag kann beim Auflösen seiner Gruppe schon erledigt oder weggefallen sein.
        const span = tupletSpans(voice.beats)[voice.beats.indexOf(beat)];
        if (!span) {
            continue;
        }
        const result = dissolveTuplet(voice, span);
        if (!result.ok) {
            return result;
        }
        message = result.message;
    }
    return { ok: true, message };
}

/** Gibt allen markierten Noten einen neuen Notenwert. Die Noten dahinter rücken nach. */
export function setRhythms(
    voice: model.Voice,
    selected: readonly model.Beat[],
    rhythmFor: (beat: model.Beat) => Rhythm
): Result {
    const spans = tupletSpans(voice.beats);
    const blocks = new Map<unknown, model.Beat[]>();
    for (const beat of selected) {
        const span = spans[voice.beats.indexOf(beat)];
        if (!isGrace(beat) && (span || !beat.isRest)) {
            blocks.set(span ?? beat, span ? voice.beats.slice(span.start, span.end) : [beat]);
        }
    }
    const freed = new Map<model.Beat, number>();
    for (const block of blocks.values()) {
        const timed = block.filter(beat => !isGrace(beat));
        if (timed.some(beat => !selected.includes(beat))) {
            return refuse('Markiere die ganze Triole, um ihren Notenwert zu ändern.');
        }
        const before = totalTicks(timed);
        timed.forEach(beat => applyRhythm(beat, rhythmFor(beat), tupletOf(beat)));
        if (timed[0]!.hasTuplet && !isCompleteTuplet(timed.map(beatTicks), tupletOf(timed[0]!))) {
            return refuse('Mit diesem Notenwert ist die Triole nicht mehr vollständig.');
        }
        freed.set(block.at(-1)!, before - totalTicks(timed));
    }
    return absorbAll(voice, freed) ? DONE : refuse(NO_ROOM);
}

/**
 * Bringt die Schläge auf eine gemeinsame Unterteilung, straight oder triolisch, alle mit demselben Notenwert.
 * Pausen am Rand bleiben außen vor, angefangene Triolen werden mit Pausen vollständig.
 */
export function subdivide(
    voice: model.Voice,
    selected: readonly model.Beat[],
    duration: model.Duration,
    triplet: boolean
): Result {
    const { beats } = voice;
    const spans = tupletSpans(beats);
    const notes = selected.filter(beat => !beat.isRest).map(beat => beats.indexOf(beat));
    if (notes.length === 0) {
        return refuse('Hier stehen keine Noten.');
    }
    const start = spans[notes[0]!]?.start ?? notes[0]!;
    const end = spans[notes.at(-1)!]?.end ?? notes.at(-1)! + 1;
    const region = beats.slice(start, end);
    const kept = region.slice(0, region.findLastIndex(beat => !beat.isRest) + 1);

    const before = totalTicks(region);
    const rhythm: Rhythm = { duration, dots: 0 };
    const timed = kept.filter(beat => !isGrace(beat));
    timed.forEach(beat => applyRhythm(beat, rhythm, triplet ? TRIPLET : NO_TUPLET));
    const missing = triplet ? (3 - (timed.length % 3)) % 3 : 0;
    const changed = [...kept, ...Array.from({ length: missing }, () => createRest(rhythm, TRIPLET))];
    replaceBeats(voice, start, region.length, changed);
    return absorb(voice, start + changed.length, before - totalTicks(changed))
        ? DONE
        : refuse('Mit dieser Unterteilung passen die Noten nicht in den Takt. Wähle einen kürzeren Notenwert.');
}

// --- Einzelne Triole am Cursor -----------------------------------------------------------------

/**
 * Macht aus dem Schlag eine Triole mit drei Noten des angegebenen Werts.
 * Stehen dort schon drei gleich lange Noten, werden genau diese zur Triole.
 * Sonst belegt sie die Zeit von zwei solchen Noten und übernimmt, was dort steht.
 */
export function createTriplet(voice: model.Voice, index: number, duration: model.Duration): Result {
    const { beats } = voice;
    if (isGrace(beats[index]!)) {
        return refuse('Aus einer Vorschlagnote kann keine Triole werden.');
    }
    if (tupletSpans(beats)[index]) {
        return refuse('Hier ist schon eine Triole.');
    }
    const rhythm: Rhythm = { duration, dots: 0 };
    const length = 3 * ticksOf(rhythm, TRIPLET);

    const nextThree = beats.slice(index, index + 3);
    const convertsThreeNotes =
        nextThree.length === 3 &&
        nextThree.every(
            beat => !beat.isRest && !beat.hasTuplet && !isGrace(beat) && sameTicks(beatTicks(beat), ticksOf(rhythm))
        );
    if (convertsThreeNotes) {
        return markTriplets(voice, nextThree);
    }
    const region = findRegion(beats, index, length);
    if (!region) {
        return refuse('Für diese Triole ist im Takt kein Platz mehr. Wähle einen kürzeren Notenwert.');
    }

    const existing = beats.slice(index, index + region.count);
    if (existing.some(isGrace)) {
        return refuse('Hier stehen Vorschlagnoten, daraus kann keine Triole werden.');
    }
    const noteBeats = existing.filter(beat => !beat.isRest);
    if (noteBeats.length > 3) {
        return refuse('Hier stehen schon mehr als drei Noten. Wähle einen kürzeren Notenwert.');
    }
    const rests = fillWithRests(startTicks(beats, index) + length, region.ticks - length);
    if (!rests) {
        return refuse('Eine Triole passt hier nicht.');
    }

    const gap = createGap(rests, leavesOpen(existing.at(-1)!));
    // Steht am Cursor eine Pause, bleibt auch der erste Platz der Triole frei.
    const slots: (model.Beat | undefined)[] = [...noteBeats];
    if (existing[0]!.isRest && slots.length > 0 && slots.length < 3) {
        slots.unshift(undefined);
    }
    const triplet = [0, 1, 2].map(slot => {
        const beat = slots[slot] ?? new model.Beat();
        applyRhythm(beat, rhythm, TRIPLET);
        return beat;
    });
    replaceBeats(voice, index, region.count, [...triplet, ...gap]);
    return DONE;
}

/**
 * Macht aus einer Triole wieder normale Noten. Ist dahinter genug Pause frei, behalten alle ihren
 * geschriebenen Wert, sonst teilen sie sich die Zeit der Triole.
 */
export function dissolveTuplet(voice: model.Voice, span: Span): Result {
    const { beats } = voice;
    const group = beats.slice(span.start, span.end);
    const first = group[0]!;
    const length = totalTicks(group);
    const { denominator, numerator } = tupletOf(first);
    const isEven =
        group.length === numerator && group.every(beat => sameTicks(beatTicks(beat), beatTicks(first)));
    const pattern: Rhythm[] | null = isEven
        ? Array.from({ length: denominator }, () => ({ duration: first.duration, dots: first.dots }))
        : fillWithRests(startTicks(beats, span.start), length);
    if (!pattern) {
        return refuse('Diese Gruppe lässt sich nicht auflösen.');
    }

    const written = group.slice(0, group.findLastIndex(beat => !beat.isRest) + 1);
    const missing = written.reduce((sum, beat) => sum + (isGrace(beat) ? 0 : nominalTicks(beat)), 0) - length;
    const spare = totalTicks(beats.slice(span.end).filter(isPlainRest));
    if ((!isEven || written.length > pattern.length) && missing <= spare + 0.01) {
        written.forEach(beat => applyRhythm(beat, { duration: beat.duration, dots: beat.dots }, NO_TUPLET));
        replaceBeats(voice, span.start, group.length, written);
        return absorb(voice, span.start + written.length, -missing)
            ? { ok: true, message: 'Triole aufgelöst.' }
            : refuse('Diese Gruppe lässt sich nicht auflösen.');
    }

    const noteBeats = group.filter(beat => !beat.isRest);
    // Passt alles hinein, behalten auch Pausen ihren Platz. Sonst zählen nur die Noten.
    const sources = noteBeats.length > pattern.length ? noteBeats : keepOrder(group, pattern.length);
    const plain = pattern.map((rhythm, slot) => {
        const beat = sources[slot] ?? new model.Beat();
        applyRhythm(beat, rhythm, NO_TUPLET);
        beat.isEmpty = beat.notes.length === 0;
        return beat;
    });
    replaceBeats(voice, span.start, group.length, plain);
    return noteBeats.length > pattern.length
        ? { ok: true, message: 'Triole aufgelöst, die letzte Note fiel weg. Strg+Z macht das rückgängig.' }
        : { ok: true, message: 'Triole aufgelöst.' };
}

/** Kürzt die Gruppe auf `count` Schläge und lässt dafür zuerst Pausen weg. */
function keepOrder(group: model.Beat[], count: number): model.Beat[] {
    const kept = [...group];
    while (kept.length > count) {
        const lastRest = kept.findLastIndex(beat => beat.isRest);
        kept.splice(lastRest === -1 ? kept.length - 1 : lastRest, 1);
    }
    return kept;
}
