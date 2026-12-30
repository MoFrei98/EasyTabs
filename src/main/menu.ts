import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand, RecentFile } from '../shared/ipc';

export interface RecentMenu {
    files: readonly RecentFile[];
    open: (path: string) => void;
    clear: () => void;
}

export function buildMenu(send: (command: MenuCommand) => void, recent: RecentMenu): Menu {
    const item = (label: string, command: MenuCommand, accelerator?: string): MenuItemConstructorOptions => ({
        label,
        accelerator,
        click: () => send(command)
    });
    // Tasten ohne Strg behandelt der Editor selbst, damit sie in Textfeldern normal funktionieren.
    const hint = (label: string, command: MenuCommand, accelerator: string): MenuItemConstructorOptions => ({
        ...item(label, command, accelerator),
        registerAccelerator: false
    });

    // In Textfeldern wirkt der Befehl des Browsers, auf dem Blatt der des Editors.
    const clipboard = (label: string, command: 'cut' | 'copy' | 'paste', accelerator: string): MenuItemConstructorOptions => ({
        ...hint(label, command, accelerator),
        click: (_item, window) => {
            if (window instanceof BrowserWindow) {
                window.webContents[command]();
            }
            send(command);
        }
    });

    return Menu.buildFromTemplate([
        {
            label: '&Datei',
            submenu: [
                item('Neu …', 'new', 'CmdOrCtrl+N'),
                item('Öffnen …', 'open', 'CmdOrCtrl+O'),
                { label: 'Zuletzt geöffnet', submenu: recentItems(recent, item) },
                { type: 'separator' },
                item('Speichern', 'save', 'CmdOrCtrl+S'),
                item('Speichern unter …', 'save-as', 'CmdOrCtrl+Shift+S'),
                { type: 'separator' },
                { label: 'Beenden', role: 'quit' }
            ]
        },
        {
            label: '&Bearbeiten',
            submenu: [
                item('Rückgängig', 'undo', 'CmdOrCtrl+Z'),
                item('Wiederholen', 'redo', 'CmdOrCtrl+Y'),
                { type: 'separator' },
                clipboard('Ausschneiden', 'cut', 'CmdOrCtrl+X'),
                clipboard('Kopieren', 'copy', 'CmdOrCtrl+C'),
                clipboard('Einfügen', 'paste', 'CmdOrCtrl+V'),
                { type: 'separator' },
                hint('Alles markieren', 'select-all', 'CmdOrCtrl+A')
            ]
        },
        {
            label: '&Takt',
            submenu: [
                item('Takt davor einfügen', 'insert-bar', 'CmdOrCtrl+I'),
                item('Takt löschen', 'delete-bar', 'CmdOrCtrl+Delete'),
                { type: 'separator' },
                {
                    label: 'Shuffle',
                    submenu: [item('Achtel', 'shuffle-8'), item('16tel', 'shuffle-16')]
                },
                { type: 'separator' },
                item('Wiederholung ab hier', 'repeat-start'),
                item('Wiederholung bis hier', 'repeat-end')
            ]
        },
        {
            label: '&Note',
            submenu: [
                hint('Straight / Triolisch umschalten', 'toggle-triplets', 'Shift+T'),
                hint('Einzelne Triole setzen / auflösen', 'triplet', 'T'),
                { type: 'separator' },
                hint('Pause setzen', 'rest', 'R'),
                hint('Note oder Pause löschen', 'delete', 'Delete')
            ]
        },
        {
            label: '&Wiedergabe',
            submenu: [
                hint('Start / Pause', 'play-pause', 'Space'),
                hint('Zum Anfang', 'go-start', 'Home'),
                hint('Zum letzten Takt', 'go-end', 'End')
            ]
        },
        {
            label: '&Ansicht',
            submenu: [
                item('Zwei Seiten nebeneinander ein/aus', 'toggle-pages', 'F6'),
                item('Notenzeile ein/aus', 'toggle-notation', 'CmdOrCtrl+L'),
                item('Werkzeuge ein/aus', 'toggle-palette', 'F2'),
                item('Spuren ein/aus', 'toggle-tracks', 'F3'),
                item('Songinfo ein/aus', 'toggle-inspector', 'F4'),
                { type: 'separator' },
                { label: 'Vergrößern', role: 'zoomIn' },
                { label: 'Verkleinern', role: 'zoomOut' },
                { label: 'Originalgröße', role: 'resetZoom' },
                { type: 'separator' },
                { label: 'Entwicklerwerkzeuge', role: 'toggleDevTools' }
            ]
        },
        { label: '&Hilfe', submenu: [item('Tastenkürzel', 'help', 'F1')] }
    ]);
}

function recentItems(
    { files, open, clear }: RecentMenu,
    item: (label: string, command: MenuCommand, accelerator?: string) => MenuItemConstructorOptions
): MenuItemConstructorOptions[] {
    const entries: MenuItemConstructorOptions[] = files.map(({ path, name, folder }) => ({
        // Ein einzelnes & würde im Menü den nächsten Buchstaben unterstreichen.
        label: `${name}  –  ${shorten(folder)}`.replaceAll('&', '&&'),
        click: () => open(path)
    }));
    return [
        ...(entries.length > 0 ? entries : [{ label: 'Noch keine Dateien', enabled: false }]),
        { type: 'separator' },
        item('Als Liste zeigen', 'show-recent', 'CmdOrCtrl+Shift+O'),
        { label: 'Liste leeren', enabled: entries.length > 0, click: clear }
    ];
}

/** Lange Ordner auf ihr Ende kürzen, dort stehen Band und Song. */
function shorten(folder: string): string {
    const parts = folder.split(/[\\/]/);
    return parts.length > 4 ? ['…', ...parts.slice(-2)].join('\\') : folder;
}
