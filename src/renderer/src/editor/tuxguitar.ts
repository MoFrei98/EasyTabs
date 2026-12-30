import { model, type Settings } from '@coderline/alphatab';
import { strFromU8, unzipSync } from 'fflate';
import { createRest } from './operations';
import { barTicks, beatTicks, fillWithRests, NO_TUPLET, TRIPLET, WHOLE_TICKS } from './rhythm';

/*
 * Liest Dateien von TuxGuitar 2 (.tg): ein ZIP-Archiv, dessen content.xml das Stück beschreibt.
 * Viele Angaben (Taktart, Tempo, Schlüssel, Anschlagstärke) stehen dort nur, wenn sie sich ändern.
 */

/** Eine ganze Note in der Zeiteinheit der Datei. Das Stück beginnt eine Viertel nach null. */
const FILE_WHOLE = 4 * 64 * 3 * 5 * 7 * 3 * 11 * 13;
const FILE_START = FILE_WHOLE / 4;

const PERCUSSION_BANK = 128;
const PERCUSSION_CHANNEL = 9;
const DEFAULT_VELOCITY = 95;

/** Obertöne stehen in der Datei als Nummer, alphaTab erwartet den Bund. */
const HARMONIC_FRETS = [12, 9, 5, 7, 4, 3.2];
const NATURAL_HARMONIC_FRETS: Record<number, number> = { 2: 2.4, 3: 3.2 };

const HARMONIC_TYPES: Record<string, model.HarmonicType> = {
    'N.H': model.HarmonicType.Natural,
    'A.H': model.HarmonicType.Artificial,
    'T.H': model.HarmonicType.Tap,
    'P.H': model.HarmonicType.Pinch,
    'S.H': model.HarmonicType.Semi
};

const CLEFS: Record<string, model.Clef> = {
    treble: model.Clef.G2,
    bass: model.Clef.F4,
    tenor: model.Clef.C4,
    alto: model.Clef.C3
};

const TRIPLET_FEELS: Record<string, model.TripletFeel> = {
    eighth: model.TripletFeel.Triplet8th,
    sixteenth: model.TripletFeel.Triplet16th
};

export function isTuxGuitarName(name: string): boolean {
    return /\.tg$/i.test(name);
}

export function readTuxGuitar(bytes: Uint8Array, settings: Settings): model.Score {
    const song = child(parseContent(bytes), 'TGSong');
    if (!song) {
        throw new Error('In der TuxGuitar-Datei steht kein Stück.');
    }
    const score = new model.Score();
    score.title = text(song, 'name');
    score.artist = text(song, 'artist');
    score.album = text(song, 'album');
    score.music = text(song, 'author');
    score.words = text(song, 'writer');
    score.copyright = text(song, 'copyright');
    score.tab = text(song, 'transcriber');
    score.notices = text(song, 'comments');

    readMasterBars(score, children(song, 'TGMeasureHeader'));
    const channels = new Map(children(song, 'TGChannel').map(channel => [text(channel, 'id'), channel]));
    children(song, 'TGTrack').forEach((track, index) => {
        readTrack(score, track, channels.get(text(track, 'channelId')), index);
    });
    if (score.masterBars.length === 0 || score.tracks.length === 0) {
        throw new Error('Die TuxGuitar-Datei enthält keine Takte oder Spuren.');
    }
    score.finish(settings);
    return score;
}

function parseContent(bytes: Uint8Array): Element {
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
        throw new Error('Das ist eine ältere TuxGuitar-Datei. Speichere sie in TuxGuitar 2 neu, dann lässt sie sich öffnen.');
    }
    const root = readRoot(bytes);
    if (root?.nodeName !== 'TuxGuitarFile') {
        throw new Error('Die TuxGuitar-Datei ist beschädigt.');
    }
    return root;
}

function readRoot(bytes: Uint8Array): Element | null {
    try {
        const content = unzipSync(bytes, { filter: file => file.name === 'content.xml' })['content.xml'];
        return content ? new DOMParser().parseFromString(strFromU8(content), 'text/xml').documentElement : null;
    } catch {
        return null;
    }
}

