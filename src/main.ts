import * as THREE from 'three';
import './style.css';
import { config } from './config';
import { advanceClock, lerp, type LoopClock } from './loop';
import { length, vec3 } from './math/vec3';
import { ballState } from './physics/ball';
import { predictPath } from './physics/simulate';
import { predictHitPoint } from './game/assist';
import { spinInfo } from './game/spin';
import { initialWorld, stepWorld, type World, type WorldEvent } from './game/world';
import { menuGame, practiceGame, startMatch, stepGame, type Game } from './game/state';
import type { Difficulty } from './ai/difficulty';
import { aiOnPlayerHit } from './ai/opponent';
import {
  formatRecord,
  formatSummary,
  initialTracker,
  observe,
  summarize,
  trackLaunch,
  type TelemetryRecord,
  type Tracker,
} from './game/telemetry';
import { createMouse } from './input/mouse';
import { facePitchDeg, strokeOf, type ControlInput } from './input/paddleControl';
import { createSound } from './audio/sound';
import { BALL_STYLE, PADDLE_STYLE, type BallId, type PaddleId } from './game/gear';
import { gradeOf } from './game/quality';
import { warmUp } from './game/warmup';
import { createArena } from './render/arena';
import { createHitFeedback } from './render/feedback';
import { createScene, setCameraView } from './render/scene';
import {
  createBall,
  createBlobShadow,
  createNet,
  createPaddle,
  createTable,
  createTrail,
  createTrajectoryLine,
  playerPaddleLook,
  pushTrail,
  setBallStyle,
  setBallTint,
  setBlobShadow,
  setLinePoints,
  setPaddleLook,
  setPaddlePose,
} from './render/meshes';
import { createDebugPanel } from './ui/debugPanel';
import { createHud, pointBanner, type LastShot, type ShotResult } from './ui/hud';
import { createMenu, SENS_MAX, SENS_MIN, type MenuChoice } from './ui/menu';
import { loadSettings, saveSettings } from './settings';

const app = document.querySelector<HTMLDivElement>('#app')!;
const { renderer, scene, camera } = createScene(app);
scene.add(createArena(), createTable(), createNet());

// --- Menu settings: the saved ones are applied before anything reads the config ---
const choiceOf = (): MenuChoice => ({
  difficulty: config.ai.difficulty,
  bestOf: config.game.bestOf,
  assist: config.assist.level,
  sensitivity: config.controls.sensitivity,
  paddle: config.gear.paddle,
  ball: config.gear.ball,
  volume: config.sound.volume,
});
function applyChoice(c: MenuChoice) {
  config.ai.difficulty = c.difficulty as Difficulty;
  config.assist.level = c.assist;
  config.controls.sensitivity = c.sensitivity;
  config.game.bestOf = c.bestOf as 1 | 3 | 5;
  config.gear.paddle = c.paddle;
  config.gear.ball = c.ball;
  config.sound.volume = c.volume;
}
const defaultChoice = choiceOf();
applyChoice(
  loadSettings(defaultChoice, {
    difficulty: Object.keys(config.ai.presets),
    bestOf: [1, 3, 5],
    assist: { min: 0, max: 1 },
    sensitivity: { min: SENS_MIN, max: SENS_MAX },
    paddle: Object.keys(PADDLE_STYLE) as PaddleId[],
    ball: Object.keys(BALL_STYLE) as BallId[],
    volume: { min: 0, max: 1 },
  }),
);

const ballMesh = createBall(BALL_STYLE[config.gear.ball]);
ballMesh.castShadow = false; // the blob shadow is clearer for judging depth
const shadow = createBlobShadow();
const paddleMesh = createPaddle(playerPaddleLook(PADDLE_STYLE[config.gear.paddle]));
const aiPaddleMesh = createPaddle({
  normalSide: config.render.aiPaddleFace,
  otherSide: config.render.paddleBack,
  wood: PADDLE_STYLE.allround.wood,
  opacity: 1,
});
const trail = createTrail(config.render.trailFrames);
const trailCount = { n: 0 };
const PREDICT_EVERY = 4;
const predictSteps = Math.round(config.debug.predictSeconds / config.physics.dt);
const trajectory = createTrajectoryLine(Math.ceil(predictSteps / PREDICT_EVERY) + 2);
scene.add(ballMesh, shadow, paddleMesh, aiPaddleMesh, trail, trajectory);

