import { model, Settings } from '@coderline/alphatab';
import { DOMParser } from '@xmldom/xmldom';
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TabEditor } from '../src/renderer/src/editor/editor';
import { readScore, writeScore } from '../src/renderer/src/editor/files';
import { describeBar, fillsBar, typeFrets } from './helpers';

const settings = new Settings();
const QUARTER = 2882880;

// Im Fenster der App bringt der Browser den XML-Leser mit, unter Node nicht.
beforeAll(() => vi.stubGlobal('DOMParser', DOMParser));

/** Ein Schlag: Position in Vierteln ab Stückanfang, dazu der Inhalt der Stimmen. */
const beat = (quarters: number, voices: string, details = '') =>
    `<TGBeat><preciseStart>${Math.round((quarters + 1) * QUARTER)}</preciseStart>${details}${voices}</TGBeat>`;
const voice = (duration: string, notes = '') => `<voice empty="false">${duration}${notes}</voice>`;
const NO_VOICE = '<voice empty="true"><duration value="4"/></voice>';
const plain = (value: number, dotted = '') => `<duration value="${value}"${dotted && ` dotted="${dotted}"`}/>`;
const triplet = (value: number) =>
    `<duration value="${value}"><divisionType enters="3" times="2"/></duration>`;
const note = (string: number, fret: number, effects = '', attributes = '') =>
    `<note string="${string}" value="${fret}" ${attributes}>${effects}</note>`;

const GUITAR = [64, 59, 55, 50, 45, 40];
const channel = (id: number, bank: number, program: number) =>
    `<TGChannel><id>${id}</id><bank>${bank}</bank><program>${program}</program><volume>127</volume><balance>64</balance><name>K</name></TGChannel>`;
const track = (measures: string[], { channelId = 1, strings = GUITAR, extra = '' } = {}) =>
    `<TGTrack maxFret="24"><name>Spur ${channelId}</name>${extra}<channelId>${channelId}</channelId>` +
    `<color R="10" G="20" B="30"/>${strings.map(s => `<TGString>${s}</TGString>`).join('')}` +
    `${measures.map(m => `<TGMeasure>${m}</TGMeasure>`).join('')}</TGTrack>`;

function tgFile(headers: string[], tracks: string): Uint8Array {
    const xml =
        '<?xml version="1.0" encoding="UTF-8" standalone="no"?><TuxGuitarFile><TGVersion major="2" minor="0" revision="1"/>' +
        `<TGSong><name>Prüfstück &amp; Co</name><artist>Band</artist>${channel(1, 0, 30)}${channel(2, 128, 0)}` +
        `${headers.map(h => `<TGMeasureHeader>${h}</TGMeasureHeader>`).join('')}${tracks}</TGSong></TuxGuitarFile>`;
    return zipSync({ 'version.txt': strToU8('TuxGuitar_file_format 2.0'), 'content.xml': strToU8(xml) });
}

const read = (headers: string[], tracks: string) => readScore('song.tg', tgFile(headers, tracks), settings);
const TEMPO = '<timeSignature numerator="4" denominator="4"/><tempo>120</tempo>';
const firstBeats = (score: model.Score, voiceIndex = 0) =>
    score.tracks[0]!.staves[0]!.bars[0]!.voices[voiceIndex]!.beats;

