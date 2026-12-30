import { model } from '@coderline/alphatab';
import {
    barTicks,
    beatTicks,
    fillWithRests,
    NO_TUPLET,
    type Rhythm,
    sameTicks,
    ticksOf,
    type Tuplet,
    tupletOf,
    tupletSpans
} from './rhythm';

/*
 * Änderungen am Tab. Grundregel: Jede Operation lässt den Takt genau voll,
 * freie Zeit wird mit Pausen aufgefüllt. Geht das nicht, wird nichts verändert
 * und die Operation meldet den Grund.
 */

export type Result = { ok: true; message?: string } | { ok: false; message: string };

export const DONE: Result = { ok: true };

export function refuse(message: string): Result {
    return { ok: false, message };
}

export function createRest(rhythm: Rhythm, tuplet: Tuplet = NO_TUPLET): model.Beat {
    const beat = new model.Beat();
    applyRhythm(beat, rhythm, tuplet);
    return beat;
}

export function applyRhythm(beat: model.Beat, rhythm: Rhythm, tuplet: Tuplet): void {
    beat.isEmpty = false;
    beat.duration = rhythm.duration;
    beat.dots = rhythm.dots;
    beat.tupletNumerator = tuplet.numerator;
    beat.tupletDenominator = tuplet.denominator;
}

/** Die bearbeitbare Stimme eines Takts. Leere Takte bekommen dabei echte Pausen. */
export function editableVoice(bar: model.Bar): model.Voice {
    let voice = bar.voices[0];
    if (!voice) {
        voice = new model.Voice();
        bar.addVoice(voice);
    }
    if (voice.beats.every(beat => beat.isEmpty)) {
        const rests = fillWithRests(0, barTicks(bar.masterBar)) ?? [];
        replaceBeats(voice, 0, voice.beats.length, rests.map(rest => createRest(rest)));
    }
    return voice;
}

export function replaceBeats(voice: model.Voice, start: number, count: number, beats: model.Beat[]): void {
    voice.beats.splice(start, count, ...beats);
    voice.beats.forEach((beat, index) => {
        beat.voice = voice;
        beat.index = index;
    });
}

interface Region {
    /** Anzahl der Schläge ab dem Startschlag. */
    count: number;
    ticks: number;
}

/**
 * Sucht ab `start` so viele Schläge, dass mindestens `needed` Ticks frei werden.
 * Innerhalb einer Triole bleibt die Suche in der Gruppe, außerhalb werden Gruppen nur als Ganzes genommen.
 */
export function findRegion(beats: readonly model.Beat[], start: number, needed: number): Region | null {
    const spans = tupletSpans(beats);
    const limit = spans[start]?.end ?? beats.length;
    let ticks = 0;
    let index = start;
    while (index < limit) {
        ticks += beatTicks(beats[index]!);
        index++;
        const span = spans[index - 1];
        const cutsGroup = span && span !== spans[start] && index < span.end;
        if (!cutsGroup && ticks >= needed - 0.01) {
            return { count: index - start, ticks };
        }
    }
    return null;
}

export function startTicks(beats: readonly model.Beat[], index: number, from = 0): number {
    return beats.slice(from, index).reduce((sum, beat) => sum + beatTicks(beat), 0);
}

/** Ändert den Notenwert eines Schlags. */
export function setRhythm(
    voice: model.Voice,
    index: number,
    rhythm: Rhythm,
    options: { keepFollowingNotes: boolean }
): Result {
    const { beats } = voice;
    const beat = beats[index]!;
    if (beat.graceType !== model.GraceType.None) {
        return refuse('Vorschlagnoten haben keinen eigenen Notenwert.');
    }
    const span = tupletSpans(beats)[index];
    const tuplet = tupletOf(beat);
    const wanted = ticksOf(rhythm, tuplet);
    if (sameTicks(wanted, beatTicks(beat))) {
        applyRhythm(beat, rhythm, tuplet);
        return DONE;
    }

    const region = findRegion(beats, index, wanted);
    if (!region) {
        return refuse(
            span
                ? 'Dieser Notenwert ist zu lang für die Triole.'
                : 'Dieser Notenwert ist zu lang für den Rest des Takts.'
        );
    }
    const replacesNotes = beats.slice(index + 1, index + region.count).some(b => !b.isRest);
    if (replacesNotes && options.keepFollowingNotes) {
        return refuse('Dahinter stehen schon Noten.');
    }
    const position = startTicks(beats, index, span?.start ?? 0) + wanted;
    const rests = fillWithRests(position, region.ticks - wanted, tuplet);
    if (!rests) {
        return refuse('Dieser Notenwert passt hier nicht.');
    }

    applyRhythm(beat, rhythm, tuplet);
    replaceBeats(voice, index + 1, region.count - 1, rests.map(rest => createRest(rest, tuplet)));
    return replacesNotes
        ? { ok: true, message: 'Die Note dahinter wurde ersetzt. Strg+Z macht das rückgängig.' }
        : DONE;
}

