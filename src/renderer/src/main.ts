import { model } from '@coderline/alphatab';
import type { MenuCommand, OpenedFile, SavedFile } from '../../shared/ipc';
import { create, element, pressed, show } from './dom';
import { isEditableTrack, TabEditor } from './editor/editor';
import { gpFileName, isCurrentFormat, readScore, writeScore } from './editor/files';
import { createScore, type NewScoreOptions, TIME_SIGNATURES, TUNINGS } from './editor/new-score';
import { hasEffect } from './editor/operations';
import { NOTE_VALUES } from './editor/note-values';
import { INPUT_DURATIONS } from './editor/rhythm';
import { icon, type IconName } from './icons';
import { Inspector } from './inspector';
import { EFFECTS, handleEditorKey, HELP } from './keys';
import { RecentPanel } from './recent';
import { TrackPanel } from './tracks';
import { createSettings, TabView } from './view';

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
const twoPagesButton = element<HTMLButtonElement>('two-pages');
const playButton = element<HTMLButtonElement>('play');
const metronomeButton = element<HTMLButtonElement>('metronome');
const speedSelect = element<HTMLSelectElement>('speed');
const newDialog = element<HTMLDialogElement>('new-dialog');
const helpDialog = element<HTMLDialogElement>('help-dialog');

const settings = createSettings();
const view = new TabView(
    settings,
    {
        viewport,
        pages: element('pages'),
        score: element('score'),
        cursor: element('cursor'),
        cursorString: element('cursor-string'),
        selection: element('selection'),
        checks: element('bar-checks')
    },
    localStorage.getItem('pages') === 'two'
);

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
    const message = element('message');
    message.textContent = text ?? '';
    // Kurz aufleuchten, sonst übersieht man die Zeile ganz unten.
    message.getAnimations().forEach(animation => animation.cancel());
    if (text) {
        message.animate([{ background: 'rgb(235 205 134 / 30%)' }, { background: 'transparent' }], 1600);
    }
}

function showError(action: string, error: unknown): void {
    console.error(action, error);
    const reason = error instanceof Error ? error.message : String(error);
    // Fehler aus dem Hauptprozess kommen mit einem technischen Vorspann von Electron.
    showMessage(`${action}: ${reason.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')}`);
}

const durationButtons = INPUT_DURATIONS.map(duration => {
    const { name, glyph } = NOTE_VALUES[duration]!;
    const button = addButton('durations', glyph, `${name} (+ / −)`, 'music value');
    button.addEventListener('click', () => editor.setDuration(duration));
    return { duration, button };
});
const dotButton = addButton('durations', '\uE1E7', 'Punktiert (.)', 'music');
dotButton.addEventListener('click', () => editor.toggleDot());
addButton('durations', '\uE4E5', 'Pause (R)', 'music').addEventListener('click', () => editor.enterRest());
const deleteButton = addButton('durations', '', 'Note oder Pause löschen (Entf)', 'wide-button');
deleteButton.append(icon('delete'), 'Löschen');
deleteButton.addEventListener('click', () => editor.delete());

const [straightButton, tripletsButton] = [element('straight'), element('triplets')];
straightButton.addEventListener('click', () => editor.setTriplets(false));
tripletsButton.addEventListener('click', () => editor.setTriplets(true));

const shuffleButtons = ([8, 16] as const).map(duration => {
    const { name, glyph } = NOTE_VALUES[duration]!;
    const button = addButton('shuffle', glyph, `Shuffle: ${name} gerade geschrieben, triolisch gespielt`, 'music');
    button.addEventListener('click', () => editor.toggleShuffle(duration));
    return { duration, button };
});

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
    const { score, staff, cursor, input, selection, selectedNotes, selectedBeats } = editor;
    const rhythm = selection ? (selectedBeats.find(beat => !beat.isRest) ?? input) : input;
    for (const { duration, button } of durationButtons) {
        pressed(button, duration === rhythm.duration);
    }
    pressed(dotButton, rhythm.dots > 0);
    const { triplets, shuffle } = editor;
    pressed(straightButton, !triplets);
    pressed(tripletsButton, triplets);
    element('durations').classList.toggle('triplets', triplets);
    for (const { duration, button } of shuffleButtons) {
        pressed(button, duration === shuffle);
        button.disabled = !editor.isEditable;
    }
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
    showBarCheck();
    window.easyTabs.setDocumentState({
        title: file?.name ?? (score.title || 'Unbenannt'),
        dirty: editor.document.isDirty
    });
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

/** Unten neben der Position in Worten, was im Takt am Cursor fehlt oder zu viel ist. */
function showBarCheck(): void {
    const { barCheck } = editor;
    const isWrong = barCheck?.state === 'short' || barCheck?.state === 'long';
    element('bar-check').textContent = isWrong ? `Takt ${editor.cursor.bar + 1}: ${barCheck.text}` : '';
}

