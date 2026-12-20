import type { Config } from '../config';
import { addScaled, length, scale, vec3, type Vec3 } from '../math/vec3';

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

/**
 * Acceleration from gravity, quadratic drag and Magnus lift. Magnus is
 * km·(ω × v) for small spins and saturates smoothly at magnusMaxG·g (tanh), like a
 * real lift coefficient: huge spins can't make a ball float or dive unrealistically.
 */
export function flightAccel(b: BallState, P: SimParams['physics']): Vec3 {
  // Plain numbers instead of the vector helpers: the shot searches run this thousands of times per hit.
  const { v, w } = b;
  const drag = -P.kd * length(v);
  const mx = w.y * v.z - w.z * v.y; // ω × v
  const my = w.z * v.x - w.x * v.z;
  const mz = w.x * v.y - w.y * v.x;
  const mLen = Math.sqrt(mx * mx + my * my + mz * mz);
  const cap = P.magnusMaxG * P.gravity;
  const k = mLen > 1e-12 && cap > 0 ? (cap * Math.tanh((P.km * mLen) / cap)) / mLen : P.km;
  return vec3(v.x * drag + mx * k, v.y * drag + my * k - P.gravity, v.z * drag + mz * k);
}

/**
 * One step of free flight (no collisions). Position uses p += v·h + ½a·h², which
 * is exact under constant gravity, so bounce heights don't lose energy to the integrator.
 */
export function integrateFlight(b: BallState, P: SimParams['physics'], h: number): BallState {
  const a = flightAccel(b, P);
  const { p, v } = b;
  const hh = 0.5 * h * h;
  return {
    p: vec3(p.x + v.x * h + a.x * hh, p.y + v.y * h + a.y * hh, p.z + v.z * h + a.z * hh),
    v: addScaled(v, a, h),
    w: scale(b.w, 1 - P.kw * h),
  };
}