export function setFret(beat: model.Beat, string: number, fret: number): void {
    const existing = beat.getNoteOnString(string);
    if (existing) {
        existing.fret = fret;
        existing.isDead = false;
        return;
    }
    const note = new model.Note();
    note.string = string;
    note.fret = fret;
    beat.isEmpty = false;
    beat.addNote(note);
}

export function removeNote(beat: model.Beat, string: number): Result {
    const note = beat.getNoteOnString(string);
    if (!note) {
        return refuse('Auf dieser Saite steht hier keine Note.');
    }
    beat.removeNote(note);
    return DONE;
}

/** Entfernt alle Noten eines Schlags, er bleibt als Pause stehen. */
export function clearNotes(beat: model.Beat): void {
    for (const note of [...beat.notes]) {
        beat.removeNote(note);
    }
}

export type Effect =
    | 'hammer'
    | 'slide'
    | 'bend'
    | 'vibrato'
    | 'palmMute'
    | 'letRing'
    | 'dead'
    | 'ghost'
    | 'accent'
    | 'heavyAccent'
    | 'staccato';

export function hasEffect(note: model.Note, effect: Effect): boolean {
    switch (effect) {
        case 'hammer':
            return note.isHammerPullOrigin;
        case 'slide':
            return note.slideOutType !== model.SlideOutType.None;
        case 'bend':
            return note.hasBend;
        case 'vibrato':
            return note.vibrato !== model.VibratoType.None;
        case 'palmMute':
            return note.isPalmMute;
        case 'letRing':
            return note.isLetRing;
        case 'dead':
            return note.isDead;
        case 'ghost':
            return note.isGhost;
        case 'accent':
            return note.accentuated === model.AccentuationType.Normal;
        case 'heavyAccent':
            return note.accentuated === model.AccentuationType.Heavy;
        case 'staccato':
            return note.isStaccato;
    }
}

export function toggleEffect(note: model.Note, effect: Effect): Result {
    const enable = !hasEffect(note, effect);
    switch (effect) {
        case 'hammer':
            if (enable && !model.Note.findHammerPullDestination(note)) {
                return refuse('Für Hammer-on/Pull-off muss danach eine Note auf derselben Saite stehen.');
            }
            note.isHammerPullOrigin = enable;
            break;
        case 'slide':
            if (enable && !model.Note.nextNoteOnSameLine(note)) {
                return refuse('Für einen Slide muss danach eine Note auf derselben Saite stehen.');
            }
            note.slideOutType = enable ? model.SlideOutType.Shift : model.SlideOutType.None;
            break;
        case 'bend':
            note.bendType = enable ? model.BendType.Bend : model.BendType.None;
            note.bendPoints = null;
            note.maxBendPoint = null;
            if (enable) {
                // Ein Ganzton (4 Vierteltöne), erreicht am Ende der Note.
                note.addBendPoint(new model.BendPoint(0, 0));
                note.addBendPoint(new model.BendPoint(model.BendPoint.MaxPosition, 4));
            }
            break;
        case 'vibrato':
            note.vibrato = enable ? model.VibratoType.Slight : model.VibratoType.None;
            break;
        case 'palmMute':
            note.isPalmMute = enable;
            break;
        case 'letRing':
            note.isLetRing = enable;
            break;
        case 'dead':
            note.isDead = enable;
            break;
        case 'ghost':
            note.isGhost = enable;
            break;
        case 'accent':
            note.accentuated = enable ? model.AccentuationType.Normal : model.AccentuationType.None;
            break;
        case 'heavyAccent':
            note.accentuated = enable ? model.AccentuationType.Heavy : model.AccentuationType.None;
            break;
        case 'staccato':
            note.isStaccato = enable;
            break;
    }
    return DONE;
}

