// Find the config values that differ from a snapshot (for "copy changed values").

type Json = number | string | boolean | null | Json[] | { [k: string]: Json };

const round = (x: number) => Math.round(x * 1e6) / 1e6; // hide slider float noise

/** Nested object containing only the leaves of `current` that differ from `base`. */
export function configDiff(base: unknown, current: unknown): Json | undefined {
  if (typeof current === 'number' && typeof base === 'number') {
    return round(current) === round(base) ? undefined : round(current);
  }
  if (current && typeof current === 'object' && base && typeof base === 'object') {
    const out: { [k: string]: Json } = {};
    for (const [k, v] of Object.entries(current)) {
      const d = configDiff((base as Record<string, unknown>)[k], v);
      if (d !== undefined) out[k] = d;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return current === base ? undefined : (current as Json);
}