function readMasterBars(score: model.Score, headers: Element[]): void {
    let numerator = 4;
    let denominator = 4;
    let currentTempo: number | null = null;
    for (const header of headers) {
        const bar = new model.MasterBar();
        const time = child(header, 'timeSignature');
        if (time) {
            numerator = number(time, 'numerator', 4);
            denominator = number(time, 'denominator', 4);
        }
        bar.timeSignatureNumerator = numerator;
        bar.timeSignatureDenominator = denominator;

        const tempo = child(header, 'tempo');
        if (tempo) {
            // Das Tempo kann sich auf andere Notenwerte beziehen, hier zählen Viertel pro Minute.
            const beatLength = (4 / number(tempo, 'base', 4)) * (tempo.getAttribute('dotted') === 'true' ? 1.5 : 1);
            const bpm = Number(tempo.textContent) * beatLength;
            if (bpm > 0 && bpm !== currentTempo) {
                bar.tempoAutomations.push(model.Automation.buildTempoAutomation(false, 0, bpm, 2));
                currentTempo = bpm;
            }
        }

        bar.isRepeatStart = has(header, 'repeatOpen');
        const repeatClose = child(header, 'repeatClose');
        if (repeatClose) {
            // Die Datei zählt die Wiederholungen, alphaTab die Durchläufe.
            bar.repeatCount = Number(repeatClose.textContent) + 1;
        }
        for (const ending of children(child(header, 'repeatAlternative'), 'alternative')) {
            bar.alternateEndings |= 1 << (Number(ending.textContent) - 1);
        }
        const marker = child(header, 'marker');
        if (marker) {
            bar.section = new model.Section();
            bar.section.text = marker.textContent ?? '';
        }
        bar.tripletFeel = TRIPLET_FEELS[text(header, 'tripletFeel')] ?? model.TripletFeel.NoTripletFeel;
        score.addMasterBar(bar);
    }
}

function readTrack(score: model.Score, source: Element, channel: Element | undefined, index: number): void {
    const track = new model.Track();
    track.name = text(source, 'name');
    track.ensureStaveCount(1);
    score.addTrack(track);
    const color = child(source, 'color');
    if (color) {
        track.color = new model.Color(number(color, 'R', 0), number(color, 'G', 0), number(color, 'B', 0));
    }

    const isPercussion = !!channel && Number(text(channel, 'bank')) === PERCUSSION_BANK;
    readSound(track, source, channel, isPercussion, index);

    const staff = track.staves[0]!;
    const strings = children(source, 'TGString').map(string => Number(string.textContent));
    if (isPercussion) {
        staff.isPercussion = true;
        staff.showTablature = false;
        track.registerDefaultPercussionArticulations();
    } else {
        const known = model.Tuning.findTuning(strings);
        staff.stringTuning = new model.Tuning(known?.name ?? '', strings, known?.isStandard ?? false);
        staff.transpositionPitch = -Number(text(source, 'offset') || 0);
        // Gitarren und Bässe klingen eine Oktave tiefer, als sie notiert werden.
        const isGuitarOrBass = track.playbackInfo.program >= 24 && track.playbackInfo.program <= 39;
        staff.displayTranspositionPitch = isGuitarOrBass ? -12 : 0;
    }

    const measures = children(source, 'TGMeasure');
    const voiceCount = Math.max(1, ...measures.map(usedVoices));
    let clef = model.Clef.G2;
    let key = 0;
    let start = FILE_START;
    score.masterBars.forEach((masterBar, barIndex) => {
        const measure = measures[barIndex];
        clef = CLEFS[text(measure, 'clef')] ?? clef;
        key = Number(text(measure, 'keySignature') || key);
        const bar = new model.Bar();
        bar.clef = clef;
        // 0 bis 7 sind Kreuze, 8 bis 14 stehen für 1 bis 7 Be-Vorzeichen.
        bar.keySignature = (key <= 7 ? key : 7 - key) as model.KeySignature;
        staff.addBar(bar);
        const beats = children(measure, 'TGBeat');
        for (let voiceIndex = 0; voiceIndex < voiceCount; voiceIndex++) {
            const voice = new model.Voice();
            bar.addVoice(voice);
            readVoice(voice, beats, voiceIndex, start, barTicks(masterBar));
        }
        start += (barTicks(masterBar) / WHOLE_TICKS) * FILE_WHOLE;
    });

    const lyrics = child(source, 'TGLyric');
    if (lyrics?.textContent) {
        const verse = new model.Lyrics();
        verse.startBar = Math.max(0, number(lyrics, 'from', 1) - 1);
        verse.text = lyrics.textContent;
        track.applyLyrics([verse]);
    }
}

