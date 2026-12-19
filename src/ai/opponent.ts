// AI opponent on the far side (z < 0), facing +z. Same physics and paddle
// collision as the player, no assists. Pure: state in → state out, seeded RNG.
import type { Config } from '../config';
import { add, addScaled, clamp, length, scale, sub, vec3, type Vec3 } from '../math/vec3';
import { rngGauss, rngRange, type RngState } from '../math/rng';
import type { BallState } from '../physics/ball';
import { hitResponse, type PaddlePose } from '../physics/collisions';
import { step } from '../physics/simulate';
import type { AiPreset } from './difficulty';
import { predictServe, type ServeFlight } from '../game/rules';

const DEG = Math.PI / 180;

export interface AiPlan {
  /** Absolute sim time of the planned contact. */
  tContact: number;
  /** Absolute sim time of the ball's bounce on the AI's half. */
  tBounce: number;
  /** Planned paddle center at contact (includes prediction error). */
  contact: Vec3;
  /** Paddle velocity through the contact (the swing). */
  vSwing: Vec3;
  /** Stroke duration (s): constant acceleration from rest to vSwing. */
  T: number;
  /** Shot type of the solved shot ('drive' until solved). */
  type: ShotType;
  /** Face normal at contact. */
  n: Vec3;
  /** True once the shot has been solved on the refined prediction. */
  refined: boolean;
  /** Where the AI aims (null until refined). */
  target: Target | null;
  /** Face angles of the solved shot, the start point for the wrist re-aim. */
  pitch: number;
  yaw: number;
  /** True once the last-moment face correction has run. */
  wrist: boolean;
  /** This plan is the AI's serve. */
  serve?: boolean;
  /** Unforced error: the face is off by this many degrees of pitch (0 = a clean shot). */
  blunder?: number;
}

export interface AiState {
  p: Vec3;
  /** Actual paddle velocity (also the velocity used in the hit response). */
  u: Vec3;
  n: Vec3;
  /** Absolute time at which the AI reacts to the last player hit. */
  reactAt: number | null;
  plan: AiPlan | null;
  cooldown: number;
  rng: RngState;
  /** Next coarse re-prediction while tracking an incoming ball (null = not tracking). */
  nextPredictAt: number | null;
  /** The AI has seen the incoming ball bounce on its half (forces one re-prediction). */
  bounced: boolean;
  /** This ball's read error direction (unit Gaussian, z halved): drawn once per ball so re-predictions don't jitter. */
  noise: Vec3;
  /** x of the player's last hit: the ready position leans toward it. */
  fromX: number;
  /** How hard the incoming ball is to read (0 = easy), and where the AI was when it started reading it. */
  hardness: number;
  reactP: Vec3;
  /** Serving: toss at this sim time (null = not about to serve). */
  serveAt: number | null;
  /** The incoming ball is the player's serve: it may bounce once on the player's half first. */
  serveIncoming: boolean;
}

export const aiPreset = (P: Config): AiPreset => P.ai.presets[P.ai.difficulty];

/** AI face normal: +z (toward the player) turned by yaw (+ = toward +x), pitched up by pitch. */
export const aiNormal = (pitchDeg: number, yawDeg: number): Vec3 => {
  const c = Math.cos(pitchDeg * DEG);
  return vec3(Math.sin(yawDeg * DEG) * c, Math.sin(pitchDeg * DEG), Math.cos(yawDeg * DEG) * c);
};

export function initialAi(P: Config): AiState {
  const r = P.ai.ready;
  return {
    p: vec3(r.x, r.y, r.z),
    u: vec3(),
    n: aiNormal(0, 0),
    reactAt: null,
    plan: null,
    cooldown: 0,
    rng: P.ai.seed,
    nextPredictAt: null,
    bounced: false,
    noise: vec3(),
    fromX: 0,
    hardness: 0,
    reactP: vec3(r.x, r.y, r.z),
    serveAt: null,
    serveIncoming: false,
  };
}

export const aiPose = (ai: AiState): PaddlePose => ({ p: ai.p, v: ai.u, n: ai.n });

// ---------------------------------------------------------------------------
// Prediction

export interface Contact {
  /** Seconds from now. */
  dt: number;
  /** Seconds from now until the bounce on the AI's half (negative if it already happened). */
  dtBounce: number;
  ball: BallState;
}

export interface ContactOptions {
  /** The ball has already bounced on the AI's half. */
  bounced?: boolean;
  /** The ball may first bounce once on the player's half (the player's serve, before its own bounce). */
  nearBounce?: boolean;
  /** Spare time (s) the AI would have to be at this ball position this many seconds from now (≥ 0 = reachable). */
  slack?: (p: Vec3, dt: number) => number;
}

