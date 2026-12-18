import * as THREE from 'three';
import './style.css';
import { config } from './config';
import { advanceClock, lerp, type LoopClock } from './loop';
import { length, vec3 } from './math/vec3';
import { ballState, type BallState } from './physics/ball';
import { predictPath, step, type CollisionEvent } from './physics/simulate';
import { createScene, setCameraView } from './render/scene';
import {
  createBall,
  createFloor,
  createNet,
  createTable,
  createTrajectoryLine,
  setLinePoints,
} from './render/meshes';
import { createDebugPanel } from './ui/debugPanel';

const app = document.querySelector<HTMLDivElement>('#app')!;
const { renderer, scene, camera } = createScene(app);
scene.add(createFloor(), createTable(), createNet());
const ballMesh = createBall();
scene.add(ballMesh);

const PREDICT_EVERY = 4;
const predictSteps = Math.round(config.debug.predictSeconds / config.physics.dt);
const trajectory = createTrajectoryLine(Math.ceil(predictSteps / PREDICT_EVERY) + 2);
scene.add(trajectory);

const stats = document.createElement('div');
stats.className = 'stats';
app.appendChild(stats);

// --- Simulation state (only the loop below writes it) ---
let prev: BallState = ballState(vec3(0, 0.3, 1.6));
let curr = prev;
let outOfPlayTime = 0;
const recentEvents: CollisionEvent[] = [];

function launch() {
  const { p, v, w } = debug.state.launch;
  curr = prev = ballState(vec3(...p), vec3(...v), vec3(...w));
  outOfPlayTime = 0;
  recentEvents.length = 0;
}

const debug = createDebugPanel(app, {
  onLaunch: launch,
  onView: (v) => setCameraView(camera, v),
});
launch();

/** Sandbox-only: the ball is dead once it hits the floor, flies far, or stops. */
const isOutOfPlay = (b: BallState) =>
  b.p.y < config.table.floorY + 0.1 ||
  Math.abs(b.p.z) > config.debug.outOfPlayZ ||
  length(b.v) < 0.05;

function simulateStep() {
  const r = step(curr, config);
  prev = curr;
  curr = r.ball;
  for (const e of r.events) {
    recentEvents.push(e);
    if (recentEvents.length > 4) recentEvents.shift();
  }
  outOfPlayTime = isOutOfPlay(curr) ? outOfPlayTime + config.physics.dt : 0;
  if (debug.state.autoRelaunch && outOfPlayTime > config.debug.relaunchDelay) launch();
}

// --- Render-only state ---
const spinAxis = new THREE.Vector3();
let clock: LoopClock = { accumulator: 0 };
let last = performance.now();
let frames = 0;
let physSteps = 0;
let statsTime = last;

function frame(now: number) {
  const frameTime = Math.min((now - last) / 1000, 0.25) * debug.state.timeScale;
  last = now;

  const adv = advanceClock(clock, frameTime, config.physics.dt, config.physics.maxStepsPerFrame);
  clock = adv.clock;
  for (let i = 0; i < adv.steps; i++) simulateStep();

  // Rendering only reads simulation state, interpolated between steps.
  const a = adv.alpha;
  ballMesh.position.set(
    lerp(prev.p.x, curr.p.x, a),
    lerp(prev.p.y, curr.p.y, a),
    lerp(prev.p.z, curr.p.z, a),
  );
  // Visual spin: rotate by ω over the simulated time that passed this frame.
  const w = curr.w;
  const wLen = length(w);
  if (wLen > 1e-6) {
    spinAxis.set(w.x / wLen, w.y / wLen, w.z / wLen);
    ballMesh.rotateOnWorldAxis(spinAxis, wLen * adv.steps * config.physics.dt);
  }

  trajectory.visible = debug.state.showPrediction;
  if (trajectory.visible) setLinePoints(trajectory, predictPath(curr, config, predictSteps, PREDICT_EVERY));

  renderer.render(scene, camera);

  frames++;
  physSteps += adv.steps;
  if (now - statsTime >= 500) {
    const sec = (now - statsTime) / 1000;
    stats.textContent = `${(frames / sec).toFixed(0)} fps · ${(physSteps / sec).toFixed(0)} steps/s`;
    frames = physSteps = 0;
    statsTime = now;
  }
  debug.setReadout(readout());
  requestAnimationFrame(frame);
}

const f2 = (x: number) => x.toFixed(2);
function readout(): string {
  const b = curr;
  const rpm = (length(b.w) * 60) / (2 * Math.PI);
  const ev = recentEvents.map((e) => `${e.kind} @ x=${f2(e.p.x)} z=${f2(e.p.z)}`).join('\n  ');
  return [
    `pos  (${f2(b.p.x)}, ${f2(b.p.y)}, ${f2(b.p.z)})`,
    `vel  (${f2(b.v.x)}, ${f2(b.v.y)}, ${f2(b.v.z)})  |v| ${f2(length(b.v))}`,
    `spin (${b.w.x.toFixed(0)}, ${b.w.y.toFixed(0)}, ${b.w.z.toFixed(0)})  ${rpm.toFixed(0)} rpm`,
    `hits ${ev ? '\n  ' + ev : '-'}`,
  ].join('\n');
}

requestAnimationFrame(frame);
