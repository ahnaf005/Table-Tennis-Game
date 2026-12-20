# PLAN.md: Table Tennis (browser, mouse-controlled, vs AI)

## 1. Goal
A single-player 3D table tennis game in the browser. The player controls a paddle with the mouse, and how they move the mouse decides the shot: power, topspin, slice (backspin) and sidespin. There are three AI difficulty levels. Rallies should feel physical, and spin must visibly change ball flight and bounces.

## 2. World and dimensions (real-world scale)
| Item | Value |
|---|---|
| Table | 2.74 m long (z) × 1.525 m wide (x), surface at y = 0 (height 0.76 m above the floor at y = -0.76) |
| Net | 0.1525 m high, extends 0.1525 m past each side line |
| Ball | radius 0.02 m, mass 0.0027 kg |
| Paddle | circular face, radius ~0.08 m (hit tolerance radius configurable, default 0.11 m) |

Camera: fixed, behind and above the player's end (≈ z = +2.6, y = 0.9), looking toward the far end of the table. Adjustable in config.

## 3. Physics spec
Fixed timestep `dt = 1/240`, using an accumulator in the game loop and interpolated rendering.

State: position `p`, velocity `v`, angular velocity `ω` (rad/s).

Per step:
- Gravity: `v.y -= 9.81·dt`
- Drag: `a_d = -k_d·|v|·v`, with `k_d ≈ 0.14` (≈ ½ρC_dA/m)
- Magnus: `a_m = k_m·(ω × v)`, with `k_m ≈ 0.005` to start (tunable)
- Spin decay: `ω *= (1 - k_ω·dt)`, with `k_ω` small (~0.1)

Collisions:
- **Table bounce:** `v.y = -e·v.y` (`e ≈ 0.89`). Compute the contact-point velocity `u = v_t + ω × r` (r = (0, -R, 0)) and apply Coulomb friction (`μ ≈ 0.25`) capped by the impulse that would make the ball roll. Update both `v_t` and `ω` from the same tangential impulse. Expected result: topspin skids forward faster and lower, backspin checks or slows, sidespin kicks sideways.
- **Net:** treat it as a thin box. A ball hitting the top of the net can trickle over or drop back (approximate collision with a damping factor).
- **Paddle:** do the collision in the paddle's frame. Use the relative velocity `v_rel = v_ball - v_paddle`. The normal part gets restitution `e_p ≈ 0.85` (configurable). The tangential part creates spin: `Δω ∝ (n × v_rel_tangential)/R`, scaled by `paddleGrip` (config). Use swept collision (segment vs disc) so fast swings never pass through the ball.
- Ball out of bounds / floor: `y < -0.76`, or too far past either end.

Tests (Vitest):
- A ball with no spin dropped on the table bounces to ≈ e² of its drop height.
- Topspin, backspin and no spin with the same launch: topspin lands shortest, backspin goes longest, and after the bounce topspin's forward speed is greater than the no-spin ball's, which is greater than backspin's.
- Sidespin curves in the direction given by ω × v.
- The simulation is deterministic: same inputs, same outputs, step for step.

## 4. Controls spec (mouse)
- Click the canvas to enter **Pointer Lock**. Esc pauses.
- **Paddle position:** mouse X → paddle x (across the court). Mouse Y → paddle z (toward or away from the table). Paddle height follows the predicted ball height with light auto-assist (configurable strength, 0 = fully manual), so the 2D mouse can control a 3D position.
- **Swing velocity:** smoothed mouse velocity (exponential smoothing or linear fit over the last 50–80 ms, configurable).
- **Shot is decided by the stroke at contact:**
  | Stroke | Result |
  |---|---|
  | Fast forward (mouse up on screen = toward the table) | Power drive |
  | Stroke with upward brush (hold **left button** while swinging) | Topspin; the paddle face closes slightly |
  | Stroke with downward chop (hold **right button** while swinging) | Slice / backspin; the paddle face opens |
  | Sideways curve in the last ~60 ms of the swing | Sidespin (direction follows the curve) |
  | No button | Flat block or drive |
  - The mouse wheel adjusts the paddle face angle (open/close) by ±15° for fine control. It's shown on the HUD.
  - The button sets the vertical brush direction, because a 2D mouse can't swing vertically and move forward at the same time. Swing speed controls how much spin you get.
