import { describe, expect, it } from 'vitest';
import { vec3 } from '../src/math/vec3';
import { ballState } from '../src/physics/ball';
import {
  gameWinner,
  matchWinner,
  newReferee,
  referee,
  serverFor,
  type Call,
  type Hitter,
  type RefEvent,
  type Referee,
} from '../src/game/rules';
import { REF } from './reference';

const P = REF;
const G = { pointsToWin: 11, winBy: 2, servesPerTurn: 2 };
const ev = (kind: string, z = 0, x = 0): RefEvent => ({ kind, p: vec3(x, 0, z) });
const somewhere = ballState(vec3(0, 0.3, 0));

/** Run event batches (one per step) through the referee; stop at the first call. */
function run(server: Hitter, steps: RefEvent[][], before = somewhere, deadAt = -1): { ref: Referee; call: Call | null } {
  let ref = newReferee(server);
  for (let i = 0; i < steps.length; i++) {
    const r = referee(ref, steps[i], before, i === deadAt, P);
    ref = r.ref;
    if (r.call) return r;
  }
  return { ref, call: null };
}
const point = (loser: Hitter, reason: string) => ({ kind: 'point', loser, winner: loser === 'ai' ? 'player' : 'ai', reason });

// Player serves from z > 0; the AI receives on z < 0.
const toss = [ev('toss', 1.4)];
const playerServes = [toss, [ev('paddle', 1.4)], [ev('table', 0.8)], [ev('table', -0.7)]];

describe('serve', () => {
  it('a missed toss is the server’s point lost (falls to the floor or onto the table)', () => {
    expect(run('player', [toss, [ev('floor', 1.4)]]).call).toMatchObject(point('player', 'TOSS_MISSED'));
    expect(run('ai', [[ev('toss', -1.4)], [ev('table', -1.3)]]).call).toMatchObject(point('ai', 'TOSS_MISSED'));
  });

  it('a clean serve (own half, then the receiver’s) is in play; unreturned, the receiver loses', () => {
    const r = run('player', playerServes);
    expect(r.call).toBeNull();
    expect(r.ref).toMatchObject({ serve: true, ownBounce: true, landed: true, hitter: 'player' });
    expect(run('player', [...playerServes, [ev('floor', -2)]]).call).toMatchObject(point('ai', 'NOT_RETURNED'));
    expect(run('player', [...playerServes, [ev('table', -0.2)]]).call).toMatchObject(point('ai', 'NOT_RETURNED'));
  });

  it('serve faults: straight onto the receiver’s half, twice on the own half, into the net, or off the table', () => {
    expect(run('player', [toss, [ev('paddle')], [ev('table', -0.7)]]).call).toMatchObject(point('player', 'SERVE_FAULT'));
    expect(run('player', [toss, [ev('paddle')], [ev('table', 0.8)], [ev('table', 0.3)]]).call).toMatchObject(point('player', 'SERVE_FAULT'));
    expect(run('player', [toss, [ev('paddle')], [ev('table', 0.8)], [ev('net')], [ev('floor', 0.3)]]).call).toMatchObject(point('player', 'SERVE_FAULT'));
    expect(run('player', [toss, [ev('paddle')], [ev('table', 0.8)], [ev('floor', -3)]]).call).toMatchObject(point('player', 'SERVE_FAULT'));
    expect(run('ai', [[ev('toss', -1.4)], [ev('ai')], [ev('table', 0.5)]]).call).toMatchObject(point('ai', 'SERVE_FAULT'));
  });

  it('a let: the serve touches the net, then lands correctly → replay', () => {
    expect(run('player', [toss, [ev('paddle')], [ev('table', 0.8)], [ev('net')], [ev('table', -0.4)]]).call).toEqual({ kind: 'let' });
  });

  it('the receiver must let the serve bounce: touching it first is a volley', () => {
    const over = ballState(vec3(0, 0.2, -0.6), vec3(0, 0, 4)); // over the AI half, coming toward the AI
    expect(run('player', [toss, [ev('paddle')], [ev('table', 0.8)], [ev('ai', -0.6)]], over).call).toMatchObject(point('ai', 'VOLLEY'));
  });
});

