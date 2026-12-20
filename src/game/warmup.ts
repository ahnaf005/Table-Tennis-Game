import type { Config } from '../config';
import { vec3 } from '../math/vec3';
import { ballState } from '../physics/ball';
import { NO_INPUT } from '../input/paddleControl';
import { initialWorld, stepWorld } from './world';

/**
 * Play a throwaway rally against the ball machine (nothing is kept), so the
 * browser has already compiled the physics and shot searches before the first
 * real hit. Takes a few tens of ms: run it while the menu is showing.
 */
export function warmUp(config: Config, seconds = 30) {
  const P = structuredClone(config);
  P.machine.enabled = true;
  P.ai.enabled = true;
  let w = initialWorld(P, ballState(vec3(0, P.table.floorY, 3)));
  const perStep = (3 / P.controls.sensitivity) * P.physics.dt; // px per step of a 3 m/s swing
  for (let i = 0; i < seconds / P.physics.dt; i++) {
    const input = { ...NO_INPUT, dy: perStep * Math.sin(i / 25), assistX: w.ball.p.x, assistY: w.ball.p.y };
    w = stepWorld(w, input, P).world;
  }
}
