import { model, Settings } from '@coderline/alphatab';
import { TabDocument } from './document';
import {
    clearNotes,
    deleteBar,
    DONE,
    editableVoice,
    type Effect,
    insertBar,
    isBlank,
    NOTHING_HERE,
    refuse,
    removeBeat,
    removeNote,
    type Result,
    setDynamics,
    setFret,
    setRhythm,
    setTempo,
    settle,
    toggleEffect,
    toggleEffects
} from './operations';
import { INPUT_DURATIONS, type Rhythm, TRIPLET, tupletSpans } from './rhythm';
import { createTriplet, dissolveTuplet, dissolveTuplets, markTriplets, setRhythms, subdivide } from './triplets';

export interface Cursor {
    track: number;
    bar: number;
    beat: number;
    /** Saite wie in alphaTab: 1 ist die tiefste. */
    string: number;
}

export type BeatPosition = Pick<Cursor, 'bar' | 'beat'>;

/** Markierter Bereich der aktuellen Spur, beide Enden gehören dazu. */
export interface Selection {
    start: BeatPosition;
    end: BeatPosition;
}

/** Wie die Zählzeit geteilt wird: straight oder triolisch, in welchem Notenwert. */
export interface Subdivision {
    duration: model.Duration;
    triplet: boolean;
}

/** Shuffle: Gerade notierte Achtel oder Sechzehntel klingen triolisch. */
export const SHUFFLE = { 8: model.TripletFeel.Triplet8th, 16: model.TripletFeel.Triplet16th } as const;

/** Angaben zum Stück, die der Editor ändern kann. */
export const SONG_FIELDS = [
    'title',
    'subTitle',
    'artist',
    'album',
    'words',
    'music',
    'copyright',
    'tab',
    'instructions',
    'notices'
] as const;
export type SongField = (typeof SONG_FIELDS)[number];

export interface TrackInfo {
    name: string;
    shortName: string;
    /** Als `#rrggbb`. */
    color: string;
    program: number;
    capo: number;
    /** MIDI-Werte der Saiten, höchste zuerst. */
    tuning: readonly number[];
}

export type Mix = Pick<model.PlaybackInformation, 'volume' | 'balance' | 'isMute' | 'isSolo'>;

export interface EditorChange {
    /** Erster geänderter Takt, `null` bei reiner Cursorbewegung. */
    firstChangedBar: number | null;
    message: string | null;
}

/** So lange gilt eine zweite Ziffer als Teil desselben Bunds (1, 2 → 12). */
export const DIGIT_WINDOW_MS = 700;
/** Kürzer in Triolen: Dort tippt man die Bünde direkt nacheinander, 1 2 3 soll nicht 12 und 3 werden. */
export const TUPLET_DIGIT_WINDOW_MS = 350;
export const MAX_FRET = 24;

/** Die Editor-Logik ohne Oberfläche: Cursor, Eingabemodus und alle Befehle. */
export class TabEditor {
    readonly document: TabDocument<Cursor>;
    input: Rhythm = { duration: model.Duration.Eighth, dots: 0 };
    tripletLock = false;
    onChange: (change: EditorChange) => void = () => {};

    private position: Cursor;
    /** Festes Ende der Markierung, das andere ist der Cursor. */
    private anchor: BeatPosition | null = null;
    /** Zuletzt getippter Bund, solange noch eine zweite Ziffer folgen kann. */
    private lastDigit: { at: Cursor; fret: number; time: number } | null = null;

    constructor(score: model.Score, settings: Settings = new Settings()) {
        const track = Math.max(0, score.tracks.findIndex(isEditableTrack));
        this.position = { track, bar: 0, beat: 0, string: 1 };
        this.document = new TabDocument(score, this.position, settings);
        this.position = this.clamp({ ...this.position, string: this.stringCount });
    }

    get score(): model.Score {
        return this.document.score;
    }

    get cursor(): Readonly<Cursor> {
        return this.position;
    }

    get staff(): model.Staff {
        return this.score.tracks[this.position.track]!.staves[0]!;
    }

    get stringCount(): number {
        return this.staff.tuning.length;
    }

    /** Schlagzeug- und Klavierspuren lassen sich ansehen, aber nicht als Tab bearbeiten. */
    get isEditable(): boolean {
        return isEditableTrack(this.score.tracks[this.position.track]!);
    }