function readSound(
    track: model.Track,
    source: Element,
    channel: Element | undefined,
    isPercussion: boolean,
    index: number
): void {
    const { playbackInfo } = track;
    const solo = text(source, 'soloMute');
    playbackInfo.isSolo = solo === 'solo';
    playbackInfo.isMute = solo === 'mute';

    // Jede Spur bekommt zwei eigene Kanäle, Kanal 10 gehört dem Schlagzeug.
    const free = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
    playbackInfo.primaryChannel = isPercussion ? PERCUSSION_CHANNEL : free[(index * 2) % free.length]!;
    playbackInfo.secondaryChannel = isPercussion ? PERCUSSION_CHANNEL : free[(index * 2 + 1) % free.length]!;
    if (channel) {
        playbackInfo.program = isPercussion ? 0 : Number(text(channel, 'program'));
        // Die Datei rechnet von 0 bis 127, alphaTab von 0 bis 16.
        playbackInfo.volume = Math.round(Number(text(channel, 'volume')) / 8);
        playbackInfo.balance = Math.round(Number(text(channel, 'balance')) / 8);
    }
}

function isUsed(voice: Element | undefined): voice is Element {
    return !!voice && voice.getAttribute('empty') !== 'true';
}

function usedVoices(measure: Element): number {
    return Math.max(0, ...children(measure, 'TGBeat').map(beat => children(beat, 'voice').findLastIndex(isUsed) + 1));
}

/** Eine Stimme steht in der Datei verstreut über die Schläge des Takts, Lücken sind erlaubt. */
function readVoice(voice: model.Voice, sources: Element[], voiceIndex: number, barStart: number, length: number): void {
    let position = 0;
    let velocity = DEFAULT_VELOCITY;
    const fillUntil = (end: number) => {
        const gap = end - position;
        const rests = [NO_TUPLET, TRIPLET]
            .map(tuplet => ({ tuplet, rests: gap > 0.5 ? fillWithRests(position, gap, tuplet) : [] }))
            .find(result => result.rests);
        for (const rhythm of rests?.rests ?? []) {
            const rest = createRest(rhythm, rests!.tuplet);
            // Pausen der Nebenstimmen gab es in TuxGuitar nicht, sie bleiben unsichtbar.
            rest.isEmpty = voiceIndex > 0;
            voice.addBeat(rest);
        }
    };

    for (const source of sources) {
        const content = children(source, 'voice')[voiceIndex];
        if (!isUsed(content)) {
            continue;
        }
        const start = ((Number(text(source, 'preciseStart')) - barStart) / FILE_WHOLE) * WHOLE_TICKS;
        fillUntil(start);
        const beat = new model.Beat();
        readRhythm(beat, child(content, 'duration'));
        const grace = new model.Beat();
        for (const note of children(content, 'note')) {
            velocity = number(note, 'velocity', velocity);
            readNote(voice, beat, grace, note, velocity);
        }
        if (grace.notes.length > 0) {
            voice.addBeat(grace);
        }
        voice.addBeat(beat);
        if (voiceIndex === 0) {
            readBeatDetails(voice.bar.staff, beat, source);
        }
        position = start + beatTicks(beat);
    }

    if (voice.beats.length === 0) {
        const empty = new model.Beat();
        empty.isEmpty = true;
        voice.addBeat(empty);
    } else {
        fillUntil(length);
    }
}

