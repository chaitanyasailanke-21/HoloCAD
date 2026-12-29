import { describe, expect, it } from 'vitest';
import { CalibrationSession } from '../src/tracking/calibration';
import { parseHandSettings } from '../src/storage/handSettings';

const FRAME = 1000 / 30;

function perform(session: CalibrationSession, x: number, y: number, pinch: number, now: number): number {
  const step = session.step;
  let t = now;
  for (let i = 0; i < 90 && session.step === step; i++, t += FRAME) session.update({ present: true, pinch, x, y, now: t });
  return t;
}

describe('CalibrationSession', () => {
  it('learns the pinch range and comfortable area well within 20 seconds', () => {
    const session = new CalibrationSession();
    let t = perform(session, 0.5, 0.4, 0.95, 0);
    t = perform(session, 0.5, 0.4, 0.15, t);
    for (const [x, y] of [[0.3, 0.2], [0.7, 0.22], [0.72, 0.6], [0.28, 0.58]]) t = perform(session, x, y, 0.9, t);
    const result = session.result();
    expect(result).not.toBeNull();
    expect(result!.pinch.start).toBeGreaterThan(0.15);
    expect(result!.pinch.start).toBeLessThan(result!.pinch.release);
    expect(result!.pinch.release).toBeLessThan(result!.pinch.open);
    expect(result!.region.left).toBeCloseTo(0.3, 1);
    expect(result!.region.bottom).toBeCloseTo(0.58, 1);
    expect(t).toBeLessThan(20000);
    expect(parseHandSettings(JSON.stringify(result))).toEqual(result);
  });

  it('starts a step again if the hand disappears', () => {
    const session = new CalibrationSession();
    for (let i = 0; i < 20; i++) session.update({ present: true, pinch: 0.9, x: 0.5, y: 0.5, now: i * FRAME });
    expect(session.progress).toBeGreaterThan(0.3);
    session.update({ present: false, pinch: 1, x: 0, y: 0, now: 21 * FRAME });
    expect(session.progress).toBe(0);
    expect(session.hint).not.toBe('');
  });

  it('refuses corners that are too close together', () => {
    const session = new CalibrationSession();
    let t = perform(session, 0.5, 0.4, 0.95, 0);
    t = perform(session, 0.5, 0.4, 0.1, t);
    t = perform(session, 0.4, 0.3, 0.9, t);
    perform(session, 0.45, 0.3, 0.9, t);
    expect(session.step).toBe('topRight');
    expect(session.hint).toContain('right');
  });
});

describe('parseHandSettings', () => {
  it.each([null, '', 'nonsense', '{}', '{"region":{"left":0.8,"right":0.2,"top":0,"bottom":1},"pinch":{"start":0.2,"release":0.4,"open":0.8}}'])(
    'rejects damaged data: %s', (text) => expect(parseHandSettings(text)).toBeNull(),
  );
});
