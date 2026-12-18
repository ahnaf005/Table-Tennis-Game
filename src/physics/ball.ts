import type { Config } from '../config';
import { addScaled, cross, length, scale, vec3, type Vec3 } from '../math/vec3';

export interface BallState {
  /** Position (m). */
  readonly p: Vec3;
  /** Velocity (m/s). */
  readonly v: Vec3;
  /** Angular velocity (rad/s). */
  readonly w: Vec3;
}

/** The slice of config the simulation depends on. Passed in so physics stays pure. */
export type SimParams = Pick<Config, 'physics' | 'table' | 'net' | 'ball' | 'paddle'>;

export const ballState = (p: Vec3, v: Vec3 = vec3(), w: Vec3 = vec3()): BallState => ({ p, v, w });

/** Acceleration from gravity, quadratic drag and Magnus lift. */
export function flightAccel(b: BallState, P: SimParams['physics']): Vec3 {
  const drag = scale(b.v, -P.kd * length(b.v));
  const magnus = scale(cross(b.w, b.v), P.km);
  return vec3(drag.x + magnus.x, drag.y + magnus.y - P.gravity, drag.z + magnus.z);
}

/**
 * One step of free flight (no collisions). Position uses p += v·h + ½a·h², which
 * is exact under constant gravity, so bounce heights don't lose energy to the integrator.
 */
export function integrateFlight(b: BallState, P: SimParams['physics'], h: number): BallState {
  const a = flightAccel(b, P);
  return {
    p: addScaled(addScaled(b.p, b.v, h), a, 0.5 * h * h),
    v: addScaled(b.v, a, h),
    w: scale(b.w, 1 - P.kw * h),
  };
}
