import { create, element } from './dom';

/** Zettel unter dem Knopf „Zuletzt geöffnet“. Klick daneben oder Esc schließt ihn. */
export class RecentPanel {
    private readonly panel = element('recent');
    private readonly list = element('recent-list');
    private readonly button = element('recent-button');

    constructor(private readonly onOpen: (path: string) => void) {
        this.panel.addEventListener('toggle', event => {
            if ((event as ToggleEvent).newState === 'open') {
                void this.fill();
            }
        });
        this.panel.addEventListener('keydown', event => this.moveFocus(event));
        element('recent-clear').addEventListener('click', () => {
            window.easyTabs.clearRecentFiles();
            this.panel.hidePopover();
        });
    }

    get isOpen(): boolean {
        return this.panel.matches(':popover-open');
    }

    toggle(): void {
        this.panel.togglePopover();
    }

    private async fill(): Promise<void> {
        const { left, bottom } = this.button.getBoundingClientRect();
        this.panel.style.left = `${left}px`;
        this.panel.style.top = `${bottom + 10}px`;

        const files = await window.easyTabs.recentFiles();
        this.list.replaceChildren(
            ...files.map(({ path, name, folder }) => {
                const entry = create(
                    'button',
                    { type: 'button', title: path },
                    create('span', { className: 'recent-name' }, name),
                    create('span', { className: 'recent-folder' }, create('bdi', {}, folder))
                );
                entry.addEventListener('click', () => {
                    this.panel.hidePopover();
                    this.onOpen(path);
                });
                return entry;
            })
        );
        element('recent-empty').hidden = files.length > 0;
        element('recent-clear').hidden = files.length === 0;
        this.list.querySelector('button')?.focus();
    }

    private moveFocus(event: KeyboardEvent): void {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        const entries = [...this.list.querySelectorAll('button')];
        if (step === 0 || entries.length === 0) {
            return;
        }
        event.preventDefault();
        const current = entries.findIndex(entry => entry === document.activeElement);
        entries[(current + step + entries.length) % entries.length]!.focus();
    }
}