    get currentBeat(): model.Beat | null {
        return this.beatAt(this.position);
    }

    get currentNote(): model.Note | null {
        return this.currentBeat?.getNoteOnString(this.position.string) ?? null;
    }

    get selection(): Selection | null {
        const { bar, beat } = this.position;
        const { anchor } = this;
        if (!anchor || (anchor.bar === bar && anchor.beat === beat)) {
            return null;
        }
        const isAnchorFirst = anchor.bar < bar || (anchor.bar === bar && anchor.beat < beat);
        return isAnchorFirst ? { start: anchor, end: { bar, beat } } : { start: { bar, beat }, end: anchor };
    }

    /** Die markierten Schläge, ohne Markierung der Schlag am Cursor. */
    get selectedBeats(): model.Beat[] {
        const { selection, currentBeat } = this;
        if (!selection) {
            return currentBeat ? [currentBeat] : [];
        }
        return barsOf(selection).flatMap(bar => this.selectedIn(selection, bar));
    }

    /** Die Noten, auf die sich Spieltechniken beziehen. */
    get selectedNotes(): model.Note[] {
        const { currentNote } = this;
        return this.selection ? this.selectedBeats.flatMap(beat => beat.notes) : currentNote ? [currentNote] : [];
    }

    /** Ob der Triolen-Befehl auflöst statt eine Triole zu setzen. */
    get isInTuplet(): boolean {
        const beats = this.selectedBeats;
        const withNotes = beats.filter(beat => !beat.isRest);
        return beats.some(beat => beat.hasTuplet) && withNotes.every(beat => beat.hasTuplet);
    }

    // --- Cursor ---------------------------------------------------------------------------

    /** @param extend Zieht die Markierung bis zum Ziel auf, sonst wird sie aufgehoben. */
    moveTo(target: Partial<Cursor>, extend = false): void {
        this.lastDigit = null;
        const { bar, beat } = this.position;
        this.anchor = extend ? (this.anchor ?? { bar, beat }) : null;
        this.position = this.clamp({ ...this.position, ...target });
        this.notify(null);
    }

    clearSelection(): void {
        this.moveTo({});
    }

    selectBar(bar: number): void {
        this.select({ bar, beat: 0 }, { bar, beat: Number.MAX_SAFE_INTEGER });
    }

    selectAll(): void {
        this.select({ bar: 0, beat: 0 }, { bar: Number.MAX_SAFE_INTEGER, beat: Number.MAX_SAFE_INTEGER });
    }

    private select(from: BeatPosition, to: BeatPosition): void {
        this.anchor = from;
        this.moveTo(to, true);
    }

    moveString(step: 1 | -1): void {
        this.moveTo({ string: this.position.string + step });
    }

    moveLeft(extend = false): void {
        const { bar, beat } = this.position;
        if (beat > 0) {
            this.moveTo({ beat: beat - 1 }, extend);
        } else if (bar > 0) {
            this.moveTo({ bar: bar - 1, beat: Number.MAX_SAFE_INTEGER }, extend);
        }
    }

    /** Am Ende des Tabs entsteht dabei ein neuer Takt, außer beim Markieren. */
    moveRight(extend = false): void {
        const next = this.following(this.position);
        if (next) {
            this.moveTo(next, extend);
        } else if (this.isEditable && !extend) {
            this.edit(() => {
                this.appendBar();
                return { ok: true };
            });
        }
    }

    /** Schließt die Eingabe ab und geht zur nächsten Note, außer der Cursor ist schon weitergesprungen. */
    confirm(): void {
        const last = this.lastDigit?.at;
        const alreadyMoved = last && (last.bar !== this.position.bar || last.beat !== this.position.beat);
        if (alreadyMoved) {
            this.moveTo({});
        } else {
            this.moveRight();
        }
    }

    moveBar(step: 1 | -1, extend = false): void {
        this.moveTo({ bar: this.position.bar + step, beat: 0 }, extend);
    }

    // --- Noten eingeben -------------------------------------------------------------------

    typeDigit(digit: number, time: number): void {
        const last = this.lastDigit;
        const combined = last ? last.fret * 10 + digit : 0;
        const window = last && this.beatAt(last.at)?.hasTuplet ? TUPLET_DIGIT_WINDOW_MS : DIGIT_WINDOW_MS;
        if (last && last.fret > 0 && combined <= MAX_FRET && time - last.time <= window) {
            this.lastDigit = null;
            this.edit(
                () => {
                    setFret(this.beatAt(last.at)!, last.at.string, combined);
                    return { ok: true };
                },
                { bar: last.at.bar, amend: true }
            );
            return;
        }
        this.enterFret(digit, time);
    }

