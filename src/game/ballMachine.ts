// Ball machine at the far end: feeds balls to the player with chosen speed and spin.
import type { Config, MachineSpin } from '../config';
import { vec3, type Vec3 } from '../math/vec3';
import { rngRange, type RngState } from '../math/rng';
import { ballState, type BallState, type SimParams } from '../physics/ball';
import { step } from '../physics/simulate';

/** Spin vector for a ball travelling toward +z (the player). */
export function machineSpin(type: MachineSpin, amount: number): Vec3 {
  switch (type) {
    case 'top':
      return vec3(amount, 0, 0); // top of the ball rolls toward the player
    case 'back':
      return vec3(-amount, 0, 0);
    case 'sideL':
      return vec3(0, -amount, 0); // ω × v points to -x: curves to the player's left
    case 'sideR':
      return vec3(0, amount, 0);
    default:
      return vec3();
  }
}

/** z of the first contact: table → its z; net → -∞ (too low); floor → ±∞. */
function firstContactZ(b0: BallState, P: SimParams): number {
  let b = b0;
  for (let i = 0; i < 2 / P.physics.dt; i++) {
    const r = step(b, P);
    for (const e of r.events) {
      if (e.kind === 'table') return e.p.z;
      if (e.kind === 'net') return -Infinity;
      if (e.kind === 'floor') return e.p.z > 0 ? Infinity : -Infinity;
    }
    b = r.ball;
  }
  return Infinity;
}

/**
 * Find the launch vy so the first bounce lands at targetZ (bisection: more vy
 * lands further). Works for any spin because it uses the real simulation.
 */
export function solveLaunchVy(p: Vec3, vx: number, vz: number, w: Vec3, targetZ: number, P: SimParams): number {
  let lo = -3;
  let hi = 6;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (firstContactZ(ballState(p, vec3(vx, mid, vz), w), P) < targetZ) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function machineBall(
  P: SimParams & Pick<Config, 'machine'>,
  rng: RngState,
): [BallState, RngState] {
  const M = P.machine;
  const o = vec3(M.origin.x, M.origin.y, M.origin.z);
  const [tx, rng2] = rngRange(rng, -M.spread, M.spread);
  const w = machineSpin(M.spinType, M.spin);
  const flightTime = (M.depth - o.z) / M.speed;
  const vx = (tx - o.x) / flightTime;
  const vy = solveLaunchVy(o, vx, M.speed, w, M.depth, P);
  return [ballState(o, vec3(vx, vy, M.speed), w), rng2];
}