const stats = document.createElement('div');
stats.className = 'stats';
stats.hidden = true; // shown with the debug panel
app.appendChild(stats);

const mouse = createMouse(renderer.domElement);
const hud = createHud(app);
const sound = createSound(config.sound);
const feedback = createHitFeedback(app, scene, camera);

// --- Simulation state (only the loop below and the menu actions write it) ---
let curr: World = initialWorld(config, ballState(vec3(0, config.table.floorY, 3))); // dead → machine feeds
let prev = curr;
let game: Game = menuGame(config.game.bestOf);
const recentEvents: WorldEvent[] = [];

function launch() {
  const { p, v, w } = debug.state.launch;
  const ball = ballState(vec3(...p), vec3(...v), vec3(...w));
  // A launch counts as the player's shot: the AI reacts to it.
  const ai = config.ai.enabled ? aiOnPlayerHit(curr.ai, curr.time, config, ball.p.x) : curr.ai;
  curr = { ...curr, ball, ai, deadTime: 0, bouncedNear: false, bouncedFar: false, lastHitter: null };
  prev = { ...prev, ball };
  recentEvents.length = 0;
  rally = 0;
  if (config.debug.telemetry) record(trackLaunch(tracker, ball, curr.time));
}

const debug = createDebugPanel(app, {
  onLaunch: launch,
  onView: (v) => setCameraView(camera, v),
  telemetryText: () =>
    [
      formatSummary(summarize(history, config), config),
      '',
      ...history.slice(-config.debug.copyRecords).map(formatRecord),
    ].join('\n'),
  onResetTelemetry: () => {
    history.length = 0;
    tracker = initialTracker();
    telemetryText = formatSummary(summarize(history, config), config);
  },
});

// --- Telemetry (debug): observes steps, logs shots and points ---
let tracker: Tracker = initialTracker();
const history: TelemetryRecord[] = [];
let telemetryText = '';
function record(r: { tracker: Tracker; out: TelemetryRecord[] }) {
  tracker = r.tracker;
  for (const rec of r.out) {
    console.log(formatRecord(rec), rec);
    history.push(rec);
  }
  if (history.length > config.debug.historyMax) history.splice(0, history.length - config.debug.historyMax);
  if (r.out.length || !telemetryText) telemetryText = formatSummary(summarize(history, config), config);
}

// --- Rally count: hits by either side since the ball was put in play ---
let rally = 0;
let bestRally = 0;
function countRally(e: WorldEvent) {
  if (e.kind === 'machine' || e.kind === 'toss') rally = 0;
  if (e.kind === 'paddle' || e.kind === 'ai') bestRally = Math.max(bestRally, ++rally);
}

// --- Last-shot tracking (HUD feedback only; real rules come in M4) ---
let lastShot: LastShot | null = null;
let netTouched = false;
function trackShot(e: WorldEvent) {
  if (e.kind === 'paddle') {
    const grade = gradeOf(e.quality.score, config.feedback);
    lastShot = { spin: spinInfo(curr.ball), speed: length(curr.ball.v), grade, result: 'pending' };
    netTouched = false;
    return;
  }
  if (!lastShot || lastShot.result !== 'pending') return;
  let result: ShotResult | null = null;
  if (e.kind === 'net') netTouched = true;
  else if (e.kind === 'table') result = e.p.z < 0 ? 'in' : netTouched ? 'net' : 'own side';
  else if (e.kind === 'floor')
    result = e.p.z >= 0 ? (netTouched ? 'net' : 'own side') : Math.abs(e.p.x) > config.table.width / 2 ? 'wide' : 'long';
  if (result) lastShot = { ...lastShot, result };
}

