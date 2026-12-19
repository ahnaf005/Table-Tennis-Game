// Full match flow: serving (AI and player), referee calls, scoring, serve rotation.
import { describe, expect, it } from 'vitest';
import { vec3 } from '../src/math/vec3';
import { ballState } from '../src/physics/ball';
import { initialWorld, stepWorld, type World } from '../src/game/world';
import { startMatch, stepGame, type Game } from '../src/game/state';
import type { Call, Hitter } from '../src/game/rules';
import { NO_INPUT, type ControlInput } from '../src/input/paddleControl';
import { reference } from './reference';

type Policy = (w: World, g: Game) => ControlInput;
const P0 = reference((c) => {
  c.machine.enabled = false;
  c.ai.enabled = true;
});

/** Park the player's paddle out of the ball's way (far left, deep). */
const parked = (w: World): World => ({ ...w, player: { ...w.player, p: vec3(-1.1, 0.18, 2.3), handX: -1.1, handZ: 2.3 } });

/** Run until `until` says stop (or the time runs out); collect the calls and who served each point. */
function play(P: typeof P0, policy: Policy, until: (g: Game) => boolean, opts: { first?: Hitter; seconds?: number; world?: (w: World) => World } = {}) {
  const w0 = (opts.world ?? ((w: World) => w))(initialWorld(P, ballState(vec3(0, -0.7, 3))));
  let { game, world } = startMatch(w0, P, 1, opts.first ?? 'player');
  const calls: Call[] = [];
  const servers: Hitter[] = [game.server];
  const aiHits: number[] = [];
  for (let i = 0; i < (opts.seconds ?? 120) / P.physics.dt && !until(game); i++) {
    const r = stepWorld(world, policy(world, game), P);
    if (r.events.some((e) => e.kind === 'ai')) aiHits.push(calls.length);
    const s = stepGame(game, world, r.world, r.events, P);
    if (s.game.phase === 'pointOver' && game.phase !== 'pointOver') calls.push(s.game.call!);
    if (s.game.phase === 'serve' && game.phase === 'pointOver') servers.push(s.game.server);
    game = s.game;
    world = s.world;
  }
  return { game, world, calls, servers, aiHits };
}

describe('AI serve', () => {
  it('serves cleanly: its serves bounce on its half, then on the player’s half (unreturned → AI point)', () => {
    let clean = 0;
    const N = 12;
    for (let seed = 1; seed <= N; seed++) {
      const P = reference((c) => {
        c.machine.enabled = false;
        c.ai.seed = seed;
      });
      const { calls } = play(P, () => NO_INPUT, (g) => g.phase === 'pointOver', { first: 'ai', seconds: 6, world: parked });
      expect(calls.length).toBe(1);
      if (calls[0].kind === 'point' && calls[0].reason === 'NOT_RETURNED' && calls[0].winner === 'ai') clean++;
    }
    expect(clean).toBeGreaterThanOrEqual(N - 1);
  });
});

describe('player serve', () => {
  /** Toss at once, then swing forward at `speed` m/s as the ball falls back to the hold height. */
  const server =
    (speed: number): Policy =>
    (w, g) => {
      const falling = w.tossed === 'player' && w.ball.v.y < 0 && w.ball.p.y < w.player.p.y + 0.2;
      const dy = falling ? -(speed * P0.physics.dt) / P0.controls.sensitivity : 0;
      return {
        ...NO_INPUT,
        toss: g.phase === 'serve' && w.held === 'player',
        dy,
        assistY: w.tossed === 'player' ? w.ball.p.y + w.ball.v.y * P0.controls.heightTau : null,
        assistX: w.tossed === 'player' ? w.ball.p.x : null,
      };
    };
  // Start behind the ball so a forward swing meets it.
  const behind = (w: World): World => ({ ...w, player: { ...w.player, p: vec3(0.2, 0.18, 1.75), handX: 0.2, handZ: 1.75 } });

  it('with the serve assist, a plain forward swing serves cleanly and the AI returns it', () => {
    for (const speed of [2, 3, 4]) {
      const { calls, aiHits, game } = play(P0, server(speed), (g) => g.phase === 'pointOver' || g.ref.landed || g.ref.hitter === 'ai', {
        seconds: 4,
        world: behind,
      });
      expect(calls.filter((c) => c.kind === 'point' && c.reason === 'SERVE_FAULT')).toEqual([]);
      expect(game.ref.hitter === 'ai' || aiHits.length > 0 || game.ref.landed).toBe(true);
    }
  });

  it('the AI returns the player’s assisted serves (they come back to its reach; it reads their own-half bounce)', () => {
    for (const speed of [2, 3, 4]) {
      const { aiHits } = play(P0, server(speed), (g) => g.ref.hitter === 'ai' || g.phase === 'pointOver', { seconds: 4, world: behind });
      expect(aiHits.length).toBeGreaterThan(0);
    }
  });

  it('after the point is called the AI stops playing the ball', () => {
    const { world } = play(P0, () => NO_INPUT, (g) => g.phase === 'pointOver', { first: 'ai', seconds: 6, world: parked });
    expect(world.ai.plan).toBeNull();
  });
});