describe('TuxGuitar-Dateien', () => {
    it('bringen Triolen mit, die sich weiterbearbeiten und als .gp speichern lassen', () => {
        const measure =
            [5, 7, 8].map((fret, i) => beat(i / 3, voice(triplet(8), note(1, fret)) + NO_VOICE)).join('') +
            beat(1, voice(plain(4, 'dotted'), note(6, 0) + note(5, 2)) + NO_VOICE) +
            beat(2.5, voice(plain(8)) + NO_VOICE) +
            beat(3, voice(plain(4), note(6, 3)) + NO_VOICE);
        const score = read([TEMPO], track([measure]));
        const expected = '8t:5 8t:7 8t:8 4.:0+2 8:r 4:3';
        expect(describeBar(score)).toBe(expected);
        expect(firstBeats(score)[0]!.tupletGroup!.isFull).toBe(true);
        expect(firstBeats(score)[0]!.notes[0]!.string).toBe(6);
        expect(score.title).toBe('Prüfstück & Co');

        const saved = readScore('song.gp', writeScore(score, settings), settings);
        expect(describeBar(saved)).toBe(expected);

        const editor = new TabEditor(score, settings);
        editor.toggleTriplet();
        expect(describeBar(editor.score)).toBe('8:5 8:7 8:8 4.:0+2 4:3');
    });

    it('übernehmen Taktarten, Tempo, Wiederholungen und Marker', () => {
        const rest = (at: number) => beat(at, NO_VOICE + NO_VOICE);
        const score = read(
            [
                `${TEMPO}<repeatOpen/><marker R="1" G="2" B="3">Intro</marker>`,
                '<timeSignature numerator="6" denominator="8"/><tempo base="4" dotted="true">100</tempo><repeatClose>2</repeatClose><repeatAlternative><alternative>1</alternative><alternative>2</alternative></repeatAlternative>',
                '<tempo base="4" dotted="true">100</tempo><tripletFeel>eighth</tripletFeel>'
            ],
            track([rest(0), rest(4), rest(7)])
        );
        const [first, second, third] = score.masterBars;
        expect(first!.section!.text).toBe('Intro');
        expect(first!.isRepeatStart).toBe(true);
        expect([second!.timeSignatureNumerator, third!.timeSignatureNumerator]).toEqual([6, 6]);
        expect(second!.repeatCount).toBe(3);
        expect(second!.alternateEndings).toBe(0b11);
        expect(second!.tempoAutomations[0]!.value).toBe(150);
        expect(third!.tempoAutomations).toHaveLength(0);
        expect(third!.tripletFeel).toBe(model.TripletFeel.Triplet8th);

        // Leere Takte lassen sich sofort beschreiben.
        const editor = new TabEditor(score, settings);
        editor.moveTo({ bar: 1 });
        typeFrets(editor, 7);
        expect(fillsBar(editor.score, 1)).toBe(true);
    });

    it('übernehmen eine zweite Stimme und füllen ihre Lücken unsichtbar', () => {
        const measure =
            beat(0, voice(plain(2), note(1, 5)) + NO_VOICE) +
            beat(1, NO_VOICE + voice(plain(4), note(6, 3))) +
            beat(2, voice(plain(2), note(1, 7)) + NO_VOICE);
        const score = read([TEMPO], track([measure]));
        expect(describeBar(score)).toBe('2:5 2:7');
        const second = firstBeats(score, 1);
        expect(second.filter(b => !b.isEmpty).map(b => [b.playbackStart, b.notes[0]!.fret])).toEqual([[960, 3]]);
        expect(second[0]!.isEmpty).toBe(true);
    });

    it('übernehmen Spieltechniken', () => {
        const effects =
            '<vibrato/><palmMute/><letRing/><bend><point position="0" value="0"/><point position="6" value="4"/><point position="12" value="4"/></bend>';
        const measure =
            beat(0, voice(plain(4), note(1, 5, effects, 'velocity="127"')), '<stroke direction="down" value="16"/><text>Los</text>') +
            beat(1, voice(plain(4), note(1, 7, '<hammer/>'))) +
            beat(2, voice(plain(4), note(1, 9, '<harmonic type="A.H" data="2"/><tremoloPicking duration="16"/>'))) +
            beat(3, voice(plain(4), note(1, 9, '<grace fret="8" duration="32" dynamic="95" transition="hammer" onBeat="false" dead="false"/>')));
        const beats = firstBeats(read([TEMPO], track([measure])));
        const [first, second, third, grace, last] = beats;
        const bend = first!.notes[0]!;
        expect([bend.isPalmMute, bend.isLetRing, bend.vibrato]).toEqual([true, true, model.VibratoType.Slight]);
        expect(bend.bendType).toBe(model.BendType.Bend);
        expect(Math.max(...bend.bendPoints!.map(p => p.value))).toBe(4);
        expect(bend.dynamics).toBe(model.DynamicValue.FFF);
        expect(first!.brushType).toBe(model.BrushType.BrushDown);
        expect(first!.text).toBe('Los');
        expect(second!.notes[0]!.isHammerPullOrigin).toBe(true);
        expect(third!.notes[0]!.harmonicValue).toBe(5);
        expect(third!.tremoloSpeed).toBe(model.Duration.Sixteenth);
        expect(grace!.graceType).toBe(model.GraceType.BeforeBeat);
        expect(grace!.notes[0]!.hammerPullDestination).toBe(last!.notes[0]);
    });

    it('verbinden gehaltene Noten und verschieben die Tonhöhe wie im Original', () => {
        const measure =
            beat(0, voice(plain(2), note(6, 3))) + beat(2, voice(plain(2), note(6, 3, '', 'tiedNote="true"')));
        const score = read([TEMPO], track([measure], { extra: '<offset>-2</offset>' }));
        const [first, second] = firstBeats(score).map(b => b.notes[0]!);
        expect(second!.tieOrigin).toBe(first);
        expect(first!.realValue).toBe(40 + 3 - 2);
    });

    it('erkennen Schlagzeug', () => {
        const measure = beat(0, voice(plain(1), note(1, 36) + note(2, 42)));
        const score = read([TEMPO], track([measure], { channelId: 2, strings: [0, 0, 0, 0, 0, 0] }));
        expect(score.tracks[0]!.isPercussion).toBe(true);
        expect(firstBeats(score)[0]!.notes.map(n => n.realValue)).toEqual([36, 42]);
        expect(score.tracks[0]!.playbackInfo.primaryChannel).toBe(9);
        expect(new TabEditor(score, settings).isEditable).toBe(false);
    });

    it('erklären, was sich nicht öffnen lässt', () => {
        const old = strToU8('\u0000TuxGuitar File Format - 1.5');
        expect(() => readScore('alt.tg', old, settings)).toThrow('TuxGuitar 2');
        const broken = zipSync({ 'content.xml': strToU8('<html/>') });
        expect(() => readScore('kaputt.tg', broken, settings)).toThrow('beschädigt');
        expect(() => readScore('kurz.tg', tgFile([], ''), settings)).toThrow('keine Takte');
        expect(() => readScore('abgeschnitten.tg', tgFile([TEMPO], '').slice(0, 200), settings)).toThrow('beschädigt');
    });
});
