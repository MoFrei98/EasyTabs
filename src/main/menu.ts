import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '../shared/ipc';

export function buildMenu(send: (command: MenuCommand) => void): Menu {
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

    return Menu.buildFromTemplate([
        {
            label: '&Datei',
            submenu: [
                item('Neu …', 'new', 'CmdOrCtrl+N'),
                item('Öffnen …', 'open', 'CmdOrCtrl+O'),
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
                    label: 'Unterteilung',
                    submenu: [
                        {
                            label: 'Straight',
                            submenu: [
                                item('Viertel', 'straight-4'),
                                item('Achtel', 'straight-8'),
                                item('16tel', 'straight-16'),
                                item('32tel', 'straight-32')
                            ]
                        },
                        {
                            label: 'Triolisch',
                            submenu: [
                                item('Vierteltriolen', 'triplets-4'),
                                item('Achteltriolen', 'triplets-8'),
                                item('16tel-Triolen', 'triplets-16'),
                                { type: 'separator' },
                                item('Shuffle: Achtel', 'shuffle-8'),
                                item('Shuffle: 16tel', 'shuffle-16'),
                                { type: 'separator' },
                                hint('Einzelne Triole setzen / auflösen', 'triplet', 'T')
                            ]
                        }
                    ]
                },
                { type: 'separator' },
                item('Wiederholung ab hier', 'repeat-start'),
                item('Wiederholung bis hier', 'repeat-end')
            ]
        },
        {
            label: '&Note',
            submenu: [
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
