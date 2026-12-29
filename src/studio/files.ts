import { bomCsv, connectionsCsv, kicadNetlist, pinMapCsv } from '../circuits/reports';
import { schematicSvg } from '../circuits/schematic';
import { toSpice } from '../circuits/spice';
import { createProject, newId, type Project, type WorkspaceId } from '../core/model';
import { exportModel, type ModelFormat } from '../exporters/models';
import { planSvg } from '../exporters/plan';
import { measurementReport } from '../exporters/report';
import { ProjectLibrary } from '../projects/library';
import { parseProjectFile } from '../projects/schema';
import { TEMPLATES } from '../projects/templates';
import type { Measurement } from '../tools/measureTool';
import type { Studio } from './studio';

export interface ExportKind { readonly id: string; readonly name: string; readonly detail: string; readonly group: '3D model' | 'Electronics' | 'Documents'; readonly words: string }

export const EXPORTS: readonly ExportKind[] = [
  { id: 'glb', name: 'GLB', detail: '3D model with colours, one file', group: '3D model', words: 'glb' },
  { id: 'gltf', name: 'glTF', detail: '3D model as readable text', group: '3D model', words: 'gltf' },
  { id: 'stl', name: 'STL', detail: 'For 3D printing. Joined, watertight, in mm', group: '3D model', words: 'stl' },
  { id: 'obj', name: 'OBJ', detail: 'Plain shapes, in mm', group: '3D model', words: 'obj' },
  { id: 'ply', name: 'PLY', detail: 'Shapes with colours, in mm', group: '3D model', words: 'ply' },
  { id: 'bom', name: 'Parts list', detail: 'Bill of materials, CSV', group: 'Documents', words: 'bom bill of materials' },
  { id: 'report', name: 'Measurement report', detail: 'Sizes, volume and estimated mass, CSV', group: 'Documents', words: 'report measurement' },
  { id: 'plan', name: 'Floor plan', detail: '2D plan of this floor, SVG', group: 'Documents', words: 'plan' },
  { id: 'json', name: 'Project file', detail: 'Everything, to open in HoloCAD again', group: 'Documents', words: 'json' },
  { id: 'pins', name: 'Pin table', detail: 'What every pin connects to, CSV', group: 'Electronics', words: 'pin map' },
  { id: 'connections', name: 'Connection list', detail: 'One row per wire, CSV', group: 'Electronics', words: 'connection connections' },
  { id: 'schematic', name: 'Schematic', detail: 'Drawing, SVG', group: 'Electronics', words: 'schematic' },
  { id: 'kicad', name: 'KiCad netlist', detail: 'Not tested in KiCad itself', group: 'Electronics', words: 'kicad netlist' },
  { id: 'spice', name: 'SPICE netlist', detail: 'For ngspice', group: 'Electronics', words: 'spice' },
];

const fileName = (project: Project): string => project.name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'project';

