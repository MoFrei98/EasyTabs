import {
    AlphaTabApi,
    type IEventEmitter,
    type IEventEmitterOfT,
    LayoutMode,
    model,
    PlayerMode,
    type rendering,
    ScrollMode,
    Settings,
    StaveProfile,
    synth,
    TabRhythmMode
} from '@coderline/alphatab';
import { create } from './dom';
import { type BarCheck, checkBar } from './editor/bar-check';
import type { Cursor, Mix, TabEditor } from './editor/editor';
import { NOTE_VALUES } from './editor/note-values';
import { createLimiter } from './limiter';
import { type PageFormat, Pages } from './pages';
import { createPreview } from './preview';

/** Breite einer Seite, auf der die Noten in voller Größe stehen. */
const FULL_WIDTH = 1000;
/** Nebeneinander sind die Seiten schmaler, dann schrumpfen auch die Noten, aber nur, solange man sie lesen kann. */
const FULL_WIDTH_SIDE_BY_SIDE = 900;
const MIN_SCALE = 0.6;
const MIN_WIDTH = 400;
/** Seitenverhältnis von A4. */
const PAGE_RATIO = Math.SQRT2;
const PAGE_GAP = 16;
/** Seitenränder bei voller Größe. */
const PAGE_PADDING = 40;
const PAGE_BOTTOM = 52;

/*
 * alphaTab spielt sehr leise: Ganze Songs erreichen höchstens -15 dB, meist -20 dB unter Vollausschlag.
 * Zusammen heben die beiden Werte das um 13 dB an. Was dabei zu laut würde, fängt der Limiter ab.
 */
/** Mehr als das Dreifache lässt alphaTab für alles zusammen nicht zu. */
const MASTER_VOLUME = 3;
const TRACK_BOOST = 1.5;

/** So lange steht das Häkchen an einem Takt, der gerade voll geworden ist. */
const FILLED_MS = 2500;

/** Einstellungen, mit denen geladen, gerechnet und gespeichert wird. */
export function createSettings(): Settings {
    const settings = new Settings();
    settings.core.fontDirectory = new URL('font/', document.baseURI).toString();
    settings.core.includeNoteBounds = true;
    settings.display.layoutMode = LayoutMode.Page;
    settings.display.staveProfile = StaveProfile.ScoreTab;
    settings.display.padding = [PAGE_PADDING, PAGE_PADDING];
    printOnWhitePaper(settings.display.resources);
    settings.player.playerMode = PlayerMode.EnabledSynthesizer;
    settings.player.soundFont = new URL('soundfont/default.sf3', document.baseURI).toString();
    settings.player.enableUserInteraction = false;
    // Doppelt so viel Vorrat wie üblich: So hört man es nicht, wenn der Rechner kurz mit anderem beschäftigt ist.
    settings.player.bufferTimeInMilliseconds = 1000;
    // Beim Mitscrollen klebt die gespielte Zeile nicht direkt an der Kopfzeile.
    settings.player.scrollOffsetY = -30;
    return settings;
}

/** Schwarze Druckfarbe, graue Notenlinien und die Titelschriften aus EasyBooks. */
function printOnWhitePaper(resources: Settings['display']['resources']): void {
    const ink = new model.Color(24, 24, 27);
    resources.mainGlyphColor = ink;
    resources.scoreInfoColor = ink;
    resources.barSeparatorColor = new model.Color(60, 60, 66);
    resources.staffLineColor = new model.Color(140, 140, 148);
    resources.secondaryGlyphColor = new model.Color(24, 24, 27, 120);
    resources.barNumberColor = new model.Color(120, 120, 128);
    resources.titleFont = new model.Font('Tangerine', 58, model.FontStyle.Plain, model.FontWeight.Bold);
    resources.subTitleFont = new model.Font('Fell', 24);
    resources.wordsFont = new model.Font('Alegreya', 16);
}

interface Elements {
    viewport: HTMLElement;
    /** Hier liegen die weißen Blätter, genau unter `score`. */
    pages: HTMLElement;
    score: HTMLElement;
    cursor: HTMLElement;
    cursorString: HTMLElement;
    selection: HTMLElement;
    /** Hinter den Noten: welche Takte nicht aufgehen. */
    checks: HTMLElement;
}

