// Table tennis rules (PLAN §6). Pure functions over the simulation's collision events.
import type { Config } from '../config';
import type { Vec3 } from '../math/vec3';
import type { BallState, SimParams } from '../physics/ball';
import { step } from '../physics/simulate';

/** +1 = the player's half (z > 0), −1 = the AI's half (z < 0). */
export type Side = 1 | -1;
export type Hitter = 'player' | 'ai';

export const sideOf = (who: Hitter): Side => (who === 'player' ? 1 : -1);
export const other = (who: Hitter): Hitter => (who === 'player' ? 'ai' : 'player');
const halfOf = (z: number): Side => (z > 0 ? 1 : -1);

/**
 * Obstruction (volley): a side touches the ball before it has bounced on its
 * half while the ball is above that half or still travelling toward it, i.e.
 * it hasn't yet passed that half's end line or side lines. That's a fault for
 * the side that touched it.
 *
 * Legal: hitting it after it bounced on your half (over the table or not), or
 * touching a ball that already passed your end/side line without bouncing (it
 * was going out: the opponent's fault).
 */
export function isObstruction(ball: BallState, bouncedOnSide: boolean, side: Side, P: Pick<Config, 'table'>): boolean {
  if (bouncedOnSide) return false;
  const depth = ball.p.z * side; // how far into this side's half (negative: over the other half)
  const passedEnd = depth > P.table.length / 2;
  const passedSide = Math.abs(ball.p.x) > P.table.width / 2;
  if (passedEnd || passedSide) return false;
  const overHalf = depth >= 0;
  const comingToward = ball.v.z * side > 0;
  return overHalf || comingToward;
}

// ---------------------------------------------------------------------------
// Serve prediction

export interface ServeFlight {
  /** Bounced on the server's half, then on the receiver's half (a table hit, so inside the lines). */
  legal: boolean;
  /** Touched the net on the way (a legal one is a let). */
  net: boolean;
  /** First bounce (server's half) and second bounce (receiver's half), if they happened. */
  own: Vec3 | null;
  land: Vec3 | null;
  /** Ball height as it passes |z| = reachDepth after landing (where the receiver can hit it); null if it bounces again first. */
  reach: number | null;
  /** A fault: where it ended (the bad bounce, or the floor). */
  end: Vec3 | null;
}

/**
 * Where a just-struck serve from `side` goes. With `reachDepth` > 0 it also
 * follows the ball after landing until it passes |z| = reachDepth (the
 * receiver's reach), to tell if it can be returned.
 */
export function predictServe(ball: BallState, side: Side, P: SimParams, reachDepth = 0, maxSeconds = 2.5): ServeFlight {
  let b = ball;
  let net = false;
  let own: Vec3 | null = null;
  let land: Vec3 | null = null;
  const fail = (end: Vec3 | null = null): ServeFlight => ({ legal: false, net, own, land: null, reach: null, end });
  const ok = (reach: number | null): ServeFlight => ({ legal: true, net, own, land, reach, end: null });
  for (let i = 0; i < maxSeconds / P.physics.dt; i++) {
    const r = step(b, P);
    for (const e of r.events) {
      if (e.kind === 'net') net = true;
      else if (e.kind === 'floor') return land ? ok(null) : fail(e.p);
      else if (e.kind === 'table') {
        if (!own) {
          if (halfOf(e.p.z) !== side) return fail(e.p);
          own = e.p;
        } else if (!land && halfOf(e.p.z) === side) return fail(e.p);
        else if (!land) {
          land = e.p;
          if (reachDepth <= 0) return ok(null);
        } else return ok(null); // bounced again before the reach line
      }
    }
    if (land && Math.abs(r.ball.p.z) >= reachDepth) return ok(r.ball.p.y);
    b = r.ball;
  }
  return land ? ok(null) : fail();
}

// ---------------------------------------------------------------------------
// Referee: who wins the point, from the events of each step

export type FaultReason =
  /** The server's toss fell without being struck. */
  | 'TOSS_MISSED'
  /** The serve didn't bounce once on the server's half and then on the receiver's half. */
  | 'SERVE_FAULT'
  /** The ball didn't get over the net (net, or a bounce on the hitter's own half). */
  | 'NET'
  /** The ball missed the opponent's half (long or wide). */
  | 'OUT'
  /** The ball bounced on the receiver's half and wasn't returned (second bounce, or gone). */
  | 'NOT_RETURNED'
  /** Hit before it bounced, while over the hitter's half or coming toward it. */
  | 'VOLLEY'
  /** Struck twice in a row by the same side. */
  | 'DOUBLE_HIT';

export type Call = { kind: 'point'; winner: Hitter; loser: Hitter; reason: FaultReason } | { kind: 'let' };

export interface Referee {
  server: Hitter;
  /** The server has tossed and not yet struck the ball. */
  tossed: boolean;
  /** Last side to strike the ball (null until the serve is struck). */
  hitter: Hitter | null;
  /** The ball in play is the serve (until the receiver strikes it). */
  serve: boolean;
  /** The serve has bounced on the server's half. */
  ownBounce: boolean;
  /** The ball has bounced on the receiver's half since the last strike. */
  landed: boolean;
  /** The ball touched the net since the last strike. */
  net: boolean;
}

