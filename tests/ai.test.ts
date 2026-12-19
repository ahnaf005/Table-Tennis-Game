import { describe, expect, it } from 'vitest';
import { aiOnPlayerHit, aiPreset, predictContact, solveShot } from '../src/ai/opponent';
import { initialWorld, stepWorld, type World, type WorldEvent } from '../src/game/world';
import { NO_INPUT } from '../src/input/paddleControl';
import { ballState, type BallState } from '../src/physics/ball';
import { vec3 } from '../src/math/vec3';
import type { Config } from '../src/config';
import { REF, reference } from './reference';

const P = reference((c) => (c.machine.enabled = false));

/** A player's shot from behind their end line toward the AI. Spin about x: + = backspin here. */
const shot = (x: number, vx: number, vy: number, vz: number, wx = 0): BallState => ({
  ...ballState(vec3(x, 0.25, 1.5), vec3(vx, vy, vz)),
  w: vec3(wx, 0, 0),
});

/** The same shot with the lowest launch angle that reaches the AI legally. */
function legal(x: number, vx: number, vz: number, wx = 0): BallState {
  const vy = [0.5, 1, 1.5, 2, 2.5].find((y) => predictContact(shot(x, vx, y, vz, wx), P));
  if (vy === undefined) throw new Error(`no legal launch for ${x} ${vx} ${vz} ${wx}`);
  return shot(x, vx, vy, vz, wx);
}

/** Run the world with the AI reacting as if the player just hit `ball`; report what the AI did. */
function aiReturn(ball: BallState, C: Config = P, maxSteps = 900) {
  let w: World = initialWorld(C, ball);
  w = { ...w, ai: aiOnPlayerHit(w.ai, 0, C) };
  let hit = false;
  for (let i = 0; i < maxSteps; i++) {
    const r = stepWorld(w, NO_INPUT, C);
    w = r.world;
    for (const e of r.events) {
      if (e.kind === 'ai') hit = true;
      else if (hit && e.kind === 'table') return { hit, land: e.p, world: w };
      else if (hit && e.kind === 'floor') return { hit, land: null, world: w };
    }
  }
  return { hit, land: null, world: w };
}

describe('AI prediction', () => {
  it('meets a normal ball after its bounce, inside the reachable depth band', () => {
    const c = predictContact(legal(0, 0, -6), P)!;
    expect(c).not.toBeNull();
    expect(c.dtBounce).toBeGreaterThan(0);
    expect(c.dt).toBeGreaterThan(c.dtBounce);
    expect(c.ball.p.z).toBeLessThanOrEqual(P.ai.zNear);
    expect(c.ball.p.z).toBeGreaterThanOrEqual(P.ai.zFar);
    expect(c.ball.p.y).toBeGreaterThanOrEqual(P.ai.minContactY);
  });

  it('ignores balls that are not legal returns', () => {
    expect(predictContact(shot(0, 0, 0, -2), P)).toBeNull(); // lands on the player's own half
    expect(predictContact(shot(0, 0, 3, -9), P)).toBeNull(); // flies long
    expect(predictContact(shot(0, 0, 0, 6), P)).toBeNull(); // moving away from the AI
  });

  it('takes the ball later when it cannot get there in time', () => {
    const ball = legal(0, 0, -7);
    const early = predictContact(ball, P)!;
    const late = predictContact(ball, P, { slack: (_, dt) => dt - (early.dt + 0.1) })!;
    expect(late.dt).toBeGreaterThanOrEqual(early.dt + 0.1 - 1e-9);
    expect(late.ball.p.z).toBeLessThan(early.ball.p.z);
  });
});

