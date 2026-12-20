# CLAUDE.md

Browser-based single-player table tennis game. The player uses the mouse to play against an AI at three difficulty levels (Easy, Medium, Hard). The full spec and milestones are in `PLAN.md`. Read it before starting any task.

## Stack
- TypeScript (strict mode), Vite, Three.js
- Custom physics (no physics engine)
- Vitest for unit tests
- UI: React + MUI for the menu screens only; plain DOM overlay for the HUD and the debug panel

## Commands
- `npm run dev`: start the dev server
- `npm run build`: production build (static files in `dist/`)
- `npm run test`: run unit tests
- `npm run typecheck`: `tsc --noEmit`

## Project structure
```
src/
  main.ts            # bootstrap, game loop
  config.ts          # ALL tunable constants (physics, controls, AI, difficulty)
  physics/
    ball.ts          # ball state + integration (gravity, drag, Magnus)
    collisions.ts    # table, net, paddle collision + spin response
    simulate.ts      # pure step function, also used by AI prediction
  input/
    mouse.ts         # pointer lock, raw deltas, smoothed velocity
    paddleControl.ts # maps mouse → paddle pose + swing velocity
  ai/
    opponent.ts      # prediction, movement, shot selection
    difficulty.ts    # difficulty presets
  game/
    rules.ts         # scoring, serve rotation, fault detection
    state.ts         # state machine: Menu/Serve/Rally/PointOver/GameOver
  render/
    scene.ts         # Three.js scene, camera, lights
    meshes.ts        # table, net, paddles, ball, shadow, trail
  ui/
    hud.ts, menu.tsx, debugPanel.ts
tests/
```

## Coding rules
- Keep code concise and readable. Favor small pure functions over classes with hidden state.
- **Physics must be deterministic:** fixed timestep (`config.physics.dt`, 240 Hz), no `Math.random()` and no frame-time dependence inside physics. Randomness for the AI goes through a seeded RNG that is passed in.
- `simulate.ts` must be pure (state in → state out) so the AI can run copies of the simulation forward.
- Rendering only reads the simulation state. It never changes it. Interpolate between physics steps for smooth display.
- All magic numbers go in `config.ts`, and the debug panel exposes the important ones as live sliders.
- Units: SI (meters, seconds, kg, rad/s). Coordinates: origin at the center of the table surface, +y up, +z toward the player, +x to the player's right.
- Use a small vector helper (or Three.js `Vector3` in physics only if it stays allocation-free in hot loops).

## Workflow
- Work one milestone from `PLAN.md` at a time, and stop at its acceptance criteria for me to playtest.
- Add or update unit tests for physics and rules changes (bounce, spin effects, scoring edge cases).
- Run `npm run typecheck` and `npm run test` before saying a task is done.
- Tick off finished items in `PLAN.md` when a milestone is complete.
- When feel or tuning is subjective, put the value in `config.ts` and the debug panel instead of guessing endlessly; I'll tune it by hand.