function readRhythm(beat: model.Beat, duration: Element | undefined): void {
    beat.isEmpty = false;
    beat.duration = number(duration, 'value', 4) as model.Duration;
    beat.dots = ['', 'dotted', 'doubleDotted'].indexOf(duration?.getAttribute('dotted') ?? '');
    const division = child(duration, 'divisionType');
    const enters = number(division, 'enters', 1);
    if (enters > 1) {
        beat.tupletNumerator = enters;
        beat.tupletDenominator = number(division, 'times', 1);
    }
}

function readBeatDetails(staff: model.Staff, beat: model.Beat, source: Element): void {
    beat.text = child(source, 'text')?.textContent ?? null;

    const stroke = child(source, 'stroke');
    const direction = stroke?.getAttribute('direction');
    if (direction === 'up' || direction === 'down') {
        beat.brushType = direction === 'up' ? model.BrushType.BrushUp : model.BrushType.BrushDown;
        const speed = number(stroke, 'value', 0);
        beat.brushDuration = speed > 0 ? WHOLE_TICKS / 2 / speed : 0;
    }
    const pickStroke = text(source, 'pickStroke');
    if (pickStroke) {
        beat.pickStroke = pickStroke === 'up' ? model.PickStroke.Up : model.PickStroke.Down;
    }

    const chordSource = child(source, 'chord');
    if (chordSource) {
        const chord = new model.Chord();
        chord.name = text(chordSource, 'name');
        chord.firstFret = Number(text(chordSource, 'firstFret')) || 1;
        chord.strings = children(chordSource, 'string').map(fret => (fret.textContent ? Number(fret.textContent) : -1));
        const id = [chord.name, chord.firstFret, ...chord.strings].join('_');
        if (!staff.hasChord(id)) {
            staff.addChord(id, chord);
        }
        beat.chordId = id;
    }
}

function readNote(voice: model.Voice, beat: model.Beat, grace: model.Beat, source: Element, velocity: number): void {
    const { staff } = voice.bar;
    const note = new model.Note();
    const value = number(source, 'value', 0);
    if (staff.isPercussion) {
        const articulation = staff.track.percussionArticulations.findIndex(({ id }) => id === value);
        if (articulation < 0) {
            return;
        }
        note.percussionArticulation = articulation;
    } else {
        // TuxGuitar zählt die Saiten von oben, alphaTab von unten.
        note.string = staff.tuning.length - number(source, 'string', 1) + 1;
        note.fret = value;
    }
    note.isTieDestination = source.getAttribute('tiedNote') === 'true';
    note.dynamics = toDynamics(velocity);
    beat.dynamics = note.dynamics;
    beat.addNote(note);

    note.isDead = has(source, 'deadNote');
    note.isGhost = has(source, 'ghostNote');
    note.isPalmMute = has(source, 'palmMute');
    note.isLetRing = has(source, 'letRing');
    note.isStaccato = has(source, 'staccato');
    note.isHammerPullOrigin = has(source, 'hammer');
    if (has(source, 'vibrato')) {
        note.vibrato = model.VibratoType.Slight;
    }
    if (has(source, 'slide')) {
        note.slideOutType = model.SlideOutType.Shift;
    }
    if (has(source, 'heavyAccentuatedNote')) {
        note.accentuated = model.AccentuationType.Heavy;
    } else if (has(source, 'accentuatedNote')) {
        note.accentuated = model.AccentuationType.Normal;
    }
    beat.tap ||= has(source, 'tapping');
    beat.slap ||= has(source, 'slapping');
    beat.pop ||= has(source, 'popping');
    if (has(source, 'fadeIn')) {
        beat.fade = model.FadeType.FadeIn;
    }

    const bend = readPoints(child(source, 'bend'), 1);
    if (bend.length > 0) {
        // Die genaue Art (Bend, Release, Prebend) leitet alphaTab aus den Punkten ab.
        note.bendType = model.BendType.Custom;
        bend.forEach(point => note.addBendPoint(point));
    }
    // Beim Hebel zählt die Datei Halbtöne, beim Bending Vierteltöne wie alphaTab.
    const whammy = readPoints(child(source, 'tremoloBar'), 2);
    if (whammy.length > 0 && !beat.hasWhammyBar) {
        beat.whammyBarType = model.WhammyType.Custom;
        whammy.forEach(point => beat.addWhammyBarPoint(point));
    }

    const harmonic = child(source, 'harmonic');
    const harmonicType = HARMONIC_TYPES[harmonic?.getAttribute('type') ?? ''];
    if (harmonicType !== undefined) {
        note.harmonicType = harmonicType;
        note.harmonicValue =
            harmonicType === model.HarmonicType.Natural
                ? (NATURAL_HARMONIC_FRETS[value] ?? value)
                : (HARMONIC_FRETS[number(harmonic, 'data', 0)] ?? 12);
    }
    const trill = child(source, 'trill');
    if (trill && !staff.isPercussion) {
        note.trillValue = number(trill, 'fret', value) + staff.tuning[staff.tuning.length - note.string]!;
        note.trillSpeed = number(trill, 'duration', 16) as model.Duration;
    }
    const picking = child(source, 'tremoloPicking');
    if (picking) {
        beat.tremoloSpeed = number(picking, 'duration', 8) as model.Duration;
    }
    const graceSource = child(source, 'grace');
    if (graceSource && !staff.isPercussion) {
        readGrace(grace, note, graceSource);
    }
}

