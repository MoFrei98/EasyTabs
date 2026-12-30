import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RecentFiles } from '../src/main/recent';

let folder: string;
let storage: string;
beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'easytabs-recent-'));
    storage = join(folder, 'recent.json');
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const names = (recent: RecentFiles) => recent.list().map(({ name }) => name);

describe('Zuletzt geöffnet', () => {
    it('zeigt die neueste Datei zuerst und jede nur einmal', () => {
        const recent = new RecentFiles(storage);
        expect(recent.list()).toEqual([]);
        for (const name of ['a.gp', 'b.tg', 'a.gp']) {
            recent.add(join(folder, name));
        }
        expect(recent.list()).toEqual([
            { path: join(folder, 'a.gp'), name: 'a.gp', folder },
            { path: join(folder, 'b.tg'), name: 'b.tg', folder }
        ]);
        expect(recent.has(join(folder, 'b.tg'))).toBe(true);
        expect(recent.has(join(folder, 'c.gp'))).toBe(false);
    });

    it.runIf(process.platform === 'win32')('erkennt dieselbe Datei trotz anderer Großschreibung', () => {
        const recent = new RecentFiles(storage);
        recent.add(join(folder, 'Song.gp'));
        recent.add(join(folder, 'SONG.GP'));
        expect(names(recent)).toEqual(['SONG.GP']);
    });

    it('merkt sich höchstens zehn Dateien, auch über einen Neustart', () => {
        const recent = new RecentFiles(storage);
        for (let i = 1; i <= 12; i++) {
            recent.add(join(folder, `${i}.gp`));
        }
        const restarted = names(new RecentFiles(storage));
        expect(restarted).toHaveLength(10);
        expect(restarted[0]).toBe('12.gp');
        expect(restarted.at(-1)).toBe('3.gp');
    });

    it('übernimmt, was ein zweites Fenster hinzugefügt hat', () => {
        const first = new RecentFiles(storage);
        const second = new RecentFiles(storage);
        first.add(join(folder, 'a.gp'));
        second.add(join(folder, 'b.gp'));
        first.add(join(folder, 'c.gp'));
        expect(names(first)).toEqual(['c.gp', 'b.gp', 'a.gp']);
    });

    it('beginnt bei einer beschädigten Liste von vorn', async () => {
        const recent = new RecentFiles(storage);
        await writeFile(storage, '{kaputt');
        expect(recent.list()).toEqual([]);
        await writeFile(storage, '{"a": 1}');
        expect(recent.list()).toEqual([]);
        recent.add(join(folder, 'a.gp'));
        expect(JSON.parse(await readFile(storage, 'utf-8'))).toEqual([join(folder, 'a.gp')]);
    });

    it('entfernt verschwundene Dateien, behält sie aber, wenn das Laufwerk fehlt', () => {
        const recent = new RecentFiles(storage);
        let changes = 0;
        recent.onChange = () => changes++;
        recent.add(join(folder, 'weg.gp'));
        expect(recent.reportMissing(join(folder, 'weg.gp'))).toContain('nicht mehr in der Liste');
        expect(recent.list()).toEqual([]);
        expect(changes).toBe(2);
        if (process.platform === 'win32') {
            recent.add('Q:\\Stick\\song.gp');
            expect(recent.reportMissing('Q:\\Stick\\song.gp')).toContain('Q:\\');
            expect(names(recent)).toEqual(['song.gp']);
        }
        recent.clear();
        expect(recent.list()).toEqual([]);
    });
});
