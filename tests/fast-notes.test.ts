import { describe, expect, it } from 'vitest';
import { editorFromTex, sounding } from './helpers';

describe('Sehr schnelle Noten', () => {
    it.each([
        ['32tel bei 240', '\\tempo 240 5.3.32*32 | 5.3.32*32', 64, 120],
        ['64tel bei 200', '\\tempo 200 5.3.64*64 | 5.3.64*64', 128, 60],
        ['32tel-Triolen bei 240', '\\tempo 240 5.3{tu 3}.32*48 | 5.3{tu 3}.32*48', 96, 80]
    ])('%s: Jede Wiederholung derselben Note wird einzeln angeschlagen', (_, tex, count, length) => {
        const notes = sounding(editorFromTex(tex).score);
        expect(notes).toHaveLength(count);
        notes.forEach(([start, duration], index) => {
            expect(start).toBeCloseTo(index * length, 0);
            // Klänge eine Note in die nächste hinein, würde deren Anschlag verschluckt.
            expect(duration).toBeGreaterThan(0);
            expect(start + duration).toBeLessThanOrEqual(notes[index + 1]?.[0] ?? Infinity);
        });
    });
});
