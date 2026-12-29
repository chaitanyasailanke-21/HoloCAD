import { GESTURE } from '../config';
import type { HandStatus } from '../tracking/handPipeline';

/**
 * Everything one hand can be doing. A hand is always in exactly one state, so two
 * gestures can never run at once.
 */
export type HandState =
  | { readonly kind: 'absent' }
  /** Hand arrived with fingers already closed: it must open before it can pinch. */
  | { readonly kind: 'waitOpen' }
  | { readonly kind: 'pointing' }
  /** Below the pinch threshold, not yet confirmed. */
  | { readonly kind: 'closing'; readonly since: number; readonly target: string | null }
  /** Confirmed pinch: becomes a click on release or a grab if held. */
  | { readonly kind: 'pinched'; readonly since: number; readonly x: number; readonly y: number;
      readonly target: string | null; readonly openSince: number | null }
  | { readonly kind: 'grabbing'; readonly target: string; readonly openSince: number | null };

export interface HandInput {
  status: HandStatus;
  pinch: number;
  /** Cursor on screen, 0 to 1. */
  x: number;
  y: number;
  /** What the cursor is over. */
  target: string | null;
  /** Whether that target can be moved (buttons cannot). */
  grabbable: boolean;
  now: number;
}

export type HandEvent =
  | { readonly type: 'press'; readonly target: string | null }
  | { readonly type: 'click'; readonly target: string | null }
  | { readonly type: 'grabStart'; readonly target: string }
  | { readonly type: 'grabEnd'; readonly target: string; readonly reason: 'released' | 'lost' }
  | { readonly type: 'pressEnd' };

export interface PinchThresholds {
  readonly start: number;
  readonly release: number;
}

export const ABSENT: HandState = { kind: 'absent' };
const WAIT_OPEN: HandState = { kind: 'waitOpen' };
const POINTING: HandState = { kind: 'pointing' };

/**
 * Next state for one hand. Events go into `events`. Returns the same object when
 * nothing changed.
 */
export function stepHand(
  state: HandState, input: Readonly<HandInput>, pinch: PinchThresholds, events: HandEvent[],
): HandState {
  if (input.status === 'held') return state; // Briefly lost: freeze, decide nothing.
  if (input.status === 'absent') {
    if (state.kind === 'grabbing') events.push({ type: 'grabEnd', target: state.target, reason: 'lost' });
    else if (state.kind === 'pinched') events.push({ type: 'pressEnd' });
    return ABSENT;
  }

  switch (state.kind) {
    case 'absent':
      return input.pinch < pinch.release ? WAIT_OPEN : POINTING;

    case 'waitOpen':
      return input.pinch > pinch.release ? POINTING : state;

    case 'pointing':
      return input.pinch < pinch.start ? { kind: 'closing', since: input.now, target: input.target } : state;

    case 'closing':
      if (input.pinch >= pinch.start) return POINTING;
      if (input.now - state.since < GESTURE.pinchConfirmMs) return state;
      events.push({ type: 'press', target: state.target });
      return { kind: 'pinched', since: input.now, x: input.x, y: input.y, target: state.target, openSince: null };

    case 'pinched': {
      const opening = stepOpening(state.openSince, input, pinch.release);
      if (opening === 'released') {
        events.push({ type: 'pressEnd' }, { type: 'click', target: state.target });
        return POINTING;
      }
      const moved = Math.hypot(input.x - state.x, input.y - state.y) > GESTURE.grabSlop;
      const held = input.now - state.since >= GESTURE.grabHoldMs;
      if (opening === null && state.target !== null && input.grabbable && (moved || held)) {
        events.push({ type: 'pressEnd' }, { type: 'grabStart', target: state.target });
        return { kind: 'grabbing', target: state.target, openSince: null };
      }
      return opening === state.openSince ? state : { ...state, openSince: opening };
    }

    case 'grabbing': {
      const opening = stepOpening(state.openSince, input, pinch.release);
      if (opening === 'released') {
        events.push({ type: 'grabEnd', target: state.target, reason: 'released' });
        return POINTING;
      }
      return opening === state.openSince ? state : { ...state, openSince: opening };
    }
  }
}

function stepOpening(
  openSince: number | null, input: Readonly<HandInput>, release: number,
): number | null | 'released' {
  if (input.pinch <= release) return null;
  if (openSince === null) return input.now;
  return input.now - openSince >= GESTURE.releaseConfirmMs ? 'released' : openSince;
}