// --- Menu, pause and game-over screens ---
function resetCounters() {
  rally = 0;
  lastShot = null;
  recentEvents.length = 0;
  feedback.clear();
}
const menu = createMenu(
  app,
  Object.keys(config.ai.presets),
  {
    onChange(c) {
      applyChoice(c);
      saveSettings(c, defaultChoice);
      setBallStyle(ballMesh, BALL_STYLE[c.ball]);
      setPaddleLook(paddleMesh, playerPaddleLook(PADDLE_STYLE[c.paddle]));
      debug.sync();
    },
    onStart(c) {
      applyChoice(c);
      config.machine.enabled = false;
      config.ai.enabled = true;
      debug.sync();
      const s = startMatch(curr, config, c.bestOf);
      game = s.game;
      curr = prev = s.world;
      resetCounters();
      mouse.lock();
      sound.unlock();
      updateScreen();
    },
    onPractice(c) {
      applyChoice(c);
      config.machine.enabled = true;
      debug.sync();
      game = practiceGame();
      curr = prev = { ...curr, held: null, tossed: null, deadTime: config.machine.delay };
      resetCounters();
      mouse.lock();
      sound.unlock();
      updateScreen();
    },
    onToggleDebug() {
      const on = !debug.visible;
      debug.setVisible(on);
      stats.hidden = !on;
      return on;
    },
    onResume() {
      mouse.lock();
      sound.unlock();
    },
    onQuit() {
      game = menuGame(config.game.bestOf);
      if (document.pointerLockElement) document.exitPointerLock();
      updateScreen();
    },
  },
);
function updateScreen() {
  app.classList.toggle('in-menu', game.phase === 'menu');
  if (game.phase === 'menu') menu.showMenu(choiceOf());
  else if (game.phase === 'gameOver') {
    const b = pointBanner({ ...game, phase: 'pointOver' });
    const games = game.bestOf > 1 ? `Games ${game.games.player}–${game.games.ai} · ` : '';
    menu.showGameOver(game.winner === 'player' ? 'You win!' : 'The AI wins', `${games}Last point: ${b?.detail ?? ''}`);
  } else if (!mouse.locked) menu.showPause();
  else menu.hide();
}
mouse.onLockChange(updateScreen);
updateScreen();

// --- Loop ---
const spinAxis = new THREE.Vector3();
let clock: LoopClock = { accumulator: 0 };
let last = performance.now();
let frames = 0;
let physSteps = 0;
let statsTime = last;
let worstFrame = 0; // ms, longest frame-to-frame gap in the stats window

function simulate(steps: number) {
  const m = mouse.consume();
  const P = config;
  // One prediction per frame for the height assist (where the ball meets the swing).
  const hitPoint = predictHitPoint(curr.ball, P, curr.player.p.z, curr.bouncedNear, curr.player.swing.z, [
    P.paddle.minZ,
    P.paddle.maxZ,
  ]);
  for (let i = 0; i < steps; i++) {
    // Height/reach assist: the predicted hitting point; while serving, the tossed ball itself; nothing while holding it.
    const b = curr.ball;
    const toss = curr.tossed === 'player';
    const aim = toss ? { x: b.p.x, y: b.p.y + b.v.y * P.controls.heightTau } : curr.held ? null : hitPoint;
    // Spread this frame's mouse motion evenly over its physics steps.
    const input: ControlInput = {
      dx: m.dx / steps,
      dy: m.dy / steps,
      wheel: i === 0 ? m.wheel : 0,
      left: mouse.left,
      right: mouse.right,
      assistY: aim?.y ?? null,
      assistX: aim?.x ?? null,
      toss: i === 0 && m.leftPresses > 0,
    };
    const r = stepWorld(curr, input, P);
    if (P.debug.telemetry) record(observe(tracker, curr, r.world, r.events, P));
    const before = curr;
    const phase = game.phase;
    const g = stepGame(game, before, r.world, r.events, P);
    game = g.game;
    // A new serve teleports the ball: don't interpolate from the old one.
    prev = g.world !== r.world ? g.world : before;
    curr = g.world;
    if (game.phase === 'gameOver' && phase !== 'gameOver') {
      if (document.pointerLockElement) document.exitPointerLock();
      updateScreen();
    }
    for (const e of r.events) {
      sound.play(e);
      if (e.kind === 'paddle') feedback.show(e.p, e.quality);
      trackShot(e);
      countRally(e);
      recentEvents.push(e);
      if (recentEvents.length > 4) recentEvents.shift();
    }
    if (!P.machine.enabled && debug.state.autoRelaunch && curr.deadTime > P.debug.relaunchDelay) launch();
  }
}