export interface PlayerState {
    ready: boolean;
    playing: boolean;
}

/** Stelle, die gerade zu hören ist, Zeiten in Millisekunden. */
export interface PlayerTime {
    current: number;
    total: number;
}

/** Zeigt als Noten, was im Takt fehlt oder zu viel ist. */
function missingLabel({ state, notes }: BarCheck): HTMLElement | null {
    if (state !== 'short' && state !== 'long') {
        return null;
    }
    const symbols = notes.map(({ duration, isTriplet }) =>
        create('b', { className: 'music' }, NOTE_VALUES[duration]!.glyph, ...(isTriplet ? [create('sup', {}, '3')] : []))
    );
    return create('span', {}, ...(state === 'short' ? ['fehlt', ...symbols] : [...symbols, 'zu viel']));
}

/** Zeichnet den Tab mit alphaTab und legt den Eingabecursor darüber. */
export class TabView {
    /** Klick oder Ziehen über Noten, beim Ziehen und mit Umschalt mit `extend`. */
    onPick: (target: Partial<Cursor>, extend: boolean) => void = () => {};
    onPickBar: (bar: number) => void = () => {};
    onPlayerChange: (state: PlayerState) => void = () => {};
    onTime: (time: PlayerTime) => void = () => {};
    /** Der Takt, der gerade zu hören ist. */
    onPlayedBar: (bar: number) => void = () => {};
    onError: (error: Error) => void = () => {};

    private readonly api: AlphaTabApi;
    private editor: TabEditor | null = null;
    private ready = false;
    private playing = false;
    /** Die Wiedergabe kennt noch den alten Stand und muss vor dem Start neu geladen werden. */
    private midiOutdated = false;
    /** Takte, die gerade voll geworden sind, mit dem Zeitpunkt. */
    private readonly filled = new Map<number, { track: number; since: number }>();
    private playWhenLoaded = false;
    private readonly pages: Pages;

    constructor(
        settings: Settings,
        private readonly elements: Elements,
        private twoPages: boolean
    ) {
        settings.player.scrollElement = elements.viewport;
        const { format, scale } = this.fitPages();
        this.pages = new Pages(format);
        this.applyPages(settings, format, scale);
        this.api = new AlphaTabApi(elements.score, settings);
        this.breakIntoPages();
        this.api.postRenderFinished.on(() => this.placeCursor(true));
        this.api.error.on(error => this.onError(error));
        this.api.playerReady.on(() => {
            this.protectOutput();
            this.ready = true;
            this.reportPlayer();
        });
        this.api.playerStateChanged.on(({ state }) => {
            this.playing = state === synth.PlayerState.Playing;
            this.reportPlayer();
        });
        // Nur einmal anmelden: alphaTab meldet neuen Zuhörern sofort auch das letzte, schon veraltete Laden.
        this.api.midiLoaded.on(({ endTime }) => {
            this.onTime({ current: 0, total: endTime });
            if (this.playWhenLoaded) {
                this.playWhenLoaded = false;
                this.playFromCursor();
            }
        });
        this.api.playerPositionChanged.on(({ currentTime, endTime }) =>
            this.onTime({ current: currentTime, total: endTime })
        );
        this.api.playedBeatChanged.on(beat => this.playing && this.onPlayedBar(beat.voice.bar.index));
        this.api.masterVolume = MASTER_VOLUME;
        this.api.scoreLoaded.on(() => this.applyMix());
        this.listenToMouse();
    }

    show(editor: TabEditor): void {
        this.api.stop();
        this.editor = editor;
        this.midiOutdated = false;
        this.playWhenLoaded = false;
        this.filled.clear();
        this.api.renderScore(editor.score, [editor.cursor.track]);
        this.elements.viewport.scrollTo({ top: 0 });
    }

    /**
     * Zeichnet nach einer Änderung neu, aber nur ab dem ersten geänderten Takt.
     * @param filledBars Takte, die gerade voll geworden sind. Sie bekommen kurz ein Häkchen.
     */
    update(firstChangedBar: number, filledBars: readonly number[] = []): void {
        if (!this.editor) {
            return;
        }
        for (const bar of filledBars) {
            this.filled.set(bar, { track: this.editor.cursor.track, since: performance.now() });
        }
        this.midiOutdated = true;
        // Der Takt davor kann sich mitändern, etwa durch Bögen über den Taktstrich.
        const from = firstChangedBar - 1;
        this.api.renderScore(this.editor.score, [this.editor.cursor.track], {
            reuseViewport: true,
            // Beim teilweisen Zeichnen bleibt der Titelkopf alt, deshalb am Anfang alles neu.
            ...(from > 0 && { firstChangedMasterBar: from })
        });
    }

