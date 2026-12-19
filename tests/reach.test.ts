// Player reach limits, forward assist, volley rule, AI drop shots.
import { describe, expect, it } from 'vitest';
import { length, vec3 } from '../src/math/vec3';
import { ballState } from '../src/physics/ball';
import { step } from '../src/physics/simulate';
import { hitResponse } from '../src/physics/collisions';
import { forwardAssist } from '../src/game/assist';
import { isObstruction } from '../src/game/rules';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import { initialTracker, observe, type PointRecord, type TelemetryRecord, type Tracker } from '../src/game/telemetry';
import { aimYawDeg, faceNormal, initialControl, NO_INPUT, updateControl, type ControlInput } from '../src/input/paddleControl';
import { aiPreset, solveShot } from '../src/ai/opponent';
import { reference } from './reference';

const P = reference((c) => {
  c.machine.enabled = false;
  c.ai.enabled = false;
  c.assist.level = 1;
});
const dt = P.physics.dt;
const DEG = Math.PI / 180;

describe('paddle limits', () => {
  const push = (input: Partial<ControlInput>, steps = 240) => {
    let s = initialControl(P);
    for (let i = 0; i < steps; i++) s = updateControl(s, { ...NO_INPUT, ...input }, P, dt);
    return s;
  };

  it('stops at minZ, just inside the end line (never over the court); pushing against it adds no swing speed', () => {
    const s = push({ dy: -50 });
    expect(s.p.z).toBeCloseTo(P.paddle.minZ, 9);
    expect(Math.abs(s.pose.v.z)).toBeLessThan(1e-3);
  });

  it('moves sensitivity m per pixel', () => {
    let s = initialControl(P);
    const z0 = s.p.z;
    s = updateControl(s, { ...NO_INPUT, dy: 40 }, P, dt);
    expect(s.p.z - z0).toBeCloseTo(40 * P.controls.sensitivity, 9);
  });

  it('stays ball radius + 2 cm above the table and never brushes down into it', () => {
    let s = initialControl(P);
    s = { ...s, handZ: 1.25, p: vec3(0, 0.04, 1.25) };
    for (let i = 0; i < 120; i++) s = updateControl(s, { ...NO_INPUT, dx: 0.5, right: true, assistY: -0.2 }, P, dt);
    expect(s.p.y).toBeGreaterThanOrEqual(P.ball.radius + 0.02 - 1e-9);
    expect(s.pose.v.y).toBeGreaterThanOrEqual(0);
  });

  it('the height assist follows a high ball up to maxHeight', () => {
    expect(push({ assistY: 0.55 }).p.y).toBeCloseTo(0.55, 2);
    expect(push({ assistY: 1.2 }).p.y).toBeCloseTo(P.controls.maxHeight, 2);
  });
});

describe('returns go toward the opponent, not sideways', () => {
  const heading = (vx: number, vz: number) => Math.atan2(vx, -vz) / DEG;

  it('a paddle sliding sideways (reaching for the ball) keeps its face square', () => {
    expect(aimYawDeg(vec3(2, 0, 0), P.controls)).toBe(0);
    expect(aimYawDeg(vec3(-2, 0, 0.5), P.controls)).toBe(0);
    expect(Math.abs(aimYawDeg(vec3(1, 0, -3), P.controls))).toBeGreaterThan(5); // a real angled swing still aims
  });

  it('a return squirting sideways or back is turned toward the opponent, keeping its speed', () => {
    for (const [vx, vz] of [[4, 0.5], [-3, -0.3], [3, -1], [-2, 1.5]]) {
      const b = ballState(vec3(0.3, 0.2, 1.5), vec3(vx, 1, vz));
      const out = forwardAssist(b, P);
      expect(Math.abs(heading(out.v.x, out.v.z))).toBeLessThanOrEqual(P.assist.maxSideDeg + 1e-6);
      expect(Math.hypot(out.v.x, out.v.z)).toBeCloseTo(Math.hypot(vx, vz), 9);
      expect(out.v.y).toBe(1);
    }
  });

  it('a forward return is untouched; nothing changes at assist 0', () => {
    const fwd = ballState(vec3(0, 0.2, 1.5), vec3(1.5, 1, -6));
    expect(forwardAssist(fwd, P)).toBe(fwd);
    const side = ballState(vec3(0, 0.2, 1.5), vec3(4, 1, 0.5));
    expect(forwardAssist(side, reference((c) => (c.assist.level = 0)))).toBe(side);
  });

  it('a sideways slide into the ball: square face + forward assist keep it heading at the opponent', () => {
    for (const vin of [2, 4, 7])
      for (const slide of [1, 2, 3]) {
        const b = ballState(vec3(0, 0.2, 1.5), vec3(0, -0.5, vin));
        const n = faceNormal(6, aimYawDeg(vec3(slide, 0, 0), P.controls));
        const out = forwardAssist(hitResponse(b, n, vec3(slide, 0, 0), P), P);
        expect(out.v.z).toBeLessThan(0);
        expect(Math.abs(heading(out.v.x, out.v.z))).toBeLessThanOrEqual(P.assist.maxSideDeg + 1e-6);
      }
  });
});