describe('AI shot solver', () => {
  it.each([
    ['flat', legal(0, 0, -6)],
    ['diagonal', legal(-0.4, 0.6, -6)],
    ['backspin', legal(0, 0, -5, 80)],
    ['topspin', legal(0.3, -0.4, -6, -80)],
  ])('lands a %s ball on the target', (_, ball) => {
    const c = predictContact(ball, P)!;
    for (const target of [{ x: 0, z: 0.8 }, { x: -0.4, z: 0.6 }, { x: 0.4, z: 1 }]) {
      const s = solveShot(c.ball, target, aiPreset(P), P);
      expect(s.land.in).toBe(true);
      expect(s.err).toBeLessThan(P.ai.solveTolerance);
    }
  });
});

describe('AI returns', () => {
  it('returns most ordinary player shots onto the table', () => {
    let legal = 0;
    let landedIn = 0;
    for (const vz of [-5, -7])
      for (const vx of [-1, -0.5, 0, 0.5, 1])
        for (const x of [-0.4, 0.4])
          for (const wx of [-80, 0, 80]) {
            const vy = [0.5, 1, 1.5, 2, 2.5].find((y) => predictContact(shot(x, vx, y, vz, wx), P));
            if (vy === undefined) continue;
            legal++;
            const r = aiReturn(shot(x, vx, vy, vz, wx));
            if (r.land && r.land.z > 0) landedIn++;
          }
    expect(legal).toBeGreaterThan(40);
    expect(landedIn / legal).toBeGreaterThan(0.85);
  });

  it('is deterministic', () => {
    const run = () => aiReturn(shot(0.2, -0.3, 1.2, -6, 40)).world;
    expect(run()).toEqual(run());
  });

  it('10+ hit rallies happen against a mirror of itself (Medium pace)', () => {
    // Each AI return is turned 180° about the vertical axis and sent back as the
    // "player's" shot once it has reached the player's half (so the AI gets the
    // real flight time to recover): a stand-in for a player who returns like the AI.
    const MEDIUM_REF = {
      ...P.ai.presets.medium,
      reactionDelay: 0.22, maxSpeed: 2.6, maxAccel: 20, predictionErrorStd: 0.08, refineErrorFactor: 0.3, aimErrorStd: 0.2,
      blockMin: 1.5, blockMax: 2.5, driveMin: 3, driveMax: 4.5, topspinMin: 3.5, topspinMax: 5, smashMin: 5, smashMax: 6.5,
      topspinShare: 0.3, spinScale: 0.5, dropShare: 0, targetDepth: 0.8, targetSpread: 0.25,
    };
    const rally = (seed: number) => {
      const C = reference((c) => {
        c.machine.enabled = false;
        c.ai.seed = seed;
        c.ai.presets.medium = MEDIUM_REF;
      });
      let w: World = initialWorld(C, legal(0, 0, -6));
      w = { ...w, ai: aiOnPlayerHit(w.ai, 0, C), player: { ...w.player, p: vec3(-1.1, 0.18, 2.4), handX: -1.1, handZ: 2.4 } };
      let hits = 0;
      let pending: BallState | null = null;
      for (let i = 0; i < 240 * 40 && hits < 12; i++) {
        const r = stepWorld(w, NO_INPUT, C);
        w = r.world;
        if (r.events.some((e: WorldEvent) => e.kind === 'floor')) break;
        if (r.events.some((e) => e.kind === 'ai')) {
          hits++;
          const b = w.ball;
          pending = { p: vec3(-b.p.x, b.p.y, -b.p.z), v: vec3(-b.v.x, b.v.y, -b.v.z), w: vec3(-b.w.x, b.w.y, -b.w.z) };
        }
        if (pending && r.events.some((e) => e.kind === 'table' && e.p.z > 0)) {
          hits++; // the mirrored "player" hit
          w = { ...w, ball: pending, bouncedFar: false, bouncedNear: false, lastHitter: 'player', ai: aiOnPlayerHit({ ...w.ai, plan: null }, w.time, C, pending.p.x) };
          pending = null;
        }
      }
      return hits;
    };
    const hits = [777, 1, 2, 3, 4, 5, 6, 7].map(rally);
    expect(hits.filter((h) => h >= 10).length).toBeGreaterThanOrEqual(2);
  });
});

