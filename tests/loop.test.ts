import { describe, expect, it } from 'vitest';
import { advanceClock } from '../src/loop';

const dt = 1 / 240;

describe('advanceClock', () => {
  it('runs 4 steps for one 60 Hz frame and keeps alpha in [0, 1)', () => {
    const r = advanceClock({ accumulator: 0 }, 1 / 60 + 1e-9, dt, 24);
    expect(r.steps).toBe(4);
    expect(r.alpha).toBeGreaterThanOrEqual(0);
    expect(r.alpha).toBeLessThan(1);
  });

  it('carries the remainder across frames', () => {
    let clock = { accumulator: 0 };
    let total = 0;
    for (let i = 0; i < 1000; i++) {
      const r = advanceClock(clock, 1 / 144, dt, 24);
      clock = r.clock;
      total += r.steps;
    }
    // 1000 frames at 144 Hz = 6.944 s = 1666.67 steps.
    expect(total).toBe(Math.floor((1000 / 144) / dt + 1e-9));
  });

  it('caps steps after a long stall and drops the backlog', () => {
    const r = advanceClock({ accumulator: 0 }, 5, dt, 24);
    expect(r.steps).toBe(24);
    expect(r.clock.accumulator).toBeCloseTo(0);
  });

  it('ignores negative frame times', () => {
    const r = advanceClock({ accumulator: 0.001 }, -1, dt, 24);
    expect(r.steps).toBe(0);
    expect(r.clock.accumulator).toBeCloseTo(0.001);
  });
});
