import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { aimAssist, depthAssist, predictHitHeight, predictLanding, predictOutcome } from '../src/game/assist';
import { machineBall } from '../src/game/ballMachine';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import {
  aimYawDeg,
  initialControl,
  updateControl,
  NO_INPUT,
  type ControlInput,
} from '../src/input/paddleControl';
import { cross, length, vec3 } from '../src/math/vec3';
import { ballState, type BallState } from '../src/physics/ball';
import { collidePaddle, type PaddlePose } from '../src/physics/collisions';
import { step } from '../src/physics/simulate';
import { reference, REF } from './reference';
import { swingAt, withConfig } from './swing';

const dt = config.physics.dt;
const R = config.ball.radius;
const FACE = vec3(0, 0, -1); // facing the opponent

const pose = (p = vec3(0, 0.2, 1.6), v = vec3(), n = FACE): PaddlePose => ({ p, v, n });

/** Ball step for one dt with no table/net nearby (pure flight), for collision tests. */
const fly = (b: BallState) => step(b, config).ball;

describe('collidePaddle', () => {
  it('stationary face returns a head-on ball with restitution e_p and ~no spin', () => {
    const b0 = ballState(vec3(0, 0.2, 1.6 - R - 0.005), vec3(0, 0, 4));
    const hit = collidePaddle(b0, fly(b0), pose(), pose(), 0.1, config);
    expect(hit).not.toBeNull();
    expect(hit!.ball.v.z).toBeCloseTo(-config.paddle.e * fly(b0).v.z, 5);
    // Only the tiny downward drift from gravity during the step turns into spin.
    expect(Math.hypot(hit!.ball.w.x, hit!.ball.w.y, hit!.ball.w.z)).toBeLessThan(5);
  });

  it('is swept: a 30 m/s swing that jumps past the ball in one step still hits', () => {
    const b0 = ballState(vec3(0, 0.2, 1.6), vec3(0, 0, 3));
    const from = pose(vec3(0, 0.2, 1.68), vec3(0, 0, -30));
    const to = pose(vec3(0, 0.2, 1.68 - 30 * dt), vec3(0, 0, -30)); // ends 4.5 cm past the ball
    const hit = collidePaddle(b0, fly(b0), from, to, 0.1, config);
    expect(hit).not.toBeNull();
    expect(hit!.ball.v.z).toBeLessThan(-30); // faster than the paddle
    expect(hit!.ball.p.z).toBeLessThan(to.p.z); // placed in front of the face
  });

  it('misses when the ball passes outside the hit radius', () => {
    const b0 = ballState(vec3(0.15, 0.2, 1.6 - R - 0.005), vec3(0, 0, 4));
    expect(collidePaddle(b0, fly(b0), pose(), pose(), 0.1, config)).toBeNull();
    expect(collidePaddle(b0, fly(b0), pose(), pose(), 0.16, config)).not.toBeNull();
  });

  const brushHit = (pv: ReturnType<typeof vec3>) => {
    const b0 = ballState(vec3(0, 0.2, 1.6 - R - 0.002), vec3(0, 0, 3));
    return collidePaddle(b0, fly(b0), pose(undefined, pv), pose(undefined, pv), 0.1, config)!.ball;
  };

  it('upward brush makes topspin, downward chop makes backspin', () => {
    // Topspin for a ball travelling toward -z is ω.x < 0.
    expect(brushHit(vec3(0, 3, -4)).w.x).toBeLessThan(-50);
    expect(brushHit(vec3(0, -3, -4)).w.x).toBeGreaterThan(50);
  });

  it('a sideways swing makes sidespin that hooks back against the swing direction', () => {
    for (const sx of [3, -3]) {
      const b = brushHit(vec3(sx, 0, -4));
      expect(Math.sign(b.v.x)).toBe(Math.sign(sx)); // pushed the way you swing…
      expect(Math.abs(b.w.y)).toBeGreaterThan(50);
      expect(Math.sign(cross(b.w, b.v).x)).toBe(-Math.sign(sx)); // …then curves back
    }
  });
});

