// One fixed step of the whole world: ball physics + player paddle + AI + ball machine. Pure.
import type { Config } from '../config';
import { length, vec3, type Vec3 } from '../math/vec3';
import type { RngState } from '../math/rng';
import { ballState, type BallState } from '../physics/ball';
import { collidePaddle } from '../physics/collisions';
import { step, type CollisionEvent } from '../physics/simulate';
import {
  effectiveHitRadius,
  initialControl,
  updateControl,
  type ControlInput,
  type PaddleControl,
} from '../input/paddleControl';
import { aiOnPlayerHit, aiPose, aiResetForServe, initialAi, planServe, stepAi, type AiState } from '../ai/opponent';
import { aimAssist, applyRisk, depthAssist, forwardAssist, serveAssist } from './assist';
import { machineBall } from './ballMachine';
import { playerGear } from './gear';
import { hitQuality, type HitQuality } from './quality';
import type { Hitter } from './rules';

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
  /** The server holding the ball in front of their paddle (no physics until the toss). */
  held: Hitter | null;
  /** The server who tossed the ball and hasn't struck it yet. */
  tossed: Hitter | null;
  /** Who struck the ball last (null: nobody since it was put in play). That side's paddle passes through it
   *  until the other side has played it: a follow-through can't touch it twice. */
  lastHitter: Hitter | null;
  rng: RngState;
}

export type WorldEvent =
  | CollisionEvent
  | { kind: 'paddle'; p: Vec3; speed: number; quality: HitQuality }
  | { kind: 'ai'; p: Vec3; speed: number }
  | { kind: 'machine'; p: Vec3; speed: number }
  | { kind: 'toss'; p: Vec3; speed: number; by: Hitter };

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
    held: null,
    tossed: null,
    lastHitter: null,
    rng: P.machine.seed,
  };
}

/** The ball is dead once it reaches the floor, flies far away, or comes to rest on the table. */
export const isOutOfPlay = (b: BallState, P: Config): boolean =>
  b.p.y < P.table.floorY + 0.1 ||
  Math.abs(b.p.z) > P.debug.outOfPlayZ ||
  (length(b.v) < 0.05 && b.p.y < P.ball.radius + 0.01); // (not at the top of a toss)

/**
 * Where the server holds the ball: above and in front of the paddle, at least
 * serveBehind behind their end line.
 */
export function holdPoint(w: Pick<World, 'player' | 'ai'>, who: Hitter, P: Config): Vec3 {
  const G = P.game;
  const end = P.table.length / 2 + G.serveBehind;
  if (who === 'player') {
    const p = w.player.p;
    return vec3(p.x, p.y + G.holdUp, Math.max(end, p.z - G.holdForward));
  }
  const p = w.ai.p;
  return vec3(p.x, p.y + G.holdUp, Math.min(-end, p.z + G.holdForward));
}

/** Set up the next serve: `server` holds the ball; the AI drops its plan (and will toss after serveDelay if serving). */
export function resetForServe(w: World, server: Hitter, P: Config): World {
  const ai = aiResetForServe(w.ai, server === 'ai' ? w.time + P.ai.serveDelay : null);
  return {
    ...w,
    ai,
    ball: ballState(holdPoint({ player: w.player, ai }, server, P)),
    held: server,
    tossed: null,
    lastHitter: null,
    hitCooldown: 0,
    deadTime: 0,
    bouncedNear: false,
    bouncedFar: false,
  };
}

/**
 * While the player holds the ball to serve, their paddle stays at least
 * holdForward behind it (the ball can't go past the end line), so the swing
 * after the toss always has room to build up speed.
 */
function serveStance(player: PaddleControl, P: Config): PaddleControl {
  const zMin = P.table.length / 2 + P.game.serveBehind + P.game.holdForward;
  if (player.p.z >= zMin) return player;
  const p = { ...player.p, z: zMin };
  return { ...player, p, handZ: zMin, swing: { ...player.swing, z: 0 }, pose: { ...player.pose, p, v: { ...player.pose.v, z: 0 } } };
}