describe('AI positioning', () => {
  /** Run the AI against `ball` and record every AI state. */
  function trace(ball: BallState, fromX = 0, seconds = 2.5) {
    let w: World = initialWorld(P, ball);
    // The player's paddle is parked out of the way so it can't return the ball.
    w = { ...w, ai: aiOnPlayerHit(w.ai, 0, P, fromX), player: { ...w.player, p: vec3(-P.controls.xRange, 0.18, P.paddle.maxZ), handX: -P.controls.xRange, handZ: P.paddle.maxZ } };
    const states = [w.ai];
    let hit = false;
    for (let i = 0; i < seconds / P.physics.dt; i++) {
      const r = stepWorld(w, NO_INPUT, P);
      w = r.world;
      states.push(w.ai);
      if (r.events.some((e) => e.kind === 'ai')) hit = true;
    }
    return { states, hit };
  }

  it('does not reach into the court near the net: same depth limit as the player', () => {
    expect(P.ai.netGap).toBe(P.paddle.minZ);
    expect(P.ai.zNear).toBe(-P.paddle.minZ);
    // Lands ~0.4 m behind the net: the AI may only meet it once it has come back to its end line.
    for (const ball of [ballState(vec3(0, 0.3, 0.9), vec3(0, 1.5, -3)), ballState(vec3(0.3, 0.25, 0.6), vec3(-0.5, 1, -2.2))]) {
      const c = predictContact(ball, P);
      if (c) expect(c.ball.p.z).toBeLessThanOrEqual(-P.paddle.minZ + 1e-9);
      for (const a of trace(ball).states) expect(a.p.z).toBeLessThanOrEqual(-P.paddle.minZ + 1e-9);
    }
  });

  it('never crosses its net gap or dips into the table, and clamped motion gives no speed', () => {
    for (const ball of [ballState(vec3(0, 0.3, 0.9), vec3(0, 1.5, -3)), ballState(vec3(0.3, 0.25, 0.6), vec3(-0.5, 1, -2.2)), legal(0, 0, -6)]) {
      for (const a of trace(ball).states) {
        expect(a.p.z).toBeLessThanOrEqual(-P.ai.netGap + 1e-9);
        expect(Math.abs(a.p.x)).toBeLessThanOrEqual(P.ai.xRange + 1e-9);
        if (Math.abs(a.p.z) < P.table.length / 2 && Math.abs(a.p.x) < P.table.width / 2)
          expect(a.p.y).toBeGreaterThanOrEqual(P.ai.minPaddleY - 1e-9);
        if (a.p.z >= -P.ai.netGap - 1e-9) expect(a.u.z).toBeLessThanOrEqual(0);
      }
    }
  });

  it('keeps re-predicting while the ball comes in, until the shot is solved', () => {
    const { states } = trace(legal(0.3, -0.2, -6));
    const coarse = states.filter((a) => a.plan && !a.plan.refined).map((a) => a.plan!.contact);
    const distinct = new Set(coarse.map((c) => `${c.x},${c.y},${c.z}`));
    expect(distinct.size).toBeGreaterThanOrEqual(2);
    expect(states.some((a) => a.plan?.refined)).toBe(true);
  });

  it('recovers toward a ready spot that leans to where the player hit from', () => {
    const end = (fromX: number) => trace(legal(0, 0, -6), fromX, 2.5).states.at(-1)!.p;
    expect(end(0.8).x).toBeGreaterThan(0.1);
    expect(end(-0.8).x).toBeLessThan(-0.1);
    expect(end(0).z).toBeCloseTo(P.ai.ready.z, 1);
  });
});

it('reference tuning is frozen for AI tests', () => {
  expect(REF.ai.presets.medium.reactionDelay).toBe(0.18);
});
