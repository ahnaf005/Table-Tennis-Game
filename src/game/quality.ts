// How well the player struck the ball: how close to the blade's center, and how
// little the assists had to correct. Feedback only: it never changes the shot.
import type { Config } from '../config';
import { clamp, length, sub, type Vec3 } from '../math/vec3';

export interface HitQuality {
  /** 0 (poor) … 1 (perfect). */
  score: number;
  /** What held a hit below "good" back most (null on good hits). */
  why: 'off-center' | 'assisted' | null;
}

export type Grade = 'perfect' | 'good' | 'ok' | 'weak';

/**
 * `offset`: distance of the contact from the blade center (m). `raw`/`played`:
 * ball velocity before and after the assists (pass the same one twice to ignore
 * them, as for serves, which the assist always reshapes). The worse part decides.
 */
export function hitQuality(offset: number, raw: Vec3, played: Vec3, F: Config['feedback']): HitQuality {
  const center = 1 - clamp((offset - F.sweetSpot) / (F.edge - F.sweetSpot), 0, 1);
  const fix = length(sub(played, raw)) / Math.max(1e-6, length(raw));
  const clean = 1 - clamp((fix - F.freeFix) / (F.fullFix - F.freeFix), 0, 1);
  const score = Math.min(center, clean);
  return { score, why: score >= F.goodAt ? null : center <= clean ? 'off-center' : 'assisted' };
}

export const gradeOf = (score: number, F: Config['feedback']): Grade =>
  score >= F.perfectAt ? 'perfect' : score >= F.goodAt ? 'good' : score >= F.okAt ? 'ok' : 'weak';
