// One fixed step of the whole world: ball physics + player paddle + AI + ball machine. Pure.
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
import { aiOnPlayerHit, aiPose, initialAi, stepAi, type AiState } from '../ai/opponent';
import { aimAssist, applyRisk, depthAssist, forwardAssist } from './assist';
import { machineBall } from './ballMachine';

export interface World {
  /** Sim time (s) at the end of the last step. */
  time: number;
  ball: BallState;
  player: PaddleControl;
  ai: AiState;
  /** Seconds until the paddle can hit again. */
  hitCooldown: number;
  /** Seconds the ball has been out of play. */
  deadTime: number;
  /** Ball has bounced on the player's half since it was last hit or launched. */
  bouncedNear: boolean;
  /** Ball has bounced on the AI's half since it was last hit or launched. */
  bouncedFar: boolean;
  rng: RngState;
}

export type WorldEvent =
  | CollisionEvent
  | { kind: 'paddle'; p: Vec3; speed: number }
  | { kind: 'ai'; p: Vec3; speed: number }
  | { kind: 'machine'; p: Vec3; speed: number };

export interface WorldStep {
  world: World;
  events: WorldEvent[];
}

export function initialWorld(P: Config, ball: BallState): World {
  return {
    time: 0,
    ball,
    player: initialControl(P),
    ai: initialAi(P),
    hitCooldown: 0,
    deadTime: 0,
    bouncedNear: false,
    bouncedFar: false,
    rng: P.machine.seed,
  };
}

/** The ball is dead once it reaches the floor, flies far away, or stops. */
export const isOutOfPlay = (b: BallState, P: Config): boolean =>
  b.p.y < P.table.floorY + 0.1 || Math.abs(b.p.z) > P.debug.outOfPlayZ || length(b.v) < 0.05;

export function stepWorld(w: World, input: ControlInput, P: Config): WorldStep {
  const dt = P.physics.dt;
  const time = w.time + dt;
  const player = updateControl(w.player, input, P, dt);
  let ai = stepAi(w.ai, w.ball, time, P, w.bouncedFar);
  const r = step(w.ball, P);
  const events: WorldEvent[] = [...r.events];
  let rng = w.rng;
  let ball = r.ball;
  let hitCooldown = Math.max(0, w.hitCooldown - dt);
  let bouncedNear = w.bouncedNear || r.events.some((e) => e.kind === 'table' && e.p.z > 0);
  let bouncedFar = w.bouncedFar || r.events.some((e) => e.kind === 'table' && e.p.z < 0);

  if (hitCooldown === 0) {
    const hit = collidePaddle(w.ball, ball, w.player.pose, player.pose, effectiveHitRadius(P), P);
    if (hit) {
      [ball, rng] = applyRisk(depthAssist(aimAssist(forwardAssist(hit.ball, P), P), P), length(player.pose.v), P, rng);
      hitCooldown = P.paddle.hitCooldown;
      bouncedNear = false;
      bouncedFar = false;
      events.push({ kind: 'paddle', p: hit.ball.p, speed: length(ball.v) });
      if (P.ai.enabled) ai = aiOnPlayerHit(ai, time, P, hit.ball.p.x);
    }
  }

  // AI hit: same swept collision, its own visual radius (no assists), only while it has a plan.
  if (P.ai.enabled && ai.plan && ai.cooldown === 0 && !events.some((e) => e.kind === 'paddle')) {
    const hit = collidePaddle(w.ball, ball, aiPose(w.ai), aiPose(ai), P.paddle.radius, P);
    if (hit) {
      ball = hit.ball;
      ai = { ...ai, cooldown: P.paddle.hitCooldown };
      bouncedNear = false;
      bouncedFar = false;
      events.push({ kind: 'ai', p: hit.ball.p, speed: length(ball.v) });
    }
  }

  let deadTime = isOutOfPlay(ball, P) ? w.deadTime + dt : 0;
  if (P.machine.enabled && deadTime > P.machine.delay) {
    [ball, rng] = machineBall(P, rng);
    deadTime = 0;
    bouncedNear = false;
    bouncedFar = false;
    ai = { ...ai, plan: null, reactAt: null, nextPredictAt: null };
    events.push({ kind: 'machine', p: ball.p, speed: length(ball.v) });
  }

  return { world: { time, ball, player, ai, hitCooldown, deadTime, bouncedNear, bouncedFar, rng }, events };
}
