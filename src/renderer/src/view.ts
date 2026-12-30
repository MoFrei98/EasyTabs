import {
    AlphaTabApi,
    LayoutMode,
    model,
    PlayerMode,
    type rendering,
    Settings,
    StaveProfile,
    synth,
    TabRhythmMode
} from '@coderline/alphatab';
import type { Cursor, Mix, TabEditor } from './editor/editor';

/** Einstellungen, mit denen geladen, gerechnet und gespeichert wird. */
export function createSettings(): Settings {
    const settings = new Settings();
    settings.core.fontDirectory = new URL('font/', document.baseURI).toString();
    settings.core.includeNoteBounds = true;
    settings.display.layoutMode = LayoutMode.Page;
    settings.display.staveProfile = StaveProfile.ScoreTab;
    // Ohne Notenzeile stehen Balken und Triolenklammern an der Tabulatur.
    settings.notation.rhythmMode = TabRhythmMode.Automatic;
    printOnOldPaper(settings.display.resources);
    settings.player.playerMode = PlayerMode.EnabledSynthesizer;
    settings.player.soundFont = new URL('soundfont/default.sf3', document.baseURI).toString();
    settings.player.enableUserInteraction = false;
    return settings;
}

/** Braune Tinte statt Schwarz und die Titelschriften aus EasyBooks. Zahlen und Zeichen bleiben gut lesbar. */
function printOnOldPaper(resources: Settings['display']['resources']): void {
    const ink = new model.Color(43, 29, 18);
    resources.mainGlyphColor = ink;
    resources.scoreInfoColor = ink;
    resources.barSeparatorColor = new model.Color(70, 48, 30);
    resources.staffLineColor = new model.Color(139, 112, 78);
    resources.secondaryGlyphColor = new model.Color(43, 29, 18, 120);
    resources.barNumberColor = new model.Color(142, 42, 30);
    resources.titleFont = new model.Font('Tangerine', 58, model.FontStyle.Plain, model.FontWeight.Bold);
    resources.subTitleFont = new model.Font('Fell', 24);
    resources.wordsFont = new model.Font('Alegreya', 16);
}

interface Elements {
    viewport: HTMLElement;
    score: HTMLElement;
    cursor: HTMLElement;
    cursorString: HTMLElement;
    selection: HTMLElement;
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
    private playWhenLoaded = false;

    constructor(
        settings: Settings,
        private readonly elements: Elements
    ) {
        settings.player.scrollElement = elements.viewport;
        this.api = new AlphaTabApi(elements.score, settings);
        this.api.postRenderFinished.on(() => this.placeCursor(true));
        this.api.error.on(error => this.onError(error));
        this.api.playerReady.on(() => {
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
        this.api.scoreLoaded.on(() => this.applyMix());
        this.listenToMouse();
    }

    show(editor: TabEditor): void {
        this.api.stop();
        this.editor = editor;
        this.midiOutdated = false;
        this.playWhenLoaded = false;
        this.api.renderScore(editor.score, [editor.cursor.track]);
        this.elements.viewport.scrollTo({ top: 0 });
    }

    /** Zeichnet nach einer Änderung neu, aber nur ab dem ersten geänderten Takt. */
    update(firstChangedBar: number): void {
        if (!this.editor) {
            return;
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

    setNotation(visible: boolean): void {
        this.api.settings.display.staveProfile = visible ? StaveProfile.ScoreTab : StaveProfile.Tab;
        this.api.updateSettings();
        this.api.render();
    }

    /** Metronom an oder aus. Die Viertel im Ohr machen Triolen gut hörbar. */
    setMetronome(on: boolean): void {
        this.api.metronomeVolume = on ? 1 : 0;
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
            this.api.changeTrackVolume([loaded], loadedVolume > 0 ? mix.volume / loadedVolume : 1);
            this.api.changeTrackBalance([loaded], mix.balance);
            this.api.changeTrackMute([loaded], mix.isMute);
            this.api.changeTrackSolo([loaded], mix.isSolo);
        });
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
                viewport.scrollBy({ top: box.top - view.top - margin });
            }
        }
    }

    private tabBounds(beat: model.Beat): rendering.BeatBounds | null {
        return this.api.boundsLookup?.findBeats(beat)?.find(b => b.barBounds.staffId === 'tab') ?? null;
    }

    /** Hinterlegt die markierten Schläge mit einem Balken je Zeile. */
    private drawSelection(): void {
        const { editor } = this;
        const rows = new Map<number, { left: number; right: number; top: number; bottom: number }>();
        for (const beat of editor?.selection ? editor.selectedBeats : []) {
            const bounds = this.tabBounds(beat);
            if (!bounds) {
                continue;
            }
            const { barBounds, visualBounds, onNotesX } = bounds;
            const { lineSpacing } = barBounds;
            const top = barBounds.getLineY(0) - lineSpacing;
            const row = rows.get(top) ?? {
                left: Infinity,
                right: -Infinity,
                top,
                bottom: barBounds.getLineY(editor!.stringCount - 1) + lineSpacing
            };
            // Der Platz bis zur nächsten Note gehört nicht dazu, sonst wirkt sie mitmarkiert.
            row.left = Math.min(row.left, onNotesX - lineSpacing);
            row.right = Math.max(row.right, visualBounds.x + visualBounds.w, onNotesX + lineSpacing);
            rows.set(top, row);
        }
        this.elements.selection.replaceChildren(
            ...[...rows.values()].map(({ left, right, top, bottom }) => {
                const mark = document.createElement('div');
                mark.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
                return mark;
            })
        );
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
        const picked = lookup.getBeatAtPos(x, y);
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

function mixOf({ playbackInfo: { volume, balance, isMute, isSolo } }: model.Track): Mix {
    return { volume, balance, isMute, isSolo };
}