function showBar(bar: number): void {
    element('display-bar').textContent = `${bar + 1}/${editor.score.masterBars.length}`;
}

function showEditor(next: TabEditor, source: typeof file): void {
    // Kopiertes bleibt beim Wechsel der Datei erhalten.
    next.clip = (editor as TabEditor | undefined)?.clip ?? null;
    editor = next;
    file = source;
    editor.onChange = ({ firstChangedBar, message, filledBars }) => {
        if (firstChangedBar === null) {
            view.placeCursor(true);
        } else {
            view.update(firstChangedBar, filledBars);
        }
        showMessage(message);
        refreshControls();
    };
    editor.onNotesWritten = notes => view.playNotes(notes);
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

/** Öffnet, was `choose` liefert: aus dem Dialog oder aus der Liste der zuletzt geöffneten Dateien. */
async function open(choose: () => Promise<OpenedFile | null>, name = 'Datei'): Promise<void> {
    if (!(await mayDiscard())) {
        return;
    }
    let opened: OpenedFile | null = null;
    try {
        opened = await choose();
        if (opened) {
            showEditor(new TabEditor(readScore(opened.name, opened.bytes, settings), settings), opened);
            window.easyTabs.rememberFile(opened.path);
        }
    } catch (error) {
        showError(`${opened?.name ?? name} lässt sich nicht öffnen`, error);
    }
}

const openRecent = (path: string) =>
    open(() => window.easyTabs.openRecent(path), path.split(/[\\/]/).at(-1));
const recentPanel = new RecentPanel(path => void openRecent(path));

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
        // Ohne Titel sieht der neue Tab genauso aus wie der leere vom Programmstart.
        showMessage('Neuer Tab angelegt.');
    }
}

// --- Befehle ----------------------------------------------------------------------------------

const commands: Record<MenuCommand, () => void> = {
    new: () => void createNew(),
    open: () => void open(() => window.easyTabs.openFile()),
    'show-recent': () => recentPanel.toggle(),
    save: () => void save(false),
    'save-as': () => void save(true),
    'save-and-close': () => void save(false).then(saved => saved && window.easyTabs.closeWindow()),
    undo: () => (typingIn(document.activeElement) ? document.execCommand('undo') : editor.undo()),
    redo: () => (typingIn(document.activeElement) ? document.execCommand('redo') : editor.redo()),
    // In Textfeldern übernimmt das der Hauptprozess, siehe Menü.
    cut: () => typingIn(document.activeElement) || editor.cut(),
    copy: () => typingIn(document.activeElement) || editor.copy(),
    paste: () => typingIn(document.activeElement) || editor.paste(),
    'select-all': () => editor.selectAll(),
    'insert-bar': () => editor.insertBar(),
    'delete-bar': () => editor.deleteBar(),
    'repeat-start': () => editor.toggleRepeatStart(),
    'repeat-end': () => editor.toggleRepeatEnd(),
    triplet: () => editor.toggleTriplet(),
    'toggle-triplets': () => editor.setTriplets(!editor.triplets),
    'shuffle-8': () => editor.toggleShuffle(8),
    'shuffle-16': () => editor.toggleShuffle(16),
    rest: () => editor.enterRest(),
    delete: () => editor.delete(),
    'play-pause': () => view.togglePlay(),
    'go-start': () => {
        view.stop();
        editor.moveTo({ bar: 0, beat: 0 });
    },
    'go-end': () => editor.moveTo({ bar: Number.MAX_SAFE_INTEGER, beat: 0 }),
    'toggle-pages': () => showTwoPages(twoPagesButton.getAttribute('aria-pressed') !== 'true'),
    'toggle-notation': () => notationInput.click(),
    'toggle-palette': () => togglePanel('palette'),
    'toggle-inspector': () => togglePanel('inspector'),
    'toggle-tracks': () => togglePanel('tracks'),
    help: () => helpDialog.showModal()
};

function showTwoPages(on: boolean): void {
    localStorage.setItem('pages', on ? 'two' : 'one');
    pressed(twoPagesButton, on);
    view.setTwoPages(on);
}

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
window.easyTabs.onOpenRecent(path => {
    if (!newDialog.open && !helpDialog.open) {
        void openRecent(path);
    }
});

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
    if (newDialog.open || helpDialog.open || recentPanel.isOpen) {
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
pressed(twoPagesButton, localStorage.getItem('pages') === 'two');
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
// Kein Absende-Knopf, sonst würde Enter im Formular abbrechen statt anlegen.
element('new-cancel').addEventListener('click', () => newDialog.close());
element('help-list').append(
    ...HELP.map(([title, entries]) =>
        create(
            'section',
            {},
            create('h3', {}, title),
            create(
                'dl',
                {},
                ...entries.flatMap(([keys, description]) => [create('dt', {}, keys), create('dd', {}, description)])
            )
        )
    )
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