    private enterFret(fret: number, time: number): void {
        const at = { ...this.position };
        const entered = this.edit(voice => {
            this.prepareRest(voice);
            const beat = voice.beats[at.beat]!;
            setFret(beat, at.string, fret);
            if (beat.hasTuplet) {
                // In Triolen springt der Cursor weiter, damit man die drei Bünde einfach durchtippen kann.
                this.advance();
            }
            return { ok: true };
        });
        this.lastDigit = entered ? { at, fret, time } : null;
    }

    /** Gibt einer Pause vor der Eingabe den gewählten Notenwert, ohne vorhandene Noten zu verdrängen. */
    private prepareRest(voice: model.Voice): void {
        const { beat } = this.position;
        if (!voice.beats[beat]!.isRest || voice.beats[beat]!.hasTuplet) {
            return;
        }
        if (this.tripletLock && createTriplet(voice, beat, this.input.duration).ok) {
            return;
        }
        setRhythm(voice, beat, this.input, { keepFollowingNotes: true });
    }

    /** Setzt eine Pause mit dem gewählten Notenwert und geht weiter. */
    enterRest(): void {
        if (this.selection) {
            this.clearSelectedNotes();
            return;
        }
        this.edit(voice => {
            const beat = voice.beats[this.position.beat]!;
            clearNotes(beat);
            if (!beat.hasTuplet) {
                setRhythm(voice, this.position.beat, this.input, { keepFollowingNotes: true });
            }
            beat.isEmpty = false;
            this.advance();
            return { ok: true };
        });
    }

    /**
     * Löscht die Note am Cursor oder alle markierten, ihre Zeit bleibt als Pause stehen.
     * Stehen dort nur Pausen, verschwinden sie, und der Rest des Takts rückt auf.
     */
    delete(): void {
        if (this.selection) {
            if (this.selectedBeats.some(beat => !beat.isRest)) {
                this.clearSelectedNotes('Noten gelöscht. Nochmal Entf entfernt auch die Pausen.');
            } else {
                this.removeSelectedRests();
            }
            return;
        }
        this.edit(voice => {
            const beat = voice.beats[this.position.beat]!;
            if (beat.isEmpty) {
                return refuse(isBlank(voice) ? 'Der Takt ist leer. Strg+Entf löscht den ganzen Takt.' : NOTHING_HERE);
            }
            if (beat.isRest) {
                return removeBeat(voice, this.position.beat);
            }
            const result = removeNote(beat, this.position.string);
            return result.ok && beat.isRest
                ? { ok: true, message: 'Note gelöscht. Nochmal Entf entfernt auch die Pause.' }
                : result;
        });
    }

    /** Rücktaste: Steht am Cursor noch nichts, verschwindet die letzte Eingabe davor samt ihrer Zeit. */
    deleteBack(): void {
        const previous = this.selection || !this.isFree(this.position) ? null : this.lastEntryBefore(this.position);
        if (!previous) {
            this.delete();
            return;
        }
        this.edit(
            voice => {
                this.position = { ...this.position, ...previous };
                const beat = voice.beats[previous.beat]!;
                if (beat.hasTuplet && !beat.isRest) {
                    // Der Platz in der Triole bleibt, damit man die Note gleich neu tippen kann.
                    clearNotes(beat);
                    return DONE;
                }
                return removeBeat(voice, previous.beat);
            },
            { bar: previous.bar }
        );
    }

    private clearSelectedNotes(message?: string): void {
        this.editSelection((_, beats) => {
            beats.forEach(clearNotes);
            return { ok: true, message };
        });
    }

    private removeSelectedRests(): void {
        const selection = this.selection!;
        const bars = barsOf(selection).filter(bar => {
            const voice = this.staff.bars[bar]!.voices[0]!;
            return !isBlank(voice) && this.selectedIn(selection, bar).some(beat => !beat.isEmpty);
        });
        this.transact(bars.length > 0 ? bars : [selection.start.bar], () => {
            if (bars.length === 0) {
                return refuse(NOTHING_HERE);
            }
            for (const bar of bars) {
                const voice = this.staff.bars[bar]!.voices[0]!;
                for (const beat of this.selectedIn(selection, bar)) {
                    // Von einer Triole aus Pausen ist nach dem ersten Schlag schon die ganze Gruppe weg.
                    const index = voice.beats.indexOf(beat);
                    const result = index < 0 || beat.isEmpty ? DONE : removeBeat(voice, index);
                    if (!result.ok) {
                        return result;
                    }
                }
            }
            this.position = { ...this.position, ...selection.start };
            return DONE;
        });
    }

