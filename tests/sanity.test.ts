// Physics sanity checks: energy, double contacts, bounce model, Magnus bound.
import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { add, cross, dot, length, sub, vec3, type Vec3 } from '../src/math/vec3';
import { ballState, flightAccel, type BallState, type SimParams } from '../src/physics/ball';
import { bounce } from '../src/physics/collisions';
import { step } from '../src/physics/simulate';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import { NO_INPUT } from '../src/input/paddleControl';
import { withConfig } from './swing';

const R = config.ball.radius;
const g = config.physics.gravity;
const UP = vec3(0, 1, 0);
const params = (physics: Partial<SimParams['physics']> = {}): SimParams => ({
  ...config,
  physics: { ...config.physics, ...physics },
});

/** Drop from an apex (v.y = 0): fall height, the first bounce, and the peak after it. */
function bounceFrom(p: Vec3, vxz: Vec3, w: Vec3, P: SimParams) {
  let b = ballState(p, vxz, w);
  let bounced = false;
  let peak = -Infinity;
  const tableAt: number[] = [];
  for (let i = 0; i < 2 / P.physics.dt; i++) {
    const r = step(b, P);
    b = r.ball;
    if (r.events.some((e) => e.kind === 'net' || e.kind === 'floor')) break;
    if (r.events.some((e) => e.kind === 'table')) {
      tableAt.push(i * P.physics.dt);
      bounced = true;
    }
    if (bounced) {
      peak = Math.max(peak, b.p.y);
      if (b.v.y < 0) break;
    }
  }
  return { fall: p.y - R, rise: peak - R, bounced, tableAt };
}

// Fall heights, forward speeds and spins seen in rallies (spin about x and y).
const HEIGHTS = [0.1, 0.3, 0.5, 0.8];
const SPEEDS = [0, 3, 6, 10];
const SPINS: Vec3[] = [vec3(), vec3(-150, 0, 0), vec3(150, 0, 0), vec3(-400, 0, 0), vec3(400, 0, 0), vec3(0, 150, 0), vec3(60, 0, 80)];

describe('energy: a bounce never rises above e² × the fall height', () => {
  const cases = (P: SimParams) => {
    const bad: string[] = [];
    let checked = 0;
    for (const h of HEIGHTS)
      for (const vz of SPEEDS)
        for (const w of SPINS) {
          // Start far enough back that the bounce lands on the far half (no net).
          const r = bounceFrom(vec3(0, h + R, -0.2), vec3(0, 0, -vz), w, P);
          if (!r.bounced) continue;
          checked++;
          const e = P.physics.tableE;
          if (r.rise > e * e * r.fall + 1e-3)
            bad.push(`h ${h} vz ${vz} w (${w.x},${w.y},${w.z}): rise ${r.rise.toFixed(3)} > ${(e * e * r.fall).toFixed(3)}`);
        }
    expect(checked).toBeGreaterThan(60); // most combinations land on the table
    return bad;
  };

  it('vertical drops (any spin), with drag and Magnus on', () => {
    for (const h of HEIGHTS)
      for (const w of SPINS) {
        const r = bounceFrom(vec3(0, h + R, -0.6), vec3(), w, config);
        const e = config.physics.tableE;
        expect(r.rise).toBeLessThanOrEqual(e * e * r.fall + 1e-3);
      }
  });

  it('angled bounces with spin, Magnus off: the bounce itself adds no height', () => {
    expect(cases(params({ km: 0 }))).toEqual([]);
  });

  it('angled bounces with spin, Magnus on (live config)', () => {
    expect(cases(config)).toEqual([]);
  });
});

