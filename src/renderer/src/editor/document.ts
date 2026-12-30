import { model, type Settings } from '@coderline/alphatab';

type Snapshot = Map<string, unknown>;

interface HistoryEntry<TCursor> {
    snapshot: Snapshot;
    /** Cursor vor der Änderung, die zu diesem Stand geführt hat. */
    cursorBefore: TCursor;
}

const MAX_HISTORY = 200;

/**
 * Hält den Tab und seinen Verlauf. Nach jeder Änderung wird das Modell aus einem
 * Schnappschuss neu aufgebaut. So berechnet alphaTab alle Querverweise (Triolengruppen,
 * Bindungen, Slides) frisch, und Rückgängig ist einfach der vorige Schnappschuss.
 */
export class TabDocument<TCursor> {
    score: model.Score;
    private history: HistoryEntry<TCursor>[];
    private position = 0;
    private savedSnapshot: Snapshot | null;

    constructor(
        score: model.Score,
        cursor: TCursor,
        private readonly settings: Settings
    ) {
        const snapshot = takeSnapshot(score);
        this.score = this.restore(snapshot);
        this.history = [{ snapshot, cursorBefore: cursor }];
        this.savedSnapshot = snapshot;
    }

    get isDirty(): boolean {
        return this.current.snapshot !== this.savedSnapshot;
    }

    get canUndo(): boolean {
        return this.position > 0;
    }

    get canRedo(): boolean {
        return this.position < this.history.length - 1;
    }

    private get current(): HistoryEntry<TCursor> {
        return this.history[this.position]!;
    }

    /** Merkt sich den jetzigen Stand. Jeder Aufruf des Ergebnisses liefert davon einen eigenen Abzug. */
    remember(): () => model.Score {
        const { snapshot } = this.current;
        return () => this.restore(snapshot);
    }

    /** Die gespeicherten Takte einer Spur. Ein unveränderter Takt bleibt über alle Schritte hinweg dasselbe Objekt. */
    storedBars(track: number, from: number, to: number): readonly unknown[] {
        const tracks = (this.current.snapshot.get('tracks') ?? []) as Snapshot[];
        const staff = ((tracks[track]?.get('staves') ?? []) as Snapshot[])[0];
        return ((staff?.get('bars') ?? []) as Snapshot[]).slice(from, to + 1);
    }

    markSaved(): void {
        this.savedSnapshot = this.current.snapshot;
    }

    /**
     * Übernimmt die Änderungen an `score` in den Verlauf.
     * @param changedBars Takte, deren Inhalt sich geändert hat. Alle übrigen teilen sich den Speicher mit dem vorigen Stand.
     * @param amend Ersetzt den letzten Verlaufsschritt, statt einen neuen anzulegen.
     */
    commit(cursorBefore: TCursor, changedBars: ReadonlySet<number>, amend = false): void {
        const snapshot = takeSnapshot(this.score);
        shareUnchangedBars(this.current.snapshot, snapshot, changedBars);
        this.score = this.restore(snapshot);

        if (amend && this.position > 0) {
            this.history = [
                ...this.history.slice(0, this.position),
                { snapshot, cursorBefore: this.current.cursorBefore }
            ];
            return;
        }
        this.history = [...this.history.slice(0, this.position + 1), { snapshot, cursorBefore }].slice(-MAX_HISTORY);
        this.position = this.history.length - 1;
    }

    /** Verwirft Änderungen an `score`, die noch nicht übernommen wurden. */
    rollback(): void {
        this.score = this.restore(this.current.snapshot);
    }

    undo(): TCursor | null {
        if (!this.canUndo) {
            return null;
        }
        const { cursorBefore } = this.current;
        this.position--;
        this.rollback();
        return cursorBefore;
    }

    redo(): boolean {
        if (!this.canRedo) {
            return false;
        }
        this.position++;
        this.rollback();
        return true;
    }

    private restore(snapshot: Snapshot): model.Score {
        return model.JsonConverter.jsObjectToScore(snapshot, this.settings);
    }
}

function takeSnapshot(score: model.Score): Snapshot {
    const snapshot = model.JsonConverter.scoreToJsObject(score);
    if (!snapshot) {
        throw new Error('Der Tab konnte nicht gesichert werden.');
    }
    return snapshot;
}

function barLists(snapshot: Snapshot): Snapshot[][] {
    const tracks = (snapshot.get('tracks') ?? []) as Snapshot[];
    return tracks.flatMap(track =>
        ((track.get('staves') ?? []) as Snapshot[]).map(staff => (staff.get('bars') ?? []) as Snapshot[])
    );
}

/** Spart Speicher: Unveränderte Takte zeigen auf die Daten des vorigen Stands. */
function shareUnchangedBars(previous: Snapshot, next: Snapshot, changedBars: ReadonlySet<number>): void {
    const known = new Map<unknown, Snapshot>();
    for (const bar of barLists(previous).flat()) {
        known.set(bar.get('id'), bar);
    }
    for (const bars of barLists(next)) {
        bars.forEach((bar, index) => {
            const id = bar.get('id');
            const same = id === undefined || changedBars.has(index) ? undefined : known.get(id);
            if (same) {
                bars[index] = same;
            }
        });
    }
}