    /** Ob an dieser Stelle weder eine Note noch eine selbst gesetzte Pause steht. */
    private isFree({ bar, beat }: BeatPosition): boolean {
        const voice = this.staff.bars[bar]?.voices[0];
        return !!voice && (isBlank(voice) || !!voice.beats[beat]?.isEmpty);
    }

    private lastEntryBefore({ bar, beat }: BeatPosition): BeatPosition | null {
        for (const [at, end] of [[bar, beat], [bar - 1, this.beatsIn(bar - 1)]] as const) {
            for (let index = end - 1; index >= 0; index--) {
                if (!this.isFree({ bar: at, beat: index })) {
                    return { bar: at, beat: index };
                }
            }
        }
        return null;
    }

    // --- Rhythmus -------------------------------------------------------------------------

    setDuration(duration: model.Duration): void {
        if (this.selection) {
            this.input = { duration, dots: 0 };
            this.editSelection((voice, beats) => setRhythms(voice, beats, () => this.input));
            return;
        }
        this.applyInput({ duration, dots: 0 });
    }

    changeDuration(step: 1 | -1): void {
        const marked = this.selection && this.selectedBeats.find(beat => !beat.isRest);
        const next = INPUT_DURATIONS[INPUT_DURATIONS.indexOf((marked ?? this.input).duration) + step];
        if (next !== undefined) {
            this.setDuration(next);
        }
    }

    toggleDot(): void {
        if (this.selection) {
            const dots = this.selectedBeats.every(beat => beat.isRest || beat.dots > 0) ? 0 : 1;
            this.editSelection((voice, beats) =>
                setRhythms(voice, beats, ({ duration }) => ({ duration, dots }))
            );
            return;
        }
        this.applyInput({ duration: this.input.duration, dots: this.input.dots === 0 ? 1 : 0 });
    }

    private applyInput(rhythm: Rhythm): void {
        this.input = rhythm;
        if (!this.currentBeat || this.currentBeat.isRest) {
            // Pausen übernehmen den Wert erst, wenn man dort etwas eingibt.
            this.lastDigit = null;
            this.notify(null);
            return;
        }
        this.edit(voice => setRhythm(voice, this.position.beat, rhythm, { keepFollowingNotes: false }));
    }

    /**
     * Macht die markierten Noten zu Triolen oder löst sie auf, wenn sie es schon sind.
     * Ohne Markierung entsteht am Cursor eine Triole mit dem gewählten Notenwert.
     */
    toggleTriplet(): void {
        if (this.selection) {
            this.editSelection(this.isInTuplet ? dissolveTuplets : markTriplets);
            return;
        }
        this.edit(voice => {
            const span = tupletSpans(voice.beats)[this.position.beat];
            if (!span) {
                return createTriplet(voice, this.position.beat, this.input.duration);
            }
            const result = dissolveTuplet(voice, span);
            if (result.ok) {
                this.position = { ...this.position, beat: span.start };
            }
            return result;
        });
    }

    toggleTripletLock(): void {
        this.tripletLock = !this.tripletLock;
        this.lastDigit = null;
        this.notify(null, this.tripletLock ? 'Fortlaufende Triolen an.' : 'Fortlaufende Triolen aus.');
    }

    // --- Unterteilung ---------------------------------------------------------------------

    /** Unterteilung der Markierung, der Triole am Cursor oder sonst der nächsten Eingabe. */
    get subdivision(): Subdivision {
        const beat = this.selection
            ? this.selectedBeats.find(({ isRest }) => !isRest)
            : this.currentBeat?.hasTuplet
              ? this.currentBeat
              : null;
        return beat
            ? { duration: beat.duration, triplet: beat.tupletNumerator === TRIPLET.numerator }
            : { duration: this.input.duration, triplet: this.tripletLock };
    }

