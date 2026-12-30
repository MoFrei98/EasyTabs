/** Linien-Symbole der Oberfläche, gezeichnet auf 16 × 16. */
const ICONS = {
    new: 'M4 1.5h5l3 3v10H4zM9 1.5v3h3',
    open: 'M1.5 13V3.5h4l1.5 2h6V7M1.5 13l2-6h11l-2 6z',
    recent: 'M8 2a6 6 0 1 0 .01 0M8 4.5V8l2.5 2',
    save: 'M2.5 2.5h9l2 2v9h-11zM5 2.5v4h5v-4M4.5 13.5v-4h7v4',
    undo: 'M6 3 2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7',
    redo: 'M10 3l3.5 3.5L10 10M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9',
    palette: 'M1.5 2.5h13v11h-13zM5.5 2.5v11M2.5 5h2M2.5 7.5h2',
    tracks: 'M1.5 2.5h13v11h-13zM1.5 9.5h13M3 11.5h4',
    inspector: 'M1.5 2.5h13v11h-13zM10.5 2.5v11M11.5 5h2M11.5 7.5h2',
    delete: 'M5.5 3.5h9v9h-9L1.5 8zM8 6l4 4M12 6l-4 4',
    pages: 'M1.5 2.5h6v11h-6zM8.5 2.5h6v11h-6zM3 5h3M3 7.5h3M10 5h3M10 7.5h3',
    metronome: 'M6 2h4l2.5 12h-9zM4 10.5h8M8 10.5 12.5 4',
    mute: 'M2 6v4h2.5L8 13V3L4.5 6zM10.5 6l4 4M14.5 6l-4 4',
    solo: 'M2.5 11V8a5.5 5.5 0 0 1 11 0v3M2.5 9.5h2v4h-2zM11.5 9.5h2v4h-2z',
    help: 'M5.5 6a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .8-1 1.7M8 12.5v.5'
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg as SVGSVGElement;
}
