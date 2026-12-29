import type { WorkspaceId } from '../core/model';
import type { SavedPart } from '../projects/library';
import { partDef, PARTS, searchParts } from '../parts/registry';
import type { PartDef } from '../parts/types';
import type { Studio } from '../studio/studio';
import type { Files } from '../studio/files';
import { button, el } from './dom';

/** Searchable parts, with recent and self-made ones on top. */
export class LibraryPanel {
  readonly root = el('div', 'library');
  private readonly search = el('input');
  private readonly chips = el('div', 'chips');
  private readonly list = el('div', 'list');
  private category = '';
  private saved: SavedPart[] = [];
  private workspace: WorkspaceId | null = null;

  constructor(private readonly studio: Studio, private readonly files: Files, private readonly recent: string[], private readonly used: () => void) {
    this.search.type = 'search';
    this.search.placeholder = 'Search all parts';
    this.search.setAttribute('aria-label', 'Search parts');
    this.search.addEventListener('input', () => this.render());
    this.search.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') this.search.blur();
      if (event.key === 'Enter') this.list.querySelector('button')?.click();
    });
    this.root.append(this.search, this.chips, this.list);
    studio.store.onProject((project) => {
      if (project.workspace === this.workspace) return;
      this.workspace = project.workspace;
      this.category = '';
      this.render();
    });
    this.workspace = studio.project.workspace;
    this.render();
    void this.loadSaved();
  }

  focus(): void {
    this.search.focus();
  }

  async loadSaved(): Promise<void> {
    this.saved = await this.files.library.savedParts().catch(() => []);
    this.render();
  }

  private render(): void {
    const query = this.search.value.trim();
    const { workspace } = this;
    const here = PARTS.filter((part) => part.type !== 'solid' && part.workspaces.includes(workspace!));
    // Parts made for this workspace come before the general shapes.
    const special = (part: PartDef): number => (part.workspaces.length === 1 ? 0 : 1);
    const categories = [...new Set([...here].sort((a, b) => (workspace === 'machine' ? 0 : special(a) - special(b))).map((part) => part.category))];
    const names = [...(this.recent.length ? ['Recent'] : []), ...categories, ...(this.saved.length ? ['Saved'] : [])];
    this.category = names.includes(this.category) ? this.category : categories[0];
    this.chips.hidden = query !== '';
    this.chips.replaceChildren(...names.map((name) => {
      const chip = button(name, `Show ${name}`, () => {
        this.category = name;
        this.render();
        this.list.parentElement?.parentElement?.scrollTo({ top: 0 });
      });
      chip.setAttribute('aria-pressed', String(name === this.category));
      return chip;
    }));
    if (!query && this.category === 'Saved') {
      this.list.replaceChildren(...this.saved.map((part) => el('div', 'item-row', '',
        this.item(part.name, `${part.entities.length} ${part.entities.length === 1 ? 'part' : 'parts'}`, () => this.studio.insertSaved(part.name, part.entities)),
        button('Delete', `Delete saved part ${part.name}`, () => void this.removeSaved(part)))));
      return;
    }
    const parts = query ? searchParts(query, null).filter((part) => part.type !== 'solid')
      : this.category === 'Recent' ? this.recent.map((type) => partDef(type)).filter((part): part is PartDef => !!part) : here.filter((part) => part.category === this.category);
    this.list.replaceChildren(...parts.map((part) => this.item(part.name, query ? part.category : this.describe(part), () => this.add(part))));
    if (!parts.length) this.list.replaceChildren(el('p', 'empty', `No part matches "${query}". Try a simpler word, such as "motor" or "sensor".`));
  }

  private describe(part: PartDef): string {
    if (part.pins) return `${part.pins(Object.fromEntries(part.params.map((param) => [param.key, param.default]))).length} pins`;
    return part.params.slice(0, 3).map((param) => param.label).join(', ');
  }

  private item(name: string, detail: string, add: () => void): HTMLButtonElement {
    const node = button('', `Add ${name}`, add);
    node.className = 'item';
    node.setAttribute('aria-label', `Add ${name}`);
    node.append(el('span', '', name), el('small', '', detail));
    return node;
  }

  private add(part: PartDef): void {
    if (!this.studio.addPart(part.type).length) return;
    const at = this.recent.indexOf(part.type);
    if (at >= 0) this.recent.splice(at, 1);
    this.recent.unshift(part.type);
    this.recent.length = Math.min(this.recent.length, 12);
    this.used();
  }

  private async removeSaved(part: SavedPart): Promise<void> {
    if (!(await this.studio.confirm(`Delete the saved part "${part.name}"? This cannot be undone.`, 'Delete'))) return;
    await this.files.library.removePart(part.id);
    await this.loadSaved();
  }
}
