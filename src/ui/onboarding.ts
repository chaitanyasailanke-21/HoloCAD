import { button, el } from './dom';

interface Step { readonly title: string; readonly text: string; readonly action?: readonly [string, () => void] }

/** Nine short steps. Everything can be skipped, and the camera and microphone are optional. */
export class Onboarding {
  readonly root = el('div', 'dialog-back');
  private index = 0;
  private readonly steps: readonly Step[];

  constructor(actions: { camera(): void; voice(): void; template(): void }, private readonly finished: () => void) {
    this.root.hidden = true;
    this.steps = [
      { title: 'Welcome to HoloCAD', text: 'Build machines, circuits and rooms in 3D. Mouse and keyboard always work. Hands and voice are extra ways to do the same things.' },
      { title: 'Look around', text: 'Drag empty space to turn the view. Drag with the right button to slide it. Use the wheel to zoom. Press F to see everything.' },
      { title: 'Add a part', text: 'Pick a part in the library on the left. It lands in free space and is selected, ready to change.' },
      { title: 'Move and change it', text: 'Drag a part to move it, or use its coloured handles. Exact sizes are in Properties on the right. Ctrl+Z undoes anything.' },
      { title: 'Connect a circuit', text: 'In the Electronics workspace press W, then drag from pin to pin. The schematic and the checks follow by themselves.' },
      { title: 'Draw walls', text: 'In the Architecture workspace press W, then drag along the floor. Add doors and windows from the library, and they cut real openings.' },
      { title: 'Use your hands', text: 'Point to aim, pinch to select, pinch and hold to grab. Pinch with both hands to resize or turn. Hold a flat palm still for the menu. The picture never leaves this computer.', action: ['Try the camera', actions.camera] },
      { title: 'Use your voice', text: 'Press the microphone and say what you want, such as "add an ESP32". Speech is recognised on this computer. You can also type the same words.', action: ['Try the microphone', actions.voice] },
      { title: 'Ready', text: 'Your work is kept automatically if the page closes. Press Ctrl+S to save it in your project library.', action: ['Open an example', actions.template] },
    ];
  }

  start(): void {
    this.index = 0;
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.finished();
  }

  private render(): void {
    const step = this.steps[this.index];
    const last = this.index === this.steps.length - 1;
    const next = button(last ? 'Start building' : 'Next', last ? 'Close the introduction' : 'Next step', () => {
      if (last) return this.close();
      this.index++;
      this.render();
    });
    next.classList.add('primary');
    const card = el('div', 'dialog intro', '', el('p', 'dim', `${this.index + 1} of ${this.steps.length}`), el('h2', '', step.title), el('p', '', step.text),
      el('div', 'row', '', ...(last ? [] : [button('Skip', 'Close the introduction', () => this.close())]), ...(step.action ? [button(step.action[0], step.action[0], () => { this.close(); step.action![1](); })] : []), next));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', step.title);
    this.root.replaceChildren(card);
    next.focus();
  }
}