describe('rally', () => {
  const rally = [...playerServes, [ev('ai', -1.6)]]; // the AI returns the serve
  it('a return lands on the other half: play on; the next return is fine too', () => {
    expect(run('player', [...rally, [ev('table', 0.9)]]).call).toBeNull();
    expect(run('player', [...rally, [ev('table', 0.9)], [ev('paddle', 1.6)], [ev('table', -0.5)]]).call).toBeNull();
  });

  it('a net cord that still lands on the other half is good (no let in a rally)', () => {
    expect(run('player', [...rally, [ev('net')], [ev('table', 0.3)]]).call).toBeNull();
  });

  it('into the net or onto the own half: NET', () => {
    expect(run('player', [...rally, [ev('table', -0.5)]]).call).toMatchObject(point('ai', 'NET'));
    expect(run('player', [...rally, [ev('net')], [ev('floor', -0.3)]]).call).toMatchObject(point('ai', 'NET'));
  });

  it('misses the other half: OUT', () => {
    expect(run('player', [...rally, [ev('floor', 2.2)]]).call).toMatchObject(point('ai', 'OUT'));
  });

  it('bounces twice on the receiver’s half, or bounced and was not returned: NOT_RETURNED', () => {
    expect(run('player', [...rally, [ev('table', 0.9)], [ev('table', 1.2)]]).call).toMatchObject(point('player', 'NOT_RETURNED'));
    expect(run('player', [...rally, [ev('table', 0.9)], [ev('floor', 2.5)]]).call).toMatchObject(point('player', 'NOT_RETURNED'));
  });

  it('a ball that stops on the table counts like leaving play', () => {
    expect(run('player', [...rally, [ev('table', 0.9)], []], somewhere, rally.length + 1).call).toMatchObject(point('player', 'NOT_RETURNED'));
  });

  it('volley: the player hits it before the bounce while it is over their half', () => {
    const over = ballState(vec3(0, 0.25, 0.5), vec3(0, 0, 5));
    expect(run('player', [...rally, [ev('paddle', 0.5)]], over).call).toMatchObject(point('player', 'VOLLEY'));
  });

  it('touching a ball already past the end line without a bounce: it was out (hitter loses)', () => {
    const past = ballState(vec3(0, 0.25, 1.6), vec3(0, 0, 5));
    expect(run('player', [...rally, [ev('paddle', 1.6)]], past).call).toMatchObject(point('ai', 'OUT'));
  });

  it('a double hit loses the point', () => {
    expect(run('player', [...rally, [ev('ai', -1.6)]]).call).toMatchObject(point('ai', 'DOUBLE_HIT'));
  });
});

describe('scoring and serve rotation', () => {
  const sc = (player: number, ai: number) => ({ player, ai });

  it('the serve passes every 2 points', () => {
    const order = Array.from({ length: 8 }, (_, n) => serverFor(sc(n, 0), 'player', G));
    expect(order).toEqual(['player', 'player', 'ai', 'ai', 'player', 'player', 'ai', 'ai']);
    expect(serverFor(sc(3, 2), 'ai', G)).toBe('ai'); // 5 points: two full turns done → the first server again
  });

  it('from 10–10 the serve passes every point', () => {
    const at = (p: number, a: number) => serverFor(sc(p, a), 'player', G);
    expect(at(10, 10)).toBe('player'); // 20 points = 10 turns → the first server again
    expect(at(11, 10)).toBe('ai');
    expect(at(11, 11)).toBe('player');
    expect(at(12, 11)).toBe('ai');
  });

  it('a game is won at 11 with a 2-point lead, else it goes on', () => {
    expect(gameWinner(sc(11, 9), G)).toBe('player');
    expect(gameWinner(sc(10, 11), G)).toBeNull();
    expect(gameWinner(sc(11, 10), G)).toBeNull();
    expect(gameWinner(sc(13, 15), G)).toBe('ai');
    expect(gameWinner(sc(5, 11), G)).toBe('ai');
  });

  it('best of 1, 3, 5', () => {
    expect(matchWinner(sc(1, 0), 1)).toBe('player');
    expect(matchWinner(sc(1, 1), 3)).toBeNull();
    expect(matchWinner(sc(1, 2), 3)).toBe('ai');
    expect(matchWinner(sc(2, 2), 5)).toBeNull();
    expect(matchWinner(sc(3, 1), 5)).toBe('player');
  });
});
