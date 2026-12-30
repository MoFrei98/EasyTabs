import { midi, model, type Settings } from '@coderline/alphatab';

/**
 * Baut den Ton, den man beim Schreiben hört: so lang, so laut und mit derselben Spieltechnik wie im Song.
 *
 * alphaTab kann einzelne Noten auch selbst anspielen (`playNote`), dabei fehlt aber je nach Tempo das
 * Notenende: Fällt es genau auf das Ende eines Rechenblocks, klingt etwa eine Viertel bei 120 bpm sekundenlang weiter.
 */
export function createPreview(notes: readonly model.Note[], settings: Settings): midi.MidiFile {
    const file = new midi.MidiFile();
    const starts = [...new Set(notes.map(soundStart))];
    starts.forEach((note, index) => addNote(file, note, 0, settings, index === 0));
    for (const note of starts) {
        // Hammer-on, Pull-off und Slide hört man erst zusammen mit der Note, zu der sie führen.
        const target = note.isHammerPullOrigin ? note.hammerPullDestination : note.slideTarget;
        if (target && !starts.includes(target)) {
            addNote(file, target, target.beat.absolutePlaybackStart - note.beat.absolutePlaybackStart, settings, false);
        }
    }
    // Ein stilles Ereignis dahinter, damit das letzte Notenende sicher gespielt wird.
    const end = Math.max(0, ...file.events.map(({ tick }) => tick));
    file.addEvent(new midi.AlphaTabRestEvent(0, end + 1, 0));
    return file;
}

/** Gebundene Noten und Ziele eines Legato-Slides haben keinen eigenen Anschlag, zu hören ist die Note davor. */
function soundStart(note: model.Note): model.Note {
    let start = note;
    for (;;) {
        const slide = start.slideOrigin?.slideOutType === model.SlideOutType.Legato ? start.slideOrigin : null;
        const origin = start.isTieDestination ? start.tieOrigin : slide;
        if (!origin) {
            return start;
        }
        start = origin;
    }
}

/** @param withSetup Ob Klang, Tempo und Spurlautstärke mitkommen. Das braucht nur die erste Note. */
function addNote(file: midi.MidiFile, note: model.Note, offset: number, settings: Settings, withSetup: boolean): void {
    const single = new midi.MidiFile();
    const generator = new midi.MidiFileGenerator(
        note.beat.voice.bar.staff.track.score,
        settings,
        new midi.AlphaSynthMidiFileHandler(single)
    );
    // Um die Transposition der Spur kümmert sich der Player.
    generator.applyTranspositionPitches = false;
    generator.generateSingleNote(note);
    for (const event of single.events) {
        if (withSetup || event instanceof midi.NoteEvent || event.type === midi.MidiEventType.PerNotePitchBend) {
            event.tick += offset;
            file.addEvent(event);
        }
    }
}