function frame(now: number) {
  const paused = game.phase === 'menu' || game.phase === 'gameOver' || (!mouse.locked && !debug.state.runUnlocked);
  worstFrame = Math.max(worstFrame, now - last);
  const frameTime = paused ? 0 : Math.min((now - last) / 1000, 0.25) * debug.state.timeScale;
  last = now;

  const adv = advanceClock(clock, frameTime, config.physics.dt, config.physics.maxStepsPerFrame);
  clock = adv.clock;
  if (adv.steps > 0) simulate(adv.steps);
  else if (paused) mouse.consume(); // drop motion while paused

  feedback.update(frameTime);
  render(adv.alpha, adv.steps);

  frames++;
  physSteps += adv.steps;
  if (now - statsTime >= 500) {
    const sec = (now - statsTime) / 1000;
    stats.textContent = `${(frames / sec).toFixed(0)} fps · ${(physSteps / sec).toFixed(0)} steps/s · worst frame ${worstFrame.toFixed(0)} ms`;
    frames = physSteps = worstFrame = 0;
    statsTime = now;
  }
  requestAnimationFrame(frame);
}

// Rendering only reads simulation state, interpolated between steps.
function render(a: number, steps: number) {
  const b0 = prev.ball;
  const b1 = curr.ball;
  ballMesh.position.set(lerp(b0.p.x, b1.p.x, a), lerp(b0.p.y, b1.p.y, a), lerp(b0.p.z, b1.p.z, a));
  const wLen = length(b1.w);
  if (wLen > 1e-6) {
    spinAxis.set(b1.w.x / wLen, b1.w.y / wLen, b1.w.z / wLen);
    ballMesh.rotateOnWorldAxis(spinAxis, wLen * steps * config.physics.dt);
  }
  const spin = spinInfo(b1);
  setBallTint(ballMesh, spin.top, spin.side);
  setBlobShadow(shadow, ballMesh.position);

  const p0 = prev.player.pose;
  const p1 = curr.player.pose;
  const pp = vec3(lerp(p0.p.x, p1.p.x, a), lerp(p0.p.y, p1.p.y, a), lerp(p0.p.z, p1.p.z, a));
  setPaddlePose(paddleMesh, pp, p1.n);
  pushTrail(trail, pp, trailCount);

  aiPaddleMesh.visible = config.ai.enabled;
  const a0 = prev.ai.p;
  const a1 = curr.ai.p;
  setPaddlePose(aiPaddleMesh, vec3(lerp(a0.x, a1.x, a), lerp(a0.y, a1.y, a), lerp(a0.z, a1.z, a)), curr.ai.n);

  trajectory.visible = debug.state.showPrediction;
  if (trajectory.visible) setLinePoints(trajectory, predictPath(b1, config, predictSteps, PREDICT_EVERY));

  renderer.render(scene, camera);

  const stroke = strokeOf(mouse);
  hud.update({
    stroke,
    faceDeg: facePitchDeg(stroke, curr.player.faceOffsetDeg, config.controls),
    wheelDeg: curr.player.faceOffsetDeg,
    yawDeg: curr.player.yawDeg,
    assist: config.assist.level,
    spin,
    lastShot,
    rally,
    bestRally,
    match:
      game.phase === 'menu' || game.phase === 'practice'
        ? null
        : { game, difficulty: config.ai.difficulty, holding: curr.held === 'player' },
  });
  debug.setReadout(readout());
  debug.setTelemetry(config.debug.telemetry ? telemetryText : '(off)');
}

const f2 = (x: number) => x.toFixed(2);
function readout(): string {
  const b = curr.ball;
  const pl = curr.player;
  const ev = recentEvents.map((e) => `${e.kind} @ x=${f2(e.p.x)} z=${f2(e.p.z)}`).join('\n  ');
  return [
    `ball (${f2(b.p.x)}, ${f2(b.p.y)}, ${f2(b.p.z)})  |v| ${f2(length(b.v))}`,
    `spin (${b.w.x.toFixed(0)}, ${b.w.y.toFixed(0)}, ${b.w.z.toFixed(0)}) rad/s`,
    `ai (${f2(curr.ai.p.x)}, ${f2(curr.ai.p.y)}, ${f2(curr.ai.p.z)})  ${curr.ai.plan ? (curr.ai.plan.refined ? 'aiming' : 'moving') : 'ready'}`,
    `paddle (${f2(pl.p.x)}, ${f2(pl.p.y)}, ${f2(pl.p.z)})`,
    `swing (${f2(pl.pose.v.x)}, ${f2(pl.pose.v.y)}, ${f2(pl.pose.v.z)}) m/s`,
    `hits ${ev ? '\n  ' + ev : '-'}`,
  ].join('\n');
}

requestAnimationFrame(frame);
setTimeout(() => warmUp(config), 200); // once the menu has painted
