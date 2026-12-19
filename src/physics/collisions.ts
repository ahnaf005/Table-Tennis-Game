import {
  add,
  addScaled,
  clamp,
  cross,
  dot,
  length,
  scale,
  sub,
  vec3,
  type Vec3,
} from '../math/vec3';
import type { BallState, SimParams } from './ball';

export interface Box {
  min: Vec3;
  max: Vec3;
}

export interface Contact {
  /** Unit normal pointing from the surface toward the ball center. */
  n: Vec3;
  /** Penetration depth (≥ 0). */
  depth: number;
}

/** Sphere vs axis-aligned box. Returns null when not touching. */
export function sphereVsBox(c: Vec3, r: number, box: Box): Contact | null {
  const q = vec3(
    clamp(c.x, box.min.x, box.max.x),
    clamp(c.y, box.min.y, box.max.y),
    clamp(c.z, box.min.z, box.max.z),
  );
  const d = sub(c, q);
  const dist = length(d);
  if (dist >= r) return null;
  if (dist > 1e-9) return { n: scale(d, 1 / dist), depth: r - dist };

  // Center inside the box (shouldn't happen with substepping): exit via the nearest face.
  const faces: [number, Vec3][] = [
    [c.x - box.min.x, vec3(-1, 0, 0)],
    [box.max.x - c.x, vec3(1, 0, 0)],
    [c.y - box.min.y, vec3(0, -1, 0)],
    [box.max.y - c.y, vec3(0, 1, 0)],
    [c.z - box.min.z, vec3(0, 0, -1)],
    [box.max.z - c.z, vec3(0, 0, 1)],
  ];
  const [pen, n] = faces.reduce((a, b) => (b[0] < a[0] ? b : a));
  return { n, depth: pen + r };
}

/**
 * Impulse response against a static surface with normal n.
 * Normal: restitution e. Tangential: Coulomb friction (mu) on the contact-point
 * slip velocity, capped at `grip` × the impulse that would make the ball roll
 * (grip 1 = roll, > 1 = elastic rubber overshoot). The same tangential impulse
 * updates both linear and angular velocity.
 */
export function bounce(
  b: BallState,
  n: Vec3,
  e: number,
  mu: number,
  P: SimParams,
  grip = 1,
): BallState {
  const vn = dot(b.v, n);
  if (vn >= 0) return b; // separating

  const { mass: m, radius: R, inertiaFactor: k } = P.ball;
  const jn = -(1 + e) * m * vn;
  let v = addScaled(b.v, n, jn / m);
  let w = b.w;

  const r = scale(n, -R); // center → contact point
  const vt = addScaled(b.v, n, -vn);
  const slip = add(vt, cross(b.w, r));
  const slipLen = length(slip);
  if (slipLen > 1e-9) {
    const jRoll = (grip * slipLen * m * k) / (1 + k);
    const j = Math.min(mu * jn, jRoll);
    const J = scale(slip, -j / slipLen);
    v = addScaled(v, J, 1 / m);
    w = addScaled(w, cross(r, J), 1 / (k * m * R * R));
  }
  return { p: b.p, v, w };
}

/** Push the ball out of the surface along the contact normal. */
export const separate = (b: BallState, c: Contact): BallState => ({
  ...b,
  p: addScaled(b.p, c.n, c.depth),
});

export function tableBox(P: SimParams): Box {
  const { width: w, length: l, thickness: t } = P.table;
  return { min: vec3(-w / 2, -t, -l / 2), max: vec3(w / 2, 0, l / 2) };
}

export function netBox(P: SimParams): Box {
  const half = P.table.width / 2 + P.net.overhang;
  const t = P.net.thickness / 2;
  return { min: vec3(-half, 0, -t), max: vec3(half, P.net.height, t) };
}

/** Net hit: weak bounce, then extra damping of tangential velocity and spin. */
export function netResponse(b: BallState, n: Vec3, P: SimParams): BallState {
  const out = bounce(b, n, P.physics.netE, P.physics.netMu, P);
  const vn = dot(out.v, n);
  const vt = addScaled(out.v, n, -vn);
  const d = P.physics.netDamping;
  return { p: out.p, v: add(scale(n, vn), scale(vt, d)), w: scale(out.w, d) };
}

// ---------------------------------------------------------------------------
// Paddle

export interface PaddlePose {
  /** Blade center (m). */
  p: Vec3;
  /** Swing velocity used for the hit response (m/s). */
  v: Vec3;
  /** Unit face normal (the side that faces the opponent). */
  n: Vec3;
}

export interface PaddleHit {
  ball: BallState;
  /** Contact point on the face, relative to the blade center (in the face plane). */
  offset: Vec3;
}

/**
 * Swept ball-vs-disc test in the paddle's frame, so fast swings never pass
 * through the ball. `from`/`to` are the paddle poses at the start and end of
 * the step; `ball0`/`ball1` the ball states at the start and end of the step.
 * Returns the post-hit ball, or null if they didn't touch.
 */
export function collidePaddle(
  ball0: BallState,
  ball1: BallState,
  from: PaddlePose,
  to: PaddlePose,
  hitRadius: number,
  P: SimParams,
): PaddleHit | null {
  const R = P.ball.radius;
  const n = to.n;
  const q0 = sub(ball0.p, from.p);
  const q1 = sub(ball1.p, to.p);
  const d0 = dot(q0, n);
  const d1 = dot(q1, n);
  const vRel = sub(ball1.v, to.v);

  // Which face the ball is on: where it started, or (if it started touching) where it came from.
  const side = Math.abs(d0) > 1e-9 ? Math.sign(d0) : -Math.sign(dot(vRel, n)) || 1;
  const s0 = side * d0;
  const s1 = side * d1;

  let t: number;
  if (s0 > R) {
    if (s1 > R) return null; // stayed clear of the face plane
    t = (s0 - R) / (s0 - s1);
  } else if (s0 > -R) {
    t = 0; // already touching at the start of the step
  } else {
    return null; // behind the blade
  }

  const q = addScaled(q0, sub(q1, q0), t);
  const offset = addScaled(q, n, -dot(q, n));
  if (length(offset) > hitRadius) return null;

  const nn = scale(n, side);
  const out = hitResponse(ball1, nn, to.v, P);
  return { ball: { ...out, p: add(add(to.p, offset), scale(nn, R + 1e-4)) }, offset };
}

/**
 * Ball velocity and spin after a paddle hit, computed in the paddle frame.
 * `nn` is the face normal pointing toward the ball, `paddleV` the paddle velocity.
 * Shared by the swept collision and by the AI's shot solver (same physics for both).
 */
export function hitResponse(ball: BallState, nn: Vec3, paddleV: Vec3, P: SimParams): BallState {
  let rel = sub(ball.v, paddleV);
  // Contact was detected, so treat it as approaching even if the velocities disagree
  // (the player's position follows the mouse directly while velocity is smoothed).
  const minApproach = 0.1;
  const vn = dot(rel, nn);
  if (vn > -minApproach) rel = addScaled(rel, nn, -minApproach - vn);

  const { e, mu, grip } = P.paddle;
  const out = bounce({ p: ball.p, v: rel, w: ball.w }, nn, e, mu, P, grip);
  return { p: ball.p, v: add(out.v, paddleV), w: out.w };
}
