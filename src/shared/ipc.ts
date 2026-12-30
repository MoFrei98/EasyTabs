/** Datentypen, die Haupt- und Renderer-Prozess gemeinsam benutzen. */

export interface OpenedFile {
    path: string;
    name: string;
    bytes: Uint8Array;
}

export interface SavedFile {
    path: string;
    name: string;
    /** Pfad der Sicherungskopie, falls beim Überschreiben eine angelegt wurde. */
    backupPath: string | null;
}

export interface RecentFile {
    path: string;
    name: string;
    folder: string;
}

export type DiscardChoice = 'save' | 'discard' | 'cancel';

export type MenuCommand =
    | 'new'
    | 'open'
    | 'show-recent'
    | 'save'
    | 'save-as'
    | 'save-and-close'
    | 'undo'
    | 'redo'
    | 'cut'
    | 'copy'
    | 'paste'
    | 'select-all'
    | 'insert-bar'
    | 'delete-bar'
    | 'repeat-start'
    | 'repeat-end'
    | 'shuffle-8'
    | 'shuffle-16'
    | 'toggle-triplets'
    | 'triplet'
    | 'rest'
    | 'delete'
    | 'play-pause'
    | 'go-start'
    | 'go-end'
    | 'toggle-pages'
    | 'toggle-notation'
    | 'toggle-palette'
    | 'toggle-inspector'
    | 'toggle-tracks'
    | 'help';

export interface EasyTabsBridge {
    openFile(): Promise<OpenedFile | null>;
    /** Öffnet eine Datei aus der Liste der zuletzt geöffneten, ohne Dialog. */
    openRecent(path: string): Promise<OpenedFile>;
    recentFiles(): Promise<RecentFile[]>;
    /** Meldet, dass eine Datei lesbar war und jetzt im Fenster steht. */
    rememberFile(path: string): void;
    clearRecentFiles(): void;
    /** Schreibt in eine Datei, die vorher über einen Dialog gewählt wurde. */
    saveFile(path: string, bytes: Uint8Array): Promise<SavedFile>;
    saveFileAs(suggestedName: string, bytes: Uint8Array): Promise<SavedFile | null>;
    confirmDiscard(): Promise<DiscardChoice>;
    setDocumentState(state: { title: string; dirty: boolean }): void;
    closeWindow(): void;
    onMenuCommand(listener: (command: MenuCommand) => void): void;
    onOpenRecent(listener: (path: string) => void): void;
}