/**
 * Where and when the AI will hit the ball. Candidates are every point of the
 * path after one bounce on the AI's half, inside its reach (−preset.reach…zFar, |x| ≤
 * xRange, at least minContactY high). Preference: the top of the bounce, then
 * later points (stepping back and taking it as it falls), then earlier points
 * on the rise. The first one it can reach in time wins; if none, the one it is
 * least late for. Null if the ball won't come to the AI legally (lands on the
 * player's own side, goes long, into the net…) or never enters its reach.
 */
export function predictContact(ball: BallState, P: Config, opts: ContactOptions = {}, maxSeconds = 2): Contact | null {
  if (ball.v.z >= 0 && !opts.bounced) return null;
  const A = P.ai;
  const zNear = -aiPreset(P).reach;
  const dt = P.physics.dt;
  const cands: Contact[] = [];
  let peak = -1;
  let b = ball;
  let bounced = opts.bounced ?? false;
  let nearOk = opts.nearBounce ?? false;
  let dtBounce = -1;
  path: for (let i = 1; i <= maxSeconds / dt; i++) {
    const r = step(b, P);
    for (const e of r.events) {
      if (e.kind === 'floor') break path;
      if (e.kind === 'table') {
        if (e.p.z > 0 && nearOk && !bounced) {
          nearOk = false; // the serve's bounce on the player's own half
          continue;
        }
        if (e.p.z > 0 || bounced) break path; // fault on the player's side, or the second bounce
        bounced = true;
        dtBounce = i * dt;
      }
    }
    const c = r.ball;
    if (!bounced && c.v.z > 0) return null; // bounced back off the net
    if (bounced) {
      if (c.p.z < A.zFar) break;
      if (c.p.z <= zNear && c.p.y >= A.minContactY && Math.abs(c.p.x) <= A.xRange) {
        if (peak < 0 && c.v.y <= 0) peak = cands.length;
        cands.push({ dt: i * dt, dtBounce, ball: c });
      }
    }
    b = c;
  }
  if (!cands.length) return null;

  const from = peak < 0 ? cands.length - 1 : peak;
  if (!opts.slack) return cands[from];
  let best = cands[from];
  let bestSlack = -Infinity;
  for (let k = 0; k < cands.length; k++) {
    // from, from+1, …, end, then from-1, …, 0
    const c = cands[k < cands.length - from ? from + k : cands.length - 1 - k];
    const s = opts.slack(c.ball.p, c.dt);
    if (s >= 0) return c;
    if (s > bestSlack) [best, bestSlack] = [c, s];
  }
  return best;
}

/** The ball `tAhead` seconds from now, if it gets there legally (exactly one bounce on the AI's half). */
export function predictAt(ball: BallState, P: Config, tAhead: number, bounced0: boolean, nearBounce = false): Contact | null {
  const dt = P.physics.dt;
  const n = Math.max(1, Math.round(tAhead / dt));
  let b = ball;
  let bounced = bounced0;
  let nearOk = nearBounce;
  let dtBounce = -1;
  for (let i = 1; i <= n; i++) {
    const r = step(b, P);
    for (const e of r.events) {
      if (e.kind === 'floor') return null;
      if (e.kind === 'table') {
        if (e.p.z > 0 && nearOk && !bounced) {
          nearOk = false;
          continue;
        }
        if (e.p.z > 0 || bounced) return null;
        bounced = true;
        dtBounce = i * dt;
      }
    }
    b = r.ball;
  }
  return bounced ? { dt: n * dt, dtBounce, ball: b } : null;
}

/** Time to cover `d` from rest with an acceleration and speed cap (trapezoid profile). */
export function timeToReach(d: number, maxAccel: number, maxSpeed: number): number {
  return d < (maxSpeed * maxSpeed) / maxAccel ? 2 * Math.sqrt(d / maxAccel) : d / maxSpeed + maxSpeed / maxAccel;
}

// ---------------------------------------------------------------------------
// Shot solving

export interface Landing {
  x: number;
  z: number;
  /** Lands on the player's half (the first time it comes down to table height). */
  in: boolean;
  /** Ball bottom above the net top as it crosses the net plane (m); −1 if it hit the net, null if it never crossed. */
  clear: number | null;
}

/**
 * Where a ball hit by the AI first comes down to table height. Continuous even
 * for misses (short balls give z < 0, long ones z > the end line), which makes
 * it a good error measure for the solver. Also reports the net clearance.
 */
