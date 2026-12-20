// Pure simulation step: state in → state out. Also used by AI prediction.
import { addScaled, dot, length, vec3, type Vec3 } from '../math/vec3';
import { flightAccel, integrateFlight, type BallState, type SimParams } from './ball';
import {
  bounce,
  type Contact,
  netBox,
  netResponse,
  separate,
  sphereVsBox,
  tableBox,
} from './collisions';

export type CollisionKind = 'table' | 'net' | 'floor';

export interface CollisionEvent {
  kind: CollisionKind;
  /** Ball position at contact. */
  p: Vec3;
  /** Normal speed into the surface (m/s), for sounds. */
  speed: number;
}

export interface StepResult {
  ball: BallState;
  events: CollisionEvent[];
}

/**
 * Substeps keep the ball from moving more than R/2 per collision check, so it
 * can never tunnel through the thin net, even at smash speeds.
 */
function substepCount(b: BallState, P: SimParams): number {
  const travel = length(b.v) * P.physics.dt;
  return Math.max(1, Math.ceil(travel / (P.ball.radius / 2)));
}

const UP = vec3(0, 1, 0);

/**
 * Resolve a contact found after a substep of length h. When the ball is moving
 * into the surface: rewind to the moment of contact (≈ depth / speed ago), apply
 * the response there, then fly the remaining time. Without this, discrete
 * contact detection adds or removes energy on every bounce.
 */
function contact(
  b: BallState,
  c: Contact,
  kind: CollisionKind,
  events: CollisionEvent[],
  respond: (b: BallState) => BallState,
  P: SimParams,
  h: number,
): BallState {
  const speed = -dot(b.v, c.n);
  const atSurface = separate(b, c);
  if (speed <= 0) return respond(atSurface); // resting or already separating

  events.push({ kind, p: atSurface.p, speed });
  const tau = Math.min(h, c.depth / speed);
  const a = flightAccel(b, P.physics);
  const out = respond({ ...atSurface, v: addScaled(b.v, a, -tau) });
  return {
    p: addScaled(addScaled(out.p, out.v, tau), a, 0.5 * tau * tau),
    v: addScaled(out.v, a, tau),
    w: out.w,
  };
}

/** Advance the ball by one fixed timestep (P.physics.dt). */
export function step(ball: BallState, P: SimParams): StepResult {
  const n = substepCount(ball, P);
  const h = P.physics.dt / n;
  const R = P.ball.radius;
  const near = R * 1.01; // further than this from a surface: no contact, skip the full test
  const events: CollisionEvent[] = [];
  let b = ball;

  for (let i = 0; i < n; i++) {
    b = integrateFlight(b, P.physics, h);

    const tc = b.p.y > near ? null : sphereVsBox(b.p, R, tableBox(P));
    if (tc) {
      const { tableE: e, tableMu: mu } = P.physics;
      b = contact(b, tc, 'table', events, (s) => bounce(s, tc.n, e, mu, P), P, h);
    }

    const clearOfNet = Math.abs(b.p.z) > near + P.net.thickness / 2 || b.p.y > near + P.net.height;
    const nc = clearOfNet ? null : sphereVsBox(b.p, R, netBox(P));
    if (nc) b = contact(b, nc, 'net', events, (s) => netResponse(s, nc.n, P), P, h);

    const floorY = P.table.floorY + R;
    if (b.p.y < floorY) {
      const { floorE: e, floorMu: mu } = P.physics;
      const fc: Contact = { n: UP, depth: floorY - b.p.y };
      b = contact(b, fc, 'floor', events, (s) => bounce(s, UP, e, mu, P), P, h);
    }
  }
  return { ball: b, events };
}

/** Run `steps` fixed steps, collecting every `every`-th position (for drawing paths). */
export function predictPath(ball: BallState, P: SimParams, steps: number, every = 4): Vec3[] {
  const path: Vec3[] = [ball.p];
  let b = ball;
  for (let i = 1; i <= steps; i++) {
    b = step(b, P).ball;
    if (i % every === 0) path.push(b.p);
  }
  return path;
}
