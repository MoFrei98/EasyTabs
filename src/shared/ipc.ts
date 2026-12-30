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

/** Unterteilungen mit ihrem Notenwert: gerade, als Triolen oder gerade notiert und triolisch gespielt. */
export const SUBDIVISIONS = { straight: [4, 8, 16, 32], triplets: [4, 8, 16], shuffle: [8, 16] } as const;

export type SubdivisionCommand = {
    [Kind in keyof typeof SUBDIVISIONS]: `${Kind}-${(typeof SUBDIVISIONS)[Kind][number]}`;
}[keyof typeof SUBDIVISIONS];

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
    | SubdivisionCommand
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
    /** Schreibt in eine Datei, die vorher über einen Dialog gewählt wurde. */
    saveFile(path: string, bytes: Uint8Array): Promise<SavedFile>;
    saveFileAs(suggestedName: string, bytes: Uint8Array): Promise<SavedFile | null>;
    confirmDiscard(): Promise<DiscardChoice>;
    setDocumentState(state: { title: string; dirty: boolean }): void;
    closeWindow(): void;
    onMenuCommand(listener: (command: MenuCommand) => void): void;
}
