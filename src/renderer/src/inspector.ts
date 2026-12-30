import { model } from '@coderline/alphatab';
import { create, element, pressed, show } from './dom';
import type { SongField, TabEditor } from './editor/editor';
import { TUNINGS } from './editor/new-score';

/** Reihenfolge wie im Inspektor von Guitar Pro, alles nach dem Künstler steht unter „Mehr“. */
const SONG_LABELS: readonly (readonly [field: SongField, label: string, multiline?: boolean])[] = [
    ['title', 'Titel'],
    ['artist', 'Künstler'],
    ['subTitle', 'Untertitel'],
    ['album', 'Album'],
    ['words', 'Text von'],
    ['music', 'Musik von'],
    ['tab', 'Tab von'],
    ['copyright', 'Copyright'],
    ['instructions', 'Anleitung', true],
    ['notices', 'Anmerkungen', true]
];
const ALWAYS_VISIBLE = 2;

/** General-MIDI-Klänge, ab 0 gezählt. */
const SOUNDS: readonly (readonly [program: number, label: string])[] = [
    [24, 'Konzertgitarre (Nylon)'],
    [25, 'Westerngitarre (Stahl)'],
    [26, 'E-Gitarre Jazz'],
    [27, 'E-Gitarre clean'],
    [28, 'E-Gitarre gedämpft'],
    [29, 'E-Gitarre Overdrive'],
    [30, 'E-Gitarre Distortion'],
    [31, 'Gitarren-Obertöne'],
    [32, 'Akustikbass'],
    [33, 'E-Bass (Finger)'],
    [34, 'E-Bass (Plektrum)'],
    [35, 'Bass bundlos'],
    [36, 'Slap-Bass 1'],
    [37, 'Slap-Bass 2'],
    [38, 'Synth-Bass 1'],
    [39, 'Synth-Bass 2'],
    [0, 'Klavier'],
    [4, 'E-Piano'],
    [16, 'Orgel'],
    [40, 'Violine'],
    [42, 'Cello'],
    [48, 'Streicher'],
    [52, 'Chor'],
    [56, 'Trompete'],
    [65, 'Altsaxofon'],
    [73, 'Querflöte'],
    [80, 'Synth Lead'],
    [89, 'Synth Pad'],
    [104, 'Sitar'],
    [105, 'Banjo']
];

const MAX_CAPO = 12;
const LOWEST_STRING = 16;
const HIGHEST_STRING = 88;

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Rechte Seitenleiste: Angaben zum Stück („Song“) und zur aktuellen Spur („Spur“). */
export class Inspector {
    private readonly songFields = new Map<SongField, Field>();
    private readonly name = create('input', { type: 'text', maxLength: 100, id: 'track-name' });
    private readonly shortName = create('input', { type: 'text', maxLength: 20, id: 'track-short-name' });
    private readonly color = create('input', { type: 'color', id: 'track-color' });
    private readonly sound = create('select', { id: 'track-sound' });
    private readonly preset = create('select', { id: 'track-tuning' });
    private readonly capo = create('select', { id: 'track-capo' });
    private readonly strings = create('div', { className: 'strings', id: 'track-strings' });
    private readonly stringed: HTMLElement;
    /** Zuletzt gezeigte Stimmung. Die langen Auswahllisten entstehen nur neu, wenn sie sich ändert. */
    private shownTuning = '';

