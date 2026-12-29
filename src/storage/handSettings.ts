import { DEFAULT_HAND_SETTINGS, type HandSettings } from '../config';

const KEY = 'holocad.hand.v1';

/** Accepts only sensible numbers, so a damaged save can never break the controls. */
export function parseHandSettings(text: string | null): HandSettings | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text) as HandSettings;
    const { left, right, top, bottom } = data.region;
    const { start, release, open } = data.pinch;
    if (![left, right, top, bottom, start, release, open].every(Number.isFinite)) return null;
    const regionOk = right - left >= 0.1 && bottom - top >= 0.1;
    const pinchOk = start > 0 && release > start && open > release;
    return regionOk && pinchOk
      ? { region: { left, right, top, bottom }, pinch: { start, release, open } }
      : null;
  } catch {
    return null;
  }
}

export function loadHandSettings(): { settings: HandSettings; calibrated: boolean } {
  let saved: HandSettings | null = null;
  try {
    saved = parseHandSettings(localStorage.getItem(KEY));
  } catch (error) {
    console.warn('Saved calibration is not readable', error);
  }
  return { settings: saved ?? DEFAULT_HAND_SETTINGS, calibrated: saved !== null };
}

/** Returns false if the browser refuses to store data (for example, private mode). */
export function saveHandSettings(settings: HandSettings): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    return true;
  } catch (error) {
    console.warn('Calibration could not be saved', error);
    return false;
  }
}
