import { CALIBRATION_STEPS, CalibrationSession, type CalibrationStep } from '../tracking/calibration';
import type { HandSettings } from '../config';
import type { HandPipeline, TrackedHand } from '../tracking/handPipeline';
import { button, el } from './dom';

const TEXT: Record<CalibrationStep, { title: string; help: string }> = {
  open: { title: 'Open your hand', help: 'Palm to the camera, fingers spread. Hold still.' },
  pinch: { title: 'Pinch', help: 'Touch your thumb and index fingertips together. Hold.' },
  topLeft: { title: 'Point up and to the left', help: 'As far as is comfortable. Do not stretch. Hold still.' },
  topRight: { title: 'Point up and to the right', help: 'As far as is comfortable. Hold still.' },
  bottomRight: { title: 'Point down and to the right', help: 'Keep your whole hand in the camera picture. Hold still.' },
  bottomLeft: { title: 'Point down and to the left', help: 'Last one. Hold still.' },
};

/** The guided calibration screen. */
export class CalibrationPanel {
  readonly root = el('section', 'calibration');
  private readonly count = el('p', 'count');
  private readonly title = el('h2');
  private readonly help = el('p');
  private readonly bar = el('progress');
  private readonly corner = el('div', 'corner');
  private session: CalibrationSession | null = null;
  private hand: TrackedHand | null = null;

  constructor(
    private readonly pipeline: HandPipeline,
    private readonly onEnd: (settings: HandSettings | null) => void,
  ) {
    this.root.hidden = true;
    this.root.setAttribute('aria-live', 'polite');
    this.bar.max = 1;
    this.root.append(
      this.corner,
      el('div', 'card', '', this.count, this.title, this.help, this.bar,
        button('Cancel', 'Stop calibrating (Esc)', () => this.finish(null))),
    );
  }

  get active(): boolean {
    return this.session !== null;
  }

  begin(): void {
    this.session = new CalibrationSession();
    this.hand = null;
    this.root.hidden = false;
    this.render(this.session);
  }

  cancel(): void {
    if (this.session) this.finish(null);
  }

  update(now: number): void {
    if (!this.session) return;
    // Stay with one hand while it is visible, so the other cannot interfere.
    if (!this.hand || this.hand.status === 'absent') {
      this.hand = this.pipeline.hands.find((hand) => hand.status === 'tracked') ?? null;
    }
    const { hand } = this;
    this.session.update({
      present: hand !== null, pinch: hand?.pinch ?? 1, x: hand?.camX ?? 0, y: hand?.camY ?? 0, now,
    });
    const result = this.session.result();
    if (result) this.finish(result);
    else this.render(this.session);
  }

  private render(session: CalibrationSession): void {
    const { step } = session;
    if (step === 'done') return;
    const number = CALIBRATION_STEPS.indexOf(step) + 1;
    // Only touch the page when words change, so screen readers are not flooded.
    set(this.count, `Step ${number} of ${CALIBRATION_STEPS.length}`);
    set(this.title, TEXT[step].title);
    set(this.help, session.hint || TEXT[step].help);
    this.bar.value = session.progress;
    this.corner.dataset.corner = step;
  }

  private finish(settings: HandSettings | null): void {
    this.session = null;
    this.root.hidden = true;
    this.onEnd(settings);
  }
}

function set(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
