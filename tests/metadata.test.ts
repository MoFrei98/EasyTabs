import { model, Settings } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { SONG_FIELDS, TabEditor } from '../src/renderer/src/editor/editor';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, editorFromTex } from './helpers';

const settings = new Settings();
const reopen = (editor: TabEditor) =>
    new TabEditor(readScore('song.gp', writeScore(editor.score, settings), settings), settings);

describe('Angaben zu Song und Spur', () => {
    it('bleiben beim Speichern alle erhalten', () => {
        const editor = editorFromTex('5.3.8 7.3.8 r.4 r.2');
        SONG_FIELDS.forEach((field, i) => editor.setSongField(field, `Wert ${i} äöü`));
        const reopened = reopen(editor);
        expect(SONG_FIELDS.map(field => reopened.score[field])).toEqual(SONG_FIELDS.map((_, i) => `Wert ${i} äöü`));
        expect(editor.document.isDirty).toBe(true);
    });

    it('ändern Name, Farbe, Klang, Stimmung und Kapodaster, ohne Bünde zu verschieben', () => {
        const editor = editorFromTex('5.3.8 7.3.8 r.4 r.2');
        const pitch = editor.currentNote?.realValue ?? editor.score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!.notes[0]!.realValue;
        editor.setTrackInfo({ name: 'Lead', shortName: 'Ld.', color: '#3366cc', program: 30, capo: 2 });
        editor.setTrackInfo({ tuning: [62, 57, 53, 48, 43, 36] });

        const { staff, score } = reopen(editor);
        expect([staff.track.name, staff.track.shortName, staff.track.playbackInfo.program]).toEqual(['Lead', 'Ld.', 30]);
        expect([staff.track.color.r, staff.track.color.g, staff.track.color.b]).toEqual([0x33, 0x66, 0xcc]);
        expect(staff.tuning).toEqual([62, 57, 53, 48, 43, 36]);
        expect(staff.capo).toBe(2);
        expect(describeBar(score)).toBe(describeBar(editor.score));
        // Zwei Halbtöne tiefer gestimmt und zwei Bünde Kapo heben sich auf.
        expect(staff.bars[0]!.voices[0]!.beats[0]!.notes[0]!.realValue).toBe(pitch);

        editor.undo();
        expect(editor.staff.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    });

    it('übernehmen den Mixer, ohne das Blatt neu zu zeichnen', () => {
        const editor = editorFromTex('5.3.4 r.4 r.2');
        const redraws: (number | null)[] = [];
        editor.onChange = ({ firstChangedBar }) => redraws.push(firstChangedBar);
        editor.setMix(0, { volume: 8, balance: 4, isMute: true });
        expect(redraws).toEqual([null]);
        expect(reopen(editor).score.tracks[0]!.playbackInfo).toMatchObject({ volume: 8, balance: 4, isMute: true });
        editor.undo();
        expect(editor.score.tracks[0]!.playbackInfo.isMute).toBe(false);
    });

    it('setzen Wiederholungen und Lautstärken', () => {
        const editor = editorFromTex('5.3.4 7.3.4 r.2 | r.1 | 1.3.1');
        editor.toggleRepeatStart();
        editor.moveTo({ bar: 1 });
        editor.toggleRepeatEnd();
        editor.moveTo({ bar: 0, beat: 0 });
        editor.moveRight(true);
        editor.setDynamics(model.DynamicValue.PP);

        const { score } = reopen(editor);
        expect(score.masterBars.map(bar => [bar.isRepeatStart, bar.repeatCount])).toEqual([[true, 0], [false, 2], [false, 0]]);
        const beats = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats;
        expect(beats.slice(0, 2).map(beat => beat.notes[0]!.dynamics)).toEqual([model.DynamicValue.PP, model.DynamicValue.PP]);
        editor.moveTo({ bar: 1 });
        editor.toggleRepeatEnd();
        expect(editor.score.masterBars[1]!.isRepeatEnd).toBe(false);
    });
});
