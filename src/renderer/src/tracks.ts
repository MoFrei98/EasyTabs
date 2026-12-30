import type { model } from '@coderline/alphatab';
import { create, element, pressed } from './dom';
import { checkBar } from './editor/bar-check';
import { type BeatPosition, isEditableTrack, type Mix, type TabEditor } from './editor/editor';
import { icon } from './icons';

const CELL = 24;
const ROW_HEIGHT = 26;
const MAX_LEVEL = 16;

interface Row {
    node: HTMLElement;
    name: HTMLButtonElement;
    mute: HTMLButtonElement;
    solo: HTMLButtonElement;
    volume: HTMLInputElement;
    balance: HTMLInputElement;
    bars: HTMLCanvasElement;
}

interface Handlers {
    editor: () => TabEditor;
    /** Wechselt zu einer Spur und bei Bedarf zu einem ihrer Takte. */
    onPick: (track: number, target?: BeatPosition) => void;
    onMix: (track: number, changes: Partial<Mix>) => void;
    /** Regler wird noch gezogen: schon hörbar, aber noch nicht im Tab. */
    onMixPreview: (track: number, changes: Partial<Mix>) => void;
}

/** Untere Leiste: alle Spuren mit Mixer und einer Übersicht, in welchen Takten sie spielen. */
export class TrackPanel {
    private readonly root = element('tracks');
    private readonly ruler = create('canvas', { className: 'bars' });
    private rows: Row[] = [];

    constructor(private readonly handlers: Handlers) {
        const head = create(
            'div',
            { className: 'track-row track-head' },
            create('div', { className: 'track-controls' }, create('span', { className: 'track-name' }, 'Spuren'), create('span', { className: 'mix-label' }, 'Vol.'), create('span', { className: 'mix-label' }, 'Pan.')),
            this.ruler
        );
        this.root.append(head);
        this.ruler.addEventListener('click', event => this.pickBar(event, handlers.editor().cursor.track));
    }

    refresh(): void {
        const { score, cursor, selection } = this.handlers.editor();
        while (this.rows.length > score.tracks.length) {
            this.rows.pop()!.node.remove();
        }
        while (this.rows.length < score.tracks.length) {
            this.rows.push(this.addRow(this.rows.length));
        }
        this.drawRuler(score.masterBars.length, cursor.bar);
        score.tracks.forEach((track, index) => {
            const row = this.rows[index]!;
            const { volume, balance, isMute, isSolo } = track.playbackInfo;
            const isCurrent = index === cursor.track;
            row.node.classList.toggle('current', isCurrent);
            row.node.style.setProperty('--track', track.color.rgba);
            row.name.textContent = `${index + 1}. ${track.name || 'Spur'}`;
            row.name.title = isEditableTrack(track) ? row.name.textContent : `${row.name.textContent} (nur Ansicht)`;
            row.name.setAttribute('aria-current', String(isCurrent));
            pressed(row.mute, isMute);
            pressed(row.solo, isSolo);
            row.volume.value = `${volume}`;
            row.balance.value = `${balance}`;
            this.drawBars(row.bars, track, isCurrent ? { bar: cursor.bar, range: selection } : null);
        });
        this.reveal(cursor.bar);
    }

    private addRow(index: number): Row {
        const { onPick, onMix, onMixPreview, editor } = this.handlers;
        const slider = (label: string, field: 'volume' | 'balance') => {
            const input = create('input', { type: 'range', min: '0', max: `${MAX_LEVEL}`, step: '1', title: label });
            input.setAttribute('aria-label', label);
            input.addEventListener('input', () => onMixPreview(index, { [field]: Number(input.value) }));
            input.addEventListener('change', () => onMix(index, { [field]: Number(input.value) }));
            return input;
        };
        const toggle = (name: 'mute' | 'solo', label: string, field: 'isMute' | 'isSolo') => {
            const button = create('button', { title: label, className: name }, icon(name));
            button.setAttribute('aria-label', label);
            button.addEventListener('click', () =>
                onMix(index, { [field]: !editor().score.tracks[index]!.playbackInfo[field] })
            );
            return button;
        };
        const name = create('button', { className: 'track-name' });
        name.addEventListener('click', () => onPick(index));
        const row = {
            name,
            mute: toggle('mute', 'Stumm', 'isMute'),
            solo: toggle('solo', 'Solo', 'isSolo'),
            volume: slider('Lautstärke', 'volume'),
            balance: slider('Balance (links / rechts)', 'balance'),
            bars: create('canvas', { className: 'bars' })
        };
        row.bars.addEventListener('click', event => this.pickBar(event, index));
        const controls = create('div', { className: 'track-controls' }, row.name, row.mute, row.solo, row.volume, row.balance);
        const node = create('div', { className: 'track-row' }, controls, row.bars);
        this.root.append(node);
        return { ...row, node };
    }

