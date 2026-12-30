import type { rendering } from '@coderline/alphatab';

/** Maße einer Seite in Bildpunkten. */
export interface PageFormat {
    width: number;
    height: number;
    /** Freier Rand oben, ab der zweiten Seite. Auf der ersten lässt ihn alphaTab selbst. */
    top: number;
    /** Freier Rand unten, dort steht die Seitenzahl. */
    bottom: number;
    /** So viele Seiten liegen nebeneinander. */
    columns: number;
    /** Abstand zwischen den Seiten, in beide Richtungen. */
    gap: number;
}

interface Point {
    x: number;
    y: number;
}

/**
 * Verteilt die Notenzeilen auf Seiten.
 *
 * alphaTab kennt nur ein endlos langes Blatt. Es meldet aber jede Zeile einzeln, von oben nach unten,
 * bevor sie gezeichnet wird. Hier bekommt jede Zeile ihren Platz auf einer Seite, und die Lage der Noten
 * für Cursor, Markierung und Mausklicks zieht genauso um.
 */
export class Pages {
    /** Anzahl der beschriebenen Seiten. */
    count = 0;
    /** Wo die aktuelle Seite auf dem endlosen Blatt beginnt. */
    private start = 0;
    /** Verschiebung jeder Notenzeile, nach ihrem ersten Takt. */
    private readonly shifts = new Map<number, Point>();

    constructor(public format: PageFormat) {}

    /** Linke obere Ecke einer Seite. */
    origin(page: number): Point {
        const { width, height, columns, gap } = this.format;
        return { x: (page % columns) * (width + gap), y: Math.floor(page / columns) * (height + gap) };
    }

    /** Alle Blätter auf dem Notenständer: Nebeneinander bleibt der letzte Platz als leeres Blatt liegen. */
    get sheets(): number {
        const { columns } = this.format;
        return Math.ceil(Math.max(1, this.count) / columns) * columns;
    }

    get totalHeight(): number {
        return this.origin(this.sheets - 1).y + this.format.height;
    }

    begin(): void {
        this.count = 0;
        this.start = 0;
        this.shifts.clear();
    }

    /** Gibt dem nächsten Teil des Blatts (Titelkopf, Notenzeile, Fußzeile) seinen Platz. */
    place(part: rendering.RenderFinishedEventArgs): void {
        const isSystem = part.firstMasterBarIndex >= 0;
        const { height, top, bottom } = this.format;
        const used = part.y - this.start + (this.count > 1 ? top : 0);
        // Die Fußzeile darf in den unteren Rand, sonst bekäme sie manchmal eine Seite für sich.
        const limit = height - (isSystem || this.shifts.size === 0 ? bottom : 0);
        if (this.count === 0) {
            this.count = 1;
        } else if (used + part.height > limit && part.y > this.start) {
            this.count++;
            this.start = part.y;
        }
        const origin = this.origin(this.count - 1);
        const shift = { x: origin.x, y: origin.y - this.start + (this.count > 1 ? top : 0) };
        if (isSystem) {
            this.shifts.set(part.firstMasterBarIndex, shift);
        }
        part.x += shift.x;
        part.y += shift.y;
        part.totalHeight = this.totalHeight;
    }

    /** Verschiebt die Lage aller Takte, Schläge und Noten passend zu `place`. */
    moveBounds(lookup: rendering.BoundsLookup): void {
        for (const system of lookup.staffSystems) {
            const shift = this.shifts.get(system.bars[0]?.index ?? -1);
            if (!shift) {
                continue;
            }
            const move = (...all: Point[]) => {
                for (const bounds of all) {
                    bounds.x += shift.x;
                    bounds.y += shift.y;
                }
            };
            move(system.visualBounds, system.realBounds);
            for (const masterBar of system.bars) {
                move(masterBar.visualBounds, masterBar.realBounds, masterBar.lineAlignedBounds);
                for (const bar of masterBar.bars) {
                    move(bar.visualBounds, bar.realBounds);
                    bar.firstLineY += shift.y;
                    for (const beat of bar.beats) {
                        move(beat.visualBounds, beat.realBounds, ...(beat.notes ?? []).map(note => note.noteHeadBounds));
                        beat.onNotesX += shift.x;
                    }
                }
            }
        }
    }

    /**
     * Die Notenzeile an einer Stelle. alphaTabs eigene Suche geht davon aus, dass die Zeilen
     * untereinander stehen, und findet auf nebeneinander liegenden Seiten nichts.
     */
    systemAt(lookup: rendering.BoundsLookup, { x, y }: Point): rendering.StaffSystemBounds | null {
        const { width } = this.format;
        return (
            lookup.staffSystems.find(({ bars, realBounds }) => {
                const left = this.shifts.get(bars[0]?.index ?? -1)?.x ?? 0;
                return x >= left && x <= left + width && y >= realBounds.y && y <= realBounds.y + realBounds.h;
            }) ?? null
        );
    }
}
