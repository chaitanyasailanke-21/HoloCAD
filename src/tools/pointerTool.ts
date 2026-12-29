/** A tool the mouse or a pinching hand can operate. Positions run from 0 to 1. */
export interface PointerTool {
  readonly hint: string;
  down(x: number, y: number, reachPx: number): void;
  move(x: number, y: number): void;
  up(x: number, y: number): void;
  hover(x: number, y: number, reachPx: number): void;
  /** Escape: drops unfinished work. Returns false when there was none. */
  cancel(): boolean;
  /** Enter: completes work that has no natural end. */
  finish?(): void;
}
export type ToolId = 'select' | 'wire' | 'measure' | 'wall' | 'sketch';