export function landing(ball: BallState, P: Config, maxSeconds = 1.5): Landing {
  const R = P.ball.radius;
  const halfL = P.table.length / 2;
  const halfW = P.table.width / 2;
  let clear: number | null = null;
  const result = (x: number, z: number): Landing => ({ x, z, in: z > 0 && z < halfL && Math.abs(x) < halfW, clear });
  let b = ball;
  for (let i = 0; i < maxSeconds / P.physics.dt; i++) {
    const r = step(b, P);
    const c = r.ball;
    if (r.events.some((e) => e.kind === 'net')) clear = -1;
    else if (clear === null && b.p.z < 0 && c.p.z >= 0) {
      const t = -b.p.z / Math.max(1e-9, c.p.z - b.p.z);
      clear = b.p.y + (c.p.y - b.p.y) * t - R - P.net.height;
    }
    // A table bounce is resolved inside the step (the ball never shows up below
    // table height), so take it from the collision event.
    const hit = r.events.find((e) => e.kind === 'table');
    if (hit) return result(hit.p.x, hit.p.z);
    // Off the table: where it comes down through table height.
    if (b.p.y >= R && c.p.y < R && c.v.y < 0) {
      const t = (b.p.y - R) / Math.max(1e-9, b.p.y - c.p.y);
      return result(b.p.x + (c.p.x - b.p.x) * t, b.p.z + (c.p.z - b.p.z) * t);
    }
    b = c;
  }
  return { x: b.p.x, z: b.p.z, in: false, clear };
}

/** Highest center height after the first bounce on the player's half (null if it doesn't bounce there). */
export function bouncePeak(ball: BallState, P: Config, maxSeconds = 2): number | null {
  let b = ball;
  let bounced = false;
  let peak = 0;
  for (let i = 0; i < maxSeconds / P.physics.dt; i++) {
    const r = step(b, P);
    b = r.ball;
    if (r.events.some((e) => e.kind === 'floor' || e.kind === 'net')) return bounced ? peak : null;
    const t = r.events.find((e) => e.kind === 'table');
    if (t) {
      if (bounced || t.p.z < 0) return bounced ? peak : null;
      bounced = true;
    }
    if (bounced) {
      peak = Math.max(peak, b.p.y);
      if (b.v.y <= 0) return peak;
    }
  }
  return bounced ? peak : null;
}

export type ShotType = 'block' | 'drive' | 'topspin' | 'smash' | 'drop';

export interface Shot {
  n: Vec3;
  v: Vec3;
  land: Landing;
  /** Distance from target (m), +1 if it misses the table. */
  err: number;
  pitch: number;
  yaw: number;
  type: ShotType;
  /** Bounce peak on the player's half (only after validation). */
  peak: number | null;
  /** How far outside the net-clearance and bounce-height bands it is (m; 0 = inside both). */
  outside: number;
}

export interface Target {
  x: number;
  z: number;
}

type VelocityFor = (yawDeg: number) => Vec3;

function evalShot(incoming: BallState, pitch: number, yaw: number, velocityFor: VelocityFor, target: Target, type: ShotType, P: Config): Shot {
  const n = aiNormal(pitch, yaw);
  const v = velocityFor(yaw);
  const land = landing(hitResponse(incoming, n, v, P), P);
  const err = Math.hypot(land.x - target.x, land.z - target.z) + (land.in ? 0 : 1);
  return { n, v, land, err, pitch, yaw, type, peak: null, outside: 0 };
}

/**
 * Search face pitch (mostly depth) and yaw (mostly direction) so the ball
 * lands on target: secant-style steps with finite differences, all with the
 * real simulation. Returns the best shot found.
 */
function searchFace(incoming: BallState, target: Target, velocityFor: VelocityFor, pitch0: number, yaw0: number, type: ShotType, P: Config): Shot {
  const A = P.ai;
  let pitch = pitch0;
  let yaw = yaw0;
  let best: Shot | null = null;
  const ev = (p: number, y: number) => evalShot(incoming, p, y, velocityFor, target, type, P);
  for (let k = 0; k < A.solveIterations; k++) {
    const s = ev(pitch, yaw);
    if (!best || s.err < best.err) best = s;
    if (s.err < A.solveTolerance / 2) break;
    const sp = ev(pitch + 2, yaw);
    const dzdp = (sp.land.z - s.land.z) / 2;
    const dxdy = (ev(pitch, yaw + 2).land.x - s.land.x) / 2;
    const ez = s.land.z - target.z;
    const ex = s.land.x - target.x;
    // Into the net or off the table, the landing z is no guide to the slope: open (short) or close (long) by a fixed step.
    const bracketed = s.land.in && sp.land.in && Math.abs(dzdp) > 1e-4;
    pitch += bracketed ? clamp(-ez / dzdp, -12, 12) : -Math.sign(ez) * 6;
    yaw += Math.abs(dxdy) > 1e-4 ? clamp(-ex / dxdy, -10, 10) : 0;
    pitch = clamp(pitch, -A.maxPitchDeg, A.maxPitchDeg);
    yaw = clamp(yaw, -A.maxYawDeg, A.maxYawDeg);
  }
  return best!;
}

