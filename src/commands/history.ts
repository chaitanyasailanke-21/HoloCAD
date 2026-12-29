export interface Command {
  readonly label: string;
  apply(): void;
  revert(): void;
}

/** Undo and redo. Every change to the design goes through here. */
export class History {
  private readonly done: Command[] = [];
  private readonly undone: Command[] = [];
  readonly onChange = new Set<() => void>();
  /** Net number of steps taken. Unlike depth, it keeps counting past the limit. */
  position = 0;

  constructor(private readonly limit = 200) {}

  execute(command: Command): void {
    command.apply();
    this.record(command);
  }

  /** Stores a change that is already visible, such as a finished drag. */
  record(command: Command): void {
    this.done.push(command);
    this.position++;
    if (this.done.length > this.limit) this.done.shift();
    this.undone.length = 0;
    this.notify();
  }

  undo(): Command | null {
    const command = this.done.pop();
    if (!command) return null;
    command.revert();
    this.undone.push(command);
    this.position--;
    this.notify();
    return command;
  }

  redo(): Command | null {
    const command = this.undone.pop();
    if (!command) return null;
    command.apply();
    this.done.push(command);
    this.position++;
    this.notify();
    return command;
  }

  clear(): void {
    this.done.length = this.undone.length = 0;
    this.notify();
  }

  /** Names of finished steps, oldest first, and of undone steps, next first. */
  labels(): { done: string[]; undone: string[] } {
    return { done: this.done.map((c) => c.label), undone: this.undone.map((c) => c.label).reverse() };
  }

  get depth(): number {
    return this.done.length;
  }

  /** Forgets the last `count` steps, so they can be stored again as one. */
  collapse(count: number): void {
    this.done.length = Math.max(0, this.done.length - count);
    this.position -= count;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  private notify(): void {
    for (const listener of this.onChange) listener();
  }
}