export const newReferee = (server: Hitter): Referee => ({
  server,
  tossed: false,
  hitter: null,
  serve: false,
  ownBounce: false,
  landed: false,
  net: false,
});

/** The world events the referee reads: toss, paddle (player), ai, net, table, floor. Others are ignored. */
export type RefEvent = { kind: string; p: Vec3 };

/**
 * Referee one step. `events` are the step's events in order; `before` is the
 * ball at the start of the step (for the volley rule); `dead` is true on the
 * step the ball went out of play without a floor event (stopped, flew away).
 * Returns the first call this step makes, if any.
 */
export function referee(
  r0: Referee,
  events: readonly RefEvent[],
  before: BallState,
  dead: boolean,
  P: Pick<Config, 'table'>,
): { ref: Referee; call: Call | null } {
  let r = r0;
  const lose = (loser: Hitter, reason: FaultReason) => ({
    ref: r,
    call: { kind: 'point' as const, winner: other(loser), loser, reason },
  });
  // The ball left play at z (floor, or dead): whose point?
  const gone = (z: number) => {
    if (r.tossed) return lose(r.server, 'TOSS_MISSED');
    if (!r.hitter) return null;
    if (r.landed) return lose(other(r.hitter), 'NOT_RETURNED');
    if (r.serve) return lose(r.hitter, 'SERVE_FAULT');
    return lose(r.hitter, halfOf(z) === sideOf(r.hitter) ? 'NET' : 'OUT');
  };

  for (const e of events) {
    if (e.kind === 'toss') {
      r = { ...newReferee(r.server), tossed: true };
    } else if (e.kind === 'paddle' || e.kind === 'ai') {
      const who: Hitter = e.kind === 'paddle' ? 'player' : 'ai';
      if (!r.hitter) {
        if (r.tossed && who === r.server) r = { ...r, tossed: false, hitter: who, serve: true };
        continue;
      }
      if (who === r.hitter) return lose(who, 'DOUBLE_HIT');
      if (!r.landed) {
        // Touched before it bounced on the receiver's half.
        if (isObstruction(before, false, sideOf(who), P)) return lose(who, 'VOLLEY');
        return lose(r.hitter, r.serve ? 'SERVE_FAULT' : 'OUT'); // it was already going out
      }
      r = { ...r, hitter: who, serve: false, ownBounce: false, landed: false, net: false };
    } else if (e.kind === 'net') {
      if (r.hitter) r = { ...r, net: true };
    } else if (e.kind === 'table') {
      if (r.tossed) return lose(r.server, 'TOSS_MISSED');
      if (!r.hitter) continue;
      const mine = halfOf(e.p.z) === sideOf(r.hitter);
      if (r.serve && !r.ownBounce) {
        if (!mine) return lose(r.hitter, 'SERVE_FAULT');
        r = { ...r, ownBounce: true };
      } else if (mine) {
        return lose(r.hitter, r.serve ? 'SERVE_FAULT' : 'NET');
      } else if (!r.landed) {
        if (r.serve && r.net) return { ref: r, call: { kind: 'let' } };
        r = { ...r, landed: true };
      } else {
        return lose(other(r.hitter), 'NOT_RETURNED');
      }
    } else if (e.kind === 'floor') {
      const c = gone(e.p.z);
      if (c) return c;
    }
  }
  if (dead) {
    const c = gone(before.p.z);
    if (c) return c;
  }
  return { ref: r, call: null };
}

// ---------------------------------------------------------------------------
// Scoring and serve rotation

export type Score = Record<Hitter, number>;
export const zeroScore = (): Score => ({ player: 0, ai: 0 });

type GameRules = Pick<Config['game'], 'pointsToWin' | 'winBy' | 'servesPerTurn'>;

/**
 * Who serves the next point of a game: the serve passes every servesPerTurn
 * points, and every point once both sides reach pointsToWin − 1 (10–10).
 */
export function serverFor(points: Score, firstServer: Hitter, G: GameRules): Hitter {
  const n = points.player + points.ai;
  const deuce = 2 * (G.pointsToWin - 1);
  const turns = n < deuce ? Math.floor(n / G.servesPerTurn) : Math.floor(deuce / G.servesPerTurn) + (n - deuce);
  return turns % 2 === 0 ? firstServer : other(firstServer);
}

/** The winner of a game, if it is over: at least pointsToWin, ahead by winBy. */
export function gameWinner(points: Score, G: GameRules): Hitter | null {
  for (const s of ['player', 'ai'] as const)
    if (points[s] >= G.pointsToWin && points[s] - points[other(s)] >= G.winBy) return s;
  return null;
}

/** The winner of a best-of-N match, if it is over. */
export function matchWinner(games: Score, bestOf: number): Hitter | null {
  const need = Math.ceil(bestOf / 2);
  return games.player >= need ? 'player' : games.ai >= need ? 'ai' : null;
}
