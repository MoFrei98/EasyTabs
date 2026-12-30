import { constants } from 'node:fs';
import { copyFile, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { OpenedFile, SavedFile } from '../shared/ipc';

/**
 * Liest und schreibt Tab-Dateien. Geschrieben wird nur in Pfade, die der Benutzer
 * in einem Dialog oder in der Liste der zuletzt geöffneten Dateien gewählt hat.
 */
export class FileStore {
    private readonly allowed = new Set<string>();
    /** Dateien, die EasyTabs nicht selbst erzeugt hat und vor dem Überschreiben sichert. */
    private readonly foreign = new Set<string>();

    async open(path: string): Promise<OpenedFile> {
        const fullPath = resolve(path);
        const bytes = await readFile(fullPath);
        this.allowed.add(fullPath);
        this.foreign.add(fullPath);
        return { path: fullPath, name: basename(fullPath), bytes: new Uint8Array(bytes) };
    }

    /** Gibt einen im Speichern-Dialog gewählten Pfad frei. */
    allow(path: string): string {
        const fullPath = resolve(path);
        if (!this.allowed.has(fullPath)) {
            this.allowed.add(fullPath);
            this.foreign.add(fullPath);
        }
        return fullPath;
    }

    isAllowed(path: string): boolean {
        return this.allowed.has(resolve(path));
    }

    async save(path: string, bytes: Uint8Array): Promise<SavedFile> {
        const fullPath = resolve(path);
        if (!this.isAllowed(fullPath)) {
            throw new Error('Diese Datei wurde nicht über einen Dialog ausgewählt.');
        }
        const backupPath = this.foreign.has(fullPath) ? await backUp(fullPath) : null;

        // Erst vollständig daneben schreiben, dann austauschen: Bei einem Fehler bleibt das Original heil.
        const temporary = `${fullPath}.${process.pid}.tmp`;
        try {
            await writeFile(temporary, bytes);
            await rename(temporary, fullPath);
        } catch (error) {
            await rm(temporary, { force: true });
            throw error;
        }
        this.foreign.delete(fullPath);
        return { path: fullPath, name: basename(fullPath), backupPath };
    }
}

/** Legt eine Kopie `<Datei>.bak` an. Eine vorhandene Sicherung bleibt unverändert. */
async function backUp(path: string): Promise<string | null> {
    const backupPath = `${path}.bak`;
    try {
        await copyFile(path, backupPath, constants.COPYFILE_EXCL);
        return backupPath;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'EEXIST' || code === 'ENOENT') {
            return null;
        }
        throw error;
    }
}