/** Check a shot against the net-clearance and bounce-height bands (simulates the bounce). Drops have their own, lower bands. */
function validate(incoming: BallState, s: Shot, P: Config): Shot {
  const A = P.ai;
  const drop = s.type === 'drop';
  const peak = bouncePeak(hitResponse(incoming, s.n, s.v, P), P);
  const outsideBand = (x: number | null, lo: number, hi: number) => (x === null ? 1 : Math.max(0, lo - x, x - hi));
  const outside =
    outsideBand(s.land.clear, drop ? A.dropClearMin : A.netClearMin, drop ? A.dropClearMax : A.netClearMax) +
    outsideBand(peak, drop ? A.dropBounceMin : A.bounceMin, drop ? A.dropBounceMax : A.bounceMax);
  return { ...s, peak, outside };
}

/** Paddle speed range (m/s) of a shot type for a preset. */
export function speedRange(type: ShotType, preset: AiPreset): [number, number] {
  switch (type) {
    case 'block':
      return [preset.blockMin, preset.blockMax];
    case 'drive':
      return [preset.driveMin, preset.driveMax];
    case 'topspin':
      return [preset.topspinMin, preset.topspinMax];
    case 'smash':
      return [preset.smashMin, preset.smashMax];
    case 'drop':
      return [preset.dropMin, preset.dropMax];
  }
}

const BRUSH: Record<ShotType, (A: Config['ai']) => number> = {
  block: (A) => A.brushBlock,
  drive: (A) => A.brushDrive,
  topspin: (A) => A.brushTopspin,
  smash: (A) => A.brushSmash,
  drop: (A) => A.brushDrop,
};

/** Swing velocity of a shot type at a speed and yaw: forward along the yaw, plus vertical brush (× spin amount). */
export function swingVelocity(type: ShotType, speed: number, yawDeg: number, P: Config, spin = aiPreset(P).spinScale): Vec3 {
  const brush = BRUSH[type](P.ai) * spin;
  const fwd = speed / Math.hypot(1, brush); // |v| = speed including the brush
  return vec3(fwd * Math.sin(yawDeg * DEG), brush * fwd, fwd * Math.cos(yawDeg * DEG));
}

/**
 * Which shot to play: smash a high ball, block a very fast one, sometimes drop
 * a slow low ball met close to the table (dropShare), loop backspin, otherwise
 * drive or loop (topspinShare). Then the fallbacks, safest last.
 */
export function shotOrder(incoming: BallState, preset: AiPreset, u01: number, P: Config, drop01 = 1): ShotType[] {
  const A = P.ai;
  // Backspin for a ball coming toward the AI (−z): ω.x < 0 is backspin here.
  const backspin = -incoming.w.x;
  const speed = length(incoming.v);
  const canDrop = incoming.p.z >= A.dropFromZ && speed <= A.dropMaxSpeed && incoming.p.y < preset.smashHeight;
  const first: ShotType =
    incoming.p.y >= preset.smashHeight && speed < A.blockSpeed
      ? 'smash'
      : speed >= A.blockSpeed
        ? 'block'
        : canDrop && drop01 < preset.dropShare
          ? 'drop'
          : backspin > A.loopBackspin || u01 < preset.topspinShare
            ? 'topspin'
            : 'drive';
  return [...new Set<ShotType>([first, 'drive', 'topspin', 'block'])];
}

/**
 * Plan a shot: for each shot type in order, try a speed in its range (random,
 * then the slowest) and search the face to land on target. Keep the first
 * solution inside the net-clearance and bounce-height bands; if none is, the
 * least bad one (the AI is forced into a risky shot). `spin01` picks the spin
 * amount within spinScale × (1 ± spinVary).
 */
export function solveShot(
  incoming: BallState,
  target: Target,
  preset: AiPreset,
  P: Config,
  u01 = 0.5,
  speed01 = 0.5,
  drop01 = 1,
  spin01 = 0.5,
): Shot {
  const A = P.ai;
  const spin = preset.spinScale * Math.max(0, 1 + preset.spinVary * (2 * spin01 - 1));
  let best: Shot | null = null;
  const score = (s: Shot) => s.err + 2 * s.outside;
  for (const type of shotOrder(incoming, preset, u01, P, drop01)) {
    // A drop aims short, just over the net, and less wide.
    const tgt = type === 'drop' ? { x: target.x * 0.6, z: A.dropDepth } : target;
    const yaw0 = clamp(Math.atan2(tgt.x - incoming.p.x, tgt.z - incoming.p.z) / DEG / 2, -A.maxYawDeg, A.maxYawDeg);
    const [lo, hi] = speedRange(type, preset);
    for (const speed of [lo + (hi - lo) * speed01, lo]) {
      const s = validate(incoming, searchFace(incoming, tgt, (yaw) => swingVelocity(type, speed, yaw, P, spin), type === 'drop' ? A.dropPitchDeg : 0, yaw0, type, P), P);
      if (s.land.in && s.err < A.solveTolerance && s.outside === 0) return s;
      if (!best || score(s) < score(best)) best = s;
    }
  }
  return best!;
}

