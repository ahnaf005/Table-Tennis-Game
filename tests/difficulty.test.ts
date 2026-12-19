import { describe, expect, it } from 'vitest';
import { EASY, HARD, MEDIUM, PRESETS, type AiPreset } from '../src/ai/difficulty';
import { aiOnPlayerHit, aiPreset, chooseTarget, landing, perceived, predictContact, solveShot } from '../src/ai/opponent';
import type { Config } from '../src/config';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import { NO_INPUT } from '../src/input/paddleControl';
import { length, vec3 } from '../src/math/vec3';
import { ballState, type BallState } from '../src/physics/ball';
import { hitResponse } from '../src/physics/collisions';
import { reference } from './reference';

type Level = keyof typeof PRESETS;

/** Reference tuning with the shipped presets (Medium included), at one level. */
const atLevel = (d: Level, patch: (c: Config) => void = () => {}) =>
  reference((c) => {
    c.machine.enabled = false;
    c.ai.presets = { easy: structuredClone(EASY), medium: structuredClone(MEDIUM), hard: structuredClone(HARD) };
    c.ai.difficulty = d;
    patch(c);
  });

interface Return {
  hit: boolean;
  /** Where the return first lands on the player's half (null: no hit, or it missed). */
  land: { x: number; z: number } | null;
  speed: number;
  minAiZ: number;
  blunder: boolean;
}

/** Play one incoming ball (the player hit it from `fromX`) and watch the AI's return. */
function play(ball: BallState, P: Config, fromX = 0, seed = 1): Return {
  let w: World = initialWorld(P, ball);
  w = { ...w, ai: { ...aiOnPlayerHit(w.ai, 0, P, fromX), rng: seed * 7919 }, player: { ...w.player, p: vec3(-1.1, 0.18, 2.4), handX: -1.1, handZ: 2.4 } };
  const out: Return = { hit: false, land: null, speed: 0, minAiZ: -Infinity, blunder: false };
  let blunder = false;
  let bounces = 0;
  for (let i = 0; i < 3 / P.physics.dt; i++) {
    if (w.ai.plan?.refined) blunder = (w.ai.plan.blunder ?? 0) !== 0;
    const r = stepWorld(w, NO_INPUT, P);
    w = r.world;
    out.minAiZ = Math.max(out.minAiZ, w.ai.p.z);
    for (const e of r.events) {
      if (!out.hit && (e.kind === 'floor' || (e.kind === 'table' && ++bounces === 2))) return out; // the AI missed it
      if (e.kind === 'ai' && !out.hit) Object.assign(out, { hit: true, speed: length(w.ball.v), blunder });
      else if (out.hit && e.kind === 'table') return { ...out, land: e.p.z > 0 ? { x: e.p.x, z: e.p.z } : null };
      else if (out.hit && e.kind === 'floor') return out;
    }
  }
  return out;
}

/** 90 ordinary player shots: three directions × heights × speeds, from both sides. */
function* ordinaryBalls(): Generator<[BallState, number]> {
  for (const vx of [-0.5, -0.25, 0, 0.25, 0.5])
    for (const vy of [1.2, 1.4, 1.6])
      for (const vz of [-5, -6.5, -8]) for (const fx of [-0.4, 0.4]) yield [ballState(vec3(fx, 0.25, 1.5), vec3(vx, vy, vz)), fx];
}

function stats(d: Level, patch?: (c: Config) => void) {
  const P = atLevel(d, patch);
  let seed = 1;
  const rs = [...ordinaryBalls()].map(([b, fx]) => play(b, P, fx, seed++));
  const hits = rs.filter((r) => r.hit);
  const ins = hits.filter((r) => r.land);
  return {
    hits: hits.length,
    ins: ins.length,
    speed: hits.reduce((s, r) => s + r.speed, 0) / hits.length,
    blunders: hits.filter((r) => r.blunder),
  };
}

describe('difficulty presets', () => {
  it('come in menu order and step up in every trait', () => {
    expect(Object.keys(PRESETS)).toEqual(['easy', 'medium', 'hard']);
    const up = (k: keyof AiPreset) => [EASY[k], MEDIUM[k], HARD[k]];
    const rising = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]);
    for (const k of ['maxSpeed', 'spinRead', 'spinScale', 'awayShare', 'depthVary', 'spinVary', 'targetSpread', 'topspinShare'] as const)
      expect(rising(up(k)), k).toBe(true);
    for (const k of ['reactionDelay', 'predictionErrorStd', 'unforcedError', 'smashHeight', 'reach'] as const)
      expect(rising(up(k).reverse()), k).toBe(true);
  });

  it('Easy stays behind its end line like the player; Medium and Hard may step in', () => {
    const P = atLevel('easy');
    expect(EASY.reach).toBe(P.paddle.minZ);
    expect(MEDIUM.reach).toBeLessThan(P.paddle.minZ);
    expect(HARD.reach).toBeLessThan(MEDIUM.reach);
  });

  it('Easy never smashes', () => {
    expect(EASY.smashHeight).toBeGreaterThanOrEqual(1.5);
  });
});

