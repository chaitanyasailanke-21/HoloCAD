import { button, el } from './dom';

export type Dock = 'left' | 'right' | 'float';
export type Zone = 'title' | 'body' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

interface Layout { x: number; y: number; w: number; h: number; angle: number; dock: Dock; open: boolean; small: boolean }

export interface PanelOptions { id: string; title: string; dock?: Dock; width?: number; height?: number; open?: boolean; content: HTMLElement; onShow?: () => void }

const MIN_W = 260;
const MIN_H = 160;
const KEY = 'holocad.panels.v1';
const ZONES: readonly Zone[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** A window that can be docked at a side or float, move, resize, turn and shrink. */
export class Panel {
  readonly root = el('section', 'panel');
  readonly body: HTMLElement;
  readonly id: string;
  readonly title: string;
  readonly layout: Layout;
  readonly onShow: (() => void) | undefined;
  private readonly smallButton: HTMLButtonElement;
  private readonly dockButton: HTMLButtonElement;

  constructor(options: PanelOptions, private readonly manager: PanelManager, saved?: Partial<Layout>) {
    this.id = options.id;
    this.title = options.title;
    this.onShow = options.onShow;
    this.body = el('div', 'panel-body', '', options.content);
    this.body.dataset.zone = 'body';
    this.root.dataset.panel = options.id;
    this.root.setAttribute('aria-label', options.title);
    const bar = el('header', 'panel-bar', '', el('h2', '', options.title));
    bar.dataset.zone = 'title';
    this.smallButton = button('–', `Shrink ${options.title}`, () => this.manager.toggleSmall(this));
    this.dockButton = button('Dock', `Dock or float ${options.title}`, () => this.manager.toggleDock(this));
    bar.append(this.dockButton, this.smallButton, button('×', `Close ${options.title}`, () => this.manager.close(this.id)));
    this.root.append(bar, this.body, ...ZONES.map((zone) => {
      const edge = el('div', `edge edge-${zone}`);
      edge.dataset.zone = zone;
      return edge;
    }));
    this.layout = {
      x: 340, y: 110, w: options.width ?? 420, h: options.height ?? 420, angle: 0, dock: options.dock ?? 'float', open: options.open ?? false, small: false, ...saved,
    };
  }

  render(): void {
    const { x, y, w, h, angle, dock, open, small } = this.layout;
    this.root.hidden = !open;
    this.root.classList.toggle('floating', dock === 'float');
    this.root.classList.toggle('small', small && dock === 'float');
    this.dockButton.textContent = dock === 'float' ? 'Dock' : 'Float';
    this.smallButton.textContent = small ? '+' : '–';
    this.smallButton.hidden = dock !== 'float';
    Object.assign(this.root.style, dock === 'float'
      ? { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: small ? 'auto' : `${h}px`, transform: angle ? `rotate(${angle}deg)` : '' }
      : { left: '', top: '', width: '', height: '', transform: '' });
  }
}

/** One continuous drag of a panel by its title, edge or corner. */
export interface PanelDrag { move(x: number, y: number): void; end(x: number, y: number): void }

export class PanelManager {
  readonly left = el('aside', 'dock dock-left');
  readonly right = el('aside', 'dock dock-right');
  readonly floating = el('div', 'float-layer');
  private readonly tabs = { left: el('div', 'dock-tabs'), right: el('div', 'dock-tabs') };
  private readonly panels = new Map<string, Panel>();
  private readonly front: Record<'left' | 'right', string> = { left: '', right: '' };
  private readonly saved: Record<string, Partial<Layout>>;
  private depth = 10;

  constructor(private readonly onLayout: () => void) {
    this.left.append(this.tabs.left);
    this.right.append(this.tabs.right);
    try {
      this.saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<Layout>>;
    } catch {
      this.saved = {};
    }
    for (const side of [this.left, this.right, this.floating]) side.addEventListener('pointerdown', this.press);
    window.addEventListener('resize', () => this.panels.forEach((panel) => this.keepInside(panel)));
  }

  add(options: PanelOptions): Panel {
    const panel = new Panel(options, this, this.saved[options.id]);
    this.panels.set(panel.id, panel);
    this.place(panel);
    return panel;
  }

  get(id: string): Panel | undefined {
    return this.panels.get(id);
  }

  isOpen(id: string): boolean {
    const panel = this.panels.get(id);
    return !!panel?.layout.open && (panel.layout.dock === 'float' || this.front[panel.layout.dock] === id);
  }

  open(id: string): void {
    const panel = this.panels.get(id);
    if (!panel) return;
    if (!panel.layout.open && panel.layout.dock === 'float') this.findRoom(panel);
    panel.layout.open = true;
    panel.layout.small = false;
    if (panel.layout.dock !== 'float') this.front[panel.layout.dock] = id;
    this.place(panel);
    this.raise(panel);
    panel.onShow?.();
  }

  close(id: string): void {
    const panel = this.panels.get(id);
    if (!panel) return;
    panel.layout.open = false;
    this.place(panel);
  }

  toggle(id: string): void {
    if (this.isOpen(id)) this.close(id);
    else this.open(id);
  }

  toggleSmall(panel: Panel): void {
    panel.layout.small = !panel.layout.small;
    this.place(panel);
  }

  toggleDock(panel: Panel): void {
    if (panel.layout.dock === 'float') this.dock(panel, panel.layout.x + panel.layout.w / 2 < window.innerWidth / 2 ? 'left' : 'right');
    else {
      const box = panel.root.getBoundingClientRect();
      Object.assign(panel.layout, { dock: 'float', x: Math.min(Math.max(box.left, 340), window.innerWidth - 480), y: 110, angle: 0 });
      this.place(panel);
      this.raise(panel);
    }
  }

  dock(panel: Panel, side: 'left' | 'right'): void {
    Object.assign(panel.layout, { dock: side, small: false, angle: 0 });
    this.front[side] = panel.id;
    this.place(panel);
  }

  raise(panel: Panel): void {
    if (panel.layout.dock === 'float') panel.root.style.zIndex = String(++this.depth);
  }

  /** What part of which panel is under a screen point. */
  at(x: number, y: number): { panel: Panel; zone: Zone } | null {
    const under = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-zone]');
    const panel = this.panels.get(under?.closest<HTMLElement>('[data-panel]')?.dataset.panel ?? '');
    return under && panel ? { panel, zone: under.dataset.zone as Zone } : null;
  }

  /** Starts moving or resizing. Positions are screen pixels. */
  drag(panel: Panel, zone: Zone, startX: number, startY: number): PanelDrag {
    this.raise(panel);
    const { layout } = panel;
    if (layout.dock !== 'float' && zone === 'title') {
      // Pulling a docked panel out keeps it under the pointer.
      let out = false;
      let inner: PanelDrag | null = null;
      return {
        move: (x, y) => {
          if (!out && Math.hypot(x - startX, y - startY) < 24) return;
          if (!out) {
            out = true;
            Object.assign(layout, { dock: 'float', angle: 0, x: x - layout.w / 2, y: y - 28 });
            this.place(panel);
            inner = this.drag(panel, 'title', x, y);
          }
          inner?.move(x, y);
        },
        end: (x, y) => inner?.end(x, y),
      };
    }
    const start = { ...layout };
    const turn = (layout.angle * Math.PI) / 180;
    return {
      move: (x, y) => {
        const dx = x - startX;
        const dy = y - startY;
        if (zone === 'title' || layout.dock !== 'float') {
          layout.x = start.x + dx;
          layout.y = start.y + dy;
        } else {
          // Edges follow the pointer even when the panel is turned.
          const u = dx * Math.cos(turn) + dy * Math.sin(turn);
          const v = -dx * Math.sin(turn) + dy * Math.cos(turn);
          const w = Math.max(MIN_W, start.w + (zone.includes('e') ? u : zone.includes('w') ? -u : 0));
          const h = Math.max(MIN_H, start.h + (zone.includes('s') ? v : zone.includes('n') ? -v : 0));
          const shiftU = ((w - start.w) / 2) * (zone.includes('w') ? -1 : 1) * (/[ew]/.test(zone) ? 1 : 0);
          const shiftV = ((h - start.h) / 2) * (zone.includes('n') ? -1 : 1) * (/[ns]/.test(zone) ? 1 : 0);
          const cx = start.x + start.w / 2 + shiftU * Math.cos(turn) - shiftV * Math.sin(turn);
          const cy = start.y + start.h / 2 + shiftU * Math.sin(turn) + shiftV * Math.cos(turn);
          Object.assign(layout, { w, h, x: cx - w / 2, y: cy - h / 2 });
        }
        panel.render();
      },
      end: (x) => {
        if (zone === 'title' && x < 24) this.dock(panel, 'left');
        else if (zone === 'title' && x > window.innerWidth - 24) this.dock(panel, 'right');
        else this.keepInside(panel);
        this.save();
      },
    };
  }

  /** Two hands on one panel: move, resize and turn together. */
  twoHandDrag(panel: Panel): { update(factor: number, degrees: number, dx: number, dy: number): void; end(): void } | null {
    if (panel.layout.dock !== 'float') return null;
    const start = { ...panel.layout };
    this.raise(panel);
    return {
      update: (factor, degrees, dx, dy) => {
        const w = Math.max(MIN_W, start.w * factor);
        const h = Math.max(MIN_H, start.h * factor);
        Object.assign(panel.layout, { w, h, x: start.x + (start.w - w) / 2 + dx, y: start.y + (start.h - h) / 2 + dy, angle: Math.max(-60, Math.min(60, start.angle + degrees)) });
        panel.render();
      },
      end: () => {
        if (Math.abs(panel.layout.angle) < 4) panel.layout.angle = 0;
        this.keepInside(panel);
        this.save();
      },
    };
  }

  /** Puts every panel back where it began. */
  resetLayout(): void {
    localStorage.removeItem(KEY);
    location.reload();
  }

  private place(panel: Panel): void {
    const { dock } = panel.layout;
    const home = dock === 'left' ? this.left : dock === 'right' ? this.right : this.floating;
    if (panel.root.parentElement !== home) home.append(panel.root);
    panel.render();
    if (dock === 'float') this.keepInside(panel);
    this.refreshDocks();
    this.save();
  }

  private refreshDocks(): void {
    for (const side of ['left', 'right'] as const) {
      const here = [...this.panels.values()].filter((panel) => panel.layout.dock === side && panel.layout.open);
      if (!here.some((panel) => panel.id === this.front[side])) this.front[side] = here[0]?.id ?? '';
      for (const panel of here) panel.root.hidden = panel.id !== this.front[side];
      this.tabs[side].hidden = here.length < 2;
      this.tabs[side].replaceChildren(...here.map((panel) => {
        const tab = button(panel.title, `Show ${panel.title}`, () => this.open(panel.id));
        tab.setAttribute('aria-pressed', String(panel.id === this.front[side]));
        return tab;
      }));
      this[side].hidden = here.length === 0;
    }
    this.onLayout();
  }

  /** Moves a panel that is about to open to where it covers the least of the others. */
  private findRoom(panel: Panel): void {
    const others = [...this.panels.values()].filter((other) => other !== panel && other.layout.open && !other.layout.small && other.layout.dock === 'float').map((other) => other.layout);
    if (!others.length) return;
    const { w, h } = panel.layout;
    const covered = (x: number, y: number): number => others.reduce((sum, o) => sum + Math.max(0, Math.min(x + w, o.x + o.w) - Math.max(x, o.x)) * Math.max(0, Math.min(y + h, o.y + o.h) - Math.max(y, o.y)), 0);
    if (covered(panel.layout.x, panel.layout.y) < w * h * 0.1) return;
    const left = this.left.hidden ? 12 : this.left.offsetWidth + 12;
    const right = Math.max(left, window.innerWidth - w - 12);
    const bottom = Math.max(72, window.innerHeight - h - 72);
    let best = Infinity;
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j <= 4; j++) {
        const x = left + ((right - left) * i) / 8;
        const y = 72 + ((bottom - 72) * j) / 4;
        const area = covered(x, y);
        if (area < best) {
          best = area;
          Object.assign(panel.layout, { x, y });
        }
      }
    }
  }

  private keepInside(panel: Panel): void {
    const { layout } = panel;
    if (layout.dock !== 'float') return;
    layout.w = Math.min(layout.w, window.innerWidth - 16);
    layout.h = Math.min(layout.h, window.innerHeight - 80);
    layout.x = Math.min(Math.max(layout.x, 60 - layout.w), window.innerWidth - 60);
    layout.y = Math.min(Math.max(layout.y, 64), window.innerHeight - 64);
    panel.render();
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...this.panels].map(([id, panel]) => [id, panel.layout]))));
    } catch {
      // Without storage the layout simply starts fresh next time.
    }
  }

  private press = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const zone = target.closest<HTMLElement>('[data-zone]')?.dataset.zone as Zone | undefined;
    const panel = this.panels.get(target.closest<HTMLElement>('[data-panel]')?.dataset.panel ?? '');
    if (!panel) return;
    this.raise(panel);
    if (!zone || zone === 'body' || target.closest('button, input, select, textarea, a')) return;
    const drag = this.drag(panel, zone, event.clientX, event.clientY);
    const move = (e: PointerEvent): void => drag.move(e.clientX, e.clientY);
    const up = (e: PointerEvent): void => {
      drag.end(e.clientX, e.clientY);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    event.preventDefault();
  };
}
