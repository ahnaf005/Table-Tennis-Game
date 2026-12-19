import { describe, expect, it } from 'vitest';
import type { Config } from '../src/config';
import { vec3 } from '../src/math/vec3';
import { ballState, type BallState } from '../src/physics/ball';
import { aiOnPlayerHit } from '../src/ai/opponent';
import { initialWorld, stepWorld } from '../src/game/world';
import { NO_INPUT } from '../src/input/paddleControl';
import {
  exitReason,
  initialTracker,
  observe,
  receiverReason,
  summarize,
  trackLaunch,
  type Intercept,
  type PointRecord,
  type ShotRecord,
  type TelemetryRecord,
} from '../src/game/telemetry';
import { reference, REF } from './reference';

/** Launch a ball at the AI (like the sandbox Launch) and record telemetry until the point ends. */
function launchAt(ball: BallState, P: Config, seconds = 4): TelemetryRecord[] {
  let w = initialWorld(P, ball);
  // Park the player's paddle out of the way so it can't return the AI's ball by accident.
  w = { ...w, ai: aiOnPlayerHit(w.ai, 0, P), player: { ...w.player, p: vec3(-P.controls.xRange, 0.18, P.paddle.maxZ), handX: -P.controls.xRange, handZ: P.paddle.maxZ } };
  let r = trackLaunch(initialTracker(), ball, 0);
  const out = [...r.out];
  for (let i = 0; i < seconds / P.physics.dt; i++) {
    const s = stepWorld(w, NO_INPUT, P);
    r = observe(r.tracker, w, s.world, s.events, P);
    out.push(...r.out);
    w = s.world;
    if (out.some((x) => x.type === 'point')) break;
  }
  return out;
}

const P = reference((c) => (c.machine.enabled = false));
const flat = ballState(vec3(0, 0.3, 1.6), vec3(0, 1.2, -7));
const shots = (rs: TelemetryRecord[]) => rs.filter((r): r is ShotRecord => r.type === 'shot');
const point = (rs: TelemetryRecord[]) => rs.find((r): r is PointRecord => r.type === 'point');

describe('telemetry', () => {
  it('records a launch, the AI read and the AI return, then the player missing it', () => {
    const rs = launchAt(flat, P);
    const [launch, ai] = shots(rs);
    expect(launch.who).toBe('launch');
    expect(launch.land!.z).toBeLessThan(0);
    expect(launch.peak!).toBeGreaterThan(0.1);
    const read = launch.intercept!;
    expect(read.actual).not.toBeNull();
    // The refined read is closer than the coarse one would need to be, and the paddle got there.
    expect(Math.hypot(read.actual!.x - read.predicted.x, read.actual!.y - read.predicted.y)).toBeLessThan(0.1);

    expect(ai.who).toBe('ai');
    expect(ai.paddleSpeed!).toBeGreaterThan(0.3);
    expect(ai.speed).toBeGreaterThan(2);
    expect(ai.land!.z).toBeGreaterThan(0);
    expect(ai.peak!).toBeGreaterThan(ai.land!.y);
    expect(point(rs)).toMatchObject({ loser: 'player', reason: 'MISSED', hits: 1 });
  });

  it('an AI that can barely move is LATE', () => {
    const slow = reference((c) => {
      c.machine.enabled = false;
      Object.assign(c.ai.presets.medium, { maxSpeed: 0.05, maxAccel: 1 });
      Object.assign(c.ai, { maxSwingSpeed: 0.3, maxSwingAccel: 2 }); // the stroke can't cover the gap either
    });
    const wide = ballState(vec3(0, 0.3, 1.6), vec3(0.9, 1.2, -7));
    expect(point(launchAt(wide, slow))).toMatchObject({ loser: 'ai', reason: 'LATE', hits: 0 });
  });

  it('a drop shot that bounces twice right behind the net is OUT_OF_REACH', () => {
    // Both bounces land within the AI.s reach line, where the AI's paddle can't go.
    const short = ballState(vec3(0, 0.2, 0.02), vec3(0, 0, -0.5));
    const rs = launchAt(short, P);
    expect(shots(rs)[0].intercept).toBeNull(); // the AI never found a contact
    expect(point(rs)).toMatchObject({ loser: 'ai', reason: 'OUT_OF_REACH' });
  });

  it('a launch into the net is a void feed, not a point', () => {
    const rs = launchAt(ballState(vec3(0, 0.12, 0.6), vec3(0, 0, -8)), P, 2);
    expect(point(rs)).toBeUndefined();
  });

  it('classifies mishits: own half/net, long, wide', () => {
    expect(exitReason({ by: 'ai', net: true, endX: null }, -0.5, REF)).toBe('MISHIT_NET');
    expect(exitReason({ by: 'ai', net: false, endX: 0.3 }, 2, REF)).toBe('MISHIT_LONG');
    expect(exitReason({ by: 'ai', net: false, endX: 1.2 }, 2, REF)).toBe('MISHIT_WIDE');
    expect(exitReason({ by: 'ai', net: false, endX: null }, 1, REF)).toBe('MISHIT_WIDE');
    expect(exitReason({ by: 'player', net: false, endX: 0 }, -2, REF)).toBe('MISHIT_LONG');
  });

  it('classifies receiver misses: no plan, late paddle, misread', () => {
    const read = (paddleOff: number): Intercept => ({
      coarse: vec3(0, 0.2, -1.6),
      predicted: vec3(0, 0.2, -1.6),
      tContact: 1,
      actual: vec3(0.2, 0.2, -1.6),
      paddle: vec3(paddleOff, 0.2, -1.6),
    });
    expect(receiverReason('ai', null, REF)).toBe('OUT_OF_REACH');
    expect(receiverReason('ai', read(0.3), REF)).toBe('LATE');
    expect(receiverReason('ai', read(0.01), REF)).toBe('MISREAD');
    expect(receiverReason('player', null, REF)).toBe('MISSED');
  });

  it('summary: average rally over the last rallies, losses by reason, high bounces', () => {
    const pt = (loser: 'ai' | 'player', reason: PointRecord['reason'], hits: number): PointRecord => ({ type: 'point', t: 0, loser, reason, hits });
    const sh = (peak: number): ShotRecord => ({
      type: 'shot', who: 'ai', t: 0, speed: 5, topspin: 0, sidespin: 0, spin: 0, paddleSpeed: 3, shotType: 'drive', land: vec3(), peak, intercept: null,
    });
    const s = summarize([pt('ai', 'LATE', 4), pt('player', 'MISSED', 0), pt('ai', 'MISHIT_NET', 8), sh(0.3), sh(0.5)], REF);
    expect(s.avgRally).toBe(6); // the 0-hit point (a feed nobody returned) is not a rally
    expect(s.aiLosses).toEqual({ LATE: 1, MISHIT_NET: 1 });
    expect(s.highBounces.ai).toEqual({ high: 1, total: 2 });
  });
});