/** Last-moment correction: re-aim only the face for the paddle velocity the AI will have at contact. */
export const solveFace = (incoming: BallState, target: Target, v: Vec3, from: Shot | { pitch: number; yaw: number; type: ShotType }, P: Config): Shot =>
  searchFace(incoming, target, () => v, from.pitch, from.yaw, from.type, P);

// ---------------------------------------------------------------------------
// Planning and movement

/** Swing duration (s): a constant-acceleration stroke over swingDist, at most swingTime. */
export const swingDuration = (v: Vec3, P: Config): number =>
  Math.min(P.ai.swingTime, (2 * P.ai.swingDist) / Math.max(1e-6, length(v)));

/** Where the stroke starts: from rest there, constant acceleration reaches v at the contact. */
const swingStart = (contact: Vec3, v: Vec3, T: number): Vec3 => addScaled(contact, v, -T / 2);

/** How hard this ball is to read and aim: 1 = easy; grows with the ball's speed and spin and the distance moved. */
export function errorScale(ai: AiState, contact: Vec3, P: Config): number {
  const A = P.ai;
  return 1 + ai.hardness + A.errMoveGain * length(sub(contact, ai.reactP));
}

/** Ball part of errorScale, from the ball as the AI first reads it. */
export const ballHardness = (ball: BallState, P: Config): number =>
  P.ai.errSpeedGain * Math.max(0, length(ball.v) - P.ai.errSpeedRef) + (P.ai.errSpinGain * length(ball.w)) / 100;

/**
 * Plan the next contact from the true ball state plus this ball's read error.
 * `time` is the sim time of `ball`. Coarse plans re-choose the contact point
 * along the path; a refine keeps the contact time and solves the shot.
 */
export function makePlan(
  ai: AiState,
  ball: BallState,
  time: number,
  P: Config,
  refine: boolean,
  bounced: boolean,
  nearBounce = false,
): AiState {
  const preset = aiPreset(P);
  const A = P.ai;
  const v0 = defaultSwing(preset, P);
  const T0 = swingDuration(v0, P);
  const pred =
    refine && ai.plan
      ? predictAt(ball, P, ai.plan.tContact - time, bounced, nearBounce) // refine the same contact
      : predictContact(ball, P, {
          bounced,
          nearBounce,
          slack: (c, dt) => {
            const d = length(sub(swingStart(c, v0, T0), ai.p));
            return dt - (timeToReach(d, preset.maxAccel, preset.maxSpeed) * A.reachMargin + T0);
          },
        });
  if (!pred) return { ...ai, plan: null };

  let rng = ai.rng;
  const g = (std: number) => {
    const [x, next] = rngGauss(rng, std);
    rng = next;
    return x;
  };
  const u = () => {
    const [x, next] = rngRange(rng, 0, 1);
    rng = next;
    return x;
  };
  const k = errorScale(ai, pred.ball.p, P);
  const sd = preset.predictionErrorStd * k * (refine ? preset.refineErrorFactor : 1);
  const contact = clampReach(add(pred.ball.p, scale(ai.noise, sd)), P);

  let n = aiNormal(0, 0);
  let vSwing = v0;
  let target: Target | null = null;
  let pitch = 0;
  let yaw = 0;
  let type: ShotType = 'drive';
  let blunder = 0;
  if (refine) {
    target = chooseTarget(ai.fromX, preset, u(), u(), u(), u());
    const aim = preset.aimErrorStd * k;
    target = { x: target.x + g(aim), z: target.z + g(aim) };
    // Solve from where the AI *thinks* the ball is (its estimate, error included) and how it reads the spin.
    const shot = solveShot(perceived({ ...pred.ball, p: contact }, preset), target, preset, P, u(), u(), u(), u());
    const [b, s] = [u(), u()];
    blunder = b < preset.unforcedError ? (s < 0.5 ? -1 : 1) * A.blunderPitchDeg : 0;
    n = aiNormal(shot.pitch + blunder, shot.yaw);
    vSwing = shot.v;
    pitch = shot.pitch;
    yaw = shot.yaw;
    type = shot.type;
  }
  const plan: AiPlan = {
    tContact: time + pred.dt,
    tBounce: time + pred.dtBounce,
    contact,
    vSwing,
    T: swingDuration(vSwing, P),
    n,
    refined: refine,
    target,
    pitch,
    yaw,
    type,
    wrist: false,
    blunder,
  };
  return { ...ai, rng, plan };
}

