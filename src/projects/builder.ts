import { newId, type Entity, type Params, type Project, type Vec3, type WorkspaceId } from '../core/model';
import { createProject } from '../core/model';
import { reduceAll, type Operation } from '../core/operations';
import { attachOps } from '../geometry/transforms';

/** Collects operations while working out where the next part goes. */
export class Builder {
  readonly ops: Operation[] = [];
  private state: Project;

  constructor(base: Project) {
    this.state = base;
  }

  static fresh(name: string, workspace: WorkspaceId): Builder {
    return new Builder(createProject(name, workspace));
  }

  get project(): Project {
    return this.state;
  }

  run(...ops: Operation[]): void {
    this.state = reduceAll(this.state, ops);
    this.ops.push(...ops);
  }

  add(type: string, name: string, params: Params = {}, position: Vec3 = [0, 0, 0], extra: Partial<Entity> = {}): string {
    const id = newId();
    this.run({ type: 'ADD', entity: { ...extra, id, type, name, params, position } });
    return id;
  }

  /** Adds a part with its port already joined to another part's port. */
  join(type: string, name: string, params: Params, own: string, target: string, port: string, extra: Partial<Entity> = {}): string {
    const id = this.add(type, name, params, [0, 0, 0], extra);
    this.run(...attachOps(this.state, id, target, own, port));
    return id;
  }

  wire(from: string, pin: string, to: string, toPin: string, color?: string): void {
    this.run({ type: 'CONNECT', from: { entity: from, pin }, to: { entity: to, pin: toPin }, color });
  }
}