function download(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Saving, opening, autosave and exports. Methods return null, or the reason they failed. */
export class Files {
  readonly library = new ProjectLibrary();
  onState: (() => void) | null = null;
  private saved: Project;
  private timer = 0;

  constructor(private readonly studio: Studio, private readonly measurements: () => readonly Measurement[]) {
    this.saved = studio.project;
    studio.store.onProject((project) => {
      if (project !== this.saved && !studio.store.previewing) {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.autosave(), 1200);
      }
      this.onState?.();
    });
  }

  get unsaved(): boolean {
    return this.studio.store.committed !== this.saved;
  }

  private autosave(): void {
    if (!this.unsaved) return;
    this.library.keepRecovery(this.studio.store.committed).catch(() => this.studio.say('Autosave is not working in this browser. Use Save or export a project file.', 'warn'));
  }

  /** Reopens work that was not saved before the page closed. */
  async recover(): Promise<boolean> {
    try {
      const found = await this.library.recovery();
      if (!found || found.project.entities.length === 0) return false;
      this.studio.floor = 0;
      this.studio.store.load(found.project);
      this.saved = createProject();
      this.onState?.();
      return true;
    } catch {
      return false;
    }
  }

  private open(project: Project, saved: boolean, warnings: readonly string[] = []): void {
    this.studio.floor = 0;
    this.studio.setExplode(0);
    this.studio.setSection({ on: false });
    this.studio.setFloorFilter(null);
    if (saved) this.saved = project;
    this.studio.store.load(project);
    if (!saved) this.saved = createProject();
    else this.saved = this.studio.project;
    if (project.entities.length) this.studio.focus([]);
    this.onState?.();
    if (warnings.length) this.studio.say(`Opened with ${warnings.length} problems. ${warnings[0]}`, 'warn');
  }

  private async mayLeave(): Promise<boolean> {
    return !this.unsaved || this.studio.project.entities.length === 0 || this.studio.confirm(`"${this.studio.project.name}" has unsaved changes. Leave it without saving?`, 'Leave');
  }

  async save(name?: string): Promise<string | null> {
    try {
      const { project } = this.studio;
      const copy = name ? { ...project, id: newId('p'), name } : project;
      await this.library.save(copy);
      if (name) {
        this.studio.store.load(copy);
        this.saved = this.studio.project;
      } else this.saved = project;
      window.clearTimeout(this.timer);
      this.onState?.();
      this.studio.say(`Saved "${copy.name}" on this computer.`);
      return null;
    } catch (error) {
      return this.fail(error);
    }
  }

  async newProject(workspace: WorkspaceId = this.studio.project.workspace): Promise<string | null> {
    if (!(await this.mayLeave())) return 'Kept the current project.';
    const project = createProject('Untitled project', workspace);
    this.open(project, true);
    void this.library.clearRecovery().catch(() => {});
    return null;
  }

  async openSaved(id: string): Promise<string | null> {
    if (!(await this.mayLeave())) return 'Kept the current project.';
    try {
      const { project, warnings } = await this.library.load(id);
      this.open(project, true, warnings);
      return null;
    } catch (error) {
      return this.fail(error);
    }
  }

  async openTemplate(id: string): Promise<string | null> {
    const template = TEMPLATES.find((item) => item.id === id);
    if (!template) return 'There is no template with that name.';
    if (!(await this.mayLeave())) return 'Kept the current project.';
    this.open(template.build(), false);
    return null;
  }

  async importFile(file: File): Promise<string | null> {
    if (!(await this.mayLeave())) return 'Kept the current project.';
    try {
      if (file.size > 100e6) throw new Error('This file is too large to be a HoloCAD project.');
      const { project, warnings } = parseProjectFile(await file.text());
      this.open(project, false, warnings);
      return null;
    } catch (error) {
      return this.fail(error);
    }
  }

  /** Makes one export and downloads it. */
  async exportAs(format: string): Promise<string | null> {
    const kind = EXPORTS.find((item) => item.id === format || item.words.includes(format));
    if (!kind) return `HoloCAD cannot export "${format}".`;
    const { project, floor } = this.studio;
    const name = fileName(project);
    const csv = (label: string, text: string): void => download(`${name}-${label}.csv`, `\ufeff${text}`, 'text/csv');
    try {
      let note = '';
      switch (kind.id) {
        case 'glb': case 'gltf': case 'stl': case 'obj': case 'ply': {
          const file = await exportModel(project, kind.id as ModelFormat);
          download(`${name}.${kind.id}`, file.bytes, 'application/octet-stream');
          note = file.note;
          break;
        }
        case 'json': download(`${name}.holocad.json`, JSON.stringify(project), 'application/json'); break;
        case 'bom': csv('parts', bomCsv(project)); break;
        case 'pins': csv('pins', pinMapCsv(project)); break;
        case 'connections': csv('connections', connectionsCsv(project)); break;
        case 'report': csv('measurements', await measurementReport(project, this.measurements())); break;
        case 'schematic': download(`${name}-schematic.svg`, schematicSvg(project, new Set(), true), 'image/svg+xml'); break;
        case 'kicad': download(`${name}.net`, kicadNetlist(project), 'text/plain'); break;
        case 'spice': download(`${name}.cir`, toSpice(project).text, 'text/plain'); break;
        case 'plan': {
          const svg = planSvg(project, floor);
          if (!svg) return 'There are no walls on this floor yet.';
          download(`${name}-plan.svg`, svg, 'image/svg+xml');
          break;
        }
      }
      this.studio.say(`${kind.name} saved to your Downloads folder.${note ? ` ${note}.` : ''}`);
      return null;
    } catch (error) {
      return this.fail(error);
    }
  }

  private fail(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    this.studio.say(message, 'warn');
    return message;
  }
}
