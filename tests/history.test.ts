import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { History } from '../src/commands/history';

function setup() {
  const position = new Vector3(0, 50, 0);
  const move = (x: number) => {
    const before = position.clone();
    const after = new Vector3(x, 50, 0);
    return { label: 'Move Cube', apply: () => void position.copy(after), revert: () => void position.copy(before) };
  };
  return { position, move, history: new History(3) };
}

describe('History', () => {
  it('undoes and redoes in order', () => {
    const { position, move, history } = setup();
    history.execute(move(10));
    history.execute(move(20));
    history.undo();
    expect(position.x).toBe(10);
    history.undo();
    expect(position.x).toBe(0);
    history.redo();
    history.redo();
    expect(position.x).toBe(20);
  });

  it('drops the redo list after a new change', () => {
    const { move, history } = setup();
    history.execute(move(10));
    history.undo();
    history.execute(move(30));
    expect(history.canRedo).toBe(false);
  });

  it('is safe when empty and respects its limit', () => {
    const { move, history } = setup();
    expect(history.undo()).toBeNull();
    for (let i = 1; i <= 5; i++) history.execute(move(i));
    let steps = 0;
    while (history.undo()) steps++;
    expect(steps).toBe(3);
  });
});