describe('reach by level', () => {
  // Short balls: first bounce ~0.4–0.5 m behind the net, second ~0.8–0.9 m (well before the end line).
  const shorts = [ballState(vec3(0, 0.2, 0.25), vec3(0, 1, -2.1)), ballState(vec3(0.2, 0.2, 0.25), vec3(-0.3, 1, -2.4))];

  it('Easy never crosses its reach line and lets short balls go', () => {
    const P = atLevel('easy');
    for (const b of shorts) {
      expect(predictContact(b, P)).toBeNull();
      const r = play(b, P);
      expect(r.minAiZ).toBeLessThanOrEqual(-EASY.reach + 1e-9);
      expect(r.hit).toBe(false);
    }
  });

  it('Hard steps in over the table and returns them, but never past its own reach line', () => {
    const P = atLevel('hard');
    for (const b of shorts) {
      const c = predictContact(b, P)!;
      expect(c).not.toBeNull();
      expect(c.ball.p.z).toBeGreaterThan(-EASY.reach); // in front of the end line
      const r = play(b, P);
      expect(r.minAiZ).toBeLessThanOrEqual(-HARD.reach + 1e-9);
      expect(r.minAiZ).toBeGreaterThan(-EASY.reach);
      expect(r.land).not.toBeNull();
    }
  });

  it('the reach is a live per-level value', () => {
    const P = atLevel('hard', (c) => (c.ai.presets.hard.reach = 1.2));
    expect(aiPreset(P).reach).toBe(1.2);
    expect(play(shorts[0], P).minAiZ).toBeLessThanOrEqual(-1.2 + 1e-9);
  });
});

describe('spin reading', () => {
  const P = atLevel('hard');
  // A heavy backspin ball after its bounce, coming at the AI.
  const chop = ballState(vec3(0, 0.25, -1.5), vec3(0, 1, -5), vec3(-150, 0, 0));
  const target = { x: 0, z: 0.8 };
  const miss = (spinRead: number) => {
    const shot = solveShot(perceived(chop, { ...HARD, spinRead }), target, HARD, P);
    const l = landing(hitResponse(chop, shot.n, shot.v, P), P);
    return Math.hypot(l.x - target.x, l.z - target.z) + (l.in ? 0 : 1);
  };

  it('a perfect read lands on target; ignoring the backspin puts it into the net or short', () => {
    expect(miss(1)).toBeLessThan(P.ai.solveTolerance);
    expect(miss(0)).toBeGreaterThan(miss(1) + 0.3);
    expect(miss(0.5)).toBeGreaterThan(miss(1));
  });

  it('perceived spin scales only the spin', () => {
    const b = perceived(chop, { ...HARD, spinRead: 0.5 });
    expect(b.w.x).toBeCloseTo(-75, 9);
    expect(b.v).toEqual(chop.v);
    expect(b.p).toEqual(chop.p);
  });
});

describe('targets', () => {
  it('aims away from the player on awayShare, at the edge of the spread', () => {
    const p = { ...HARD, awayShare: 1, targetSpread: 0.3, depthVary: 0 };
    expect(chooseTarget(0.4, p, 0, 0, 0.5, 0.5)).toEqual({ x: -0.3, z: p.targetDepth });
    expect(chooseTarget(-0.4, p, 0, 0, 0.5, 0.5)).toEqual({ x: 0.3, z: p.targetDepth });
  });

  it('otherwise picks within the spread and the depth range', () => {
    for (const u of [0, 0.3, 0.99]) {
      const t = chooseTarget(0.4, HARD, 0.999, 0.5, u, u);
      expect(Math.abs(t.x)).toBeLessThanOrEqual(HARD.targetSpread);
      expect(Math.abs(t.z - HARD.targetDepth)).toBeLessThanOrEqual(HARD.depthVary);
    }
    expect(chooseTarget(0.4, EASY, 0.5, 0.5, 0.5, 0.2).z).toBe(EASY.targetDepth); // Easy: no depth changes
  });
});

describe('unforced errors', () => {
  it('a blundered shot misses; with no errors the same AI keeps the ball in', () => {
    const always = stats('hard', (c) => (c.ai.presets.hard.unforcedError = 1));
    const never = stats('hard', (c) => (c.ai.presets.hard.unforcedError = 0));
    expect(always.blunders.length).toBe(always.hits);
    expect(always.ins).toBeLessThan(always.hits * 0.2);
    expect(never.blunders.length).toBe(0);
    expect(never.ins).toBeGreaterThan(never.hits * 0.9);
  });
});

describe('the levels play differently', () => {
  const s = { easy: stats('easy'), medium: stats('medium'), hard: stats('hard') };

  it('higher levels reach more balls, keep more in and hit harder', () => {
    expect(s.easy.hits).toBeLessThan(s.medium.hits);
    expect(s.medium.hits).toBeLessThanOrEqual(s.hard.hits);
    expect(s.easy.ins).toBeLessThan(s.medium.ins - 5);
    expect(s.medium.ins).toBeLessThanOrEqual(s.hard.ins);
    expect(s.easy.speed).toBeLessThan(s.medium.speed - 0.3);
    expect(s.medium.speed).toBeLessThan(s.hard.speed - 0.5);
  });

  it('every level stays playable: Easy still returns most balls it reaches', () => {
    expect(s.easy.ins).toBeGreaterThan(s.easy.hits * 0.7);
    expect(s.hard.ins).toBeGreaterThan(s.hard.hits * 0.9);
  });
});
