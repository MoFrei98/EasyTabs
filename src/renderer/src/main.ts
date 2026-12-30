import { model } from '@coderline/alphatab';
import type { MenuCommand, OpenedFile, SavedFile } from '../../shared/ipc';
import { create, element, pressed, show } from './dom';
import { isEditableTrack, TabEditor } from './editor/editor';
import { gpFileName, isCurrentFormat, readScore, writeScore } from './editor/files';
import { createScore, type NewScoreOptions, TIME_SIGNATURES, TUNINGS } from './editor/new-score';
import { hasEffect } from './editor/operations';
import { INPUT_DURATIONS } from './editor/rhythm';
import { icon, type IconName } from './icons';
import { Inspector } from './inspector';
import { EFFECTS, handleEditorKey, HELP } from './keys';
import { TrackPanel } from './tracks';
import { createSettings, TabView } from './view';

/** Zeichen aus der Notenschrift Bravura (SMuFL). */
const DURATIONS: Record<number, { name: string; glyph: string }> = {
    1: { name: 'Ganze', glyph: '\uE1D2' },
    2: { name: 'Halbe', glyph: '\uE1D3' },
    4: { name: 'Viertel', glyph: '\uE1D5' },
    8: { name: 'Achtel', glyph: '\uE1D7' },
    16: { name: '16tel', glyph: '\uE1D9' },
    32: { name: '32tel', glyph: '\uE1DB' }
};
const DYNAMICS = [
    [model.DynamicValue.PPP, 'ppp', '\uE52A'],
    [model.DynamicValue.PP, 'pp', '\uE52B'],
    [model.DynamicValue.P, 'p', '\uE520'],
    [model.DynamicValue.MP, 'mp', '\uE52C'],
    [model.DynamicValue.MF, 'mf', '\uE52D'],
    [model.DynamicValue.F, 'f', '\uE522'],
    [model.DynamicValue.FF, 'ff', '\uE52F'],
    [model.DynamicValue.FFF, 'fff', '\uE530']
] as const;

const viewport = element('viewport');
const tempoInput = element<HTMLInputElement>('tempo');
const notationInput = element<HTMLInputElement>('notation');
const tripletButton = element<HTMLButtonElement>('triplet');
const lockButton = element<HTMLButtonElement>('triplet-lock');
const playButton = element<HTMLButtonElement>('play');
const metronomeButton = element<HTMLButtonElement>('metronome');
const speedSelect = element<HTMLSelectElement>('speed');
const newDialog = element<HTMLDialogElement>('new-dialog');
const helpDialog = element<HTMLDialogElement>('help-dialog');

const settings = createSettings();
const view = new TabView(settings, {
    viewport,
    score: element('score'),
    cursor: element('cursor'),
    cursorString: element('cursor-string'),
    selection: element('selection')
});

let editor: TabEditor;
let file: { path: string; name: string } | null = null;

const inspector = new Inspector(() => editor);
const trackPanel = new TrackPanel({
    editor: () => editor,
    onPick: (track, target) => {
        const changesTrack = track !== editor.cursor.track;
        editor.moveTo({ track, ...target });
        if (changesTrack) {
            view.show(editor);
        }
        viewport.focus();
    },
    onMix: (track, changes) => {
        editor.setMix(track, changes);
        view.applyMix();
    },
    onMixPreview: (track, changes) => view.applyMix({ track, changes })
});

// --- Anzeige ----------------------------------------------------------------------------------

function showMessage(text: string | null): void {
    element('message').textContent = text ?? '';
}

function showError(action: string, error: unknown): void {
    console.error(action, error);
    showMessage(`${action}: ${error instanceof Error ? error.message : String(error)}`);
}

const durationButtons = INPUT_DURATIONS.map(duration => {
    const { name, glyph } = DURATIONS[duration]!;
    const button = addButton('durations', glyph, `${name} (+ / −)`, 'music');
    button.addEventListener('click', () => editor.setDuration(duration));
    return { duration, button };
});
const dotButton = addButton('durations', '\uE1E7', 'Punktiert (.)', 'music');
dotButton.addEventListener('click', () => editor.toggleDot());
addButton('durations', '\uE4E5', 'Pause (R)', 'music').addEventListener('click', () => editor.enterRest());

const dynamicsButtons = DYNAMICS.map(([dynamics, name, glyph]) => {
    const button = addButton('dynamics', glyph, name, 'music');
    button.addEventListener('click', () => editor.setDynamics(dynamics));
    return { dynamics, button };
});

const effectButtons = EFFECTS.map(({ effect, key, label, description }) => {
    const button = addButton('effects', label, key ? `${description} (${key.toUpperCase()})` : description);
    button.addEventListener('click', () => editor.toggleEffect(effect));
    return { effect, button };
});

