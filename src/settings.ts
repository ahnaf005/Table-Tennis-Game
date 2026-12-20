// Menu settings kept in localStorage. Only choices that differ from the defaults
// are stored, so new defaults in config.ts still reach players who never changed them.
import type { MenuChoice } from './ui/menu';

const KEY = 'table-tennis.settings';

/** What a saved value must look like: one of a list, or a number in a range. */
export type Rules = { [K in keyof MenuChoice]: readonly MenuChoice[K][] | { min: number; max: number } };

/** Read saved settings; anything missing, broken or out of range falls back to the default. */
export function parseSettings(raw: string | null, defaults: MenuChoice, rules: Rules): MenuChoice {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? '{}');
  } catch {
    return { ...defaults };
  }
  if (!saved || typeof saved !== 'object') return { ...defaults };
  const valid = Object.entries(saved).filter(([k, v]) => {
    if (!Object.hasOwn(rules, k)) return false;
    const r = rules[k as keyof MenuChoice];
    return 'min' in r ? typeof v === 'number' && v >= r.min && v <= r.max : (r as readonly unknown[]).includes(v);
  });
  return { ...defaults, ...Object.fromEntries(valid) };
}

export const serializeSettings = (c: MenuChoice, defaults: MenuChoice): string =>
  JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k, v]) => v !== defaults[k as keyof MenuChoice])));

/** Storage can be blocked or full (private windows): the game then just doesn't remember. */
export function loadSettings(defaults: MenuChoice, rules: Rules): MenuChoice {
  try {
    return parseSettings(localStorage.getItem(KEY), defaults, rules);
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(c: MenuChoice, defaults: MenuChoice) {
  try {
    localStorage.setItem(KEY, serializeSettings(c, defaults));
  } catch {
    // not saved
  }
}