- **Assists (all configurable):** a hit tolerance radius bigger than the visual paddle; the face auto-tilts slightly toward the ball (assist strength); a gentle lift so returns clear the net when assist is on. Assists only help the player, never the AI, and the player sets the level in Settings, whatever the difficulty.
- **Serve:** in the Serve state, press the left button to toss the ball (ball rises ~0.3 m above the paddle). Swing to hit. The same stroke rules set the serve spin. The serve must bounce on the server's side first, then on the opponent's side.
- **Feedback:** a paddle swing trail, a spin icon and color on the ball (topspin / backspin / side), the ball's shadow on the table (needed for judging depth), and a short hit-quality flash ("Perfect / Good / Late / Early").

## 5. AI spec
The AI uses the same physics and paddle collision as the player. No cheating physics.

On each ball the player hits:
1. **Predict:** run `simulate()` forward on a copy to find the ball state when it reaches the AI's hitting plane (after it bounces on the AI's side). Add Gaussian prediction error (seeded RNG).
2. **React:** wait `reactionDelay`, then move the paddle toward the predicted point. Movement is capped by `maxSpeed` and `maxAccel`.
3. **Choose a shot:** pick a target point on the player's side and a shot type (drive / topspin / slice / smash / block), weighted by difficulty and the incoming ball (a high ball means a chance to smash; heavy backspin calls for a slice or lift).
4. **Solve:** search for the paddle velocity and face angle that send the ball to the target (a coarse search with forward simulation is fine, or an analytic first guess plus 2–3 refinement iterations). Add aim error.

Difficulty presets (`ai/difficulty.ts`; all values are tunable starting points):
| Param | Easy | Medium | Hard |
|---|---|---|---|
| reactionDelay | 0.30 s | 0.18 s | 0.09 s |
| maxSpeed | 2.0 m/s | 3.0 m/s | 4.2 m/s |
| predictionErrorStd | 0.12 m | 0.06 m | 0.02 m |
| aimErrorStd | 0.25 m | 0.12 m | 0.05 m |
| targetStrategy | center, safe | mixes left/right | corners, body, varies depth |
| spinUsage | rare | sometimes | deliberate variation |
| smashThreshold (ball height) | never | 0.45 m | 0.30 m |
| readsSpin (adjusts face to incoming spin) | no | partially | yes |
| unforcedErrorRate | 12% | 5% | 1.5% |

## 6. Rules
- Games to 11, win by 2. A match is best of 1, 3 or 5 (setting).
- Serve switches every 2 points, and every point from 10–10.
- The point is lost for: a ball that doesn't land on the opponent's side, a double bounce on your own side before returning, a ball into the net, a missed ball, a volley (hitting before the bounce), or a serve fault (it must bounce on the server's side first, then the receiver's). Let serves (ball touches the net, then lands correctly) are replayed.
- Rally fault detection lives in `rules.ts` as pure functions over the collision events from the simulation. Unit-test every edge case.

## 7. Game states
`Menu → Serve → Rally → PointOver (1.2 s, show reason) → Serve … → GameOver → Menu`
Plus `Paused` (Esc / pointer lock lost).

Menu: difficulty (Easy/Medium/Hard), match length, assist level, sensitivity, sound volume, paddle, ball, start.
HUD: score, server indicator, difficulty, spin/face-angle indicator, the reason for the last point.

## 8. Milestones
Stop at the end of each milestone for playtesting.

- [x] **M0 Setup:** Vite + TS + Three.js + Vitest, folder structure, `config.ts`, scene with table, net and lighting, fixed-timestep loop with interpolation.
- [x] **M1 Physics sandbox:** ball physics + table/net collisions + tests. Debug panel: launch a ball with chosen position, velocity and spin; sliders for e, μ, k_d, k_m; toggle a predicted-trajectory line.
  *Accept:* the topspin, backspin and sidespin behaviors in §3 are visible and the tests pass.
- [x] **M2 Player paddle:** pointer lock, smoothed swing velocity, paddle pose, swept paddle collision, the shot mechanics from §4, swing trail, ball shadow, spin indicator. A ball machine feeds balls to the player (configurable spin and speed).
  *Accept:* topspin, slice, side and flat shots feel different and can be controlled on purpose.
