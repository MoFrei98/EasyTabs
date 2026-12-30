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

export type DiscardChoice = 'save' | 'discard' | 'cancel';

export type MenuCommand =
    | 'new'
    | 'open'
    | 'save'
    | 'save-as'
    | 'save-and-close'
    | 'undo'
    | 'redo'
    | 'select-all'
    | 'insert-bar'
    | 'delete-bar'
    | 'repeat-start'
    | 'repeat-end'
    | 'triplet'
    | 'triplet-lock'
    | 'play-pause'
    | 'go-start'
    | 'previous-bar'
    | 'next-bar'
    | 'go-end'
    | 'toggle-notation'
    | 'toggle-palette'
    | 'toggle-inspector'
    | 'toggle-tracks'
    | 'help';

export interface EasyTabsBridge {
    openFile(): Promise<OpenedFile | null>;
    /** Schreibt in eine Datei, die vorher über einen Dialog gewählt wurde. */
    saveFile(path: string, bytes: Uint8Array): Promise<SavedFile>;
    saveFileAs(suggestedName: string, bytes: Uint8Array): Promise<SavedFile | null>;
    confirmDiscard(): Promise<DiscardChoice>;
    setDocumentState(state: { title: string; dirty: boolean }): void;
    closeWindow(): void;
    onMenuCommand(listener: (command: MenuCommand) => void): void;
}