    /** Zwei Seiten nebeneinander oder eine Seite unter der anderen. */
    setTwoPages(on: boolean): void {
        this.twoPages = on;
        this.refitPages(true);
    }

    /** Wie groß eine Seite im Fenster sein kann. */
    private fitPages(): { format: PageFormat; scale: number } {
        const { viewport } = this.elements;
        const { paddingLeft, paddingRight } = getComputedStyle(viewport);
        const free = viewport.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
        const columns = this.twoPages ? 2 : 1;
        const width = Math.floor(
            Math.max(MIN_WIDTH, Math.min(FULL_WIDTH, (free - (columns - 1) * PAGE_GAP) / columns))
        );
        const scale = this.twoPages ? Math.max(MIN_SCALE, Math.min(1, width / FULL_WIDTH_SIDE_BY_SIDE)) : 1;
        return {
            scale,
            format: {
                width,
                height: Math.round(width * PAGE_RATIO),
                top: PAGE_PADDING * scale,
                bottom: PAGE_BOTTOM * scale,
                columns,
                gap: PAGE_GAP
            }
        };
    }

    private applyPages(settings: Settings, format: PageFormat, scale: number): void {
        this.pages.format = format;
        settings.display.scale = scale;
        // Nebeneinander sieht man fast alles zugleich, da soll das Blatt nicht bei jeder Zeile rutschen.
        settings.player.scrollMode = this.twoPages ? ScrollMode.OffScreen : ScrollMode.Continuous;
        this.elements.score.style.width = `${format.width}px`;
        this.elements.pages.parentElement!.style.width = `${format.columns * (format.width + format.gap) - format.gap}px`;
    }

    private refitPages(force: boolean): void {
        const { format, scale } = this.fitPages();
        if (force || format.width !== this.pages.format.width) {
            this.applyPages(this.api.settings, format, scale);
            this.api.updateSettings();
            this.api.render();
        }
    }

    /** Greift ein, bevor alphaTab seine Notenzeilen anordnet und deren Lage benutzt. */
    private breakIntoPages(): void {
        const { renderer } = this.api;
        before(renderer.preRender, () => this.pages.begin());
        before(renderer.partialLayoutFinished, part => this.pages.place(part));
        before(renderer.renderFinished, result => {
            result.totalHeight = this.pages.totalHeight;
            this.drawPages();
        });
        before(renderer.postRenderFinished, () => {
            if (this.api.boundsLookup) {
                this.pages.moveBounds(this.api.boundsLookup);
            }
        });
        let timer = 0;
        new ResizeObserver(() => {
            clearTimeout(timer);
            timer = window.setTimeout(() => this.refitPages(false), 60);
        }).observe(this.elements.viewport);
    }

    private drawPages(): void {
        const { pages } = this;
        const { width, height } = pages.format;
        this.elements.pages.parentElement!.style.height = `${pages.totalHeight}px`;
        this.elements.pages.replaceChildren(
            ...Array.from({ length: pages.sheets }, (_, index) => {
                const { x, y } = pages.origin(index);
                const page = document.createElement('div');
                page.className = 'page';
                page.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
                if (index < pages.count && pages.count > 1) {
                    page.dataset['number'] = `${index + 1}`;
                }
                return page;
            })
        );
    }

    setNotation(visible: boolean): void {
        const { display, notation } = this.api.settings;
        display.staveProfile = visible ? StaveProfile.ScoreTab : StaveProfile.Tab;
        // Ohne Notenzeile stehen Hälse, Balken und Triolenklammern an der Tabulatur, sonst sieht man keine Notenwerte.
        notation.rhythmMode = visible ? TabRhythmMode.Automatic : TabRhythmMode.ShowWithBars;
        this.api.updateSettings();
        this.api.render();
    }

