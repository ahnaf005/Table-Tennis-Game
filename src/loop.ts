// Fixed-timestep accumulator. Pure: the caller owns the state and does the stepping.

export interface LoopClock {
  accumulator: number;
}

export interface FrameAdvance {
  /** Number of fixed physics steps to run this frame. */
  steps: number;
  /** Interpolation factor in [0, 1) between the previous and current physics state. */
  alpha: number;
  clock: LoopClock;
}

export function advanceClock(
  clock: LoopClock,
  frameTime: number,
  dt: number,
  maxSteps: number,
): FrameAdvance {
  let acc = clock.accumulator + Math.max(0, frameTime);
  let steps = Math.floor(acc / dt);
  if (steps > maxSteps) {
    // Drop the backlog instead of trying to catch up forever.
    steps = maxSteps;
    acc = maxSteps * dt;
  }
  acc -= steps * dt;
  return { steps, alpha: acc / dt, clock: { accumulator: acc } };
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