describe('paddleControl', () => {
  const run = (inputs: ControlInput[]) => inputs.reduce((s, i) => updateControl(s, i, config, dt), initialControl(config));
  const forward = (px: number, extra: Partial<ControlInput> = {}): ControlInput => ({ ...NO_INPUT, dy: -px, ...extra });

  it('smoothed swing velocity converges to the mouse velocity', () => {
    const pxPerStep = 2; // 2 px/step · 240 · 0.0025 = 1.2 m/s; 60 steps stays inside the z range
    const s = run(Array(60).fill(forward(pxPerStep)));
    expect(s.swing.z).toBeCloseTo(-pxPerStep * config.controls.sensitivity / dt, 2);
  });

  it('clamps the paddle to its x/z range', () => {
    const s = run(Array(500).fill({ ...NO_INPUT, dx: 50, dy: 50 }));
    expect(s.p.x).toBe(config.controls.xRange);
    expect(s.p.z).toBeCloseTo(config.paddle.maxZ, 9);
  });

  it('buttons set brush direction and face angle; no button = flat', () => {
    const flat = run(Array(40).fill(forward(4)));
    const top = run(Array(40).fill(forward(4, { left: true })));
    const slice = run(Array(40).fill(forward(4, { right: true })));
    expect(flat.pose.v.y).toBe(0);
    expect(top.pose.v.y).toBeGreaterThan(1);
    expect(slice.pose.v.y).toBeLessThan(-1);
    expect(top.pose.n.y).toBeLessThan(flat.pose.n.y); // closed face
    expect(slice.pose.n.y).toBeGreaterThan(flat.pose.n.y); // open face
  });

  it('wheel adjusts the face angle, clamped to ±wheelMaxDeg', () => {
    const open = run(Array(40).fill({ ...NO_INPUT, wheel: -1 }));
    const closed = run(Array(40).fill({ ...NO_INPUT, wheel: 1 }));
    expect(open.faceOffsetDeg).toBe(config.controls.wheelMaxDeg);
    expect(closed.faceOffsetDeg).toBe(-config.controls.wheelMaxDeg);
  });

  it('height follows the assist target; with height assist 0 it stays at base height', () => {
    const P0 = withConfig((c) => (c.assist.height = 0));
    const follow = run(Array(240).fill({ ...NO_INPUT, assistY: 0.35 }));
    const manual = Array(240).fill({ ...NO_INPUT, assistY: 0.35 }).reduce((s, i) => updateControl(s, i, P0, dt), initialControl(P0));
    expect(follow.p.y).toBeCloseTo(0.35, 3);
    expect(manual.p.y).toBeCloseTo(config.controls.baseHeight, 6);
  });
});

describe('ball machine', () => {
  for (const spinType of ['none', 'top', 'back', 'sideL', 'sideR'] as const) {
    it(`${spinType}: first bounce lands at the target depth on the player's half`, () => {
      const P = withConfig((c) => {
        c.machine.spinType = spinType;
        c.machine.spread = 0;
      });
      let b = machineBall(P, 7)[0];
      for (let i = 0; i < 2 / dt; i++) {
        const r = step(b, P);
        const e = r.events[0];
        if (e) {
          expect(e.kind).toBe('table');
          expect(Math.abs(e.p.z - P.machine.depth)).toBeLessThan(0.02);
          return;
        }
        b = r.ball;
      }
      throw new Error('no bounce');
    });
  }

  it('is deterministic for a seed and respects the spread', () => {
    const seq = (seed: number) => {
      let rng = seed;
      return Array.from({ length: 5 }, () => {
        const [b, next] = machineBall(config, rng);
        rng = next;
        return b;
      });
    };
    expect(seq(42)).toEqual(seq(42));
    expect(seq(42)).not.toEqual(seq(43));
  });
});

// Gameplay tests below use the frozen reference tuning (tests/reference.ts), not the live defaults.
describe('assists', () => {
  // A flat drive struck too low: it goes into the net without assist.
  const netBound = ballState(vec3(0, 0.2, 1.6), vec3(0, 0.8, -8));

  it('depth assist turns a return into the net into a clean one (more lift and/or pace)', () => {
    expect(['short', 'netIn']).toContain(predictOutcome(netBound, REF));
    const lifted = depthAssist(netBound, REF);
    expect(lifted.v.y > netBound.v.y || length(lifted.v) > length(netBound.v)).toBe(true);
    expect(predictOutcome(lifted, REF)).toBe('in');
  });

  it('no lift at assist level 0, and none for a return that is already in', () => {
    expect(depthAssist(netBound, reference((c) => (c.assist.level = 0)))).toBe(netBound);
    const good = ballState(vec3(0, 0.22, 1.6), vec3(0, 1.4, -7.6));
    expect(predictOutcome(good, REF)).toBe('in');
    expect(depthAssist(good, REF)).toBe(good);
  });

  it('predictHitHeight matches where the ball actually crosses the paddle plane', () => {
    const P = withConfig((c) => (c.machine.spread = 0));
    let b = machineBall(P, 1)[0];
    const predicted = predictHitHeight(b, P, 1.7, false)!;
    let bounced = false;
    for (let i = 0; i < 2 / dt; i++) {
      const r = step(b, P);
      if (r.events.some((e) => e.kind === 'table')) bounced = true;
      if (bounced && b.p.z < 1.7 && r.ball.p.z >= 1.7) break;
      b = r.ball;
    }
    expect(predicted).toBeGreaterThan(0.1);
    expect(Math.abs(b.p.y - predicted)).toBeLessThan(0.01);
    // After the bounce it still predicts (the world tells it the ball already bounced).
    expect(predictHitHeight(b, P, 1.7, true)).toBeCloseTo(predicted, 2);
  });
});

