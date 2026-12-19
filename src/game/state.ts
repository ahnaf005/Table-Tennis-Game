// Match state machine (PLAN §7): Menu → Serve → Rally → PointOver → … → GameOver.
// Practice is the free ball-machine mode. Pause is the pointer lock (main.ts).
// Pure: game + world in → game + world out.
import type { Config } from '../config';
import type { WorldEvent, World } from './world';
import { resetForServe } from './world';
import { aiResetForServe } from '../ai/opponent';
import {
  gameWinner,
  matchWinner,
  newReferee,
  other,
  referee,
  serverFor,
  zeroScore,
  type Call,
  type Hitter,
  type Referee,
  type Score,
} from './rules';

export type Phase = 'menu' | 'practice' | 'serve' | 'rally' | 'pointOver' | 'gameOver';

export interface Game {
  phase: Phase;
  bestOf: number;
  /** Points in the current game, and games won. */
  points: Score;
  games: Score;
  /** Who served first in this game (the other side starts the next game). */
  firstServer: Hitter;
  server: Hitter;
  ref: Referee;
  /** The last call (shown during PointOver), and who won the game on it, if it ended one. */
  call: Call | null;
  gameWonBy: Hitter | null;
  /** Match winner (GameOver). */
  winner: Hitter | null;
  /** Seconds left in PointOver. */
  timer: number;
}

export const menuGame = (bestOf = 1): Game => ({
  phase: 'menu',
  bestOf,
  points: zeroScore(),
  games: zeroScore(),
  firstServer: 'player',
  server: 'player',
  ref: newReferee('player'),
  call: null,
  gameWonBy: null,
  winner: null,
  timer: 0,
});

export const practiceGame = (): Game => ({ ...menuGame(), phase: 'practice' });

/** Start a match: the first server holds the ball. */
export function startMatch(world: World, P: Config, bestOf: number = P.game.bestOf, firstServer: Hitter = 'player'): { game: Game; world: World } {
  const game: Game = { ...menuGame(bestOf), phase: 'serve', firstServer, server: firstServer, ref: newReferee(firstServer) };
  return { game, world: resetForServe(world, firstServer, P) };
}

/**
 * One step of the match, after the world step that produced `events`
 * (`prev` → `next`). May return a new world (the next serve's setup).
 */
export function stepGame(g: Game, prev: World, next: World, events: readonly WorldEvent[], P: Config): { game: Game; world: World } {
  if (g.phase === 'serve' || g.phase === 'rally') {
    const dead = next.deadTime > 0 && prev.deadTime === 0;
    const { ref, call } = referee(g.ref, events, prev.ball, dead, P);
    const phase = ref.hitter ? 'rally' : g.phase;
    if (!call) return { game: { ...g, ref, phase }, world: next };
    const over = { ...g, ref, call, phase: 'pointOver' as const, timer: P.game.pointOverTime, gameWonBy: null };
    // The point is over: the AI stops playing the ball.
    const world = { ...next, ai: aiResetForServe(next.ai, null) };
    if (call.kind === 'let') return { game: over, world };
    const points = { ...g.points, [call.winner]: g.points[call.winner] + 1 };
    const won = gameWinner(points, P.game);
    const games = won ? { ...g.games, [won]: g.games[won] + 1 } : g.games;
    return { game: { ...over, points, games, gameWonBy: won, winner: matchWinner(games, g.bestOf) }, world };
  }

  if (g.phase === 'pointOver') {
    const timer = g.timer - P.physics.dt;
    if (timer > 0) return { game: { ...g, timer }, world: next };
    if (g.winner) return { game: { ...g, timer: 0, phase: 'gameOver' }, world: next };
    // Next serve: a let replays with the same server; a finished game starts the next one.
    const newGame = g.gameWonBy !== null;
    const firstServer = newGame ? other(g.firstServer) : g.firstServer;
    const points = newGame ? zeroScore() : g.points;
    const server = serverFor(points, firstServer, P.game);
    const game: Game = { ...g, phase: 'serve', timer: 0, points, firstServer, server, ref: newReferee(server), gameWonBy: null };
    return { game, world: resetForServe(next, server, P) };
  }

  return { game: g, world: next };
}