    /**
     * Stellt die Unterteilung ein. Sie gilt für die markierten Noten oder ab dem Cursor bis zum Taktende
     * und für alles, was man danach schreibt. Straight schaltet auch einen Shuffle aus.
     */
    setSubdivision({ duration, triplet }: Subdivision): void {
        this.input = { duration, dots: 0 };
        this.tripletLock = triplet;
        this.lastDigit = null;
        const { selection } = this;
        const from = this.position.beat;
        const hasNotes = this.selectedBeats.concat(selection ? [] : this.beatsFrom(from)).some(beat => !beat.isRest);
        const shuffled = triplet ? [] : this.feelBars().filter(bar => this.feelAt(bar) !== model.TripletFeel.NoTripletFeel);
        const straighten = () =>
            shuffled.forEach(bar => (this.score.masterBars[bar]!.tripletFeel = model.TripletFeel.NoTripletFeel));

        if (hasNotes && selection) {
            this.editSelection((voice, beats) => {
                straighten();
                return subdivide(voice, beats, duration, triplet);
            });
        } else if (hasNotes || shuffled.length > 0) {
            this.edit(voice => {
                straighten();
                const result = hasNotes ? subdivide(voice, voice.beats.slice(from), duration, triplet) : DONE;
                return result.ok && hasNotes
                    ? { ok: true, message: 'Umgestellt ab dem Cursor bis zum Ende des Takts.' }
                    : result;
            });
        } else {
            this.notify(null);
        }
    }

    /** Der Shuffle am Cursor: 8 oder 16, `null` ohne. */
    get shuffle(): keyof typeof SHUFFLE | null {
        const feel = this.feelAt(this.selection?.start.bar ?? this.position.bar);
        return feel === SHUFFLE[8] ? 8 : feel === SHUFFLE[16] ? 16 : null;
    }

    /** Schaltet den Shuffle für die markierten Takte um, sonst ab dem Cursor bis zum nächsten Wechsel. */
    toggleShuffle(duration: keyof typeof SHUFFLE): void {
        const feel = this.shuffle === duration ? model.TripletFeel.NoTripletFeel : SHUFFLE[duration];
        const bars = this.feelBars();
        this.edit(
            () => {
                bars.forEach(bar => (this.score.masterBars[bar]!.tripletFeel = feel));
                return DONE;
            },
            { bar: bars[0]! }
        );
    }

    private feelAt(bar: number): model.TripletFeel {
        return this.score.masterBars[bar]!.tripletFeel;
    }

    private feelBars(): number[] {
        if (this.selection) {
            return barsOf(this.selection);
        }
        const { bar } = this.position;
        const following = this.score.masterBars.slice(bar);
        const change = following.findIndex(masterBar => masterBar.tripletFeel !== this.feelAt(bar));
        return following.slice(0, change < 0 ? undefined : change).map(masterBar => masterBar.index);
    }

    private beatsFrom(beat: number): model.Beat[] {
        return this.staff.bars[this.position.bar]?.voices[0]?.beats.slice(beat) ?? [];
    }

    // --- Spieltechniken, Takte, Stück -----------------------------------------------------

    toggleEffect(effect: Effect): void {
        if (this.selection) {
            this.editSelection((_, __, notes) => toggleEffects(notes, effect));
            return;
        }
        this.edit(voice => {
            const note = voice.beats[this.position.beat]!.getNoteOnString(this.position.string);
            return note
                ? toggleEffect(note, effect)
                : { ok: false, message: 'Setze den Cursor zuerst auf eine Note.' };
        });
    }

    setDynamics(dynamics: model.DynamicValue): void {
        if (this.selection) {
            this.editSelection((_, beats) => {
                beats.forEach(beat => setDynamics(beat, dynamics));
                return DONE;
            });
            return;
        }
        this.edit(voice => {
            const beat = voice.beats[this.position.beat]!;
            if (beat.isRest) {
                return refuse('Setze den Cursor zuerst auf eine Note.');
            }
            setDynamics(beat, dynamics);
            return DONE;
        });
    }

    /** Wiederholung ab dem Takt am Cursor oder ab dem ersten markierten Takt. */
    toggleRepeatStart(): void {
        const bar = this.selection?.start.bar ?? this.position.bar;
        this.edit(
            () => {
                const masterBar = this.score.masterBars[bar]!;
                masterBar.isRepeatStart = !masterBar.isRepeatStart;
                return DONE;
            },
            { bar }
        );
    }