    private pickBar(event: MouseEvent, track: number): void {
        const bar = Math.floor(event.offsetX / CELL);
        if (bar < this.handlers.editor().score.masterBars.length) {
            this.handlers.onPick(track, { bar, beat: 0 });
        }
    }

    private drawRuler(count: number, current: number): void {
        const paint = prepare(this.ruler, count);
        paint.font = '14px Alegreya';
        paint.textAlign = 'center';
        paint.textBaseline = 'middle';
        for (let bar = 0; bar < count; bar++) {
            if (bar === current || (bar % 4 === 0 && Math.abs(bar - current) > 1) || (bar === 0 && current > 1)) {
                paint.fillStyle = bar === current ? '#ffe3a1' : '#cdb98f';
                paint.fillText(`${bar + 1}`, (bar + 0.5) * CELL, ROW_HEIGHT / 2);
            }
        }
    }

    private drawBars(
        canvas: HTMLCanvasElement,
        track: model.Track,
        current: { bar: number; range: TabEditor['selection'] } | null
    ): void {
        const bars = track.staves[0]?.bars ?? [];
        const isEditable = isEditableTrack(track);
        const paint = prepare(canvas, bars.length);
        bars.forEach((bar, index) => {
            const hasNotes = bar.voices.some(voice => voice.beats.some(beat => !beat.isRest));
            paint.fillStyle = hasNotes ? track.color.rgba : 'rgb(240 228 200 / 7%)';
            paint.fillRect(index * CELL, 1, CELL - 1, ROW_HEIGHT - 2);
            const range = current?.range;
            if (range && index >= range.start.bar && index <= range.end.bar) {
                paint.fillStyle = 'rgb(255 255 255 / 35%)';
                paint.fillRect(index * CELL, 1, CELL - 1, ROW_HEIGHT - 2);
            }
            if (isEditable && ['short', 'long'].includes(checkBar(bar).state)) {
                // Roter Strich: Dieser Takt geht nicht auf.
                paint.fillStyle = '#1e110c';
                paint.fillRect(index * CELL, ROW_HEIGHT - 6, CELL - 1, 5);
                paint.fillStyle = '#ff5b45';
                paint.fillRect(index * CELL, ROW_HEIGHT - 5, CELL - 1, 4);
            }
            if (index === current?.bar) {
                paint.fillStyle = hasNotes ? '#1e110c' : '#ebcd86';
                paint.beginPath();
                paint.roundRect(index * CELL + 5, 6, CELL - 11, ROW_HEIGHT - 12, 2);
                paint.fill();
            }
        });
    }

    /** Rollt die Übersicht nur so weit, dass der Takt am Cursor zu sehen ist. */
    private reveal(bar: number): void {
        const visible = this.root.clientWidth - this.ruler.offsetLeft;
        const left = bar * CELL;
        if (left < this.root.scrollLeft) {
            this.root.scrollLeft = left;
        } else if (left + CELL > this.root.scrollLeft + visible) {
            this.root.scrollLeft = left + CELL - visible;
        }
    }
}

/** Leert die Zeichenfläche und passt sie an Taktzahl und Bildschirmauflösung an. */
function prepare(canvas: HTMLCanvasElement, bars: number): CanvasRenderingContext2D {
    const scale = window.devicePixelRatio;
    const width = bars * CELL;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${ROW_HEIGHT}px`;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(ROW_HEIGHT * scale);
    const paint = canvas.getContext('2d')!;
    paint.scale(scale, scale);
    return paint;
}
