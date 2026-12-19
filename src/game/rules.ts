// Table tennis rules. Pure functions; the full scoring/serve state machine comes in M4.
import type { Config } from '../config';
import type { BallState } from '../physics/ball';

/** +1 = the player's half (z > 0), −1 = the AI's half (z < 0). */
export type Side = 1 | -1;

/**
 * Obstruction (volley): a side touches the ball before it has bounced on its
 * half while the ball is above that half or still travelling toward it, i.e.
 * it hasn't yet passed that half's end line or side lines. That's a fault for
 * the side that touched it.
 *
 * Legal: hitting it after it bounced on your half (over the table or not), or
 * touching a ball that already passed your end/side line without bouncing (it
 * was going out: the opponent's fault).
 */
export function isObstruction(ball: BallState, bouncedOnSide: boolean, side: Side, P: Pick<Config, 'table'>): boolean {
  if (bouncedOnSide) return false;
  const depth = ball.p.z * side; // how far into this side's half (negative: over the other half)
  const passedEnd = depth > P.table.length / 2;
  const passedSide = Math.abs(ball.p.x) > P.table.width / 2;
  if (passedEnd || passedSide) return false;
  const overHalf = depth >= 0;
  const comingToward = ball.v.z * side > 0;
  return overHalf || comingToward;
}