    /** Wiederholung bis zum Takt am Cursor oder bis zum letzten markierten Takt, zweimal gespielt. */
    toggleRepeatEnd(): void {
        const bar = this.selection?.end.bar ?? this.position.bar;
        this.edit(
            () => {
                const masterBar = this.score.masterBars[bar]!;
                masterBar.repeatCount = masterBar.isRepeatEnd ? 0 : 2;
                return DONE;
            },
            { bar }
        );
    }

    insertBar(): void {
        this.edit(() => {
            insertBar(this.score, this.position.bar);
            this.position = { ...this.position, beat: 0 };
            return { ok: true };
        });
    }

    deleteBar(): void {
        this.edit(() => deleteBar(this.score, this.position.bar));
    }

    setSongField(field: SongField, value: string): void {
        if (value !== this.score[field]) {
            this.editSong(() => (this.score[field] = value));
        }
    }

    setTempo(bpm: number): void {
        if (bpm !== this.score.tempo) {
            this.editSong(() => setTempo(this.score, bpm));
        }
    }

    /** Ändert Angaben der aktuellen Spur. Beim Umstimmen behalten die Noten ihre Bünde. */
    setTrackInfo(changes: Partial<TrackInfo>): void {
        this.editSong(() => {
            const { staff } = this;
            const { track } = staff;
            track.name = changes.name ?? track.name;
            track.shortName = changes.shortName ?? track.shortName;
            track.color = (changes.color && model.Color.fromJson(changes.color)) || track.color;
            track.playbackInfo.program = changes.program ?? track.playbackInfo.program;
            staff.capo = changes.capo ?? staff.capo;
            if (changes.tuning) {
                const strings = [...changes.tuning];
                const known = model.Tuning.findTuning(strings);
                staff.stringTuning = new model.Tuning(known?.name ?? '', strings, known?.isStandard ?? false);
            }
        });
    }

    /** Ändert Lautstärke, Balance, Stumm oder Solo einer Spur. Das Notenbild bleibt dabei gleich. */
    setMix(track: number, changes: Partial<Mix>): void {
        Object.assign(this.score.tracks[track]!.playbackInfo, changes);
        this.document.commit({ ...this.position }, new Set());
        this.notify(null);
    }

    // --- Verlauf --------------------------------------------------------------------------

    undo(): void {
        const cursor = this.document.undo();
        this.afterHistoryStep(cursor, 'Nichts zum Rückgängigmachen.');
    }

    redo(): void {
        const redone = this.document.redo();
        this.afterHistoryStep(redone ? this.position : null, 'Nichts zum Wiederholen.');
    }

    private afterHistoryStep(cursor: Cursor | null, nothingToDo: string): void {
        this.lastDigit = null;
        this.anchor = null;
        if (!cursor) {
            this.notify(null, nothingToDo);
            return;
        }
        this.position = this.clamp(cursor);
        this.notify(0);
    }

    // --- Intern ---------------------------------------------------------------------------

    /** Ändert einen Takt der aktuellen Spur, normalerweise den am Cursor. */
    private edit(
        change: (voice: model.Voice) => Result,
        { bar = this.position.bar, amend = false }: { bar?: number; amend?: boolean } = {}
    ): boolean {
        return this.transact([bar], () => change(editableVoice(this.staff.bars[bar]!)), amend);
    }

    /** Ändert alle Takte der Markierung, in denen Noten markiert sind. Danach bleibt sie bestehen. */
    private editSelection(
        change: (voice: model.Voice, beats: readonly model.Beat[], notes: readonly model.Note[]) => Result
    ): void {
        const selection = this.selection!;
        const bars = barsOf(selection).filter(bar => this.selectedIn(selection, bar).some(beat => !beat.isRest));
        this.transact(bars, () => {
            if (bars.length === 0) {
                return refuse('In der Markierung stehen keine Noten.');
            }
            let message: string | undefined;
            const ranges = new Map<number, [first: number, last: number]>();
            for (const bar of bars) {
                const voice = this.staff.bars[bar]!.voices[0]!;
                const beats = this.selectedIn(selection, bar);
                const result = change(voice, beats, beats.flatMap(beat => beat.notes));
                if (!result.ok) {
                    return bars.length > 1 ? refuse(`Takt ${bar + 1}: ${result.message}`) : result;
                }
                message ??= result.message;
                // Pausen können beim Ändern zusammengefasst werden, dafür neue dazukommen.
                const kept = beats.map(beat => voice.beats.indexOf(beat)).filter(index => index >= 0);
                const last = kept.at(-1)!;
                ranges.set(bar, [kept[0]!, (tupletSpans(voice.beats)[last]?.end ?? last + 1) - 1]);
            }
            const [start, end] = [ranges.get(selection.start.bar), ranges.get(selection.end.bar)];
            this.anchor = start ? { bar: selection.start.bar, beat: start[0] } : selection.start;
            this.position = { ...this.position, ...(end ? { bar: selection.end.bar, beat: end[1] } : selection.end) };
            return { ok: true, message };
        });
    }