describe('shots (scripted swings at a no-spin machine ball)', () => {
  const at = (s: Parameters<typeof swingAt>[1]) => {
    const r = swingAt({ spinType: 'none' }, { planeZ: 1.6, ...s }, REF);
    expect(r.hit).toBe(true);
    return r.after!;
  };
  const topspinOf = (b: BallState) => -b.w.x; // for travel toward -z

  it('flat, topspin, slice and curved swings produce clearly different spin', () => {
    expect(Math.abs(topspinOf(at({ forward: 3 })))).toBeLessThan(40);
    expect(topspinOf(at({ forward: 3, left: true }))).toBeGreaterThan(80);
    expect(topspinOf(at({ forward: 2, right: true }))).toBeLessThan(-80);
    // Sidespin comes from a swing that hooks sideways at the end (PLAN §4).
    expect(at({ forward: 3, curve: 3 }).w.y).toBeGreaterThan(70);
    expect(at({ forward: 3, curve: -3 }).w.y).toBeLessThan(-70);
  });

  it('swing speed controls spin amount', () => {
    expect(topspinOf(at({ forward: 5, left: true }))).toBeGreaterThan(topspinOf(at({ forward: 3, left: true })) + 30);
  });

  it('topspin lets you hit harder: at 5 m/s topspin lands in, flat goes long (assists off)', () => {
    const raw = reference((c) => (c.assist.level = 0));
    const hit = (sw: Parameters<typeof swingAt>[1]) => swingAt({ spinType: 'none' }, { planeZ: 1.6, ...sw }, raw).after!;
    expect(predictOutcome(hit({ forward: 5, left: true }), raw)).toBe('in');
    expect(predictOutcome(hit({ forward: 5 }), raw)).toBe('long');
  });
});

describe('aiming', () => {
  const noAssist = reference((c) => (c.assist.level = 0));
  const land = (s: Parameters<typeof swingAt>[1], P = noAssist) => {
    const r = swingAt({ spinType: 'none' }, { planeZ: 1.6, ...s }, P);
    expect(r.hit).toBe(true);
    return { ball: r.after!, ...predictLanding(r.after!, P) };
  };

  it('face yaw follows the swing path direction, scaled, clamped and faded in by forward speed', () => {
    const C = REF.controls;
    expect(aimYawDeg(vec3(0, 0, -3), C)).toBeCloseTo(0);
    expect(aimYawDeg(vec3(3, 0, -3), C)).toBeCloseTo(45 * C.aimYawGain); // 45° swing, full speed
    expect(aimYawDeg(vec3(-3, 0, -3), C)).toBeCloseTo(-45 * C.aimYawGain);
    expect(Math.abs(aimYawDeg(vec3(60, 0, -3), C))).toBeCloseTo(C.maxYawDeg);
    expect(Math.abs(aimYawDeg(vec3(30, 0, -0.1), C))).toBeLessThan(3); // mostly a sideways slide: face stays square
    expect(aimYawDeg(vec3(0.3, 0, -0.3), C)).toBeLessThan(aimYawDeg(vec3(3, 0, -3), C)); // slow → less
  });

  it('a straight diagonal swing places the ball left or right of a straight one', () => {
    expect(land({ forward: 3 }).x!).toBeCloseTo(0, 1);
    expect(land({ forward: 3, side: 1 }).x!).toBeGreaterThan(0.3);
    expect(land({ forward: 3, side: -1 }).x!).toBeLessThan(-0.3);
    expect(land({ forward: 3, side: 1 }).outcome).toBe('in');
  });

  it('a straight diagonal makes much less sidespin than a curved swing', () => {
    const diag = Math.abs(land({ forward: 3, side: 2 }).ball.w.y);
    const curved = Math.abs(land({ forward: 3, curve: 3 }).ball.w.y);
    expect(diag).toBeLessThan(curved / 2);
  });

  it('aim assist turns a shot heading just wide back onto the table, and leaves others alone', () => {
    const wide = land({ forward: 3, side: 2 });
    expect(wide.outcome).toBe('wide');
    const fixed = aimAssist(wide.ball, REF);
    expect(predictOutcome(fixed, REF)).toBe('in');
    const straight = land({ forward: 3 }).ball;
    expect(aimAssist(straight, REF)).toBe(straight); // already on the table: untouched
    expect(aimAssist(wide.ball, noAssist)).toBe(wide.ball); // level 0: off
  });
});

describe('world', () => {
  it('is deterministic for the same input sequence', () => {
    const inputs: ControlInput[] = Array.from({ length: 600 }, (_, i) => ({
      ...NO_INPUT,
      dx: Math.sin(i / 20) * 3,
      dy: Math.cos(i / 15) * 4,
      left: i % 200 < 50,
      assistY: 0.25,
    }));
    const run = () => {
      let w: World = initialWorld(config, machineBall(config, 3)[0]);
      return inputs.map((inp) => (w = stepWorld(w, inp, config).world));
    };
    expect(run()).toEqual(run());
  });

  it('the machine feeds a new ball after the old one dies', () => {
    const dead = ballState(vec3(0, config.table.floorY + 0.02, 3), vec3());
    let w: World = initialWorld(config, dead);
    let fed = false;
    for (let i = 0; i < 2 / dt && !fed; i++) {
      const r = stepWorld(w, NO_INPUT, config);
      fed = r.events.some((e) => e.kind === 'machine');
      w = r.world;
    }
    expect(fed).toBe(true);
    expect(w.ball.p.z).toBeCloseTo(config.machine.origin.z);
  });
});