    /** Metronom an oder aus. Die Viertel im Ohr machen Triolen gut hörbar. */
    setMetronome(on: boolean): void {
        this.api.metronomeVolume = on ? TRACK_BOOST : 0;
    }

    setSpeed(factor: number): void {
        this.api.playbackSpeed = factor;
    }

    /**
     * Überträgt Lautstärke, Balance, Stumm und Solo auf die laufende Wiedergabe.
     * alphaTab übernimmt Stumm und Solo sonst gar nicht und den Rest erst beim nächsten Laden.
     * @param preview Werte einer Spur, die noch nicht im Tab stehen, etwa beim Ziehen am Regler.
     */
    applyMix(preview?: { track: number; changes: Partial<Mix> }): void {
        this.editor?.score.tracks.forEach((track, index) => {
            const loaded = this.api.score?.tracks[index];
            if (!loaded) {
                return;
            }
            const mix = { ...mixOf(track), ...(preview?.track === index && preview.changes) };
            const loadedVolume = loaded.playbackInfo.volume;
            if (loadedVolume === 0 && mix.volume > 0) {
                // Aus null lässt sich nichts verstärken, dafür muss die Wiedergabe neu geladen werden.
                loaded.playbackInfo.volume = mix.volume;
                this.midiOutdated = true;
            }
            const change = loadedVolume > 0 ? mix.volume / loadedVolume : 1;
            this.api.changeTrackVolume([loaded], change * TRACK_BOOST);
            this.api.changeTrackBalance([loaded], mix.balance);
            this.api.changeTrackMute([loaded], mix.isMute);
            this.api.changeTrackSolo([loaded], mix.isSolo);
        });
    }

    /**
     * alphaTab schneidet zu laute Stellen hart ab. Dichte, schnelle Akkorde auf mehreren Spuren würden
     * deshalb knacken und kratzen, also läuft der Ton vorher durch einen Limiter.
     */
    private protectOutput(): void {
        const output = this.api.player?.output as synth.IWebAudioSynthOutput | undefined;
        // alphaTab meldet sich nach jedem Laden bereit, der Limiter bleibt dabei derselbe.
        if (output?.context && !output.destination) {
            output.destination = createLimiter(output.context);
        }
    }

    togglePlay(): void {
        if (!this.ready || !this.editor) {
            return;
        }
        if (this.playing) {
            this.api.pause();
        } else if (this.midiOutdated) {
            this.midiOutdated = false;
            this.playWhenLoaded = true;
            this.api.loadMidiForScore();
        } else {
            this.playFromCursor();
        }
    }

    /** Spielt gerade geschriebene Noten an, so wie sie im Song klingen. Stumme Spuren und die laufende Wiedergabe gehen vor. */
    playNotes(notes: readonly model.Note[]): void {
        const isMute = notes[0]?.beat.voice.bar.staff.track.playbackInfo.isMute ?? true;
        if (this.ready && !this.playing && !isMute) {
            this.api.player?.playOneTimeMidiFile(createPreview(notes, this.api.settings));
        }
    }

    private playFromCursor(): void {
        // Eine Markierung spielt ab ihrem Anfang, damit man neue Triolen sofort hört.
        const beat = this.editor?.selectedBeats[0];
        this.api.tickPosition = beat ? (this.api.tickCache?.getBeatStart(beat) ?? 0) : 0;
        this.api.play();
    }

    stop(): void {
        this.api.stop();
    }

