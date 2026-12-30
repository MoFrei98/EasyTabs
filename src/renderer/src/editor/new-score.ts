import { model } from '@coderline/alphatab';
import { insertBar, setTempo } from './operations';

export interface NewScoreOptions {
    title: string;
    tempo: number;
    timeSignature: { numerator: number; denominator: number };
    tuning: TuningPreset;
}

export interface TuningPreset {
    id: string;
    label: string;
    /** MIDI-Werte der Saiten, höchste zuerst. */
    strings: readonly number[];
    instrument: 'guitar' | 'bass';
}

export const TUNINGS: readonly TuningPreset[] = [
    { id: 'standard', label: 'Gitarre: Standard (E A D G H e)', strings: [64, 59, 55, 50, 45, 40], instrument: 'guitar' },
    { id: 'drop-d', label: 'Gitarre: Drop D (D A D G H e)', strings: [64, 59, 55, 50, 45, 38], instrument: 'guitar' },
    { id: 'eb', label: 'Gitarre: Halbton tiefer (Es)', strings: [63, 58, 54, 49, 44, 39], instrument: 'guitar' },
    { id: 'd', label: 'Gitarre: Ganzton tiefer (D)', strings: [62, 57, 53, 48, 43, 38], instrument: 'guitar' },
    { id: 'drop-c', label: 'Gitarre: Drop C (C G C F A d)', strings: [62, 57, 53, 48, 43, 36], instrument: 'guitar' },
    { id: 'seven', label: 'Gitarre: 7-Saiter (H E A D G H e)', strings: [64, 59, 55, 50, 45, 40, 35], instrument: 'guitar' },
    { id: 'bass', label: 'Bass: Standard (E A D G)', strings: [43, 38, 33, 28], instrument: 'bass' }
];

export const TIME_SIGNATURES = ['4/4', '3/4', '2/4', '5/4', '6/8', '7/8', '12/8'] as const;

/** General-MIDI-Klänge (ab 0 gezählt): Stahlsaitengitarre und gezupfter E-Bass. */
const PROGRAMS = { guitar: 25, bass: 33 } as const;

export function createScore(options: NewScoreOptions, barCount = 4): model.Score {
    const { tuning, timeSignature } = options;
    const score = new model.Score();
    score.title = options.title;

    const track = new model.Track();
    track.name = tuning.instrument === 'bass' ? 'Bass' : 'Gitarre';
    track.shortName = tuning.instrument === 'bass' ? 'Bass' : 'Git.';
    track.playbackInfo.program = PROGRAMS[tuning.instrument];
    track.playbackInfo.primaryChannel = 0;
    track.playbackInfo.secondaryChannel = 1;
    track.ensureStaveCount(1);
    score.addTrack(track);

    const staff = track.staves[0]!;
    const known = model.Tuning.findTuning([...tuning.strings]);
    staff.stringTuning = new model.Tuning(known?.name ?? '', [...tuning.strings], known?.isStandard ?? false);
    // Gitarre und Bass klingen eine Oktave tiefer, als sie notiert werden.
    staff.displayTranspositionPitch = -12;

    const masterBar = new model.MasterBar();
    masterBar.timeSignatureNumerator = timeSignature.numerator;
    masterBar.timeSignatureDenominator = timeSignature.denominator;
    score.addMasterBar(masterBar);
    const bar = new model.Bar();
    bar.clef = tuning.instrument === 'bass' ? model.Clef.F4 : model.Clef.G2;
    bar.addVoice(new model.Voice());
    staff.addBar(bar);

    // Der Mustertakt gibt Schlüssel und Taktart vor und wird danach ersetzt.
    for (let i = 0; i < barCount; i++) {
        insertBar(score, 1);
    }
    score.masterBars.shift();
    staff.bars.shift();
    setTempo(score, options.tempo);
    return score;
}
