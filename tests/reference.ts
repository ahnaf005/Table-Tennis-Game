// A fixed reference tuning for gameplay tests (shot feel, aiming, assists).
// The live defaults in config.ts are tuned by hand and will keep changing; these
// tests check the mechanics against this frozen tuning so tuning never breaks them.
import { config, type Config } from '../src/config';

export function reference(patch: (c: Config) => void = () => {}): Config {
  const c = structuredClone(config);
  Object.assign(c.physics, { km: 0.005, tableE: 0.89 });
  Object.assign(c.paddle, { hitRadius: 0.11, e: 0.85, mu: 0.9, grip: 1.3 });
  Object.assign(c.controls, {
    brush: 0.6,
    topspinCloseDeg: 14,
    sliceOpenDeg: 22,
    aimYawGain: 0.35,
    maxYawDeg: 30,
    aimTau: 0.1,
    sideBrush: 1.5,
  });
  Object.assign(c.assist, { level: 0.6, height: 1, aimMaxDeg: 10, maxLift: 2.5 });
  Object.assign(c.machine, { speed: 6, spin: 80, depth: 0.85 });
  patch(c);
  return c;
}

export const REF = reference();