/** Vorschlagnoten hängen in der Datei an der Hauptnote, in alphaTab sind sie ein eigener Schlag davor. */
function readGrace(grace: model.Beat, main: model.Note, source: Element): void {
    grace.isEmpty = false;
    grace.duration = number(source, 'duration', 32) as model.Duration;
    grace.graceType =
        source.getAttribute('onBeat') === 'true' ? model.GraceType.OnBeat : model.GraceType.BeforeBeat;
    const note = new model.Note();
    note.string = main.string;
    note.fret = number(source, 'fret', 0);
    note.isDead = source.getAttribute('dead') === 'true';
    note.dynamics = toDynamics(number(source, 'dynamic', DEFAULT_VELOCITY));
    grace.dynamics = note.dynamics;
    note.isHammerPullOrigin = source.getAttribute('transition') === 'hammer';
    if (source.getAttribute('transition') === 'slide') {
        note.slideOutType = model.SlideOutType.Shift;
    }
    grace.addNote(note);
}

/** Positionen reichen in der Datei von 0 bis 12, in alphaTab von 0 bis 60. */
function readPoints(source: Element | undefined, valueScale: number): model.BendPoint[] {
    const points = children(source, 'point').map(
        point =>
            new model.BendPoint(
                (number(point, 'position', 0) / 12) * model.BendPoint.MaxPosition,
                number(point, 'value', 0) * valueScale
            )
    );
    // Doppelte Punkte bedeuten nichts, hindern alphaTab aber daran, die Art des Bendings zu erkennen.
    return points.filter(({ offset, value }, i) => offset !== points[i - 1]?.offset || value !== points[i - 1]?.value);
}

/** Die Stufen liegen je 16 auseinander, von ppp = 15 bis fff = 127. */
function toDynamics(velocity: number): model.DynamicValue {
    const level = Math.round((velocity - 15) / 16);
    return Math.max(model.DynamicValue.PPP, Math.min(level, model.DynamicValue.FFF)) as model.DynamicValue;
}

// --- XML ---------------------------------------------------------------------------------------

function children(parent: Element | undefined, name: string): Element[] {
    return Array.from(parent?.childNodes ?? []).filter((node): node is Element => node.nodeName === name);
}

function child(parent: Element | undefined, name: string): Element | undefined {
    return children(parent, name)[0];
}

function has(parent: Element, name: string): boolean {
    return child(parent, name) !== undefined;
}

function text(parent: Element | undefined, name: string): string {
    return child(parent, name)?.textContent?.trim() ?? '';
}

function number(source: Element | undefined, attribute: string, fallback: number): number {
    const value = source?.getAttribute(attribute);
    return value ? Number(value) : fallback;
}
