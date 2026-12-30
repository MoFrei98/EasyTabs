import { rendering } from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { type PageFormat, Pages } from '../src/renderer/src/pages';

const FORMAT: PageFormat = { width: 500, height: 700, top: 40, bottom: 50, columns: 1, gap: 20 };

/** Ein Titelkopf und gleich hohe Notenzeilen, untereinander wie von alphaTab. */
function layOut(pages: Pages, systems: number, height = 150): [x: number, y: number][] {
    pages.begin();
    let y = 40;
    return Array.from({ length: systems + 1 }, (_, index) => {
        const part = new rendering.RenderFinishedEventArgs();
        Object.assign(part, {
            y,
            width: FORMAT.width,
            height: index === 0 ? 100 : height,
            firstMasterBarIndex: index === 0 ? -1 : index * 4,
            lastMasterBarIndex: index === 0 ? -1 : index * 4 + 3
        });
        y += part.height;
        pages.place(part);
        return [part.x, part.y];
    });
}

describe('Seiten', () => {
    it('brechen um, bevor eine Zeile in den unteren Rand läuft', () => {
        const pages = new Pages(FORMAT);
        expect(layOut(pages, 5)).toEqual([[0, 40], [0, 140], [0, 290], [0, 440], [0, 760], [0, 910]]);
        expect(pages.count).toBe(2);
        expect(pages.totalHeight).toBe(1420);
    });

    it('liegen nebeneinander, der letzte Platz bleibt als leeres Blatt', () => {
        const pages = new Pages({ ...FORMAT, columns: 2 });
        const placed = layOut(pages, 9);
        expect(placed[4]).toEqual([520, 40]);
        expect(placed[8]).toEqual([0, 760]);
        expect(pages.count).toBe(3);
        expect(pages.sheets).toBe(4);
        expect(pages.totalHeight).toBe(1420);
    });

    it('lassen eine zu hohe Zeile allein auf ihrer Seite', () => {
        const pages = new Pages(FORMAT);
        expect(layOut(pages, 2, 900)).toEqual([[0, 40], [0, 760], [0, 1480]]);
    });

    it('verteilen beim nächsten Zeichnen wieder von vorn', () => {
        const pages = new Pages({ ...FORMAT, columns: 2 });
        const first = layOut(pages, 9);
        expect(layOut(pages, 9)).toEqual(first);
        layOut(pages, 1);
        expect(pages.sheets).toBe(2);
    });

    it('nehmen die Lage der Noten mit und finden sie rechts wieder', () => {
        const pages = new Pages({ ...FORMAT, columns: 2 });
        layOut(pages, 4);
        const lookup = new rendering.BoundsLookup();
        // Vierte Zeile: auf dem endlosen Blatt bei 590, auf der rechten Seite ganz oben.
        for (const [bar, y] of [[4, 140], [16, 590]] as const) {
            const box = () => new rendering.Bounds(30, y, 440, 150);
            const system = Object.assign(new rendering.StaffSystemBounds(), { visualBounds: box(), realBounds: box() });
            lookup.addStaffSystem(system);
            const masterBar = new rendering.MasterBarBounds();
            Object.assign(masterBar, { index: bar, visualBounds: box(), realBounds: box(), lineAlignedBounds: box() });
            lookup.addMasterBar(masterBar);
        }
        pages.moveBounds(lookup);
        expect(lookup.staffSystems[0]!.realBounds).toMatchObject({ x: 30, y: 140 });
        expect(lookup.staffSystems[1]!.bars[0]!.realBounds).toMatchObject({ x: 550, y: 40 });
        expect(pages.systemAt(lookup, { x: 900, y: 100 })).toBe(lookup.staffSystems[1]);
        expect(pages.systemAt(lookup, { x: 200, y: 200 })).toBe(lookup.staffSystems[0]);
        expect(pages.systemAt(lookup, { x: 200, y: 100 })).toBeNull();
    });
});
