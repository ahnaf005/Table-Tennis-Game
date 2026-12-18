import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { add, cross, vec3, type Vec3 } from '../src/math/vec3';
import { ballState, type BallState, type SimParams } from '../src/physics/ball';
import { bounce } from '../src/physics/collisions';
import { step, type CollisionEvent } from '../src/physics/simulate';

const R = config.ball.radius;

/** Default params with physics overrides. */
const params = (physics: Partial<SimParams['physics']> = {}): SimParams => ({
  ...config,
  physics: { ...config.physics, ...physics },
});

interface Run {
  states: BallState[];
  events: CollisionEvent[];
}

/** Step until `stop` returns true or maxSeconds pass. */
function run(
  b0: BallState,
  P: SimParams = config,
  stop: (r: Run) => boolean = () => false,
  maxSeconds = 3,
): Run {
  const r: Run = { states: [b0], events: [] };
  let b = b0;
  for (let i = 0; i < maxSeconds / P.physics.dt && !stop(r); i++) {
    const s = step(b, P);
    b = s.ball;
    r.states.push(b);
    r.events.push(...s.events);
  }
  return r;
}

const tableHits = (r: Run) => r.events.filter((e) => e.kind === 'table');

/** State right after the first table bounce. */
function afterFirstBounce(b0: BallState): { land: Vec3; ball: BallState } {
  let b = b0;
  for (let i = 0; i < 3 * 240; i++) {
    const s = step(b, config);
    const hit = s.events.find((e) => e.kind === 'table');
    if (hit) return { land: hit.p, ball: s.ball };
    expect(s.events).toEqual([]); // must not hit the net first
    b = s.ball;
  }
  throw new Error('ball never bounced');
}

describe('table bounce', () => {
  it('no-spin drop rebounds to ≈ e² of drop height', () => {
    const P = params({ kd: 0, km: 0 });
    const h = 0.5;
    const r = run(ballState(vec3(0, h + R, 0.5)), P, (x) => tableHits(x).length >= 2);
    const after = r.states.slice(r.states.findIndex((s) => s.v.y > 0));
    const peak = Math.max(...after.map((s) => s.p.y)) - R;
    const e = P.physics.tableE;
    expect(peak / h).toBeCloseTo(e * e, 2);
  });

  it('a sliding no-spin bounce picks up topspin and loses forward speed', () => {
    const b = ballState(vec3(0, R, 0), vec3(0, -3, -6));
    const out = bounce(b, vec3(0, 1, 0), 0.89, 0.25, config);
    expect(out.v.y).toBeCloseTo(3 * 0.89);
    expect(Math.abs(out.v.z)).toBeLessThan(6);
    expect(out.w.x).toBeLessThan(0); // topspin for a ball moving toward -z
  });

  it('friction never overshoots rolling: with huge μ the contact point stops slipping', () => {
    const b = ballState(vec3(0, R, 0), vec3(0.5, -3, -6), vec3(80, 40, -30));
    const out = bounce(b, vec3(0, 1, 0), 0.89, 100, config);
    const slip = add(vec3(out.v.x, 0, out.v.z), cross(out.w, vec3(0, -R, 0)));
    expect(Math.hypot(slip.x, slip.z)).toBeLessThan(1e-9);
  });
});

describe('spin effects', () => {
  // Same launch, ±60 rad/s about x. Topspin (ω.x < 0) for a ball moving toward -z.
  const p0 = vec3(0, 0.3, 1.6);
  const v0 = vec3(0, 3, -4);
  const flat = afterFirstBounce(ballState(p0, v0));
  const top = afterFirstBounce(ballState(p0, v0, vec3(-60, 0, 0)));
  const back = afterFirstBounce(ballState(p0, v0, vec3(60, 0, 0)));

  it('topspin lands shortest, backspin longest', () => {
    // Shorter = larger z (closer to the launcher).
    expect(top.land.z).toBeGreaterThan(flat.land.z + 0.05);
    expect(flat.land.z).toBeGreaterThan(back.land.z + 0.05);
  });

  it('after the bounce: topspin forward speed > no spin > backspin', () => {
    const fwd = (b: BallState) => -b.v.z;
    expect(fwd(top.ball)).toBeGreaterThan(fwd(flat.ball) + 0.2);
    expect(fwd(flat.ball)).toBeGreaterThan(fwd(back.ball) + 0.2);
  });

  it('sidespin curves in the direction of ω × v', () => {
    for (const wy of [100, -100]) {
      const w = vec3(0, wy, 0);
      const v = vec3(0, 1.8, -6);
      const r = run(ballState(vec3(0, 0.3, 1.6), v, w), config, () => false, 0.25);
      expect(r.events).toEqual([]); // pure flight: no net or table contact
      const dx = r.states[r.states.length - 1].p.x;
      expect(Math.sign(dx)).toBe(Math.sign(cross(w, v).x));
      expect(Math.abs(dx)).toBeGreaterThan(0.05);
    }
  });

  it('with Magnus off, spin does not bend the flight', () => {
    const P = params({ km: 0 });
    const r = run(ballState(vec3(0, 0.3, 1.6), vec3(0, 1.8, -6), vec3(0, 150, 0)), P, () => false, 0.25);
    expect(r.events).toEqual([]);
    expect(r.states[r.states.length - 1].p.x).toBeCloseTo(0, 9);
  });
});

describe('net', () => {
  it('a ball driven into the net face drops back on the same side', () => {
    const r = run(ballState(vec3(0, 0.12, 0.6), vec3(0, 0, -8)), config, () => false, 1.5);
    expect(r.events[0].kind).toBe('net');
    expect(r.states.every((s) => s.p.z > 0)).toBe(true);
  });

  it('a ball clipping the top of the net trickles over', () => {
    const r = run(ballState(vec3(0, 0.3, 1.6), vec3(0, 1.05, -6)), config, (x) => tableHits(x).length > 0);
    expect(r.events[0].kind).toBe('net');
    expect(tableHits(r)[0].p.z).toBeLessThan(0);
  });

  it('does not tunnel through the net at smash speed', () => {
    const r = run(ballState(vec3(0, 0.08, 0.5), vec3(0, 0, -35)), config, () => false, 0.2);
    expect(r.events.some((e) => e.kind === 'net')).toBe(true);
    expect(r.states.every((s) => s.p.z > 0)).toBe(true);
  });
});

describe('out of play', () => {
  it('reports a floor event when the ball misses the table', () => {
    const r = run(ballState(vec3(0, 0.3, 1.6), vec3(0, 1, -12)), config, (x) => x.events.length > 0);
    expect(r.events[0].kind).toBe('floor');
    expect(r.events[0].p.z).toBeLessThan(-config.table.length / 2);
  });
});

describe('determinism', () => {
  it('same inputs give identical outputs, step for step', () => {
    const b0 = ballState(vec3(0.2, 0.3, 1.6), vec3(-0.3, 2.2, -7), vec3(-120, 40, 15));
    const a = run(b0);
    const b = run(b0);
    expect(a.states.length).toBe(b.states.length);
    a.states.forEach((s, i) => expect(s).toEqual(b.states[i]));
    expect(a.events).toEqual(b.events);
  });

  it('step does not mutate its input', () => {
    const b0 = ballState(vec3(0, 0.3, 1.6), vec3(0, 1, -6), vec3(10, 20, 30));
    const copy = structuredClone(b0);
    step(b0, config);
    expect(b0).toEqual(copy);
  });
});

