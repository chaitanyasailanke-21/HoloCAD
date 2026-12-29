import type { ProjectInfo } from '../projects/library';
import { TEMPLATES } from '../projects/templates';
import type { Files } from '../studio/files';
import type { Studio } from '../studio/studio';
import { button, el } from './dom';
import { field, section } from './fields';

/** Saved projects, templates and project files. */
export class ProjectsPanel {
  readonly root = el('div', 'projects');
  private readonly picker = el('input');

  constructor(private readonly studio: Studio, private readonly files: Files, private readonly opened: () => void) {
    this.picker.type = 'file';
    this.picker.accept = '.json,application/json';
    this.picker.hidden = true;
    this.picker.addEventListener('change', () => {
      const [file] = this.picker.files ?? [];
      this.picker.value = '';
      if (file) void files.importFile(file).then((problem) => problem === null && opened());
    });
  }

  refresh = async (): Promise<void> => {
    let saved: ProjectInfo[] = [];
    let problem = '';
    try {
      saved = await this.files.library.list();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    const { studio, files } = this;
    const act = (work: Promise<string | null | void>) => work.then((result) => { if (typeof result !== 'string') this.opened(); void this.refresh(); });
    const name = field({ key: 'name', label: 'Name', kind: 'text', default: '' }, studio.project.name, 'mm', (value) => studio.setProject({ name: String(value) }, 'Rename project'));
    this.root.replaceChildren(
      this.picker,
      section('This project', name.root, el('div', 'actions', '',
        button('Save', 'Save on this computer (Ctrl+S)', () => void files.save().then(this.refresh)), button('Save a copy', 'Save under a new name', () => void files.save(`${studio.project.name} copy`).then(this.refresh)),
        button('New', 'Start an empty project', () => void act(files.newProject())), button('Open a file', 'Open a .holocad.json file', () => this.picker.click()), button('Export', 'Save as a file', () => void files.exportAs('json')),
      )),
      section('Start from a template', ...TEMPLATES.map((template) => {
        const node = button('', `Open template ${template.name}`, () => void act(files.openTemplate(template.id)));
        node.className = 'item';
        node.append(el('span', '', template.name), el('small', '', template.summary));
        return node;
      })),
      section('Saved on this computer', ...(problem ? [el('p', 'warn', problem)] : saved.length ? saved.map((item) => this.savedRow(item, act)) : [el('p', 'dim', 'Nothing saved yet. Press Ctrl+S to keep this project.')])),
    );
  };

  private savedRow(item: ProjectInfo, act: (work: Promise<string | null | void>) => Promise<void>): HTMLElement {
    const { files, studio } = this;
    const open = button('', `Open ${item.name}`, () => void act(files.openSaved(item.id)));
    open.className = 'item';
    open.append(el('span', '', item.name), el('small', '', `${item.parts} parts, ${new Date(item.modified).toLocaleString()}`));
    const rename = el('input');
    rename.value = item.name;
    rename.setAttribute('aria-label', `New name for ${item.name}`);
    rename.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') rename.blur(); });
    rename.addEventListener('change', () => void files.library.rename(item.id, rename.value).then(this.refresh));
    const more = el('div', 'more', '', rename,
      button('Copy', `Duplicate ${item.name}`, () => void files.library.duplicate(item.id).then(this.refresh)),
      button('Delete', `Delete ${item.name}`, () => void (async () => {
        if (!(await studio.confirm(`Delete the saved project "${item.name}"? This cannot be undone.`, 'Delete'))) return;
        await files.library.remove(item.id);
        await this.refresh();
      })()));
    more.hidden = true;
    const toggle = button('More', `Rename, copy or delete ${item.name}`, () => (more.hidden = !more.hidden));
    return el('div', '', '', el('div', 'item-row', '', open, toggle), more);
  }
}
