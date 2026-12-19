// Maps mouse input → paddle pose + swing velocity. Pure: state in → state out.
import type { Config } from '../config';
import { clamp, length, scale, vec3, type Vec3 } from '../math/vec3';
import type { PaddlePose } from '../physics/collisions';

/** Input for one physics step. */
export interface ControlInput {
  /** Mouse movement this step (pixels). +dy = mouse moved down (toward the player). */
  dx: number;
  dy: number;
  /** Wheel notches this step; + = scrolled down. */
  wheel: number;
  /** Left button: topspin brush (up). Right button: slice brush (down). */
  left: boolean;
  right: boolean;
  /** Predicted ball center height where it will cross the paddle's z plane, if any. */
  assistY: number | null;
  /** Predicted ball center x there, if any (reach assist). */
  assistX?: number | null;
  /** Serving: toss the held ball this step (left button pressed). */
  toss?: boolean;
}

export const NO_INPUT: ControlInput = {
  dx: 0,
  dy: 0,
  wheel: 0,
  left: false,
  right: false,
  assistY: null,
  assistX: null,
};

export interface PaddleControl {
  /** Blade center position: the mouse's x/z, plus the reach assist's sideways pull. */
  p: Vec3;
  /** Where the mouse alone puts the blade in x (the swing is measured from this). */
  handX: number;
  /** Current reach-assist offset in x (m). */
  pullX: number;
  /** Where the mouse puts the blade in z (same as p.z: no assist moves it in depth). */
  handZ: number;
  /** Smoothed horizontal swing velocity (y = 0); drives the hit. */
  swing: Vec3;
  /** Slower-smoothed swing velocity: its direction is the swing path that aims the face. */
  aimSwing: Vec3;
  /** Current face yaw (deg, + = toward +x / the player's right). */
  yawDeg: number;
  /** Wheel face-angle offset (deg, + = open). */
  faceOffsetDeg: number;
  /** Pose handed to physics (includes brush velocity and face normal). */
  pose: PaddlePose;
}

type ControlParams = Pick<Config, 'controls' | 'assist' | 'paddle' | 'table'>;

const overTable = (x: number, z: number, P: ControlParams) =>
  Math.abs(z) < P.table.length / 2 && Math.abs(x) < P.table.width / 2;

export type Stroke = 'topspin' | 'slice' | 'flat';
export const strokeOf = (i: { left: boolean; right: boolean }): Stroke =>
  i.left ? 'topspin' : i.right ? 'slice' : 'flat';

const DEG = Math.PI / 180;

/** Face pitch (deg, + = open) for the current stroke and wheel offset. */
export function facePitchDeg(stroke: Stroke, offsetDeg: number, C: ControlParams['controls']): number {
  const strokeDeg = stroke === 'topspin' ? -C.topspinCloseDeg : stroke === 'slice' ? C.sliceOpenDeg : 0;
  return C.baseFaceDeg + offsetDeg + strokeDeg;
}

/**
 * Face yaw from the swing path: the face turns toward the direction you swing
 * (scaled by aimYawGain, clamped to maxYawDeg). Fades in with the forward part
 * of the swing, so a still paddle, or one only sliding sideways to reach the
 * ball, faces straight ahead instead of turning the ball sideways.
 */
export function aimYawDeg(aimSwing: Vec3, C: ControlParams['controls']): number {
  const forward = -aimSwing.z;
  if (forward < 1e-6) return 0;
  const raw = Math.atan2(aimSwing.x, forward) / DEG;
  const yaw = clamp(raw * C.aimYawGain, -C.maxYawDeg, C.maxYawDeg);
  return yaw * Math.min(1, forward / C.aimSpeedFull);
}

/** Face normal: -z (toward the opponent) turned by yaw, then pitched up (open) or down (closed). */
export function faceNormal(pitchDeg: number, yawDeg: number): Vec3 {
  const c = Math.cos(pitchDeg * DEG);
  return vec3(Math.sin(yawDeg * DEG) * c, Math.sin(pitchDeg * DEG), -Math.cos(yawDeg * DEG) * c);
}

export function initialControl(P: ControlParams): PaddleControl {
  const C = P.controls;
  const p = vec3(C.start.x, C.baseHeight, C.start.z);
  const n = faceNormal(facePitchDeg('flat', 0, C), 0);
  return {
    p,
    handX: p.x,
    pullX: 0,
    handZ: p.z,
    swing: vec3(),
    aimSwing: vec3(),
    yawDeg: 0,
    faceOffsetDeg: 0,
    pose: { p, v: vec3(), n },
  };
}