    placeCursor(scroll: boolean): void {
        this.drawSelection();
        this.drawChecks();
        const { cursor, cursorString, viewport } = this.elements;
        const beat = this.editor?.isEditable ? this.editor.currentBeat : null;
        const bounds = beat ? this.tabBounds(beat) : null;
        cursor.hidden = !bounds;
        if (!bounds || !this.editor) {
            return;
        }
        const { barBounds } = bounds;
        const { lineSpacing } = barBounds;
        const line = this.editor.stringCount - this.editor.cursor.string;
        const width = Math.max(lineSpacing * 1.6, Math.min(bounds.visualBounds.w, lineSpacing * 3));
        const center = bounds.onNotesX;
        const top = barBounds.getLineY(0) - lineSpacing * 0.7;
        cursor.style.transform = `translate(${center - width / 2}px, ${top}px)`;
        cursor.style.width = `${width}px`;
        cursor.style.height = `${(this.editor.stringCount - 1 + 1.4) * lineSpacing}px`;
        cursorString.style.top = `${(line + 0.2) * lineSpacing}px`;
        cursorString.style.height = `${lineSpacing}px`;

        if (scroll && !this.playing) {
            const box = cursor.getBoundingClientRect();
            const view = viewport.getBoundingClientRect();
            const margin = 60;
            if (box.bottom > view.bottom - margin) {
                viewport.scrollBy({ top: box.bottom - view.bottom + margin });
            } else if (box.top < view.top + margin) {
                // In der ersten Zeile soll auch der Titelkopf wieder zu sehen sein.
                const isFirst = barBounds.masterBarBounds.staffSystemBounds?.index === 0;
                viewport.scrollBy({ top: isFirst ? -viewport.scrollTop : box.top - view.top - margin });
            }
            // Zwei Seiten können in einem schmalen Fenster breiter sein als die Ansicht.
            if (box.right > view.right - margin) {
                viewport.scrollBy({ left: box.right - view.right + margin });
            } else if (box.left < view.left + margin) {
                viewport.scrollBy({ left: box.left - view.left - margin });
            }
        }
    }

    private tabBounds(beat: model.Beat): rendering.BeatBounds | null {
        return this.api.boundsLookup?.findBeats(beat)?.find(b => b.barBounds.staffId === 'tab') ?? null;
    }

    /** Hinterlegt die markierten Schläge mit einem Balken je Zeile. */
    private drawSelection(): void {
        const { editor } = this;
        const rows = new Map<rendering.StaffSystemBounds | null, { left: number; right: number; top: number; bottom: number }>();
        for (const beat of editor?.selection ? editor.selectedBeats : []) {
            const bounds = this.tabBounds(beat);
            if (!bounds) {
                continue;
            }
            const { barBounds, visualBounds, onNotesX } = bounds;
            const system = barBounds.masterBarBounds.staffSystemBounds;
            const { lineSpacing } = barBounds;
            const top = barBounds.getLineY(0) - lineSpacing;
            const row = rows.get(system) ?? {
                left: Infinity,
                right: -Infinity,
                top,
                bottom: barBounds.getLineY(editor!.stringCount - 1) + lineSpacing
            };
            // Der Platz bis zur nächsten Note gehört nicht dazu, sonst wirkt sie mitmarkiert.
            row.left = Math.min(row.left, onNotesX - lineSpacing);
            row.right = Math.max(row.right, visualBounds.x + visualBounds.w, onNotesX + lineSpacing);
            rows.set(system, row);
        }
        this.elements.selection.replaceChildren(
            ...[...rows.values()].map(({ left, right, top, bottom }) => {
                const mark = document.createElement('div');
                mark.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
                return mark;
            })
        );
    }

    /** Zeigt an jedem Takt, der nicht aufgeht, was fehlt oder zu viel ist, und kurz ein Häkchen, wenn einer voll wird. */
    private drawChecks(): void {
        const { editor } = this;
        const marks: HTMLElement[] = [];
        const { display, notation } = this.api.settings;
        this.elements.checks.style.fontSize = `${display.scale * 13}px`;
        // Ohne Notenzeile stehen die Hälse unter der Tabulatur, die Schilder kommen dann erst darunter.
        const hasStems = notation.rhythmMode !== TabRhythmMode.Automatic || !editor?.staff.showStandardNotation;
        const gap = 4 + (hasStems ? notation.rhythmHeight * display.scale : 0);
        for (const { bars } of (editor?.isEditable && this.api.boundsLookup?.staffSystems) || []) {
            let lastMarked = -1;
            for (const { index, bars: staves } of bars) {
                const bounds = staves.find(({ staffId }) => staffId === 'tab');
                const bar = editor!.staff.bars[index];
                const check = bar && checkBar(bar);
                const label = check && (check.state === 'full' ? this.filledLabel(index) : missingLabel(check));
                if (!bounds || !label) {
                    continue;
                }
                const { x, w } = bounds.realBounds;
                const top = bounds.getLineY(0);
                const mark = create('div', { className: check.state }, label);
                mark.dataset['bar'] = `${index + 1}`;
                const height = bounds.getLineY(editor!.stringCount - 1) - top;
                mark.style.cssText = `left:${x}px;top:${top}px;width:${w}px;height:${height}px`;
                label.style.top = `${height + gap}px`;
                if (lastMarked === index - 1) {
                    // Neben einem anderen Schild bleibt nur die Breite des Takts, sonst liegen beide übereinander.
                    label.style.maxWidth = `${w - 5}px`;
                }
                lastMarked = index;
                marks.push(mark);
            }
        }
        this.elements.checks.replaceChildren(...marks);
    }

