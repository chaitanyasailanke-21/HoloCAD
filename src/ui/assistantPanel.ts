import type { ParamValue } from '../core/model';
import { checkProposal, type Proposal } from '../studio/proposals';
import type { Reply } from '../studio/commands';
import type { Studio } from '../studio/studio';
import { button, el } from './dom';
import { field } from './fields';

const EXAMPLES = ['Add an ESP32 and a MAX30102', 'Create a two-floor building', 'What can I connect to this?', 'Make it 50 mm tall', 'Create a bracket for this', 'Check my circuit'];

/** The conversation, and design proposals waiting for approval. */
export class AssistantPanel {
  readonly root = el('div', 'assistant');
  private readonly log = el('div', 'log');
  private readonly card = el('div', 'proposal');
  private pending: { proposal: Proposal; values: Record<string, ParamValue> } | null = null;

  constructor(private readonly studio: Studio, say: (text: string) => void) {
    this.log.setAttribute('role', 'log');
    this.card.hidden = true;
    this.log.append(el('p', 'dim', 'Type below or press the microphone. This assistant runs on your computer and only uses the parts and facts in this app. Try:'),
      el('div', 'actions', '', ...EXAMPLES.map((text) => button(text, `Run: ${text}`, () => say(text)))));
    this.root.append(this.card, this.log);
  }

  show(heard: string, reply: Reply): void {
    const note = [reply.status ? `Data: ${reply.status}` : '', reply.source ? `Source: ${reply.source}` : ''].filter(Boolean).join('. ');
    this.log.append(el('div', 'turn', '', el('p', 'heard', heard), el('p', reply.ok ? 'action' : 'action failed', reply.action), el('p', '', reply.text), ...(note ? [el('p', 'dim source', note)] : [])));
    while (this.log.childElementCount > 60) this.log.children[2].remove();
    this.log.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  propose(proposal: Proposal): void {
    const values = { ...proposal.values };
    this.pending = { proposal, values };
    const lines = el('ul', 'plain');
    const problem = el('p', 'warn');
    const create = button('Create', 'Add this to the project', () => this.answer(true));
    create.classList.add('primary');
    const update = (): void => {
      lines.replaceChildren(...proposal.describe(values).map((line) => el('li', '', line)));
      const text = checkProposal(this.studio.project, proposal, values);
      problem.textContent = text ?? '';
      problem.hidden = text === null;
      create.disabled = text !== null;
    };
    const fields = proposal.fields.map((def) => field(def, values[def.key], this.studio.project.units, (value) => {
      values[def.key] = value;
      update();
      return true;
    }).root);
    this.card.replaceChildren(el('h3', '', `Proposal: ${proposal.title}`), lines, ...fields, problem, el('div', 'actions', '', create, button('Cancel', 'Drop this proposal', () => this.answer(false))));
    this.card.hidden = false;
    this.card.scrollIntoView({ block: 'nearest' });
    update();
  }

  /** Returns what happened, or null when nothing was waiting. */
  answer(yes: boolean): string | null {
    const { pending } = this;
    if (!pending) return null;
    if (yes) {
      let made = false;
      try {
        made = this.studio.insert(`Create ${pending.proposal.title}`, pending.proposal.build(this.studio.project, pending.values));
      } catch (error) {
        this.studio.say(error instanceof Error ? error.message : String(error), 'warn');
      }
      if (!made) return 'It could not be created. Change the numbers and try again.';
    }
    this.pending = null;
    this.card.hidden = true;
    const text = yes ? `Created ${pending.proposal.title}.` : 'Proposal dropped.';
    this.studio.say(text);
    return text;
  }
}