/** Schaltet eine Spieltechnik für mehrere Noten gemeinsam: aus, wenn alle sie schon haben, sonst überall an. */
export function toggleEffects(notes: readonly model.Note[], effect: Effect): Result {
    const enable = !notes.every(note => hasEffect(note, effect));
    const results = notes.filter(note => hasEffect(note, effect) !== enable).map(note => toggleEffect(note, effect));
    // Die letzte Note hat zum Beispiel oft kein Ziel für einen Slide, die übrigen bekommen ihn trotzdem.
    return results.find(result => result.ok) ?? results[0] ?? refuse('In der Markierung stehen keine Noten.');
}

export function setDynamics(beat: model.Beat, dynamics: model.DynamicValue): void {
    beat.dynamics = dynamics;
    beat.notes.forEach(note => (note.dynamics = dynamics));
}

/** Fügt in allen Spuren einen leeren Takt vor `index` ein (`index` = Taktanzahl hängt hinten an). */
export function insertBar(score: model.Score, index: number): void {
    const neighbour = score.masterBars[Math.min(index, score.masterBars.length - 1)]!;
    const masterBar = new model.MasterBar();
    masterBar.score = score;
    masterBar.timeSignatureNumerator = neighbour.timeSignatureNumerator;
    masterBar.timeSignatureDenominator = neighbour.timeSignatureDenominator;
    masterBar.timeSignatureCommon = neighbour.timeSignatureCommon;
    masterBar.tripletFeel = neighbour.tripletFeel;
    if (index === 0) {
        masterBar.tempoAutomations = neighbour.tempoAutomations;
        neighbour.tempoAutomations = [];
    }

    for (const staff of score.tracks.flatMap(track => track.staves)) {
        const like = staff.bars[Math.min(index, staff.bars.length - 1)]!;
        const bar = new model.Bar();
        bar.staff = staff;
        bar.clef = like.clef;
        bar.clefOttava = like.clefOttava;
        bar.keySignature = like.keySignature;
        bar.keySignatureType = like.keySignatureType;
        like.voices.forEach((_, voiceIndex) => {
            const voice = new model.Voice();
            bar.addVoice(voice);
            if (voiceIndex > 0) {
                const empty = new model.Beat();
                empty.isEmpty = true;
                voice.addBeat(empty);
                return;
            }
            for (const rest of fillWithRests(0, barTicks(masterBar)) ?? []) {
                voice.addBeat(createRest(rest));
            }
        });
        staff.bars.splice(index, 0, bar);
        staff.bars.forEach((b, i) => (b.index = i));
    }
    score.masterBars.splice(index, 0, masterBar);
    score.masterBars.forEach((m, i) => (m.index = i));
}

export function deleteBar(score: model.Score, index: number): Result {
    if (score.masterBars.length <= 1) {
        return refuse('Der letzte Takt kann nicht gelöscht werden.');
    }
    const [removed] = score.masterBars.splice(index, 1);
    const next = score.masterBars[index];
    if (index === 0 && next && next.tempoAutomations.length === 0) {
        next.tempoAutomations = removed!.tempoAutomations;
    }
    score.masterBars.forEach((m, i) => (m.index = i));
    for (const staff of score.tracks.flatMap(track => track.staves)) {
        staff.bars.splice(index, 1);
        staff.bars.forEach((b, i) => (b.index = i));
    }
    return DONE;
}

export function setTempo(score: model.Score, bpm: number): void {
    const { tempoAutomations } = score.masterBars[0]!;
    const start = tempoAutomations.find(automation => automation.ratioPosition === 0);
    if (start) {
        start.value = bpm;
    } else {
        tempoAutomations.unshift(model.Automation.buildTempoAutomation(false, 0, bpm, 2));
    }
}
