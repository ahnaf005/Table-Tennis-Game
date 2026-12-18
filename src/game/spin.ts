// Describe a ball's spin relative to its flight direction (for HUD and ball tint).
import { cross, dot, vec3 } from '../math/vec3';
import type { BallState } from '../physics/ball';

export interface SpinInfo {
  /** + = topspin, - = backspin (rad/s). */
  top: number;
  /** Sideways curve direction in world x: + = curves toward +x (player's right). (rad/s) */
  side: number;
  label: string;
}

const UP = vec3(0, 1, 0);

export function spinInfo(b: BallState, minRate = 15): SpinInfo {
  const h = Math.hypot(b.v.x, b.v.z);
  // Horizontal flight direction; default toward -z when the ball is (nearly) still.
  const d = h > 1e-6 ? vec3(b.v.x / h, 0, b.v.z / h) : vec3(0, 0, -1);
  const top = dot(b.w, cross(UP, d));
  const curve = cross(b.w, d); // direction the Magnus force pushes sideways
  const side = Math.abs(b.w.y) > 1e-9 ? Math.sign(curve.x) * Math.abs(b.w.y) : 0;

  const parts: string[] = [];
  if (Math.abs(top) >= minRate) parts.push(top > 0 ? 'topspin' : 'backspin');
  if (Math.abs(side) >= minRate) parts.push(side > 0 ? 'side →' : 'side ←');
  return { top, side, label: parts.join(' + ') || 'no spin' };
}
