export function element<T extends HTMLElement = HTMLElement>(id: string): T {
    const found = document.getElementById(id);
    if (!found) {
        throw new Error(`Element #${id} fehlt.`);
    }
    return found as T;
}

/** Legt ein Element mit Eigenschaften und Inhalt an. */
export function create<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    properties: Partial<HTMLElementTagNameMap[K]> = {},
    ...content: (Node | string)[]
): HTMLElementTagNameMap[K] {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...content);
    return node;
}

export function pressed(button: Element, on: boolean): void {
    button.setAttribute('aria-pressed', String(on));
}

/** Setzt einen Feldwert, aber nie in ein Feld, in dem gerade getippt wird. */
export function show(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
    if (document.activeElement !== field || field instanceof HTMLSelectElement) {
        field.value = value;
    }
}
