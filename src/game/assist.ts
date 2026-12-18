// Player-only assists and shot outcome prediction. All built on the pure step().
import type { Config } from '../config';
import { vec3 } from '../math/vec3';
import type { BallState, SimParams } from '../physics/ball';
import { step } from '../physics/simulate';

export type FlightOutcome =
  /** First table contact is on the far (opponent's, z < 0) half. */
  | 'in'
  /** Touches the net, then lands on the far half (a net cord). */
  | 'netIn'
  /** Lands on the near half first, or drops after hitting the net. */
  | 'short'
  /** Misses the table beyond the far end. */
  | 'long'
  /** Misses the table off the side. */
  | 'wide'
  /** Still in the air when the prediction ran out. */
  | 'unknown';

interface Landing {
  outcome: FlightOutcome;
  /** Where the ball first comes down to table height on the far side (table hit or not). */
  x: number | null;
}

/** Predict where a ball hit by the near-side player (z > 0) ends up. */
export function predictLanding(ball: BallState, P: SimParams, maxSeconds = 2): Landing {
  const halfW = P.table.width / 2;
  const R = P.ball.radius;
  let b = ball;
  let net = false;
  let x: number | null = null; // x where it descended through table height at z < 0
  const n = Math.round(maxSeconds / P.physics.dt);
  for (let i = 0; i < n; i++) {
    const r = step(b, P);
    const c = r.ball;
    if (x === null && c.p.z < 0 && b.p.y >= R && c.p.y < R) {
      x = b.p.x + ((c.p.x - b.p.x) * (b.p.y - R)) / (b.p.y - c.p.y);
    }
    for (const e of r.events) {
      if (e.kind === 'net') net = true;
      if (e.kind === 'table') {
        if (e.p.z >= 0) return { outcome: 'short', x: null };
        return { outcome: net ? 'netIn' : 'in', x: e.p.x };
      }
      if (e.kind === 'floor') {
        if (e.p.z >= 0) return { outcome: 'short', x: null };
        return { outcome: x !== null && Math.abs(x) > halfW ? 'wide' : 'long', x: x ?? e.p.x };
      }
    }
    b = c;
  }
  return { outcome: 'unknown', x };
}

export const predictOutcome = (ball: BallState, P: SimParams, maxSeconds = 2): FlightOutcome =>
  predictLanding(ball, P, maxSeconds).outcome;

/** Turn the horizontal velocity by deg around the vertical axis (+ = toward +x). */
function turn(ball: BallState, deg: number): BallState {
  const { x, y, z } = ball.v;
  const h = Math.hypot(x, z);
  const yaw = Math.atan2(x, -z) + (deg * Math.PI) / 180;
  return { ...ball, v: vec3(h * Math.sin(yaw), y, -h * Math.cos(yaw)) };
}

/**
 * Aim assist (keeps it on the table): if the return would come down outside a
 * side line, turn it back toward the table in small steps (up to aimMaxDeg·level)
 * until it lands inside the line by aimMargin. Shots already over the table are
 * never touched, so the player's aim is respected. Returns the original if the
 * budget can't fix it.
 */
export function aimAssist(ball: BallState, P: SimParams & Pick<Config, 'assist'>): BallState {
  const a = P.assist;
  const budget = a.aimMaxDeg * a.level;
  if (budget <= 0 || ball.v.z >= 0) return ball;
  const halfW = P.table.width / 2;
  const x0 = predictLanding(ball, P).x;
  if (x0 === null || Math.abs(x0) <= halfW) return ball;
  const dir = -Math.sign(x0);
  for (let d = a.aimStepDeg; d <= budget + 1e-9; d += a.aimStepDeg) {
    const b = turn(ball, dir * d);
    const x = predictLanding(b, P).x;
    if (x !== null && Math.abs(x) <= halfW - a.aimMargin) return b;
  }
  return ball;
}

/**
 * Lift assist: if the return would land short or touch the net, add upward
 * velocity in small steps (up to maxLift·level) until it clears the net and
 * lands in. Returns the original ball if no lift within the budget does.
 */
export function liftAssist(ball: BallState, P: SimParams & Pick<Config, 'assist'>): BallState {
  const a = P.assist;
  const budget = a.maxLift * a.level;
  if (budget <= 0 || ball.v.z >= 0) return ball;
  const o0 = predictOutcome(ball, P);
  if (o0 !== 'short' && o0 !== 'netIn') return ball;
  for (let lift = a.liftStep; lift <= budget + 1e-9; lift += a.liftStep) {
    const b = { ...ball, v: vec3(ball.v.x, ball.v.y + lift, ball.v.z) };
    const o = predictOutcome(b, P);
    if (o === 'in') return b;
    if (o === 'long') break; // more lift only makes it longer
  }
  return ball;
}

/**
 * Height of the ball center where it meets the paddle's z, which is extrapolated
 * along the current swing (z(t) = planeZ + paddleVz·t, clamped to [zMin, zMax]),
 * moving toward the player, after it has bounced on the player's half (either already,
 * per `bouncedNear`, or during the prediction). Null if it won't.
 */
export function predictHitHeight(
  ball: BallState,
  P: SimParams,
  planeZ: number,
  bouncedNear: boolean,
  paddleVz = 0,
  zRange: [number, number] = [-Infinity, Infinity],
  maxSeconds = 1.5,
): number | null {
  if (ball.v.z <= 0 && ball.p.z < 0) return null; // heading away on the far side
  let b = ball;
  let bounced = bouncedNear;
  const n = Math.round(maxSeconds / P.physics.dt);
  for (let i = 0; i < n; i++) {
    const r = step(b, P);
    for (const e of r.events) {
      if (e.kind === 'table' && e.p.z > 0) bounced = true;
      if (e.kind === 'floor') return null;
    }
    const a = b.p;
    const c = r.ball.p;
    const zt = Math.min(zRange[1], Math.max(zRange[0], planeZ + paddleVz * (i + 1) * P.physics.dt));
    if (bounced && a.z < zt && c.z >= zt) {
      const t = (zt - a.z) / (c.z - a.z);
      return a.y + (c.y - a.y) * t;
    }
    if (r.ball.v.z < 0 && r.ball.p.z < 0) return null; // turned away
    b = r.ball;
  }
  return null;
}