/**
 * Where to aim on the player's half (before aim error): within ±targetSpread,
 * or (awayShare) at the edge away from the player's last hit x; depth within
 * targetDepth ± depthVary. The u's are uniform 0..1 draws.
 */
export function chooseTarget(fromX: number, preset: AiPreset, uAway: number, uSide: number, uX: number, uZ: number): Target {
  const s = preset.targetSpread;
  const side = fromX !== 0 ? -Math.sign(fromX) : uSide < 0.5 ? -1 : 1;
  const x = uAway < preset.awayShare ? side * s : -s + 2 * s * uX;
  return { x, z: preset.targetDepth + preset.depthVary * (2 * uZ - 1) };
}

/** The ball as the AI reads it: the spin scaled by how well this level reads spin. */
export const perceived = (ball: BallState, preset: AiPreset): BallState => ({ ...ball, w: scale(ball.w, preset.spinRead) });

/** The swing assumed before the shot is solved (reach estimates, coarse plans): a mid-range drive. */
const defaultSwing = (preset: AiPreset, P: Config) => swingVelocity('drive', (preset.driveMin + preset.driveMax) / 2, 0, P);

/** The true ball (at sim time `time`) at a plan's contact time; null if it won't get there legally. */
const predictPlanned = (plan: AiPlan, ball: BallState, time: number, P: Config, bounced: boolean, nearBounce: boolean): Contact | null =>
  predictAt(ball, P, plan.tContact - time, bounced, nearBounce);

/** The player just hit from x = `fromX` (`serve`: it was their serve): react after the reaction delay. */
export function aiOnPlayerHit(ai: AiState, time: number, P: Config, fromX = ai.fromX, serve = false): AiState {
  let rng = ai.rng;
  const g = () => {
    const [x, next] = rngGauss(rng, 1);
    rng = next;
    return x;
  };
  return {
    ...ai,
    rng,
    noise: vec3(g(), g(), g() / 2),
    fromX,
    reactAt: time + aiPreset(P).reactionDelay,
    plan: null,
    nextPredictAt: null,
    bounced: false,
    serveIncoming: serve,
  };
}

/** Move toward `desired` velocity with an acceleration cap, then cap speed. */
function accelerate(u: Vec3, desired: Vec3, maxAccel: number, maxSpeed: number, dt: number): Vec3 {
  const dv = sub(desired, u);
  const dl = length(dv);
  const maxDv = maxAccel * dt;
  const v = dl > maxDv ? addScaled(u, dv, maxDv / dl) : desired;
  const vl = length(v);
  return vl > maxSpeed ? scale(v, maxSpeed / vl) : v;
}

const capped = (v: Vec3, max: number) => {
  const l = length(v);
  return l > max ? scale(v, max / l) : v;
};

const overTable = (p: Vec3, P: Config) => Math.abs(p.z) < P.table.length / 2 && Math.abs(p.x) < P.table.width / 2;

/** Keep a paddle point inside the AI's reach: behind the net gap, inside ±xRange, above the table. */
export function clampReach(p: Vec3, P: Config): Vec3 {
  const A = P.ai;
  const q = vec3(clamp(p.x, -A.xRange, A.xRange), p.y, Math.min(p.z, -aiPreset(P).reach));
  return overTable(q, P) && q.y < A.minPaddleY ? { ...q, y: A.minPaddleY } : q;
}

/**
 * Move the paddle by u·dt and clamp it to its reach. Velocity into a limit is
 * dropped, so pushing against the net plane or the table adds no swing power.
 */
function moveClamped(p: Vec3, u: Vec3, P: Config): { p: Vec3; u: Vec3 } {
  const free = addScaled(p, u, P.physics.dt);
  const q = clampReach(free, P);
  const v = vec3(
    q.x !== free.x ? 0 : u.x,
    q.y !== free.y ? Math.max(u.y, 0) : u.y,
    q.z !== free.z ? Math.min(u.z, 0) : u.z,
  );
  return { p: q, u: v };
}

/**
 * One fixed step of the AI: track, decide, refine, move. `time` is the time at
 * the end of this step; `ball` and `bounced` (has it bounced on the AI's half
 * since the last hit) describe the start of the step.
 */