export function updateControl(
  s: PaddleControl,
  input: ControlInput,
  P: ControlParams,
  dt: number,
): PaddleControl {
  const C = P.controls;
  const A = P.assist;
  const handX = clamp(s.handX + input.dx * C.sensitivity, -C.xRange, C.xRange);
  const handZ = clamp(s.handZ + input.dy * C.sensitivity, P.paddle.minZ, P.paddle.maxZ);

  // Reach assist: drift sideways toward where the ball will cross (up to reachMax·level).
  // Only the position moves: the swing velocity comes from the mouse alone, so it adds no power.
  const ax = input.assistX ?? null;
  const want = ax === null ? 0 : clamp(ax - handX, -A.reachMax, A.reachMax) * A.level;
  const pullX = s.pullX + (want - s.pullX) * (1 - Math.exp(-dt / A.reachTau));
  const x = clamp(handX + pullX, -C.xRange, C.xRange);

  const z = handZ;

  // Height: blend base height toward the predicted ball height by the height assist.
  // Never below minHeight (over the table: ball radius + 2 cm clear of it), at most maxHeight.
  const target = clamp(
    input.assistY === null ? C.baseHeight : C.baseHeight + (input.assistY - C.baseHeight) * P.assist.height,
    C.minHeight,
    C.maxHeight,
  );
  const y = Math.max(C.minHeight, s.p.y + (target - s.p.y) * (1 - Math.exp(-dt / C.heightTau)));

  // Swing velocity: exponential smoothing of the raw horizontal velocity.
  const k = 1 - Math.exp(-dt / C.velocityTau);
  const rawX = (handX - s.handX) / dt;
  // At a depth limit the hand stops, so pushing against it adds no power.
  const rawZ = (handZ - s.handZ) / dt;
  const swing = vec3(s.swing.x + (rawX - s.swing.x) * k, 0, s.swing.z + (rawZ - s.swing.z) * k);
  const ka = 1 - Math.exp(-dt / C.aimTau);
  const aimSwing = vec3(s.aimSwing.x + (rawX - s.aimSwing.x) * ka, 0, s.aimSwing.z + (rawZ - s.aimSwing.z) * ka);

  const faceOffsetDeg = clamp(
    s.faceOffsetDeg - input.wheel * C.wheelStepDeg,
    -C.wheelMaxDeg,
    C.wheelMaxDeg,
  );

  // Buttons set the vertical brush; its speed scales with the horizontal swing speed.
  const stroke = strokeOf(input);
  const brushSign = stroke === 'topspin' ? 1 : stroke === 'slice' ? -1 : 0;
  // Sideways brush: how far the swing's direction has hooked away from its path's
  // direction. Compares directions, not velocities, so a straight swing in any
  // direction gives 0 even while it is still speeding up.
  const speed = Math.hypot(swing.x, swing.z);
  const aimSpeed = Math.hypot(aimSwing.x, aimSwing.z);
  const hook = speed > 1e-6 && aimSpeed > 1e-6 ? C.sideBrush * speed * (swing.x / speed - aimSwing.x / aimSpeed) : 0;
  let brushY = brushSign * C.brush * Math.hypot(swing.x, swing.z);
  // Pressed against the table: no downward (slice) brush into it.
  if (overTable(x, z, P) && y <= C.minHeight + 1e-6) brushY = Math.max(0, brushY);
  const v = softCap(vec3(swing.x + hook, brushY, swing.z), C.maxSwingSpeed);

  const p = vec3(x, y, z);
  const yawDeg = aimYawDeg(aimSwing, C);
  const n = faceNormal(facePitchDeg(stroke, faceOffsetDeg, C), yawDeg);
  return { p, handX, pullX, handZ, swing, aimSwing, yawDeg, faceOffsetDeg, pose: { p, v, n } };
}

/**
 * Soft cap on paddle speed: ≈ linear when slow, approaching `max` (tanh) for
 * flicks, so a wild mouse throw can't make an impossible shot.
 */
export function softCap(v: Vec3, max: number): Vec3 {
  const s = length(v);
  return s < 1e-9 || max <= 0 ? v : scale(v, (max * Math.tanh(s / max)) / s);
}

/** Effective collision radius: visual radius at assist 0, hitRadius at assist 1. */
export const effectiveHitRadius = (P: Pick<Config, 'paddle' | 'assist'>): number =>
  P.paddle.radius + (P.paddle.hitRadius - P.paddle.radius) * P.assist.level;

