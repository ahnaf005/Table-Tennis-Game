# Table Tennis

A 3D table tennis game for the browser. You play with the mouse against an AI, and the way you swing decides the shot: power, topspin, slice or sidespin.

**Play it here: https://table-tennis-game-omega.vercel.app/**

You need a desktop browser and a mouse. There is no touch support.

## Features

- **Real ball physics.** Gravity, air drag and spin shape every shot. Topspin dips and kicks forward, slice floats and slows down, sidespin curves.
- **Three AI levels.** Easy, Medium and Hard differ in more than speed: how well they read spin, where they aim, when they smash, how often they make mistakes, and how well they reach short balls.
- **Four paddles.** All-round, Spin, Power and Control change how your shots play.
- **Four ball designs.** White, Orange, Two-tone and Striped. These only change the look.
- **Adjustable assist.** Help with reaching the ball and keeping it on the table, from 0% to 100%. The AI never gets any.
- **Match and practice.** Play one game, best of 3 or best of 5, or rally against a ball machine.
- **An arena** with a crowd, hit sounds, and feedback on how cleanly you struck the ball.

Your menu settings are saved in your browser.

## Controls

| Action | Input |
|---|---|
| Move the paddle | Move the mouse |
| Hit | Push the mouse forward through the ball |
| Topspin | Hold the left button while swinging |
| Slice (backspin) | Hold the right button while swinging |
| Sidespin | Curve the mouse sideways at the end of the swing |
| Open or close the paddle face | Scroll up or down |
| Serve | Left click to toss the ball, then swing through it |
| Pause | Esc |

The paddle follows the height of the ball for you, so you only steer sideways, forward and back.

**New to the game?** Start on Easy with the assist at 100% and the Control paddle. A fast swing is harder to keep on the table, so begin with short, calm strokes.

## Rules

**Scoring**
- A game goes to 11 points, and you must lead by 2.
- A match is one game, best of 3 or best of 5.

**Serving**
- You serve first. The serve changes every 2 points, and every point from 10–10.
- In longer matches, the other side serves first in the next game.
- A serve must bounce once on the server's half, then on the other half.
- If a good serve touches the net on the way over, it's a let and is played again.

**You lose the point if**
- you miss your own toss, or your serve is not valid
- your shot doesn't get over the net
- your shot misses the other half of the table
- the ball bounces twice on your half, or gets past you after one bounce
- you hit the ball before it has bounced on your half (unless it was already going out)

The same rules apply to the AI.

## How it was made

The game was built in milestones, starting from a written spec ([PLAN.md](PLAN.md)). Each milestone ended with a playtest, and the feedback was worked in before the next one started. Claude Code was used as the coding assistant throughout.

| Milestone | What was added |
|---|---|
| M0 Setup | Project, 3D scene, and a game loop with a fixed timestep |
| M1 Physics | Ball flight, spin, and bounces on the table and net, with tests |
| M2 Paddle | Mouse control, the different strokes, and a ball machine to practise on |
| M3 AI | An opponent that predicts the ball, moves, and plans its shots |
| M4 Rules | Serving, scoring, faults, menu and scoreboard |
| M5 Difficulty | Easy, Medium and Hard |
| M6 Polish | Sounds, hit feedback, paddles and balls, the arena, and performance |

### Decisions that shaped it

- **Custom physics instead of an engine.** Spin is the heart of table tennis, so the ball model is written for it. Physics runs 240 times per second whatever the frame rate, and the same input always gives the same result.
- **The AI plays by the same physics.** It simulates the ball's path ahead, picks a target, and searches for a swing that sends the ball there. Its reading and aiming errors are deliberate and depend on the level.
- **Playtests overruled the plan.** Letting the player's paddle reach over the table was tried and dropped because it felt clumsy. Serving was too hard at first: most serves ended in the net. The serve assist was rewritten until serves felt forgiving.
- **Tuning happens live.** Almost every number is in [src/config.ts](src/config.ts), and the important ones have sliders in a debug panel. Open it with the small button at the bottom of the menu.

## Built with

TypeScript, Three.js and Vite, with React and MUI for the menu and Vitest for the tests. Sounds are generated in the browser with the Web Audio API.

## Run it locally

You need Node.js 22.12 or newer.

```bash
git clone https://github.com/ahnaf005/Table-Tennis-Game.git
cd Table-Tennis-Game
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run test` | Run the tests |
| `npm run typecheck` | Type-check only |

## Project structure

```
src/
  main.ts      Startup and game loop
  config.ts    Tunable values
  physics/     Ball flight, collisions, the simulation step
  input/       Mouse and paddle control
  ai/          Opponent and difficulty levels
  game/        Rules, match flow, assists, paddles and balls
  render/      3D scene, arena, models, hit effects
  audio/       Generated sounds
  ui/          Menu, scoreboard, debug panel
tests/         Physics, rules, AI and gameplay tests
```