export function stepAi(ai0: AiState, ball: BallState, time: number, P: Config, bounced = false, nearBounce = false): AiState {
  const A = P.ai;
  const preset = aiPreset(P);
  const dt = P.physics.dt;
  const tBall = time - dt;
  let ai: AiState = { ...ai0, cooldown: Math.max(0, ai0.cooldown - dt) };

  // Start tracking after the reaction delay; re-predict at once when the ball bounces.
  if (ai.reactAt !== null && time >= ai.reactAt)
    ai = { ...ai, reactAt: null, nextPredictAt: time, hardness: ballHardness(ball, P), reactP: ai.p };
  if (bounced && !ai.bounced) ai = { ...ai, bounced: true, nextPredictAt: ai.nextPredictAt === null ? null : time };

  // Coarse re-prediction every replanInterval until the shot is solved.
  if (ai.nextPredictAt !== null && time >= ai.nextPredictAt) {
    if (ai.plan?.refined) ai = { ...ai, nextPredictAt: null };
    else {
      ai = makePlan(ai, ball, tBall, P, false, bounced, nearBounce);
      const coming = ai.plan !== null || bounced || ball.v.z < 0;
      ai = { ...ai, nextPredictAt: coming ? time + A.replanInterval : null };
    }
  }
  if (ai.plan && !ai.plan.refined && ai.plan.tContact - time <= Math.max(A.refineLead, ai.plan.T)) {
    ai = makePlan(ai, ball, tBall, P, true, bounced, nearBounce);
  }

  // Wrist: just before contact, re-aim the face for the velocity the paddle will
  // really have at contact (the committed stroke keeps accelerating as planned).
  if (ai.plan?.target && !ai.plan.wrist && ai.plan.tContact - time <= A.wristLead) {
    const p0 = ai.plan;
    const pred = predictPlanned(p0, ball, tBall, P, bounced, nearBounce);
    const vAt = capped(addScaled(ai.u, p0.vSwing, (p0.tContact - time + dt) / p0.T), A.maxSwingSpeed);
    const shot = pred && solveFace(perceived(pred.ball, preset), p0.target!, vAt, p0, P);
    const n = shot && shot.err < 1 ? aiNormal(shot.pitch + (p0.blunder ?? 0), shot.yaw) : p0.n;
    ai = { ...ai, plan: { ...p0, wrist: true, n } };
  }

  const plan = ai.plan;
  let u: Vec3;
  let n = ai.n;
  if (plan && time <= plan.tContact + A.followTime) {
    const tStart = plan.tContact - plan.T;
    const start = swingStart(plan.contact, plan.vSwing, plan.T);
    if (time < tStart) {
      // Get to the start of the stroke and wait there.
      const desired = capped(scale(sub(clampReach(start, P), ai.p), 1 / A.posTau), preset.maxSpeed);
      u = accelerate(ai.u, desired, preset.maxAccel, preset.maxSpeed, dt);
    } else if (plan.wrist && time <= plan.tContact) {
      // Committed: keep the planned acceleration exactly (the face was aimed for it).
      u = capped(addScaled(ai.u, plan.vSwing, dt / plan.T), A.maxSwingSpeed);
    } else if (time <= plan.tContact) {
      // Stroke: follow the constant-acceleration path from the start to the contact.
      const tau = time - tStart;
      const refP = addScaled(start, plan.vSwing, (tau * tau) / (2 * plan.T));
      const refV = scale(plan.vSwing, tau / plan.T);
      const fix = capped(scale(sub(refP, ai.p), 1 / A.catchTau), A.maxCatchSpeed);
      u = accelerate(ai.u, add(refV, fix), A.maxSwingAccel, A.maxSwingSpeed, dt);
    } else {
      // Follow-through along the swing line.
      const onLine = addScaled(plan.contact, plan.vSwing, time - plan.tContact);
      const fix = capped(scale(sub(onLine, ai.p), 1 / A.catchTau), A.maxCatchSpeed);
      u = accelerate(ai.u, add(plan.vSwing, fix), A.maxSwingAccel, A.maxSwingSpeed, dt);
    }
    n = plan.n;
  } else {
    // Recover to the ready position, leaning toward where the player last hit from.
    if (plan) ai = { ...ai, plan: null };
    const r = vec3(clamp(A.readyBias * ai.fromX, -A.xRange, A.xRange), A.ready.y, A.ready.z);
    const desired = capped(scale(sub(r, ai.p), 1 / A.posTau), preset.maxSpeed);
    u = accelerate(ai.u, desired, preset.maxAccel, preset.maxSpeed, dt);
    n = aiNormal(0, 0);
  }
  const moved = moveClamped(ai.p, u, P);
  return { ...ai, u: moved.u, n, p: moved.p };
}

// ---------------------------------------------------------------------------
// Serving

