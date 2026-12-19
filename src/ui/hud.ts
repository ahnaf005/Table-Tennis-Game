// Plain-DOM HUD: pause overlay, rally count, stroke/face indicator, ball spin, last shot result.
import type { Stroke } from '../input/paddleControl';
import type { SpinInfo } from '../game/spin';

export type ShotResult = 'in' | 'net' | 'own side' | 'long' | 'wide' | 'pending';

export interface LastShot {
  spin: SpinInfo;
  speed: number;
  result: ShotResult;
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
}

export interface Hud {
  setPaused(paused: boolean): void;
  update(s: HudState): void;
}

const STROKE_LABEL: Record<Stroke, string> = {
  flat: 'Flat',
  topspin: 'Topspin (LMB)',
  slice: 'Slice (RMB)',
};

const deg = (d: number) => `${d >= 0 ? '+' : ''}${d.toFixed(1)}°`;
const spinClass = (s: SpinInfo) =>
  Math.abs(s.top) >= Math.abs(s.side) ? (s.top > 0 ? 'top' : s.top < 0 ? 'back' : '') : 'side';
const rate = (s: SpinInfo) => Math.round(Math.hypot(s.top, s.side));

export function createHud(parent: HTMLElement): Hud {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML =
    '<div><b>Click the table to play</b><br>' +
    '<span>Move: mouse · Topspin: hold left · Slice: hold right · Face angle: wheel · Pause: Esc</span></div>';

  const panel = document.createElement('div');
  panel.className = 'hud';
  parent.append(overlay, panel);

  let last = '';
  return {
    setPaused: (paused) => overlay.classList.toggle('hidden', !paused),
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
    },
  };
}
