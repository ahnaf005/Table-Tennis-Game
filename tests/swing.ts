// Test helper: drive the world with a scripted forward swing at a machine ball.
import { config, type Config, type MachineSpin } from '../src/config';
import { predictHitHeight } from '../src/game/assist';
import { machineBall } from '../src/game/ballMachine';
import { initialWorld, stepWorld, type World, type WorldEvent } from '../src/game/world';
import type { ControlInput } from '../src/input/paddleControl';
import type { BallState } from '../src/physics/ball';
import { step } from '../src/physics/simulate';

export interface Swing {
  /** Forward paddle speed at contact (m/s, toward the table). */
  forward: number;
  /** Sideways paddle speed for the whole swing (m/s, + = toward +x): a straight diagonal swing. */
  side?: number;
  /** Extra sideways speed only in the last CURVE_T before contact: a swing that curves at the end. */
  curve?: number;
  left?: boolean;
  right?: boolean;
  /** Hitting plane z (paddle z at contact). */
  planeZ?: number;
}

/** Duration of the end-of-swing curve (PLAN §4: "last ~60 ms"). */
export const CURVE_T = 0.06;

export const withConfig = (patch: (c: Config) => void): Config => {
  const c = structuredClone(config);
  patch(c);
  return c;
};

/** Time (s) and ball state when the ball crosses planeZ after its bounce on the near half. */
function crossing(ball: BallState, P: Config, planeZ: number): { t: number; b: BallState } {
  let b = ball;
  let bounced = false;
  for (let i = 1; i < 3 / P.physics.dt; i++) {
    const r = step(b, P);
    if (r.events.some((e) => e.kind === 'table' && e.p.z > 0)) bounced = true;
    if (bounced && b.p.z < planeZ && r.ball.p.z >= planeZ) return { t: i * P.physics.dt, b: r.ball };
    b = r.ball;
  }
  throw new Error('ball never reached the hitting plane');
}

export interface SwingResult {
  hit: boolean;
  /** Ball right after the paddle contact. */
  after?: BallState;
  /** Events after the hit (table/net/floor/ai). */
  eventsAfter: WorldEvent[];
  /** Ball right after the AI's return, if it returned it. */
  afterAi?: BallState;
}

/**
 * Feed one machine ball (spin, speed) and swing at it: the paddle starts behind
 * the hitting plane and moves so it reaches the plane when the ball does.
 */
export function swingAt(
  machine: { spinType: MachineSpin; spin?: number; speed?: number; spread?: number },
  swing: Swing,
  base: Config = config,
): SwingResult {
  const P = withConfig((c) => {
    Object.assign(c, structuredClone(base));
    c.machine.spinType = machine.spinType;
    c.machine.spin = machine.spin ?? c.machine.spin;
    c.machine.speed = machine.speed ?? c.machine.speed;
    c.machine.spread = machine.spread ?? 0;
    c.machine.enabled = false;
  });
  const dt = P.physics.dt;
  const planeZ = swing.planeZ ?? 1.7;
  const [ball] = machineBall(P, P.machine.seed);
  const cross = crossing(ball, P, planeZ);

  // Swing over the last 0.12 s: start 0.12·forward behind the plane, offset sideways too.
  const swingT = 0.12;
  const side = swing.side ?? 0;
  const curve = swing.curve ?? 0;
  const startZ = planeZ + swing.forward * swingT;
  const startX = cross.b.p.x - side * swingT - curve * CURVE_T;
  let w: World = initialWorld(P, ball);
  w = { ...w, player: { ...w.player, p: { x: startX, y: cross.b.p.y, z: startZ }, handX: startX, handZ: startZ } };

  const sens = P.controls.sensitivity;
  const startStep = Math.round((cross.t - swingT) / dt);
  const endStep = Math.round((cross.t + 0.1) / dt);
  const curveStep = Math.round((cross.t - CURVE_T) / dt);
  let after: BallState | undefined;
  let afterAi: BallState | undefined;
  const eventsAfter: WorldEvent[] = [];
  for (let i = 0; i < endStep + 2 / dt; i++) {
    const swinging = i >= startStep && i < endStep;
    const input: ControlInput = {
      dx: swinging ? ((side + (i >= curveStep ? curve : 0)) * dt) / sens : 0,
      dy: swinging ? (-swing.forward * dt) / sens : 0,
      wheel: 0,
      left: !!swing.left,
      right: !!swing.right,
      assistY: predictHitHeight(w.ball, P, w.player.p.z, w.bouncedNear, w.player.swing.z, [P.paddle.minZ, P.paddle.maxZ]),
    };
    const r = stepWorld(w, input, P);
    w = r.world;
    if (after) eventsAfter.push(...r.events);
    if (after && !afterAi && r.events.some((e) => e.kind === 'ai')) afterAi = w.ball;
    else if (!after && r.events.some((e) => e.kind === 'paddle')) after = w.ball; // the first hit only
    if (after && eventsAfter.some((e) => e.kind === 'floor')) break;
  }
  return { hit: !!after, after, eventsAfter, afterAi };
}
