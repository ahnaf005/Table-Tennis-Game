// Plain-DOM HUD: scoreboard, point banner and serve prompt (match), stroke/face indicator,
// ball spin, last shot result, rally count.
import type { Stroke } from '../input/paddleControl';
import type { SpinInfo } from '../game/spin';
import type { Grade } from '../game/quality';
import type { FaultReason, Hitter } from '../game/rules';
import type { Game } from '../game/state';

export type ShotResult = 'in' | 'net' | 'own side' | 'long' | 'wide' | 'pending';

export interface LastShot {
  spin: SpinInfo;
  speed: number;
  grade: Grade;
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

/** Games won, as one pip per game needed to win the match (none in a single game). */
const pips = (won: number, bestOf: number) =>
  bestOf > 1 ? `<span class="pips">${Array.from({ length: (bestOf + 1) / 2 }, (_, i) => `<i class="${i < won ? 'won' : ''}"></i>`).join('')}</span>` : '';

function scoreboard({ game: g, difficulty }: MatchView): string {
  const scored = g.phase === 'pointOver' && g.call?.kind === 'point' ? g.call.winner : null;
  const side = (who: Hitter) =>
    `<div class="side ${who} ${g.server === who ? 'serving' : ''}">` +
    `<span class="name"><i class="ball" title="serving"></i>${NAME[who]}${pips(g.games[who], g.bestOf)}</span>` +
    `<b class="${scored === who ? 'scored' : ''}">${g.points[who]}</b></div>`;
  const info = g.bestOf > 1 ? `${difficulty} · Game ${g.games.player + g.games.ai + (g.gameWonBy ? 0 : 1)} of ${g.bestOf}` : difficulty;
  return `<div class="score">${side('player')}${side('ai')}</div><div class="info">${info}</div>`;
}

/** Who serves, and how (only until the ball is tossed, for the player). */
function servePrompt({ game: g, holding }: MatchView): string {
  if (g.phase !== 'serve') return '';
  if (g.server === 'ai') return '<i class="ball"></i><b>AI to serve</b><span>Get ready</span>';
  return holding ? '<i class="ball"></i><b>Your serve</b><span><kbd>Left click</kbd> to toss, then swing through the ball</span>' : '';
}

export function createHud(parent: HTMLElement): Hud {
  const panel = document.createElement('div');
  panel.className = 'hud';
  const board = document.createElement('div');
  board.className = 'scoreboard hidden';
  const banner = document.createElement('div');
  banner.className = 'banner hidden';
  const prompt = document.createElement('div');
  prompt.className = 'prompt hidden';
  parent.append(panel, board, prompt, banner);

  let last = '';
  let lastBoard = '';
  let lastBanner = '';
  let lastPrompt = '';
  return {
    update(s) {
      const shot = s.lastShot
        ? `<span class="spin ${spinClass(s.lastShot.spin)}">${s.lastShot.spin.label} ${rate(s.lastShot.spin)}</span>` +
          ` · ${s.lastShot.speed.toFixed(1)} m/s · ${s.lastShot.grade} → <b class="res ${s.lastShot.result.replace(' ', '-')}">${s.lastShot.result.toUpperCase()}</b>`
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

      const m = s.match;
      const boardHtml = m ? scoreboard(m) : '';
      if (boardHtml !== lastBoard) {
        board.innerHTML = lastBoard = boardHtml;
        board.classList.toggle('hidden', !boardHtml);
      }

      const promptHtml = m ? servePrompt(m) : '';
      if (promptHtml !== lastPrompt) {
        prompt.innerHTML = lastPrompt = promptHtml;
        prompt.classList.toggle('hidden', !promptHtml);
      }

      const b = m ? pointBanner(m.game) : null;
      const bannerHtml = b ? `<b>${b.title}</b><span>${b.detail}</span>` : '';
      if (bannerHtml !== lastBanner) {
        banner.innerHTML = lastBanner = bannerHtml;
        const winner = m?.game.call?.kind === 'point' ? m.game.call.winner : 'let';
        banner.className = bannerHtml ? `banner ${winner}` : 'banner hidden';
      }
    },
  };
}
