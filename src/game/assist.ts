// Player-only assists and shot outcome prediction. All built on the pure step().
import type { Config } from '../config';
import { length, vec3 } from '../math/vec3';
import { rngGauss, type RngState } from '../math/rng';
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
 * Forward assist: a return heading more than maxSideDeg off straight at the
 * opponent (sideways, or back onto the player's own half) is turned toward the
 * opponent, by up to forwardMaxDeg·level, keeping its speed and height. Returns
 * already heading forward are untouched. The aim assist then keeps it inside the
 * side lines.
 */
export function forwardAssist(ball: BallState, P: Pick<Config, 'assist'>): BallState {
  const a = P.assist;
  const budget = a.forwardMaxDeg * a.level;
  if (budget <= 0 || Math.hypot(ball.v.x, ball.v.z) < 1e-6) return ball;
  const off = Math.atan2(ball.v.x, -ball.v.z) / (Math.PI / 180); // 0 = straight at the opponent
  const excess = Math.abs(off) - a.maxSideDeg;
  return excess > 0 ? turn(ball, -Math.sign(off) * Math.min(excess, budget)) : ball;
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
 * Depth assist (keeps it on the table, lengthwise): a return heading into the
 * net or short gets upward velocity (up to maxLift·level); one heading long
 * gets downward velocity (up to maxDrop·level). If that alone can't do it, the
 * forward pace is also eased (long: slower, short: faster) by up to
 * maxPace·level. The smallest vertical correction (with whatever pace change it
 * needs) that lands the ball in wins, which keeps returns low instead of
 * lobbing them. Returns the original ball if it is already in, wide, or can't
 * be fixed in budget.
 */
export function depthAssist(ball: BallState, P: SimParams & Pick<Config, 'assist'>): BallState {
  const a = P.assist;
  if (a.level <= 0 || ball.v.z >= 0) return ball;
  const o0 = predictOutcome(ball, P);
  if (o0 !== 'short' && o0 !== 'netIn' && o0 !== 'long') return ball;
  const long = o0 === 'long';
  const sign = long ? -1 : 1;
  const budget = (long ? a.maxDrop : a.maxLift) * a.level;
  const paces = [1];
  for (let k = 1; k * a.paceStep <= a.maxPace * a.level + 1e-9; k++) paces.push(1 + sign * k * a.paceStep); // long: slower, short: faster
  const done = new Set<number>(); // paces that already overshoot: more vertical change only overshoots more
  for (let d = 0; d <= budget + 1e-9; d += a.liftStep) {
    for (const s of paces) {
      if ((d === 0 && s === 1) || done.has(s)) continue;
      const b = { ...ball, v: vec3(ball.v.x * s, ball.v.y + sign * d, ball.v.z * s) };
      const o = predictOutcome(b, P);
      if (o === 'in') return b;
      if (long ? o === 'short' || o === 'netIn' : o === 'long') done.add(s);
    }
    if (done.size === paces.length) break;
  }
  return ball;
}

/** Turn the velocity by yaw (+ = toward +x) and raise it by pitch (deg), keeping its speed. */
export function spread(ball: BallState, yawDeg: number, pitchDeg: number): BallState {
  const { x, y, z } = ball.v;
  const h = Math.hypot(x, z);
  const yaw = Math.atan2(x, -z) + (yawDeg * Math.PI) / 180;
  const el = Math.atan2(y, h) + (pitchDeg * Math.PI) / 180;
  const s = length(ball.v);
  const hh = s * Math.cos(el);
  return { ...ball, v: vec3(hh * Math.sin(yaw), s * Math.sin(el), -hh * Math.cos(yaw)) };
}

/** Spread (deg, one std) of a player's hit: grows with swing speed above riskFreeSpeed and with spin. */
export const riskDeg = (paddleSpeed: number, spin: number, C: Config['controls']): number =>
  C.riskDegPerMps * Math.max(0, paddleSpeed - C.riskFreeSpeed) + (C.riskDegPer100Spin * spin) / 100;

/**
 * Risk on hard hits: random direction and height error that grows with swing
 * speed and spin. Applied after the assists, so hard hits stay risky.
 */
export function applyRisk(ball: BallState, paddleSpeed: number, P: Config, rng: RngState): [BallState, RngState] {
  const sd = riskDeg(paddleSpeed, length(ball.w), P.controls);
  if (sd <= 0) return [ball, rng];
  const [yaw, r1] = rngGauss(rng, sd);
  const [pitch, r2] = rngGauss(r1, sd / 2);
  return [spread(ball, yaw, pitch), r2];
}

/** predictHitPoint's height only. */
export const predictHitHeight = (...args: Parameters<typeof predictHitPoint>): number | null =>
  predictHitPoint(...args)?.y ?? null;

/**
 * Ball center (x and height) where it meets the paddle's z, which is extrapolated
 * along the current swing (z(t) = planeZ + paddleVz·t, clamped to zRange),
 * moving toward the player, after it has bounced on the player's half (either already,
 * per `bouncedNear`, or during the prediction). Null if it won't.
 */
export function predictHitPoint(
  ball: BallState,
  P: SimParams,
  planeZ: number,
  bouncedNear: boolean,
  paddleVz = 0,
  zRange: [number, number] = [-Infinity, Infinity],
  maxSeconds = 1.5,
): { x: number; y: number } | null {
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
      return { x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t };
    }
    if (r.ball.v.z < 0 && r.ball.p.z < 0) return null; // turned away
    b = r.ball;
  }
  return null;
}
