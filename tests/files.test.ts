import { Settings } from '@coderline/alphatab';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileStore } from '../src/main/files';
import { TabEditor } from '../src/renderer/src/editor/editor';
import { gpFileName, readScore, writeScore } from '../src/renderer/src/editor/files';
import { hasEffect } from '../src/renderer/src/editor/operations';
import { describeBar, editorFromTex, newEditor, typeFrets } from './helpers';

const settings = new Settings();
const reopen = (editor: TabEditor) => new TabEditor(readScore('song.gp', writeScore(editor.score, settings), settings));

describe('.gp speichern und wieder öffnen', () => {
    it('erhält Triolen, Titel, Tempo und Stimmung', () => {
        const editor = newEditor();
        editor.setSongField('title', 'Übungsstück');
        editor.setTempo(97);
        editor.toggleTriplet();
        typeFrets(editor, 5, 17, 8);
        editor.moveBar(1);
        editor.setDuration(16);
        editor.toggleTriplet();
        typeFrets(editor, 1, 2, 3);

        const { score, stringCount } = reopen(editor);
        expect(score.masterBars.map((_, bar) => describeBar(score, bar))).toEqual(
            editor.score.masterBars.map((_, bar) => describeBar(editor.score, bar))
        );
        expect(score.title).toBe('Übungsstück');
        expect(score.tempo).toBe(97);
        expect(stringCount).toBe(6);
        expect(score.tracks[0]!.staves[0]!.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    });

    it('erhält alle Spieltechniken', () => {
        for (const effect of ['hammer', 'slide', 'bend', 'vibrato', 'palmMute', 'dead'] as const) {
            const editor = editorFromTex('5.3.4 7.3.4 r.2');
            editor.moveTo({ string: 4 });
            editor.toggleEffect(effect);
            expect(hasEffect(editor.currentNote!, effect), effect).toBe(true);
            const reopened = reopen(editor);
            reopened.moveTo({ string: 4 });
            expect(hasEffect(reopened.currentNote!, effect), `${effect} nach dem Öffnen`).toBe(true);
            editor.toggleEffect(effect);
            expect(hasEffect(editor.currentNote!, effect), `${effect} aus`).toBe(false);
        }
    });

    it('erklärt verständlich, was sich nicht öffnen lässt', () => {
        expect(() => readScore('riff.gp', new TextEncoder().encode('kein Tab'), settings)).toThrow('nicht unterstützt');
    });

    it('bildet gültige Dateinamen', () => {
        expect(gpFileName('Song.gp5')).toBe('Song.gp');
        expect(gpFileName('Song.tg')).toBe('Song.gp');
        expect(gpFileName('AC/DC: Riff')).toBe('AC_DC_ Riff.gp');
        expect(gpFileName('')).toBe('Unbenannt.gp');
    });
});

describe('Dateien auf der Platte', () => {
    let folder: string;
    beforeEach(async () => (folder = await mkdtemp(join(tmpdir(), 'easytabs-'))));
    afterEach(() => rm(folder, { recursive: true }));

    it('sichert fremde Dateien einmal, bevor sie überschrieben werden', async () => {
        const path = join(folder, 'song.gp');
        await writeFile(path, 'original');
        const store = new FileStore();
        await store.open(path);
        expect((await store.save(path, Buffer.from('eins'))).backupPath).toBe(`${path}.bak`);
        expect((await store.save(path, Buffer.from('zwei'))).backupPath).toBeNull();
        expect(await readFile(path, 'utf8')).toBe('zwei');
        expect(await readFile(`${path}.bak`, 'utf8')).toBe('original');
        expect((await readdir(folder)).sort()).toEqual(['song.gp', 'song.gp.bak']);
    });

    it('schreibt nur in ausgewählte Dateien', async () => {
        await expect(new FileStore().save(join(folder, 'x.gp'), Buffer.from('x'))).rejects.toThrow();
        expect(await readdir(folder)).toEqual([]);
    });
});
