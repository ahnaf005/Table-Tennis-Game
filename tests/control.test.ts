// Player control helpers: soft swing cap, reach assist, depth assist, risk on hard hits; Medium vs Hard AI.
import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { length, vec3 } from '../src/math/vec3';
import { ballState, type BallState } from '../src/physics/ball';
import { hitResponse } from '../src/physics/collisions';
import { applyRisk, depthAssist, predictOutcome, riskDeg } from '../src/game/assist';
import { faceNormal, initialControl, NO_INPUT, softCap, updateControl } from '../src/input/paddleControl';
import { aiOnPlayerHit } from '../src/ai/opponent';
import { HARD, MEDIUM } from '../src/ai/difficulty';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import { reference, REF } from './reference';

const dt = config.physics.dt;

describe('soft swing cap', () => {
  it('leaves slow swings almost unchanged and caps flicks below the max', () => {
    expect(length(softCap(vec3(0, 0, -2), 7))).toBeGreaterThan(1.9); // within ~3%
    expect(length(softCap(vec3(0, 0, -30), 7))).toBeLessThan(7);
    expect(length(softCap(vec3(0, 0, -30), 7))).toBeGreaterThan(length(softCap(vec3(0, 0, -10), 7)));
    expect(softCap(vec3(1, 2, 3), 0)).toEqual(vec3(1, 2, 3)); // 0 = off
  });

  it('a wild mouse flick gives at most maxSwingSpeed of paddle speed', () => {
    const P = reference((c) => (c.controls.maxSwingSpeed = 7));
    let s = initialControl(P);
    for (let i = 0; i < 60; i++) s = updateControl(s, { ...NO_INPUT, dy: -(40 * dt) / P.controls.sensitivity }, P, dt);
    expect(length(s.pose.v)).toBeLessThan(7);
  });
});

describe('reach assist', () => {
  const run = (level: number, assistX: number) => {
    const P = reference((c) => (c.assist.level = level));
    let s = initialControl(P);
    for (let i = 0; i < 120; i++) s = updateControl(s, { ...NO_INPUT, assistX }, P, dt);
    return { s, P };
  };

  it('pulls the paddle sideways toward the ball, by up to reachMax', () => {
    const { s, P } = run(1, 0.6);
    expect(s.p.x - s.handX).toBeCloseTo(P.assist.reachMax, 2);
    const near = run(1, initialControl(REF).p.x + 0.05).s;
    expect(near.p.x - near.handX).toBeCloseTo(0.05, 2);
  });

  it('adds no swing velocity, and is off at assist level 0', () => {
    const { s } = run(1, 0.6);
    expect(Math.abs(s.pose.v.x)).toBeLessThan(1e-9);
    const off = run(0, 0.6).s;
    expect(off.p.x).toBeCloseTo(off.handX, 9);
  });
});

describe('depth assist', () => {
  // The playtest case: blocking the AI's heavy topspin (8.5 m/s, ~380 rad/s) with a still paddle.
  // Ball travelling +z: topspin is ω.x > 0.
  const incoming = ballState(vec3(0, 0.25, 1.6), vec3(0, -0.8, 8.5), vec3(380, 0, 0));
  const blocked = hitResponse(incoming, faceNormal(REF.controls.baseFaceDeg, 0), vec3(), REF);

  it('a still block of heavy topspin goes long without assist, lands in with it', () => {
    const P = reference((c) => (c.assist.level = 1));
    expect(predictOutcome(blocked, P)).toBe('long');
    expect(predictOutcome(depthAssist(blocked, P), P)).toBe('in');
  });

  it('is off at level 0 and leaves good shots alone', () => {
    const off = reference((c) => (c.assist.level = 0));
    expect(depthAssist(blocked, off)).toBe(blocked);
    const good = depthAssist(blocked, reference((c) => (c.assist.level = 1)));
    expect(depthAssist(good, REF)).toBe(good);
  });
});

describe('risk on hard hits', () => {
  const P = reference((c) => Object.assign(c.controls, { riskFreeSpeed: 3, riskDegPerMps: 1.5, riskDegPer100Spin: 0.6 }));
  const ball: BallState = ballState(vec3(0, 0.25, 1.6), vec3(0, 1.5, -8));
  const yawSpread = (paddleSpeed: number) => {
    let rng = 42;
    let sum = 0;
    for (let i = 0; i < 400; i++) {
      const [b, r] = applyRisk(ball, paddleSpeed, P, rng);
      rng = r;
      sum += Math.atan2(b.v.x, -b.v.z) ** 2;
    }
    return (Math.sqrt(sum / 400) * 180) / Math.PI;
  };

  it('no spread for normal swings; it grows with swing speed and spin', () => {
    expect(riskDeg(2, 0, P.controls)).toBe(0);
    expect(applyRisk(ball, 2, P, 1)[0]).toBe(ball);
    expect(riskDeg(7, 0, P.controls)).toBeCloseTo(6, 6);
    expect(riskDeg(7, 300, P.controls)).toBeGreaterThan(riskDeg(7, 0, P.controls));
    expect(yawSpread(5)).toBeGreaterThan(2);
    expect(yawSpread(8)).toBeGreaterThan(yawSpread(5) * 1.5);
  });

  it('keeps the ball speed and is deterministic for a seed', () => {
    const [a] = applyRisk(ball, 8, P, 7);
    const [b] = applyRisk(ball, 8, P, 7);
    expect(a).toEqual(b);
    expect(length(a.v)).toBeCloseTo(length(ball.v), 9);
  });
});

describe('AI difficulty', () => {
  /** Mean speed and spin of the AI's returns to a few ordinary balls. */
  function returns(difficulty: 'medium' | 'hard') {
    const P = reference((c) => {
      c.machine.enabled = false;
      c.ai.presets = { medium: structuredClone(MEDIUM), hard: structuredClone(HARD) };
      c.ai.difficulty = difficulty;
    });
    let speed = 0;
    let spin = 0;
    let n = 0;
    for (const vx of [-0.4, 0, 0.4])
      for (const vy of [1.3, 1.6]) {
        const b = ballState(vec3(0, 0.25, 1.5), vec3(vx, vy, -6));
        let w: World = initialWorld(P, b);
        w = { ...w, ai: aiOnPlayerHit(w.ai, 0, P), player: { ...w.player, p: vec3(-1.1, 0.18, 2.4), handX: -1.1, handZ: 2.4 } };
        for (let i = 0; i < 2 / dt; i++) {
          const r = stepWorld(w, NO_INPUT, P);
          w = r.world;
          if (r.events.some((e) => e.kind === 'ai')) {
            speed += length(w.ball.v);
            spin += length(w.ball.w);
            n++;
            break;
          }
        }
      }
    return { speed: speed / n, spin: spin / n, n };
  }

  it('Medium hits slower and with much less spin than Hard', () => {
    const m = returns('medium');
    const h = returns('hard');
    expect(m.n).toBeGreaterThan(3);
    expect(h.n).toBeGreaterThan(3);
    expect(m.speed).toBeLessThan(h.speed - 1);
    expect(m.spin).toBeLessThan(h.spin * 0.7);
  });
});
