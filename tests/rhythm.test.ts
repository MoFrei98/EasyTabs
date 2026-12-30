import { describe, expect, it } from 'vitest';
import { fillWithRests, ticksOf, TRIPLET } from '../src/renderer/src/editor/rhythm';

const durations = (start: number, length: number) => fillWithRests(start, length)?.map(r => r.duration);

describe('Notenlängen', () => {
    it('rechnet Punktierung und Triolen richtig', () => {
        expect(ticksOf({ duration: 4, dots: 0 })).toBe(960);
        expect(ticksOf({ duration: 4, dots: 1 })).toBe(1440);
        expect(ticksOf({ duration: 4, dots: 2 })).toBe(1680);
        expect(ticksOf({ duration: 8, dots: 0 }, TRIPLET)).toBe(320);
        expect(ticksOf({ duration: -2, dots: 0 })).toBe(7680);
    });

    it('legt Pausen auf die Zählzeiten', () => {
        expect(durations(0, 3840)).toEqual([1]);
        expect(durations(480, 3360)).toEqual([8, 4, 2]);
        expect(durations(0, 2880)).toEqual([2, 4]);
    });

    it('meldet Lücken, die sich nicht darstellen lassen', () => {
        expect(fillWithRests(0, 320)).toBeNull();
        expect(fillWithRests(320, 640, TRIPLET)?.map(r => r.duration)).toEqual([8, 8]);
    });
});