    /**
     * Führt eine Änderung als einen Verlaufsschritt aus. Lehnt sie ab oder schlägt sie fehl,
     * bleibt der Tab unverändert.
     */
    private transact(bars: readonly number[], change: () => Result, amend = false): boolean {
        if (!this.isEditable) {
            this.notify(null, 'Diese Spur hat keine Saiten und lässt sich hier nur ansehen.');
            return false;
        }
        if (!amend) {
            this.lastDigit = null;
        }
        const before = { position: { ...this.position }, anchor: this.anchor };
        const restore = () => {
            this.position = before.position;
            this.anchor = before.anchor;
            this.document.rollback();
        };
        // Eine Änderung hebt die Markierung auf, außer sie setzt selbst eine neue.
        this.anchor = null;
        let result: Result;
        try {
            result = change();
        } catch (error) {
            restore();
            throw error;
        }
        if (!result.ok) {
            restore();
            this.notify(null, result.message);
            return false;
        }
        for (const bar of bars) {
            // Nach dem Löschen des letzten Takts gibt es ihn nicht mehr.
            const voice = this.staff.bars[bar]?.voices[0];
            if (voice) {
                settle(voice);
            }
        }
        this.document.commit(before.position, new Set(bars), amend);
        this.position = this.clamp(this.position);
        this.notify(Math.min(...bars), result.message ?? null);
        return true;
    }

    private editSong(change: () => void): void {
        change();
        this.document.commit({ ...this.position }, new Set());
        this.notify(0);
    }

    private advance(): void {
        const next = this.following(this.position);
        if (next) {
            this.position = { ...this.position, ...next };
        } else {
            this.appendBar();
        }
    }

    private appendBar(): void {
        const bar = this.score.masterBars.length;
        insertBar(this.score, bar);
        this.position = { ...this.position, bar, beat: 0 };
    }

    private following({ bar, beat }: Cursor): BeatPosition | null {
        if (beat + 1 < this.beatsIn(bar)) {
            return { bar, beat: beat + 1 };
        }
        return bar + 1 < this.score.masterBars.length ? { bar: bar + 1, beat: 0 } : null;
    }

    private selectedIn({ start, end }: Selection, bar: number): model.Beat[] {
        const beats = this.staff.bars[bar]?.voices[0]?.beats ?? [];
        return beats.slice(bar === start.bar ? start.beat : 0, bar === end.bar ? end.beat + 1 : beats.length);
    }

    private beatsIn(bar: number): number {
        return this.staff.bars[bar]?.voices[0]?.beats.length ?? 0;
    }

    private beatAt({ track, bar, beat }: Cursor): model.Beat | null {
        return this.score.tracks[track]?.staves[0]?.bars[bar]?.voices[0]?.beats[beat] ?? null;
    }

    private clamp(cursor: Cursor): Cursor {
        const track = limit(cursor.track, 0, this.score.tracks.length - 1);
        const staff = this.score.tracks[track]!.staves[0]!;
        const bar = limit(cursor.bar, 0, this.score.masterBars.length - 1);
        const beats = staff.bars[bar]?.voices[0]?.beats.length ?? 0;
        return {
            track,
            bar,
            beat: limit(cursor.beat, 0, beats - 1),
            string: limit(cursor.string, 1, staff.tuning.length)
        };
    }

    private notify(firstChangedBar: number | null, message: string | null = null): void {
        this.onChange({ firstChangedBar, message });
    }
}

export function isEditableTrack(track: model.Track): boolean {
    const staff = track.staves[0];
    return !!staff && staff.isStringed && !staff.isPercussion;
}

function barsOf({ start, end }: Selection): number[] {
    return Array.from({ length: end.bar - start.bar + 1 }, (_, i) => start.bar + i);
}

function limit(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max));
}
