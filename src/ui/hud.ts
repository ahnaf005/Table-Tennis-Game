// Plain-DOM HUD: scoreboard, point banner and serve prompt (match), stroke/face indicator,
// ball spin, last shot result, rally count.
import type { Stroke } from '../input/paddleControl';
import type { SpinInfo } from '../game/spin';
import type { FaultReason, Hitter } from '../game/rules';
import type { Game } from '../game/state';

export type ShotResult = 'in' | 'net' | 'own side' | 'long' | 'wide' | 'pending';

export interface LastShot {
  spin: SpinInfo;
  speed: number;
  result: ShotResult;
}

export interface MatchView {
  game: Game;
  difficulty: string;
  /** The player is holding the ball to serve. */
  holding: boolean;
}

export interface HudState {
  stroke: Stroke;
  /** Total face pitch (deg, + = open) and the wheel part of it. */
  faceDeg: number;
  wheelDeg: number;
  /** Face yaw from the swing path (deg, + = right). */
  yawDeg: number;
  assist: number;
  spin: SpinInfo;
  lastShot: LastShot | null;
  /** Hits by either side in the current rally, and the best so far. */
  rally: number;
  bestRally: number;
  /** Match info; null in practice and the menu. */
  match: MatchView | null;
}

export interface Hud {
  update(s: HudState): void;
}

const STROKE_LABEL: Record<Stroke, string> = {
  flat: 'Flat',
  topspin: 'Topspin (LMB)',
  slice: 'Slice (RMB)',
};

const NAME: Record<Hitter, string> = { player: 'You', ai: 'AI' };

const REASON: Record<FaultReason, (loser: string) => string> = {
  TOSS_MISSED: (l) => `${l} missed the toss`,
  SERVE_FAULT: (l) => `Serve fault (${l})`,
  NET: (l) => `${l}: didn't clear the net`,
  OUT: (l) => `${l}: out`,
  NOT_RETURNED: (l) => `${l} didn't return it`,
  VOLLEY: (l) => `${l} hit it before the bounce`,
  DOUBLE_HIT: (l) => `Double hit (${l})`,
};

/** Banner text during PointOver: who won the point and why, or a let; plus a game/match result. */
export function pointBanner(g: Game): { title: string; detail: string } | null {
  if (g.phase !== 'pointOver' || !g.call) return null;
  if (g.call.kind === 'let') return { title: 'Let', detail: 'The serve touched the net: replay' };
  const why = REASON[g.call.reason](NAME[g.call.loser]);
  const score = `${g.points.player}–${g.points.ai}`;
  if (g.winner) return { title: g.winner === 'player' ? 'You win the match!' : 'AI wins the match', detail: `${why} · ${score}` };
  if (g.gameWonBy) return { title: `Game to ${g.gameWonBy === 'player' ? 'you' : 'the AI'} ${score}`, detail: why };
  return { title: g.call.winner === 'player' ? 'Your point' : 'AI point', detail: why };
}

const deg = (d: number) => `${d >= 0 ? '+' : ''}${d.toFixed(1)}°`;
const spinClass = (s: SpinInfo) =>
  Math.abs(s.top) >= Math.abs(s.side) ? (s.top > 0 ? 'top' : s.top < 0 ? 'back' : '') : 'side';
const rate = (s: SpinInfo) => Math.round(Math.hypot(s.top, s.side));

export function createHud(parent: HTMLElement): Hud {
  const panel = document.createElement('div');
  panel.className = 'hud';
  const board = document.createElement('div');
  board.className = 'scoreboard hidden';
  const banner = document.createElement('div');
  banner.className = 'banner hidden';
  parent.append(panel, board, banner);

  let last = '';
  let lastBoard = '';
  let lastBanner = '';
  return {
    update(s) {
      const shot = s.lastShot
        ? `<span class="spin ${spinClass(s.lastShot.spin)}">${s.lastShot.spin.label} ${rate(s.lastShot.spin)}</span>` +
          ` · ${s.lastShot.speed.toFixed(1)} m/s → <b class="res ${s.lastShot.result.replace(' ', '-')}">${s.lastShot.result.toUpperCase()}</b>`
        : '-';
      const html =
        `<div><label>Rally</label><b>${s.rally}</b> <small>(best ${s.bestRally})</small></div>` +
        `<div><label>Stroke</label><b>${STROKE_LABEL[s.stroke]}</b></div>` +
        `<div><label>Face</label>${deg(s.faceDeg)} <small>(wheel ${deg(s.wheelDeg)})</small></div>` +
        `<div><label>Aim</label>${Math.abs(s.yawDeg) < 1 ? 'straight' : `${Math.abs(s.yawDeg).toFixed(0)}° ${s.yawDeg > 0 ? '→' : '←'}`}</div>` +
        `<div><label>Ball</label><span class="spin ${spinClass(s.spin)}">${s.spin.label} ${rate(s.spin) || ''}</span></div>` +
        `<div><label>Last shot</label>${shot}</div>` +
        `<div><label>Assist</label>${Math.round(s.assist * 100)}%</div>`;
      if (html !== last) panel.innerHTML = last = html;

      // Scoreboard (match only).
      const m = s.match;
      let boardHtml = '';
      if (m) {
        const g = m.game;
        const dot = (who: Hitter) => (g.server === who ? '<i class="serve" title="serving">●</i>' : '<i></i>');
        const games = g.bestOf > 1 ? `<small>games ${g.games.player}–${g.games.ai} · best of ${g.bestOf}</small>` : '';
        const prompt =
          g.phase === 'serve' && g.server === 'player' && m.holding
            ? 'Your serve: left click to toss, then swing through the ball'
            : g.phase === 'serve' && g.server === 'ai'
              ? 'AI serves'
              : '';
        boardHtml =
          `<div class="score">${dot('player')}<span>You</span><b>${g.points.player}</b><em>:</em><b>${g.points.ai}</b><span>AI</span>${dot('ai')}</div>` +
          `<small>${m.difficulty}</small>${games}` +
          (prompt ? `<div class="prompt">${prompt}</div>` : '');
      }
      if (boardHtml !== lastBoard) {
        board.innerHTML = lastBoard = boardHtml;
        board.classList.toggle('hidden', !boardHtml);
      }

      const b = m ? pointBanner(m.game) : null;
      const bannerHtml = b ? `<b>${b.title}</b><span>${b.detail}</span>` : '';
      if (bannerHtml !== lastBanner) {
        banner.innerHTML = lastBanner = bannerHtml;
        banner.classList.toggle('hidden', !bannerHtml);
      }
    },
  };
}