function addButton(groupId: string, label: string, title: string, className = ''): HTMLButtonElement {
    const button = create('button', { title, className }, label);
    button.setAttribute('aria-label', title);
    element(groupId).append(button);
    return button;
}

function refreshControls(): void {
    const { score, staff, cursor, input, selection, selectedNotes, selectedBeats, isInTuplet } = editor;
    const rhythm = selection ? (selectedBeats.find(beat => !beat.isRest) ?? input) : input;
    for (const { duration, button } of durationButtons) {
        pressed(button, duration === rhythm.duration);
    }
    pressed(dotButton, rhythm.dots > 0);
    refreshTriplet(isInTuplet, selection ? selectedBeats.filter(beat => !beat.isRest).length : null);
    pressed(lockButton, editor.tripletLock);
    for (const { effect, button } of effectButtons) {
        pressed(button, selectedNotes.length > 0 && selectedNotes.every(note => hasEffect(note, effect)));
        button.disabled = selectedNotes.length === 0;
    }
    const sounding = selectedBeats.filter(beat => !beat.isRest);
    for (const { dynamics, button } of dynamicsButtons) {
        pressed(button, sounding.length > 0 && sounding.every(beat => beat.dynamics === dynamics));
        button.disabled = sounding.length === 0;
    }
    pressed(element('repeat-start'), score.masterBars[selection?.start.bar ?? cursor.bar]!.isRepeatStart);
    pressed(element('repeat-end'), score.masterBars[selection?.end.bar ?? cursor.bar]!.isRepeatEnd);

    show(tempoInput, String(Math.round(score.tempo)));
    element('display-track').textContent = `${cursor.track + 1}. ${staff.track.name || 'Spur'}`;
    element('display-track').parentElement!.style.setProperty('--track', staff.track.color.rgba);
    showBar(cursor.bar);
    inspector.refresh();
    trackPanel.refresh();

    element('position').textContent = describePosition();
    window.easyTabs.setDocumentState({
        title: file?.name ?? (score.title || 'Unbenannt'),
        dirty: editor.document.isDirty
    });
}

function refreshTriplet(dissolves: boolean, marked: number | null): void {
    const { name } = DURATIONS[editor.input.duration]!;
    if (dissolves) {
        tripletButton.textContent = 'Triole auflösen';
        tripletButton.title = 'Wieder normale Noten daraus machen (T)';
    } else if (marked !== null) {
        tripletButton.textContent = marked === 1 ? '1 Note → Triole' : `${marked} Noten → Triolen`;
        tripletButton.title = 'Je drei markierte Noten werden eine Triole (T)';
    } else {
        tripletButton.textContent = `Triole: 3 × ${name}`;
        tripletButton.title = `Drei Noten in der Zeit von zwei ${name} (T). Oder erst Noten markieren.`;
    }
}

function describePosition(): string {
    const { score, cursor, selection, selectedBeats, stringCount } = editor;
    if (!isEditableTrack(editor.staff.track)) {
        return 'Nur Ansicht';
    }
    if (selection) {
        const notes = selectedBeats.filter(beat => !beat.isRest).length;
        const [from, to] = [selection.start.bar + 1, selection.end.bar + 1];
        return `Markiert: ${notes} ${notes === 1 ? 'Note' : 'Noten'} · ${from === to ? `Takt ${from}` : `Takt ${from} bis ${to}`}`;
    }
    return `Takt ${cursor.bar + 1} von ${score.masterBars.length} · Schlag ${cursor.beat + 1} · Saite ${stringCount - cursor.string + 1}`;
}

function showBar(bar: number): void {
    element('display-bar').textContent = `${bar + 1}/${editor.score.masterBars.length}`;
}

function showEditor(next: TabEditor, source: typeof file): void {
    editor = next;
    file = source;
    editor.onChange = ({ firstChangedBar, message }) => {
        if (firstChangedBar === null) {
            view.placeCursor(true);
        } else {
            view.update(firstChangedBar);
        }
        showMessage(message);
        refreshControls();
    };
    view.show(editor);
    showMessage(null);
    refreshControls();
    viewport.focus();
}

// --- Dateien ----------------------------------------------------------------------------------

function rememberSaved(saved: SavedFile): void {
    file = { path: saved.path, name: saved.name };
    editor.document.markSaved();
    showMessage(
        saved.backupPath ? 'Gespeichert. Das Original liegt daneben als .bak-Datei.' : 'Gespeichert.'
    );
    refreshControls();
}