describe('a full game', () => {
  it('a player who tosses but never hits loses 0–11; the serve passes every 2 points; then GameOver', () => {
    const P = reference((c) => (c.machine.enabled = false));
    const tosser: Policy = (w, g) => ({ ...NO_INPUT, toss: g.phase === 'serve' && w.held === 'player' });
    const { game, calls, servers } = play(P, tosser, (g) => g.phase === 'gameOver', { seconds: 200, world: parked });
    expect(game.phase).toBe('gameOver');
    expect(game.winner).toBe('ai');
    expect(game.points).toEqual({ player: 0, ai: 11 });
    expect(calls).toHaveLength(11);
    expect(servers).toEqual(['player', 'player', 'ai', 'ai', 'player', 'player', 'ai', 'ai', 'player', 'player', 'ai']);
    for (let i = 0; i < 11; i++)
      expect(calls[i]).toMatchObject({ kind: 'point', winner: 'ai', reason: servers[i] === 'player' ? 'TOSS_MISSED' : 'NOT_RETURNED' });
  });
});

describe('serving is forgiving at full assist', () => {
  /** One serve: paddle starts at z0, swings at `speed` m/s from `when` in the toss, with a button. Returns the outcome. */
  function serveOnce(P: typeof P0, z0: number, when: 'rising' | 'apex' | 'mid' | 'low', speed: number, btn: 'flat' | 'top' | 'slice') {
    let swinging = false;
    const policy: Policy = (w, g) => {
      const b = w.ball;
      const toss = w.tossed === 'player';
      if (toss && !swinging) {
        const falling = b.v.y < 0;
        const up = P.game.holdUp;
        swinging = when === 'rising' ? b.v.y < 1.5 : when === 'apex' ? falling : when === 'mid' ? falling && b.p.y < 0.32 + up : falling && b.p.y < 0.18 + up;
      }
      return {
        ...NO_INPUT,
        toss: g.phase === 'serve' && w.held === 'player',
        left: btn === 'top',
        right: btn === 'slice',
        dy: swinging ? -(speed * P.physics.dt) / P.controls.sensitivity : 0,
        assistY: toss ? b.p.y + b.v.y * P.controls.heightTau : null,
        assistX: toss ? b.p.x : null,
      };
    };
    const at = (w: World): World => ({ ...w, player: { ...w.player, p: vec3(0.2, 0.18, z0), handX: 0.2, handZ: z0 } });
    const r = play(P, policy, (g) => g.phase === 'pointOver' || g.ref.landed, { seconds: 5, world: at });
    const doubleHits = r.calls.filter((c) => c.kind === 'point' && c.reason === 'DOUBLE_HIT').length;
    return { inPlay: r.game.ref.landed, doubleHits };
  }

  it('across stances, swing timings, speeds and buttons, ≥ 90% of serves go in, and none is a double hit', () => {
    const P = reference((c) => {
      c.machine.enabled = false;
      c.assist.level = 1;
    });
    let n = 0;
    let inPlay = 0;
    for (const z0 of [1.45, 1.6, 1.85])
      for (const when of ['rising', 'apex', 'mid', 'low'] as const)
        for (const speed of [1.5, 2.5, 3.5, 5])
          for (const btn of ['flat', 'top', 'slice'] as const) {
            const r = serveOnce(P, z0, when, speed, btn);
            n++;
            if (r.inPlay) inPlay++;
            expect(r.doubleHits).toBe(0);
          }
    expect(inPlay / n).toBeGreaterThanOrEqual(0.9);
  });

  it('while holding the ball, the paddle stays holdForward behind it (room for the swing)', () => {
    const P = reference((c) => (c.machine.enabled = false));
    const forward: Policy = () => ({ ...NO_INPUT, dy: -40 }); // keeps pushing toward the net, never tosses
    const { world } = play(P, forward, () => false, { seconds: 1 });
    expect(world.held).toBe('player');
    expect(world.ball.p.z - world.player.p.z).toBeLessThanOrEqual(-P.game.holdForward + 1e-9);
  });
});

describe('no double touches', () => {
  it('after hitting, a paddle passes through the ball until the other side has played it', () => {
    const P = reference((c) => {
      c.machine.enabled = false;
      c.ai.enabled = false;
    });
    // A slow ball rolling away from a paddle that keeps pushing after it: only one contact.
    let w: World = initialWorld(P, ballState(vec3(0.2, 0.2, 1.55), vec3(0, 0, 0)));
    w = { ...w, player: { ...w.player, p: vec3(0.2, 0.2, 1.75), handX: 0.2, handZ: 1.75 } };
    let hits = 0;
    for (let i = 0; i < 0.6 / P.physics.dt; i++) {
      const r = stepWorld(w, { ...NO_INPUT, dy: -(2 * P.physics.dt) / P.controls.sensitivity, assistY: 0.2 }, P);
      hits += r.events.filter((e) => e.kind === 'paddle').length;
      w = r.world;
    }
    expect(hits).toBe(1);
    expect(w.lastHitter).toBe('player');
  });
});
