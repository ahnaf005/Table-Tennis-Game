// Debug telemetry: per-shot and per-point records for tuning. It only observes
// world steps (never changes them). Pure: tracker in → tracker + new records out.
import type { Config } from '../config';
import { length, sub, type Vec3 } from '../math/vec3';
import type { BallState } from '../physics/ball';
import { step } from '../physics/simulate';
import { isObstruction } from './rules';
import { spinInfo } from './spin';
import type { World, WorldEvent } from './world';

export type Hitter = 'player' | 'ai';
/** Who put the current ball in play. */
export type Feeder = Hitter | 'machine' | 'launch';

/**
 * Why a side lost the point.
 * The receiver didn't hit it: OUT_OF_REACH (the AI found no contact it could reach),
 * LATE (the AI had a plan but its paddle wasn't at the planned point in time),
 * MISREAD (paddle on its planned point, but the ball wasn't there), MISSED (player).
 * The hitter's ball wasn't good: MISHIT_NET (net or own half), MISHIT_LONG, MISHIT_WIDE.
 * VOLLEY: hit before it bounced on the hitter's half while over it or coming toward it (obstruction).
 */
export type LossReason =
  | 'OUT_OF_REACH'
  | 'LATE'
  | 'MISREAD'
  | 'MISSED'
  | 'MISHIT_NET'
  | 'MISHIT_LONG'
  | 'MISHIT_WIDE'
  | 'VOLLEY';

/** The AI's read of an incoming ball. */
export interface Intercept {
  /** First (coarse) and last (refined) predicted contact point. */
  coarse: Vec3;
  predicted: Vec3;
  tContact: number;
  /** Ball and AI paddle at the planned contact time, or when the AI hit (if earlier). */
  actual: Vec3 | null;
  paddle: Vec3 | null;
}

export interface ShotRecord {
  type: 'shot';
  who: Feeder;
  t: number;
  /** Ball as it leaves the paddle: speed (m/s), topspin (+) / backspin (−), sidespin, |ω| (rad/s). */
  speed: number;
  topspin: number;
  sidespin: number;
  spin: number;
  /** Paddle speed at contact (m/s); null for a sandbox launch. */
  paddleSpeed: number | null;
  /** The AI's shot type (AI shots only). */
  shotType: string | null;
  /** First bounce on the other half; null if it never got there. */
  land: Vec3 | null;
  /** Highest ball-center height after that bounce (m above the table). */
  peak: number | null;
  /** The AI's read of this shot (player shots and launches only). */
  intercept: Intercept | null;
}

export interface PointRecord {
  type: 'point';
  t: number;
  loser: Hitter;
  reason: LossReason;
  /** Paddle hits (player + AI) in the point. */
  hits: number;
}

export type TelemetryRecord = ShotRecord | PointRecord;

interface Live {
  by: Feeder;
  shot: ShotRecord;
  landed: boolean;
  net: boolean;
  /** x where the ball crossed the far end line, if it did. */
  endX: number | null;
  /** A serve, and whether it has made its bounce on the server's own half. */
  serve?: boolean;
  own?: boolean;
}

export interface Tracker {
  live: Live | null;
  hits: number;
}

export const initialTracker = (): Tracker => ({ live: null, hits: 0 });

/** Side of the table each feeder hits from: +1 = player half (z > 0), −1 = AI half. */
const homeSide = (f: Feeder) => (f === 'player' || f === 'launch' ? 1 : -1);
const receiverOf = (f: Feeder): Hitter => (homeSide(f) > 0 ? 'ai' : 'player');

function shotOf(who: Feeder, t: number, ball: BallState, paddleSpeed: number | null): ShotRecord {
  const s = spinInfo(ball);
  return {
    type: 'shot',
    who,
    t,
    speed: length(ball.v),
    topspin: s.top,
    sidespin: s.side,
    spin: length(ball.w),
    paddleSpeed,
    shotType: null,
    land: null,
    peak: null,
    intercept: null,
  };
}

/** Highest center height the ball reaches from here (just after a bounce) before it starts falling. */
export function peakAfter(ball: BallState, P: Config): number {
  let b = ball;
  let peak = b.p.y;
  for (let i = 0; i < 1.5 / P.physics.dt && b.v.y > 0; i++) {
    const r = step(b, P);
    b = r.ball;
    peak = Math.max(peak, b.p.y);
    if (r.events.length) break;
  }
  return peak;
}

/** Why the hitter's ball didn't land on the other half. */
export function exitReason(live: Pick<Live, 'by' | 'net' | 'endX'>, ballZ: number, P: Config): LossReason {
  const stillHome = Math.sign(ballZ) === homeSide(live.by);
  if (stillHome) return 'MISHIT_NET';
  if (live.endX !== null && Math.abs(live.endX) <= P.table.width / 2) return 'MISHIT_LONG';
  return 'MISHIT_WIDE';
}

/** Why the receiver didn't return a ball that landed on its half. */
export function receiverReason(who: Hitter, read: Intercept | null, P: Config): LossReason {
  if (who === 'player') return 'MISSED';
  if (!read || !read.actual || !read.paddle) return 'OUT_OF_REACH';
  return length(sub(read.paddle, read.predicted)) > P.debug.lateTolerance ? 'LATE' : 'MISREAD';
}