/** @returns `true`, wenn der Tab danach gespeichert ist. */
async function save(choosePath: boolean): Promise<boolean> {
    try {
        const bytes = writeScore(editor.score, settings);
        if (file && !choosePath && isCurrentFormat(file.name)) {
            rememberSaved(await window.easyTabs.saveFile(file.path, bytes));
            return true;
        }
        const saved = await window.easyTabs.saveFileAs(gpFileName(file?.name ?? editor.score.title), bytes);
        if (saved) {
            rememberSaved(saved);
        }
        return saved !== null;
    } catch (error) {
        showError('Speichern fehlgeschlagen', error);
        return false;
    }
}

/** Fragt bei ungespeicherten Änderungen nach. `false` heißt: abbrechen. */
async function mayDiscard(): Promise<boolean> {
    if (!editor.document.isDirty) {
        return true;
    }
    const choice = await window.easyTabs.confirmDiscard();
    return choice === 'discard' || (choice === 'save' && (await save(false)));
}

async function open(): Promise<void> {
    if (!(await mayDiscard())) {
        return;
    }
    let opened: OpenedFile | null = null;
    try {
        opened = await window.easyTabs.openFile();
        if (opened) {
            showEditor(new TabEditor(readScore(opened.name, opened.bytes, settings), settings), opened);
        }
    } catch (error) {
        showError(`${opened?.name ?? 'Datei'} lässt sich nicht öffnen`, error);
    }
}

function askForNewScore(): Promise<NewScoreOptions | null> {
    const form = newDialog.querySelector('form')!;
    form.reset();
    newDialog.returnValue = '';
    newDialog.showModal();
    return new Promise(resolve => {
        newDialog.addEventListener(
            'close',
            () => {
                const data = new FormData(form);
                const [numerator, denominator] = String(data.get('time')).split('/').map(Number);
                const tuning = TUNINGS.find(({ id }) => id === data.get('tuning'));
                resolve(
                    newDialog.returnValue === 'create' && tuning
                        ? {
                              title: String(data.get('title')).trim(),
                              tempo: Number(data.get('tempo')),
                              timeSignature: { numerator: numerator!, denominator: denominator! },
                              tuning
                          }
                        : null
                );
            },
            { once: true }
        );
    });
}

async function createNew(): Promise<void> {
    if (!(await mayDiscard())) {
        return;
    }
    const options = await askForNewScore();
    if (options) {
        showEditor(new TabEditor(createScore(options), settings), null);
    }
}

// --- Befehle ----------------------------------------------------------------------------------

const commands: Record<MenuCommand, () => void> = {
    new: () => void createNew(),
    open: () => void open(),
    save: () => void save(false),
    'save-as': () => void save(true),
    'save-and-close': () => void save(false).then(saved => saved && window.easyTabs.closeWindow()),
    undo: () => (typingIn(document.activeElement) ? document.execCommand('undo') : editor.undo()),
    redo: () => (typingIn(document.activeElement) ? document.execCommand('redo') : editor.redo()),
    'select-all': () => editor.selectAll(),
    'insert-bar': () => editor.insertBar(),
    'delete-bar': () => editor.deleteBar(),
    'repeat-start': () => editor.toggleRepeatStart(),
    'repeat-end': () => editor.toggleRepeatEnd(),
    triplet: () => editor.toggleTriplet(),
    'triplet-lock': () => editor.toggleTripletLock(),
    'play-pause': () => view.togglePlay(),
    'go-start': () => {
        view.stop();
        editor.moveTo({ bar: 0, beat: 0 });
    },
    'previous-bar': () => editor.moveBar(-1),
    'next-bar': () => editor.moveBar(1),
    'go-end': () => editor.moveTo({ bar: Number.MAX_SAFE_INTEGER, beat: 0 }),
    'toggle-notation': () => notationInput.click(),
    'toggle-palette': () => togglePanel('palette'),
    'toggle-inspector': () => togglePanel('inspector'),
    'toggle-tracks': () => togglePanel('tracks'),
    help: () => helpDialog.showModal()
};

/** Ob das Element selbst Tasten braucht, etwa ein Textfeld. */
function typingIn(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && target.type !== 'checkbox')
    );
}

function togglePanel(name: 'palette' | 'inspector' | 'tracks'): void {
    const panel = element(name);
    panel.hidden = !panel.hidden;
    localStorage.setItem(`panel-${name}`, panel.hidden ? 'hidden' : 'visible');
    showPanelState(name);
}

function showPanelState(name: 'palette' | 'inspector' | 'tracks'): void {
    pressed(document.querySelector(`[data-command="toggle-${name}"]`)!, !element(name).hidden);
}

