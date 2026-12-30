import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, parse, resolve } from 'node:path';
import type { RecentFile } from '../shared/ipc';

const MAX_FILES = 10;

/**
 * Die zuletzt geöffneten und gespeicherten Dateien, die neueste zuerst.
 * Gelesen wird immer frisch von der Platte, damit zwei offene Fenster sich nicht gegenseitig Einträge löschen.
 */
export class RecentFiles {
    /** Wird nach jeder Änderung aufgerufen, etwa um das Menü neu aufzubauen. */
    onChange: () => void = () => {};

    constructor(private readonly storage: string) {}

    list(): RecentFile[] {
        return this.read().map(path => ({ path, name: basename(path), folder: dirname(path) }));
    }

    has(path: string): boolean {
        return this.read().some(known => isSame(known, path));
    }

    add(path: string): void {
        const fullPath = resolve(path);
        this.write([fullPath, ...this.read().filter(known => !isSame(known, fullPath))].slice(0, MAX_FILES));
    }

    clear(): void {
        this.write([]);
    }

    /**
     * Für eine Datei, die sich nicht mehr finden lässt. Sie verschwindet aus der Liste,
     * außer es fehlt nur das ganze Laufwerk, etwa ein abgezogener USB-Stick.
     * @returns Der Grund für die Anzeige.
     */
    reportMissing(path: string): string {
        const { root } = parse(resolve(path));
        if (!existsSync(root)) {
            return `Das Laufwerk ${root} ist gerade nicht verbunden.`;
        }
        this.write(this.read().filter(known => !isSame(known, path)));
        return 'Die Datei wurde verschoben oder gelöscht. Sie steht nicht mehr in der Liste.';
    }

    private read(): string[] {
        try {
            const stored: unknown = JSON.parse(readFileSync(this.storage, 'utf-8'));
            return Array.isArray(stored) ? stored.filter(path => typeof path === 'string') : [];
        } catch {
            // Beim ersten Start gibt es die Liste noch nicht. Eine beschädigte beginnt von vorn.
            return [];
        }
    }

    private write(paths: string[]): void {
        try {
            writeFileSync(this.storage, JSON.stringify(paths, null, 2));
        } catch (error) {
            // Die Liste ist nur Komfort, daran darf Öffnen oder Speichern nicht scheitern.
            console.error('Zuletzt geöffnet lässt sich nicht speichern:', error);
        }
        this.onChange();
    }
}

/** Windows unterscheidet bei Dateinamen nicht zwischen Groß- und Kleinschreibung. */
function isSame(a: string, b: string): boolean {
    const [left, right] = [resolve(a), resolve(b)];
    return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}