/** Get ready for the next serve: drop any plan; toss at `serveAt` if the AI serves (null if it receives). */
export const aiResetForServe = (ai: AiState, serveAt: number | null): AiState => ({
  ...ai,
  plan: null,
  reactAt: null,
  nextPredictAt: null,
  bounced: false,
  serveIncoming: false,
  serveAt,
  cooldown: 0,
});

export interface ServeShot {
  n: Vec3;
  v: Vec3;
  speed: number;
  pitch: number;
  yaw: number;
  /** Distance of the landing from the target (m); ≥ 10 if the serve isn't clean (fault or let). */
  err: number;
  flight: ServeFlight;
}

/** Serve swing: forward along the yaw plus a vertical brush (a fraction of the forward speed); |v| = speed. */
const serveVelocity = (speed: number, brush: number, yawDeg: number): Vec3 => {
  const fwd = speed / Math.hypot(1, brush);
  return vec3(fwd * Math.sin(yawDeg * DEG), brush * fwd, fwd * Math.cos(yawDeg * DEG));
};

/**
 * Solve a serve from the ball at contact: a grid over swing speed and face
 * pitch, then a shrinking pattern search on pitch and yaw, all with the real
 * simulation. Prefers a clean serve (own half, then the player's half, no net)
 * landing closest to `target`; returns the best found even if none is clean.
 */
export function solveServe(ball: BallState, target: Target, brush: number, P: Config): ServeShot {
  const A = P.ai;
  const ev = (speed: number, pitch: number, yaw: number): ServeShot => {
    const n = aiNormal(pitch, yaw);
    const v = serveVelocity(speed, brush, yaw);
    const flight = predictServe(hitResponse(ball, n, v, P), -1, P);
    const err =
      flight.legal && !flight.net ? Math.hypot(flight.land!.x - target.x, flight.land!.z - target.z) : flight.legal ? 10 : 11;
    return { n, v, speed, pitch, yaw, err, flight };
  };
  const yaw0 = clamp(Math.atan2(target.x - ball.p.x, target.z - ball.p.z) / DEG / 2, -A.maxYawDeg, A.maxYawDeg);
  let best = ev(A.serveSpeedMin, 0, yaw0);
  for (let k = 0; k <= 3; k++) {
    const speed = A.serveSpeedMin + ((A.serveSpeedMax - A.serveSpeedMin) * k) / 3;
    for (let pitch = -A.maxPitchDeg; pitch <= A.maxPitchDeg; pitch += 6) {
      const s = ev(speed, pitch, yaw0);
      if (s.err < best.err) best = s;
    }
  }
  for (let d = 3; d >= 0.3; d /= 2) {
    for (const [dp, dy] of [[d, 0], [-d, 0], [0, 2 * d], [0, -2 * d]]) {
      const s = ev(best.speed, clamp(best.pitch + dp, -A.maxPitchDeg, A.maxPitchDeg), clamp(best.yaw + dy, -A.maxYawDeg, A.maxYawDeg));
      if (s.err < best.err) best = s;
    }
  }
  return best;
}

/**
 * The AI has just tossed `ball` (at sim time `time`): meet it as it falls back
 * through its toss height, with a solved serve to a random target on the
 * player's half (backspin or topspin), and plan the stroke like any other.
 */
export function planServe(ai: AiState, ball: BallState, time: number, P: Config): AiState {
  const A = P.ai;
  const preset = aiPreset(P);
  const dt = P.physics.dt;
  let b = ball;
  let tc = 0;
  for (let i = 1; i <= 2 / dt; i++) {
    b = step(b, P).ball;
    if (b.v.y < 0 && b.p.y <= ball.p.y) {
      tc = i * dt;
      break;
    }
  }
  let rng = ai.rng;
  const u = () => {
    const [x, next] = rngRange(rng, 0, 1);
    rng = next;
    return x;
  };
  const g = (std: number) => {
    const [x, next] = rngGauss(rng, std);
    rng = next;
    return x;
  };
  const aim = preset.aimErrorStd * 0.5;
  const target = { x: A.serveSpread * (2 * u() - 1) + g(aim), z: A.serveDepth + g(aim) };
  const brush = (u() < A.serveBackspinShare ? -1 : 1) * A.serveBrush * preset.spinScale;
  const shot = solveServe(b, target, brush, P);
  const plan: AiPlan = {
    tContact: time + tc,
    tBounce: time + tc,
    contact: b.p,
    vSwing: shot.v,
    T: swingDuration(shot.v, P),
    type: 'drive',
    n: shot.n,
    refined: true,
    target: null,
    pitch: shot.pitch,
    yaw: shot.yaw,
    wrist: false,
    serve: true,
  };
  return { ...ai, rng, plan, serveAt: null, reactAt: null, nextPredictAt: null };
}