/** Start tracking a sandbox launch (counts as the player's shot; the AI receives it). */
export function trackLaunch(tr: Tracker, ball: BallState, time: number): { tracker: Tracker; out: TelemetryRecord[] } {
  const out = tr.live ? [tr.live.shot] : []; // the previous ball's point is void
  return {
    tracker: { hits: 0, live: { by: 'launch', shot: shotOf('launch', time, ball, null), landed: false, net: false, endX: null } },
    out,
  };
}

/** Observe one world step. */
export function observe(
  tr: Tracker,
  prev: World,
  next: World,
  events: readonly WorldEvent[],
  P: Config,
): { tracker: Tracker; out: TelemetryRecord[] } {
  const out: TelemetryRecord[] = [];
  let live = tr.live ? { ...tr.live, shot: { ...tr.live.shot } } : null;
  let hits = tr.hits;

  const end = (loser: Hitter | null, reason: LossReason | null) => {
    if (live) out.push(live.shot);
    if (live && loser && reason) out.push({ type: 'point', t: next.time, loser, reason, hits });
    live = null;
  };
  // A machine or launch ball that fails is just a bad feed: no point.
  const hitterFails = (reason: LossReason) =>
    end(live!.by === 'player' || live!.by === 'ai' ? live!.by : null, reason);
  const receiverFails = () => end(receiverOf(live!.by), receiverReason(receiverOf(live!.by), live!.shot.intercept, P));

  // The AI's read of a ball coming to its half.
  if (live && receiverOf(live.by) === 'ai') {
    const plan = next.ai.plan;
    let read = live.shot.intercept;
    if (plan && !read?.actual) {
      read = read
        ? { ...read, predicted: plan.contact, tContact: plan.tContact }
        : { coarse: plan.contact, predicted: plan.contact, tContact: plan.tContact, actual: null, paddle: null };
    }
    const aiHit = events.find((e) => e.kind === 'ai');
    if (read && !read.actual && (aiHit || next.time >= read.tContact))
      read = { ...read, actual: aiHit ? aiHit.p : next.ball.p, paddle: next.ai.p };
    live.shot.intercept = read;
  }

  // Where it crossed the far end line (for long vs wide).
  if (live && live.endX === null) {
    const endZ = -homeSide(live.by) * (P.table.length / 2);
    const z0 = prev.ball.p.z - endZ;
    const z1 = next.ball.p.z - endZ;
    if (z0 !== 0 && Math.sign(z0) !== Math.sign(z1) && Math.sign(z1) === -homeSide(live.by)) live.endX = next.ball.p.x;
  }

  for (const e of events) {
    if (e.kind === 'toss') {
      end(null, null); // a new point (the last one was already scored, or is void)
      hits = 0;
    } else if (e.kind === 'machine') {
      end(null, null);
      hits = 0;
      live = { by: 'machine', shot: shotOf('machine', next.time, next.ball, null), landed: false, net: false, endX: null };
    } else if (e.kind === 'paddle' || e.kind === 'ai') {
      const who: Hitter = e.kind === 'paddle' ? 'player' : 'ai';
      // Volley: the receiver touched it before its bounce while over or coming toward its half.
      const side = who === 'player' ? 1 : -1;
      const bounced =
        (who === 'player' ? prev.bouncedNear : prev.bouncedFar) ||
        events.some((x) => x.kind === 'table' && Math.sign(x.p.z) === side); // half-volley in this same step
      if (live && receiverOf(live.by) === who && isObstruction(prev.ball, bounced, side, P)) {
        end(who, 'VOLLEY');
        continue;
      }
      if (live) out.push(live.shot);
      else hits = 0;
      hits++;
      const paddleSpeed = who === 'player' ? length(next.player.pose.v) : length(next.ai.u);
      const shot = shotOf(who, next.time, next.ball, paddleSpeed);
      if (who === 'ai') shot.shotType = prev.tossed === 'ai' ? 'serve' : (next.ai.plan?.type ?? null);
      live = { by: who, shot, landed: false, net: false, endX: null, serve: prev.tossed === who, own: false };
    } else if (!live) {
      continue;
    } else if (e.kind === 'net') {
      live.net = true;
    } else if (e.kind === 'table') {
      if (Math.sign(e.p.z) === homeSide(live.by) && live.serve && !live.own) live.own = true; // the serve's own bounce
      else if (Math.sign(e.p.z) === homeSide(live.by)) hitterFails('MISHIT_NET');
      else if (!live.landed) {
        live.landed = true;
        live.shot.land = e.p;
        live.shot.peak = peakAfter(next.ball, P);
      } else receiverFails(); // second bounce
    } else if (e.kind === 'floor') {
      if (live.landed) receiverFails();
      else hitterFails(exitReason(live, e.p.z, P));
    }
  }

  // Out of play without a floor event (stopped, or flew away).
  if (live && next.deadTime > 0 && prev.deadTime === 0) {
    if (live.landed) receiverFails();
    else hitterFails(exitReason(live, next.ball.p.z, P));
  }

  // Machine feeds are not shots: drop their records.
  return { tracker: { live, hits }, out: out.filter((r) => r.type === 'point' || r.who !== 'machine') };
}

