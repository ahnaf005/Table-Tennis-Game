// Maps mouse input → paddle pose + swing velocity. Pure: state in → state out.
import type { Config } from '../config';
import { clamp, vec3, type Vec3 } from '../math/vec3';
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
}

export const NO_INPUT: ControlInput = {
  dx: 0,
  dy: 0,
  wheel: 0,
  left: false,
  right: false,
  assistY: null,
};

export interface PaddleControl {
  /** Blade center position (follows the mouse directly in x/z). */
  p: Vec3;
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

type ControlParams = Pick<Config, 'controls' | 'assist'>;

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
 * (scaled by aimYawGain, clamped to maxYawDeg). Fades in with swing speed so a
 * still or slow paddle faces straight ahead.
 */
export function aimYawDeg(aimSwing: Vec3, C: ControlParams['controls']): number {
  const speed = Math.hypot(aimSwing.x, aimSwing.z);
  if (speed < 1e-6) return 0;
  const raw = Math.atan2(aimSwing.x, -aimSwing.z) / DEG;
  const yaw = clamp(raw * C.aimYawGain, -C.maxYawDeg, C.maxYawDeg);
  return yaw * Math.min(1, speed / C.aimSpeedFull);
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
  return { p, swing: vec3(), aimSwing: vec3(), yawDeg: 0, faceOffsetDeg: 0, pose: { p, v: vec3(), n } };
}

export function updateControl(
  s: PaddleControl,
  input: ControlInput,
  P: ControlParams,
  dt: number,
): PaddleControl {
  const C = P.controls;
  const x = clamp(s.p.x + input.dx * C.sensitivity, -C.xRange, C.xRange);
  const z = clamp(s.p.z + input.dy * C.sensitivity, C.zMin, C.zMax);

  // Height: blend base height toward the predicted ball height by the height assist.
  const target =
    input.assistY === null ? C.baseHeight : C.baseHeight + (input.assistY - C.baseHeight) * P.assist.height;
  const y = Math.max(C.minHeight, s.p.y + (target - s.p.y) * (1 - Math.exp(-dt / C.heightTau)));

  // Swing velocity: exponential smoothing of the raw horizontal velocity.
  const k = 1 - Math.exp(-dt / C.velocityTau);
  const rawX = (x - s.p.x) / dt;
  const rawZ = (z - s.p.z) / dt;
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
  const v = vec3(swing.x + hook, brushSign * C.brush * Math.hypot(swing.x, swing.z), swing.z);

  const p = vec3(x, y, z);
  const yawDeg = aimYawDeg(aimSwing, C);
  const n = faceNormal(facePitchDeg(stroke, faceOffsetDeg, C), yawDeg);
  return { p, swing, aimSwing, yawDeg, faceOffsetDeg, pose: { p, v, n } };
}

/** Effective collision radius: visual radius at assist 0, hitRadius at assist 1. */
export const effectiveHitRadius = (P: Pick<Config, 'paddle' | 'assist'>): number =>
  P.paddle.radius + (P.paddle.hitRadius - P.paddle.radius) * P.assist.level;