- [x] **M3 Basic AI:** prediction + movement + safe returns (Medium preset only).
  *Accept:* sustained rallies of 10+ shots are possible.
  *Revised accept (playtest feedback):* Medium averages 6–10 shots per rally, fewer than ~10% of bounces peak
  above 0.45 m, the AI's lost points are mostly MISHITs (not LATE / OUT_OF_REACH) (short-ball reach criterion dropped after playtest).
  - [x] Telemetry (shots, AI read, loss reasons, rally average) and physics sanity tests (Magnus capped)
  - [x] AI positioning: re-prediction, hitting point along the path, ready position with bias; same depth limit as the player (no reaching into the court)
  - [x] AI power and shot shape: shot types with speed ranges, net-clearance / bounce bands, scaled errors
  - [x] Player side: soft-capped swing speed, risk on hard hits, depth assist (long/net), reach assist; Medium/Hard split
  - [x] Volley/obstruction rule; returns always head toward the opponent (square face when sliding sideways, forward assist).
    Paddle reach over the table tried and dropped after playtest (paddle stays behind z = 1.2); AI drop shots built but off (dropShare 0).
- [x] **M4 Rules and states:** serving, scoring, faults, state machine, HUD, menu.
  *Accept:* a full game to 11 is playable with correct serve rotation and fault calls.
  - [x] Referee in rules.ts (toss missed, serve faults, let, net, out, not returned, volley, double hit) + scoring, serve rotation (every 2, every point from 10–10), best of 1/3/5
  - [x] Serving: toss with left click, ball held in front of the paddle behind the end line; serve assist (clean and returnable); AI serves (solved swing, same paddle physics) and receives serves
  - [x] State machine (state.ts): Menu → Serve → Rally → PointOver (reason banner) → … → GameOver; Practice mode keeps the ball machine; Esc pauses
  - [x] HUD scoreboard (server marker, games, serve prompt), menu (difficulty, match length, assist, sensitivity)
- [x] **M5 Difficulty:** all three presets, shot selection, spin reading, smashes.
  *Accept:* Easy is beatable by a beginner, Hard is clearly challenging, and they feel different, not only faster.
  - [x] Easy preset; menu order Easy / Medium / Hard; every level's traits live in the debug panel (AI (Easy|Medium|Hard))
  - [x] Per-level smash height (Easy never), spin reading (scales the spin the AI solves its shot for), unforced errors (face off by ±blunderPitchDeg)
  - [x] Target strategy: spread, aim away from the player (awayShare), depth variation; spin variation per shot (spinVary)
  - [x] Per-level AI reach (playtest decision): Easy stays behind 1.2 m like the player, Medium steps in to 0.9 m, Hard to 0.6 m; the player's paddle is unchanged
  - [x] Tests: traits step up by level, reach per level on short balls, spin misread, targets, unforced errors, levels compared on 90 balls
- [ ] **M6 Polish:** sounds (paddle and table hits, pitched by speed), hit-quality feedback, settings saved to localStorage (wrapped in try/catch), responsive canvas, performance check (60 fps on a mid-range laptop).
  - [x] Sounds: synthesized (no files), pitched and scaled by contact speed, duller when off-center; volume in the menu
  - [x] Hit quality (distance from the blade center, how much the assists corrected): label and ring at the contact, grade in the HUD
  - [x] Paddle choice (All-round = the tuned paddle, Spin, Power, Control; player only) and ball looks (White, Orange, Two-tone, Striped) in the menu
  - [x] Menu settings saved to localStorage (only those that differ from the defaults); broken or blocked storage falls back to defaults
  - [x] Responsive: the view widens on narrow windows, menu scrolls on small ones, debug panel closes when narrow
  - [x] Arena around the table (court mat, barriers, stands with a crowd, ring board); menu in React + MUI; debug panel hidden, opened from the menu or pause screen
  - [x] Performance: faster physics step (same results), physics and shaders warmed up while the menu shows

## 9. Non-goals (for now)
Multiplayer, touch or mobile controls, character models and animation, career mode, doubles.
