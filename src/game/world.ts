// One fixed step of the whole world: ball physics + player paddle + ball machine. Pure.
import type { Config } from '../config';
import { length, type Vec3 } from '../math/vec3';
import type { RngState } from '../math/rng';
import type { BallState } from '../physics/ball';
import { collidePaddle } from '../physics/collisions';
import { step, type CollisionEvent } from '../physics/simulate';
import {
  effectiveHitRadius,
  initialControl,
  updateControl,
  type ControlInput,
  type PaddleControl,
} from '../input/paddleControl';
import { aimAssist, liftAssist } from './assist';
import { machineBall } from './ballMachine';

export interface World {
  ball: BallState;
  player: PaddleControl;
  /** Seconds until the paddle can hit again. */
  hitCooldown: number;
  /** Seconds the ball has been out of play. */
  deadTime: number;
  /** Ball has bounced on the player's half since it was last hit or launched. */
  bouncedNear: boolean;
  rng: RngState;
}

export type WorldEvent =
  | CollisionEvent
  | { kind: 'paddle'; p: Vec3; speed: number }
  | { kind: 'machine'; p: Vec3; speed: number };

export interface WorldStep {
  world: World;
  events: WorldEvent[];
}

export function initialWorld(P: Config, ball: BallState): World {
  return {
    ball,
    player: initialControl(P),
    hitCooldown: 0,
    deadTime: 0,
    bouncedNear: false,
    rng: P.machine.seed,
  };
}

/** The ball is dead once it reaches the floor, flies far away, or stops. */
export const isOutOfPlay = (b: BallState, P: Config): boolean =>
  b.p.y < P.table.floorY + 0.1 || Math.abs(b.p.z) > P.debug.outOfPlayZ || length(b.v) < 0.05;

export function stepWorld(w: World, input: ControlInput, P: Config): WorldStep {
  const dt = P.physics.dt;
  const player = updateControl(w.player, input, P, dt);
  const r = step(w.ball, P);
  const events: WorldEvent[] = [...r.events];
  let ball = r.ball;
  let hitCooldown = Math.max(0, w.hitCooldown - dt);
  let bouncedNear = w.bouncedNear || r.events.some((e) => e.kind === 'table' && e.p.z > 0);

  if (hitCooldown === 0) {
    const hit = collidePaddle(w.ball, ball, w.player.pose, player.pose, effectiveHitRadius(P), P);
    if (hit) {
      ball = liftAssist(aimAssist(hit.ball, P), P);
      hitCooldown = P.paddle.hitCooldown;
      bouncedNear = false;
      events.push({ kind: 'paddle', p: hit.ball.p, speed: length(ball.v) });
    }
  }

  let deadTime = isOutOfPlay(ball, P) ? w.deadTime + dt : 0;
  let rng = w.rng;
  if (P.machine.enabled && deadTime > P.machine.delay) {
    [ball, rng] = machineBall(P, rng);
    deadTime = 0;
    bouncedNear = false;
    events.push({ kind: 'machine', p: ball.p, speed: length(ball.v) });
  }

  return { world: { ball, player, hitCooldown, deadTime, bouncedNear, rng }, events };
}