    constructor(private readonly editor: () => TabEditor) {
        const rows = SONG_LABELS.map(([field, label, multiline]) => {
            const input = multiline
                ? create('textarea', { rows: 3, maxLength: 5000 })
                : create('input', { type: 'text', maxLength: 200 });
            input.id = field;
            input.addEventListener('change', () => this.editor().setSongField(field, input.value.trim()));
            this.songFields.set(field, input);
            return labelled(label, input);
        });
        element('inspector-song').append(
            create('h2', {}, 'Information'),
            ...rows.slice(0, ALWAYS_VISIBLE),
            create('details', { id: 'more' }, create('summary', {}, 'Mehr'), ...rows.slice(ALWAYS_VISIBLE))
        );

        this.capo.append(
            ...Array.from({ length: MAX_CAPO + 1 }, (_, fret) => new Option(fret ? `${fret}. Bund` : 'keiner', `${fret}`))
        );
        this.stringed = create(
            'div',
            {},
            create('h2', {}, 'Stimmung'),
            labelled('Vorlage', this.preset),
            this.strings,
            labelled('Kapodaster', this.capo)
        );
        element('inspector-track').append(
            create('h2', {}, 'Information'),
            labelled('Name', this.name),
            labelled('Kurzname', this.shortName),
            labelled('Farbe', this.color),
            create('h2', {}, 'Klang'),
            labelled('Instrument', this.sound),
            this.stringed
        );
        this.name.addEventListener('change', () => this.editor().setTrackInfo({ name: this.name.value.trim() }));
        this.shortName.addEventListener('change', () =>
            this.editor().setTrackInfo({ shortName: this.shortName.value.trim() })
        );
        this.color.addEventListener('change', () => this.editor().setTrackInfo({ color: this.color.value }));
        this.sound.addEventListener('change', () =>
            this.editor().setTrackInfo({ program: Number(this.sound.value) })
        );
        this.capo.addEventListener('change', () => this.editor().setTrackInfo({ capo: Number(this.capo.value) }));
        this.preset.addEventListener('change', () => {
            const tuning = TUNINGS.find(({ id }) => id === this.preset.value);
            if (tuning) {
                this.editor().setTrackInfo({ tuning: tuning.strings });
            }
        });

        for (const tab of ['song', 'track'] as const) {
            element(`tab-${tab}`).addEventListener('click', () => this.open(tab));
        }
        this.open('song');
    }

    open(tab: 'song' | 'track'): void {
        for (const name of ['song', 'track']) {
            pressed(element(`tab-${name}`), name === tab);
            element(`inspector-${name}`).hidden = name !== tab;
        }
    }

    refresh(): void {
        const { score, staff, isEditable } = this.editor();
        for (const [field, input] of this.songFields) {
            show(input, score[field]);
        }

        const { track } = staff;
        const { program } = track.playbackInfo;
        show(this.name, track.name);
        show(this.shortName, track.shortName);
        show(this.color, hex(track.color));
        const sounds = SOUNDS.some(([known]) => known === program)
            ? SOUNDS
            : ([[program, `Klang Nr. ${program + 1}`], ...SOUNDS] as const);
        this.sound.replaceChildren(...sounds.map(([value, label]) => new Option(label, `${value}`)));
        this.sound.value = `${program}`;
        this.sound.disabled = staff.isPercussion;

        this.stringed.hidden = !isEditable;
        if (isEditable) {
            this.refreshTuning(staff);
        }
    }

    private refreshTuning({ tuning, capo }: model.Staff): void {
        this.capo.value = `${capo}`;
        if (this.shownTuning === tuning.join()) {
            return;
        }
        this.shownTuning = tuning.join();
        const presets = TUNINGS.filter(({ strings }) => strings.length === tuning.length);
        const current = presets.find(({ strings }) => strings.every((pitch, i) => pitch === tuning[i]));
        this.preset.replaceChildren(
            ...(current ? [] : [new Option('Eigene Stimmung', '')]),
            ...presets.map(({ id, label }) => new Option(label, id))
        );
        this.preset.value = current?.id ?? '';

        const focused = [...this.strings.querySelectorAll('select')].findIndex(s => s === document.activeElement);
        this.strings.replaceChildren(
            ...tuning.map((pitch, index) => {
                const select = create('select');
                for (let option = LOWEST_STRING; option <= HIGHEST_STRING; option++) {
                    select.append(new Option(model.Tuning.getTextForTuning(option, true), `${option}`));
                }
                select.value = `${pitch}`;
                select.addEventListener('change', () => {
                    const { tuning: strings } = this.editor().staff;
                    this.editor().setTrackInfo({ tuning: strings.with(index, Number(select.value)) });
                });
                return labelled(`${index + 1}`, select);
            })
        );
        this.strings.querySelectorAll('select')[focused]?.focus();
    }
}

function labelled(label: string, field: Field): HTMLElement {
    return create('label', {}, create('span', {}, label), field);
}

function hex({ r, g, b }: model.Color): string {
    return `#${[r, g, b].map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
}
