import { button, el } from './dom';

export interface MenuItem { readonly label: string; readonly run: () => void }

/** A ring of large buttons around a hand or the mouse. */
export class RadialMenu {
  readonly root = el('div', 'radial');
  private closedAt = 0;

  constructor() {
    this.root.hidden = true;
    this.root.setAttribute('role', 'menu');
    this.root.addEventListener('pointerdown', (event) => { if (event.target === this.root) this.close(); });
    this.root.addEventListener('click', (event) => { if (event.target === this.root) this.close(); });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(title: string, items: readonly MenuItem[], x: number, y: number): void {
    if (performance.now() - this.closedAt < 400) return;
    const rx = 168, ry = 132;
    const cx = Math.min(window.innerWidth - rx - 80, Math.max(rx + 80, x));
    const cy = Math.min(window.innerHeight - ry - 96, Math.max(ry + 92, y));
    const middle = button(title, 'Close the menu', () => this.close());
    middle.classList.add('radial-middle');
    const nodes = items.map((item, i) => {
      const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2;
      const node = button(item.label, item.label, () => { this.close(); item.run(); });
      node.setAttribute('role', 'menuitem');
      node.style.left = `${cx + Math.cos(angle) * rx}px`;
      node.style.top = `${cy + Math.sin(angle) * ry}px`;
      return node;
    });
    middle.style.left = `${cx}px`;
    middle.style.top = `${cy}px`;
    this.root.replaceChildren(middle, ...nodes);
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
    this.closedAt = performance.now();
  }
}