export function stepWorld(w: World, input: ControlInput, P: Config): WorldStep {
  const dt = P.physics.dt;
  const time = w.time + dt;
  const controlled = updateControl(w.player, input, P, dt);
  const player = w.held === 'player' ? serveStance(controlled, P) : controlled;
  let ai = stepAi(w.ai, w.ball, time, P, w.bouncedFar, w.ai.serveIncoming && !w.bouncedNear);
  const hitCooldown0 = Math.max(0, w.hitCooldown - dt);

  // Held for the serve: the ball rides in front of the server's paddle until the toss.
  if (w.held) {
    const p = holdPoint({ player, ai }, w.held, P);
    const toss = w.held === 'player' ? !!input.toss : ai.serveAt !== null && time >= ai.serveAt;
    if (!toss) return { world: { ...w, time, player, ai, ball: ballState(p), hitCooldown: hitCooldown0, deadTime: 0 }, events: [] };
    const vy = Math.sqrt(2 * P.physics.gravity * P.game.tossHeight);
    const ball = ballState(p, vec3(0, vy, 0));
    if (w.held === 'ai') ai = planServe(ai, ball, time, P);
    return {
      world: { ...w, time, player, ai, ball, held: null, tossed: w.held, hitCooldown: hitCooldown0, deadTime: 0 },
      events: [{ kind: 'toss', p, speed: vy, by: w.held }],
    };
  }

  const r = step(w.ball, P);
  const events: WorldEvent[] = [...r.events];
  let rng = w.rng;
  let ball = r.ball;
  let hitCooldown = hitCooldown0;
  let tossed = w.tossed;
  let lastHitter = w.lastHitter;
  let bouncedNear = w.bouncedNear || r.events.some((e) => e.kind === 'table' && e.p.z > 0);
  let bouncedFar = w.bouncedFar || r.events.some((e) => e.kind === 'table' && e.p.z < 0);

  if (hitCooldown === 0 && lastHitter !== 'player') {
    const G = playerGear(P);
    const hit = collidePaddle(w.ball, ball, w.player.pose, player.pose, effectiveHitRadius(P), G);
    if (hit) {
      const serve = tossed === 'player';
      const assisted = serve
        ? serveAssist(forwardAssist(hit.ball, P), P)
        : depthAssist(aimAssist(forwardAssist(hit.ball, P), P), P);
      [ball, rng] = applyRisk(assisted, length(player.pose.v), G, rng);
      hitCooldown = P.paddle.hitCooldown;
      bouncedNear = false;
      bouncedFar = false;
      tossed = null;
      lastHitter = 'player';
      const quality = hitQuality(length(hit.offset), hit.ball.v, serve ? hit.ball.v : assisted.v, P.feedback);
      events.push({ kind: 'paddle', p: hit.ball.p, speed: length(ball.v), quality });
      if (P.ai.enabled) ai = aiOnPlayerHit(ai, time, P, hit.ball.p.x, serve);
    }
  }

  // AI hit: same swept collision, its own visual radius (no assists), only while it has a plan.
  if (P.ai.enabled && ai.plan && ai.cooldown === 0 && lastHitter !== 'ai' && !events.some((e) => e.kind === 'paddle')) {
    const hit = collidePaddle(w.ball, ball, aiPose(w.ai), aiPose(ai), P.paddle.radius, P);
    if (hit) {
      ball = hit.ball;
      ai = { ...ai, cooldown: P.paddle.hitCooldown };
      bouncedNear = false;
      bouncedFar = false;
      tossed = null;
      lastHitter = 'ai';
      events.push({ kind: 'ai', p: hit.ball.p, speed: length(ball.v) });
    }
  }

  let deadTime = isOutOfPlay(ball, P) ? w.deadTime + dt : 0;
  if (P.machine.enabled && deadTime > P.machine.delay) {
    [ball, rng] = machineBall(P, rng);
    deadTime = 0;
    bouncedNear = false;
    bouncedFar = false;
    lastHitter = null;
    ai = { ...ai, plan: null, reactAt: null, nextPredictAt: null };
    events.push({ kind: 'machine', p: ball.p, speed: length(ball.v) });
  }

  return {
    world: { time, ball, player, ai, hitCooldown, deadTime, bouncedNear, bouncedFar, held: null, tossed, lastHitter, rng },
    events,
  };
}
