import { newId, type Entity, type Project } from '../core/model';
import { openProject, type Opened } from './schema';

export interface ProjectInfo { readonly id: string; readonly name: string; readonly modified: number; readonly parts: number }
export interface SavedPart { readonly id: string; readonly name: string; readonly entities: readonly Entity[] }

const DB = 'holocad';
const RECOVERY = 'current';

const done = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error('Storage failed'));
});

/** Projects on this computer, in the browser's own database. */
export class ProjectLibrary {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('projects', { keyPath: 'id' });
        request.result.createObjectStore('recovery');
        request.result.createObjectStore('parts', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('This browser does not allow saving here. Use Export to keep a file instead.'));
    });
    this.db.catch(() => (this.db = null));
    return this.db;
  }

  private async store(name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
    return (await this.open()).transaction(name, mode).objectStore(name);
  }

  /** Newest first. */
  async list(): Promise<ProjectInfo[]> {
    const all = await done((await this.store('projects', 'readonly')).getAll()) as Project[];
    return all.map((p) => ({ id: p.id, name: p.name, modified: p.modified, parts: p.entities.length })).sort((a, b) => b.modified - a.modified);
  }

  async save(project: Project): Promise<Project> {
    const saved = { ...project, modified: Date.now() };
    await done((await this.store('projects', 'readwrite')).put(saved));
    await this.clearRecovery();
    return saved;
  }

  async load(id: string): Promise<Opened> {
    const data = await done((await this.store('projects', 'readonly')).get(id));
    if (!data) throw new Error('That project is no longer saved here.');
    return openProject(data);
  }

  async rename(id: string, name: string): Promise<void> {
    const { project } = await this.load(id);
    await done((await this.store('projects', 'readwrite')).put({ ...project, name: name.trim() || project.name, modified: Date.now() }));
  }

  async duplicate(id: string): Promise<void> {
    const { project } = await this.load(id);
    await done((await this.store('projects', 'readwrite')).put({ ...project, id: newId('p'), name: `${project.name} copy`, modified: Date.now() }));
  }

  async remove(id: string): Promise<void> {
    await done((await this.store('projects', 'readwrite')).delete(id));
  }

  /** Unsaved work, stored a moment after every change. */
  async keepRecovery(project: Project): Promise<void> {
    await done((await this.store('recovery', 'readwrite')).put({ ...project, modified: Date.now() }, RECOVERY));
  }

  async recovery(): Promise<Opened | null> {
    const data = await done((await this.store('recovery', 'readonly')).get(RECOVERY));
    if (!data) return null;
    try {
      return openProject(data);
    } catch {
      return null;
    }
  }

  async clearRecovery(): Promise<void> {
    await done((await this.store('recovery', 'readwrite')).delete(RECOVERY));
  }

  async savedParts(): Promise<SavedPart[]> {
    return (await done((await this.store('parts', 'readonly')).getAll())) as SavedPart[];
  }

  async savePart(name: string, entities: readonly Entity[]): Promise<void> {
    await done((await this.store('parts', 'readwrite')).put({ id: newId('s'), name, entities }));
  }

  async removePart(id: string): Promise<void> {
    await done((await this.store('parts', 'readwrite')).delete(id));
  }
}
