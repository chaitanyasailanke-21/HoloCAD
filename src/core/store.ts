import { History } from '../commands/history';
import { createProject, findEntity, type Entity, type Project } from './model';
import { reduceAll, type Operation } from './operations';

/** Holds the open project, the selection and the undo history. */
export class ProjectStore {
  readonly history = new History();
  private current: Project = createProject();
  private base: Project | null = null;
  private selected: ReadonlySet<string> = new Set();
  private readonly projectListeners = new Set<(project: Project) => void>();
  private readonly selectionListeners = new Set<(selection: ReadonlySet<string>) => void>();

  get project(): Project {
    return this.current;
  }

  get selection(): ReadonlySet<string> {
    return this.selected;
  }

  get selectedEntities(): Entity[] {
    return this.current.entities.filter((entity) => this.selected.has(entity.id));
  }

  /** The single selected entity, or null when none or several are selected. */
  get single(): Entity | null {
    if (this.selected.size !== 1) return null;
    const [id] = this.selected;
    return findEntity(this.current, id) ?? null;
  }

  onProject(listener: (project: Project) => void): void {
    this.projectListeners.add(listener);
  }

  onSelection(listener: (selection: ReadonlySet<string>) => void): void {
    this.selectionListeners.add(listener);
  }

  /** Applies operations as one undo step. Throws OperationError and changes nothing if any is refused. */
  run(label: string, ops: readonly Operation[]): void {
    if (ops.length === 0) return;
    this.cancelPreview();
    const before = this.current;
    this.set(reduceAll(before, ops));
    this.record(label, before);
  }

  /** Shows operations live, for example during a drag, without adding an undo step. */
  preview(ops: readonly Operation[]): void {
    this.base ??= this.current;
    this.set(reduceAll(this.base, ops));
  }

  get previewing(): boolean {
    return this.base !== null;
  }

  /** The project as it was before the running preview. */
  get committed(): Project {
    return this.base ?? this.current;
  }

  /** Turns the running preview into one undo step. */
  commitPreview(label: string): void {
    const before = this.base;
    this.base = null;
    if (before && before !== this.current) this.record(label, before);
  }

  cancelPreview(): void {
    const before = this.base;
    this.base = null;
    if (before) this.set(before);
  }

  /** Everything done inside `work` becomes one undo step, as for one spoken sentence. */
  async group(label: string, work: () => Promise<void>): Promise<void> {
    const start = this.history.position;
    const before = this.current;
    try {
      await work();
    } finally {
      const steps = this.history.position - start;
      if (steps > 1) {
        this.history.collapse(steps);
        this.record(label, before);
      }
    }
  }

  undo(): string | null {
    this.cancelPreview();
    return this.history.undo()?.label ?? null;
  }

  redo(): string | null {
    this.cancelPreview();
    return this.history.redo()?.label ?? null;
  }

  /** Opens another project and starts a fresh history. */
  load(project: Project): void {
    this.base = null;
    this.history.clear();
    this.select([]);
    this.set(project);
  }

  select(ids: Iterable<string>, mode: 'set' | 'add' | 'toggle' = 'set'): void {
    const next = mode === 'set' ? new Set<string>() : new Set(this.selected);
    for (const id of this.withGroups(ids)) {
      if (mode === 'toggle' && this.selected.has(id)) next.delete(id);
      else next.add(id);
    }
    if (next.size === this.selected.size && [...next].every((id) => this.selected.has(id))) return;
    this.selected = next;
    this.emitSelection();
  }

  private withGroups(ids: Iterable<string>): Set<string> {
    const wanted = new Set(ids);
    const groups = new Set<string>();
    for (const entity of this.current.entities) if (wanted.has(entity.id) && entity.group) groups.add(entity.group);
    if (groups.size) for (const e of this.current.entities) if (e.group && groups.has(e.group)) wanted.add(e.id);
    return wanted;
  }

  private record(label: string, before: Project): void {
    const after = this.current;
    this.history.record({ label, apply: () => this.set(after), revert: () => this.set(before) });
  }

  private set(project: Project): void {
    this.current = project;
    for (const id of this.selected) {
      if (!findEntity(project, id)) {
        this.selected = new Set([...this.selected].filter((other) => findEntity(project, other)));
        this.emitSelection();
        break;
      }
    }
    for (const listener of this.projectListeners) listener(project);
  }

  private emitSelection(): void {
    for (const listener of this.selectionListeners) listener(this.selected);
  }
}