// ---------------------------------------------------------------------------
// Summary and formatting

export interface TelemetrySummary {
  points: number;
  /** Mean hits per point over the last `window` points that had at least one hit. */
  avgRally: number | null;
  window: number;
  aiLosses: Partial<Record<LossReason, number>>;
  playerLosses: Partial<Record<LossReason, number>>;
  /** Bounce peaks above the limit / all measured bounces, per hitter. */
  highBounces: Record<Hitter, { high: number; total: number }>;
  /** Mean AI read errors (m): refined prediction vs actual, coarse vs actual, paddle vs plan. */
  readErr: number | null;
  coarseErr: number | null;
  paddleErr: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarize(history: readonly TelemetryRecord[], P: Config): TelemetrySummary {
  const points = history.filter((r): r is PointRecord => r.type === 'point');
  const shots = history.filter((r): r is ShotRecord => r.type === 'shot');
  const rallies = points.filter((p) => p.hits > 0).slice(-P.debug.rallyWindow);
  const tally = (who: Hitter) =>
    points.filter((p) => p.loser === who).reduce<Partial<Record<LossReason, number>>>((acc, p) => {
      acc[p.reason] = (acc[p.reason] ?? 0) + 1;
      return acc;
    }, {});
  const bounces = (who: Hitter) => {
    const peaks = shots.filter((s) => (s.who === who || (who === 'player' && s.who === 'launch')) && s.peak !== null);
    return { high: peaks.filter((s) => s.peak! > P.debug.highBounce).length, total: peaks.length };
  };
  const reads = shots.map((s) => s.intercept).filter((r): r is Intercept => !!r?.actual && !!r.paddle);
  return {
    points: points.length,
    avgRally: mean(rallies.map((p) => p.hits)),
    window: rallies.length,
    aiLosses: tally('ai'),
    playerLosses: tally('player'),
    highBounces: { player: bounces('player'), ai: bounces('ai') },
    readErr: mean(reads.map((r) => length(sub(r.actual!, r.predicted)))),
    coarseErr: mean(reads.map((r) => length(sub(r.actual!, r.coarse)))),
    paddleErr: mean(reads.map((r) => length(sub(r.paddle!, r.predicted)))),
  };
}

const f2 = (x: number) => x.toFixed(2);
const cm = (x: number | null) => (x === null ? '-' : `${(x * 100).toFixed(1)} cm`);
const v3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;

export function formatRecord(r: TelemetryRecord): string {
  if (r.type === 'point') return `[point] ${r.loser === 'ai' ? 'AI' : 'YOU'} lost: ${r.reason}  (${r.hits} hits)`;
  const who = r.who === 'ai' ? 'AI ' : r.who === 'player' ? 'YOU' : r.who;
  const parts = [
    `[shot] ${who}${r.shotType ? ' ' + r.shotType : ''} ${f2(r.speed)} m/s`,
    `top ${r.topspin.toFixed(0)} side ${r.sidespin.toFixed(0)} |ω| ${r.spin.toFixed(0)} rad/s`,
    r.paddleSpeed === null ? '' : `paddle ${f2(r.paddleSpeed)} m/s`,
    r.land ? `land x ${f2(r.land.x)} z ${f2(r.land.z)}  peak ${f2(r.peak!)} m` : 'no landing',
  ];
  const i = r.intercept;
  if (i)
    parts.push(
      i.actual && i.paddle
        ? `AI read ${v3(i.predicted)} vs ball ${v3(i.actual)}: err ${cm(length(sub(i.actual, i.predicted)))} (coarse ${cm(length(sub(i.actual, i.coarse)))}), paddle off plan ${cm(length(sub(i.paddle, i.predicted)))}`
        : `AI read ${v3(i.predicted)} (plan dropped)`,
    );
  return parts.filter(Boolean).join(' | ');
}

export function formatSummary(s: TelemetrySummary, P: Config): string {
  const losses = (l: Partial<Record<LossReason, number>>) =>
    Object.entries(l)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(', ') || '-';
  const pct = ({ high, total }: { high: number; total: number }) =>
    total ? `${((100 * high) / total).toFixed(0)}% (${high}/${total})` : '-';
  return [
    `avg rally ${s.avgRally === null ? '-' : s.avgRally.toFixed(1)} hits (last ${s.window} rallies) · ${s.points} points`,
    `AI lost: ${losses(s.aiLosses)}`,
    `you lost: ${losses(s.playerLosses)}`,
    `bounce peak > ${P.debug.highBounce} m: AI shots ${pct(s.highBounces.ai)}, yours ${pct(s.highBounces.player)}`,
    `AI read err ${cm(s.readErr)} (coarse ${cm(s.coarseErr)}), paddle off plan ${cm(s.paddleErr)}`,
  ].join('\n');
}