    /** Das Häkchen für einen Takt, der gerade erst voll geworden ist. Es blendet sich nach ein paar Sekunden selbst aus. */
    private filledLabel(bar: number): HTMLElement | null {
        const filled = this.filled.get(bar);
        const age = filled ? performance.now() - filled.since : Infinity;
        if (age >= FILLED_MS || filled?.track !== this.editor?.cursor.track) {
            this.filled.delete(bar);
            return null;
        }
        const label = create('span', {}, '✓');
        // Beim Weiterschreiben entsteht das Häkchen neu und macht dort weiter, wo es war.
        label.style.animation = `bar-filled ${FILLED_MS}ms ${-age}ms both`;
        label.addEventListener('animationend', () => label.parentElement?.remove());
        return label;
    }

    private listenToMouse(): void {
        const { score } = this.elements;
        let last: Partial<Cursor> | null = null;
        const drag = (event: MouseEvent) => {
            const target = this.targetAt(event);
            if (target && (target.bar !== last?.bar || target.beat !== last?.beat)) {
                last = target;
                this.onPick({ bar: target.bar, beat: target.beat }, true);
            }
        };
        score.addEventListener('mousedown', event => {
            const target = event.button === 0 ? this.targetAt(event) : null;
            if (!target) {
                return;
            }
            last = target;
            this.onPick(target, event.shiftKey);
            window.addEventListener('mousemove', drag);
            window.addEventListener('mouseup', () => window.removeEventListener('mousemove', drag), { once: true });
        });
        score.addEventListener('dblclick', event => {
            const bar = this.targetAt(event)?.bar;
            if (bar !== undefined) {
                this.onPickBar(bar);
            }
        });
    }

    /** Übersetzt eine Mausposition in Takt, Schlag und Saite. */
    private targetAt(event: MouseEvent): Partial<Cursor> | null {
        const lookup = this.api.boundsLookup;
        if (!lookup || !this.editor) {
            return null;
        }
        const origin = this.elements.score.getBoundingClientRect();
        const x = event.clientX - origin.left;
        const y = event.clientY - origin.top;
        const picked = this.pages.systemAt(lookup, { x, y })?.findBarAtPos(x)?.findBeatAtPos(x);
        const beat = picked?.voice.bar.voices[0]?.beats[picked.voice.index === 0 ? picked.index : 0];
        if (!beat) {
            return null;
        }
        const target: Partial<Cursor> = { bar: beat.voice.bar.index, beat: beat.index };
        const bar = this.tabBounds(beat)?.barBounds;
        if (bar) {
            const line = Math.round((y - bar.firstLineY) / bar.lineSpacing);
            if (line >= -1 && line <= this.editor.stringCount) {
                target.string = this.editor.stringCount - line;
            }
        }
        return target;
    }

    private reportPlayer(): void {
        // Im Stillstand zählt nur der Eingabecursor, der Wiedergabecursor würde Noten verdecken.
        this.elements.score.classList.toggle('playing', this.playing);
        this.onPlayerChange({ ready: this.ready, playing: this.playing });
    }
}

/** Führt `action` vor allen Zuhörern eines Ereignisses aus, auch vor denen von alphaTab selbst. */
function before<T>(emitter: IEventEmitterOfT<T>, action: (argument: T) => void): void;
function before(emitter: IEventEmitter, action: () => void): void;
function before<T>(emitter: object, action: (argument: T) => void): void {
    const source = emitter as { trigger(argument: T): void };
    const { trigger } = source;
    source.trigger = argument => {
        action(argument);
        trigger.call(source, argument);
    };
}

function mixOf({ playbackInfo: { volume, balance, isMute, isSolo } }: model.Track): Mix {
    return { volume, balance, isMute, isSolo };
}