function run(command: MenuCommand): void {
    // Solange ein Dialog offen ist, gelten die Kürzel des Menüs nicht.
    if (!newDialog.open && !helpDialog.open) {
        commands[command]();
    }
}

window.easyTabs.onMenuCommand(run);

for (const bar of [document.querySelector('.topbar')!, element('palette')]) {
    bar.addEventListener('click', event => {
        const button = (event.target as Element).closest('button');
        if (button) {
            // Fokus zurück aufs Blatt, damit man nach einem Klick sofort weitertippen kann.
            viewport.focus();
            if (button.dataset['command']) {
                run(button.dataset['command'] as MenuCommand);
            }
        }
    });
}

// Nach einem Mausklick im Mixer soll die Leertaste abspielen und nicht den Knopf noch einmal drücken.
element('tracks').addEventListener('click', event => {
    if (event.detail > 0) {
        viewport.focus();
    }
});

document.addEventListener('keydown', event => {
    if (newDialog.open || helpDialog.open) {
        return;
    }
    if (typingIn(event.target)) {
        const isMultiline = event.target instanceof HTMLTextAreaElement;
        if (event.key === 'Escape' || (event.key === 'Enter' && !isMultiline)) {
            viewport.focus();
        }
        return;
    }
    // Auf Knöpfen und in der Seitenleiste behalten Leertaste, Enter und Tab ihre übliche Wirkung.
    const onControl = (event.target as Element).closest('#inspector, #tracks') !== null;
    if (onControl && (event.key === ' ' || event.key === 'Enter')) {
        return;
    }
    if (event.key === ' ' && !event.ctrlKey) {
        event.preventDefault();
        if (!event.repeat) {
            view.togglePlay();
        }
    } else if (handleEditorKey(editor, event)) {
        event.preventDefault();
    }
});

tempoInput.addEventListener('change', () => {
    if (tempoInput.checkValidity() && tempoInput.value) {
        editor.setTempo(Number(tempoInput.value));
    } else {
        tempoInput.value = String(Math.round(editor.score.tempo));
        showMessage('Das Tempo muss eine ganze Zahl zwischen 20 und 400 sein.');
    }
});
notationInput.addEventListener('change', () => {
    localStorage.setItem('notation', notationInput.checked ? 'on' : 'off');
    view.setNotation(notationInput.checked);
    viewport.focus();
});
metronomeButton.addEventListener('click', () => {
    const on = metronomeButton.getAttribute('aria-pressed') !== 'true';
    pressed(metronomeButton, on);
    view.setMetronome(on);
});
speedSelect.addEventListener('change', () => {
    view.setSpeed(Number(speedSelect.value));
    viewport.focus();
});

view.onPick = (target, extend) => editor.moveTo(target, extend);
view.onPickBar = bar => editor.selectBar(bar);
view.onError = error => showError('Anzeige oder Wiedergabe', error);
view.onPlayerChange = ({ ready, playing }) => {
    playButton.disabled = !ready;
    pressed(playButton, playing);
    if (!playing && editor) {
        showBar(editor.cursor.bar);
    }
};
view.onPlayedBar = showBar;
view.onTime = ({ current, total }) => {
    element('display-time').textContent = `${clock(current)} / ${clock(total)}`;
};

function clock(milliseconds: number): string {
    const seconds = Math.floor(milliseconds / 1000);
    return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
}

// --- Start ------------------------------------------------------------------------------------

for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-icon]')) {
    button.append(icon(button.dataset['icon'] as IconName));
    button.setAttribute('aria-label', button.title);
}
for (const name of ['palette', 'inspector', 'tracks'] as const) {
    element(name).hidden = localStorage.getItem(`panel-${name}`) === 'hidden';
    showPanelState(name);
}
if (localStorage.getItem('notation') === 'off') {
    notationInput.checked = false;
    view.setNotation(false);
}

// Die Taktzahlen der Spurenleiste sind gemalt und brauchen die Schrift schon vorher.
void document.fonts.load('14px Alegreya').then(() => trackPanel.refresh());

newDialog
    .querySelector('select[name="tuning"]')!
    .append(...TUNINGS.map(({ id, label }) => new Option(label, id)));
newDialog
    .querySelector('select[name="time"]')!
    .append(...TIME_SIGNATURES.map(time => new Option(time, time)));
element('help-list').append(
    ...HELP.flatMap(([keys, description]) => {
        const term = document.createElement('dt');
        term.textContent = keys;
        const detail = document.createElement('dd');
        detail.textContent = description;
        return [term, detail];
    })
);

showEditor(
    new TabEditor(
        createScore({
            title: '',
            tempo: 120,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: TUNINGS[0]!
        }),
        settings
    ),
    null
);