describe('volley / obstruction rule', () => {
  const b = (z: number, vz: number, x = 0) => ballState(vec3(x, 0.2, z), vec3(0, 0, vz));

  it('after a bounce on your half it is always legal, over the table or not', () => {
    expect(isObstruction(b(0.5, 3), true, 1, P)).toBe(false);
    expect(isObstruction(b(1.8, 3), true, 1, P)).toBe(false);
  });

  it('before the bounce, over your half or coming toward it, it is a fault', () => {
    expect(isObstruction(b(0.5, 3), false, 1, P)).toBe(true); // over the table
    expect(isObstruction(b(-0.2, 4), false, 1, P)).toBe(true); // still over the AI half, coming toward you
    expect(isObstruction(b(0.5, -3), false, 1, P)).toBe(true); // over your half, even moving away
  });

  it('a ball already past your end or side line without bouncing may be touched (it was out)', () => {
    expect(isObstruction(b(1.6, 4), false, 1, P)).toBe(false);
    expect(isObstruction(b(0.8, 4, 0.9), false, 1, P)).toBe(false);
  });

  it('mirrors for the AI side', () => {
    expect(isObstruction(b(-0.5, -3), false, -1, P)).toBe(true);
    expect(isObstruction(b(-1.6, -4), false, -1, P)).toBe(false);
    expect(isObstruction(b(-0.5, -3), true, -1, P)).toBe(false);
  });

  it('telemetry scores a volley as the player’s lost point', () => {
    // Machine-like ball from the AI side; the player's paddle waits just inside the end line, before its bounce.
    const C = reference((c) => {
      c.machine.enabled = false;
      c.ai.enabled = false;
      c.assist.level = 0;
    });
    const ball = ballState(vec3(0, 0.3, -1.2), vec3(0, 1.5, 9));
    // Height of the ball where it passes z = 1.25 (still over the table), before any bounce: the paddle waits there.
    let b = ball;
    while (b.p.z < 1.25) {
      const r = step(b, C);
      expect(r.events.some((e) => e.kind === 'table')).toBe(false);
      b = r.ball;
    }
    const y = b.p.y;
    let w: World = initialWorld(C, ball);
    w = { ...w, player: { ...w.player, p: vec3(0, y, 1.25), handX: 0, handZ: 1.25 } };
    let tr: Tracker = { ...initialTracker(), live: { by: 'ai' as const, shot: { type: 'shot' as const, who: 'ai' as const, t: 0, speed: 5, topspin: 0, sidespin: 0, spin: 0, paddleSpeed: 3, shotType: null, land: null, peak: null, intercept: null }, landed: false, net: false, endX: null }, hits: 1 };
    const out: TelemetryRecord[] = [];
    for (let i = 0; i < 1 / dt; i++) {
      const r = stepWorld(w, { ...NO_INPUT, assistY: y }, C);
      const o = observe(tr, w, r.world, r.events, C);
      tr = o.tracker;
      out.push(...o.out);
      w = r.world;
      if (r.events.some((e) => e.kind === 'paddle')) break;
    }
    const pt = out.find((r): r is PointRecord => r.type === 'point');
    expect(pt).toMatchObject({ loser: 'player', reason: 'VOLLEY' });
  });
});

describe('AI drop shots', () => {
  it('a drop lands short and low on the player’s half', () => {
    const C = reference((c) => (c.ai.presets.medium.dropShare = 1));
    // A slow, low ball the AI meets close to the table.
    const incoming = ballState(vec3(0, 0.2, -0.6), vec3(0, 0, -2.5));
    const s = solveShot(incoming, { x: 0, z: 0.8 }, aiPreset(C), C, 0.9, 0.5, 0);
    expect(s.type).toBe('drop');
    expect(s.land.in).toBe(true);
    expect(s.land.z).toBeLessThan(0.65);
    expect(s.peak!).toBeLessThanOrEqual(C.ai.dropBounceMax + 1e-9);
    expect(length(s.v)).toBeLessThanOrEqual(aiPreset(C).dropMax + 1e-9);
  });
});
