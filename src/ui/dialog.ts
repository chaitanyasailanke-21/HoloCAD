import { button, el } from './dom';

/** Yes or no questions. Mouse, keys, hands and voice can all answer. */
export class Dialogs {
  readonly root = el('div', 'dialog-back');
  private pending: ((yes: boolean) => void) | null = null;
  private back: Element | null = null;

  constructor() {
    this.root.hidden = true;
  }

  get open(): boolean {
    return this.pending !== null;
  }

  confirm = (question: string, action: string): Promise<boolean> => {
    this.answer(false);
    this.back = document.activeElement;
    const yes = button(action, action, () => this.answer(true));
    yes.classList.add('danger');
    const no = button('Cancel', 'Cancel', () => this.answer(false));
    const card = el('div', 'dialog', '', el('p', '', question), el('div', 'row', '', no, yes));
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', question);
    this.root.replaceChildren(card);
    this.root.hidden = false;
    no.focus();
    return new Promise((resolve) => (this.pending = resolve));
  };

  /** Returns false when no question was open. */
  answer(yes: boolean): boolean {
    const { pending } = this;
    if (!pending) return false;
    this.pending = null;
    this.root.hidden = true;
    if (this.back instanceof HTMLElement) this.back.focus();
    pending(yes);
    return true;
  }
}
