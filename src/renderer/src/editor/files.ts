import { exporter, importer, model, type Settings } from '@coderline/alphatab';
import { dropOpenEnds, openEnds } from './operations';
import { isTuxGuitarName, readTuxGuitar } from './tuxguitar';

export function readScore(name: string, bytes: Uint8Array, settings: Settings): model.Score {
    const score = parseScore(name, bytes, settings);
    openEnds(score);
    return score;
}

function parseScore(name: string, bytes: Uint8Array, settings: Settings): model.Score {
    if (isTuxGuitarName(name)) {
        return readTuxGuitar(bytes, settings);
    }
    try {
        return importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
    } catch (error) {
        throw new Error('Das Format wird nicht unterstützt oder die Datei ist beschädigt.', { cause: error });
    }
}

/** Erzeugt eine Datei im Format von Guitar Pro 7/8 (`.gp`). */
export function writeScore(score: model.Score, settings: Settings): Uint8Array {
    const copy = model.JsonConverter.jsObjectToScore(model.JsonConverter.scoreToJsObject(score)!, settings);
    dropOpenEnds(copy);
    return new exporter.Gp7Exporter().export(copy, settings);
}

/** `Song.gp5` und `Song.tg` → `Song.gp`: Gespeichert wird immer im aktuellen Format. */
export function gpFileName(name: string): string {
    const base = name.replace(/\.(gpx?|gp[345]|tg)$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
    return `${base || 'Unbenannt'}.gp`;
}

export function isCurrentFormat(name: string): boolean {
    return /\.gp$/i.test(name);
}