describe('no double contact within 30 ms', () => {
  it('table: after a bounce the ball is clear of the table for ≥ 30 ms', () => {
    for (const vy of [0.25, 0.5, 1, 2, 4, 8])
      for (const vz of [0, 4, 10])
        for (const w of SPINS) {
          // Start just above the table, moving down: the first contact is immediate.
          const b = ballState(vec3(0, R + 0.005, -0.5), vec3(0, -vy, -vz), w);
          const r = bounceFrom(b.p, b.v, w, config);
          // bounceFrom stops at the peak; run on to catch a second contact.
          const times: number[] = [];
          let s = b;
          for (let i = 0; i < 0.2 / config.physics.dt; i++) {
            const out = step(s, config);
            s = out.ball;
            if (out.events.some((e) => e.kind === 'table')) times.push(i * config.physics.dt);
          }
          expect(r.bounced || times.length > 0).toBe(true);
          for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(0.03);
        }
  });

  it('paddle: a paddle chasing the ball it just hit cannot hit it again within 30 ms', () => {
    // Slow ball toward the player; the paddle swings forward through it and keeps going.
    const P = withConfig((c) => {
      c.machine.enabled = false;
      c.ai.enabled = false;
    });
    const dt = P.physics.dt;
    let w: World = initialWorld(P, ballState(vec3(0, 0.2, 1.4), vec3(0, 0, 1.5)));
    w = { ...w, player: { ...w.player, p: vec3(0, 0.2, 1.7), handX: 0, handZ: 1.7 } };
    const hits: number[] = [];
    for (let i = 0; i < 0.4 / dt; i++) {
      // 8 m/s forward: much faster than the returned ball, so it keeps catching up.
      const input = { ...NO_INPUT, dy: (-8 * dt) / P.controls.sensitivity, assistY: 0.2 };
      const r = stepWorld(w, input, P);
      w = r.world;
      if (r.events.some((e) => e.kind === 'paddle')) hits.push(w.time);
    }
    expect(hits.length).toBeGreaterThan(0);
    for (let i = 1; i < hits.length; i++) expect(hits[i] - hits[i - 1]).toBeGreaterThanOrEqual(0.03);
    expect(P.paddle.hitCooldown).toBeGreaterThanOrEqual(0.03); // shared by the AI
  });
});

describe('table bounce model', () => {
  // Deterministic spread of incoming states.
  const states: BallState[] = [];
  for (const vy of [-0.5, -2, -5])
    for (const vt of [vec3(0, 0, -8), vec3(3, 0, -4), vec3(0, 0, 0.5)])
      for (const w of [...SPINS, vec3(-600, 50, 0), vec3(600, -50, 30)])
        states.push(ballState(vec3(0, R, 0), add(vt, vec3(0, vy, 0)), w));

  const m = config.ball.mass;
  const I = config.ball.inertiaFactor * m * R * R;
  /** Kinetic energy of the tangential motion plus all spin. */
  const tangentialEnergy = (b: BallState) =>
    0.5 * m * (b.v.x ** 2 + b.v.z ** 2) + 0.5 * I * dot(b.w, b.w);

  it('restitution acts on the vertical velocity only: v.y → −e·v.y, whatever the spin', () => {
    const e = config.physics.tableE;
    for (const b of states) {
      const out = bounce(b, UP, e, config.physics.tableMu, config);
      expect(out.v.y).toBeCloseTo(-e * b.v.y, 12);
    }
  });

  it('friction never adds energy (tangential + spin), for table and rubber grip up to 2', () => {
    for (const grip of [1, config.paddle.grip, 2])
      for (const mu of [config.physics.tableMu, 0.8, 100])
        for (const b of states) {
          const out = bounce(b, UP, config.physics.tableE, mu, config, grip);
          expect(tangentialEnergy(out)).toBeLessThanOrEqual(tangentialEnergy(b) * (1 + 1e-12));
        }
  });

  it('friction acts only along the table: it cannot change the vertical speed', () => {
    for (const b of states) {
      const noFriction = bounce(b, UP, config.physics.tableE, 0, config);
      const withFriction = bounce(b, UP, config.physics.tableE, 0.8, config);
      expect(withFriction.v.y).toBeCloseTo(noFriction.v.y, 12);
    }
  });
});

describe('Magnus bound', () => {
  /** Magnus part of the flight acceleration (gravity and drag removed). */
  const magnus = (b: BallState) => {
    const noSpin = flightAccel({ ...b, w: vec3() }, config.physics);
    return sub(flightAccel(b, config.physics), noSpin);
  };

  it('backspin lift stays under ~0.5 g at rally speeds and spins (≤ 20 m/s, ≤ 500 rad/s)', () => {
    for (const speed of [4, 8, 12, 16, 20])
      for (const spin of [50, 150, 300, 500]) {
        // Ball toward −z with backspin (ω.x > 0 lifts it); also climbing and falling.
        for (const vy of [-2, 0, 2]) {
          const v = vec3(0, vy, -speed);
          const a = magnus(ballState(vec3(), v, vec3(spin, 0, 0)));
          expect(a.y).toBeLessThanOrEqual(0.5 * g + 1e-9);
          expect(length(a)).toBeLessThanOrEqual(0.5 * g + 1e-9);
        }
      }
  });

  it('small spins keep the plain km·(ω × v) force', () => {
    const b = ballState(vec3(), vec3(0, 0, -5), vec3(0, 30, 0));
    const plain = cross(b.w, b.v).x * config.physics.km;
    expect(magnus(b).x).toBeCloseTo(plain, 1);
  });
});
