import './style.css';
import { config } from './config';
import { advanceClock, lerp, type LoopClock } from './loop';
import { createScene } from './render/scene';
import { createBall, createFloor, createNet, createTable } from './render/meshes';

// Placeholder simulation state for M0. M1 replaces it with physics/simulate.ts.
interface SimState {
  pos: { x: number; y: number; z: number };
}
const step = (s: SimState): SimState => s;

const app = document.querySelector<HTMLDivElement>('#app')!;
const { renderer, scene, camera } = createScene(app);
scene.add(createFloor(), createTable(), createNet());
const ballMesh = createBall();
scene.add(ballMesh);

const stats = document.createElement('div');
stats.className = 'stats';
app.appendChild(stats);

let prev: SimState = { pos: { x: 0, y: 0.3, z: 0.6 } };
let curr = prev;
let clock: LoopClock = { accumulator: 0 };
let last = performance.now();
let frames = 0;
let physSteps = 0;
let statsTime = last;

function frame(now: number) {
  const frameTime = (now - last) / 1000;
  last = now;

  const adv = advanceClock(clock, frameTime, config.physics.dt, config.physics.maxStepsPerFrame);
  clock = adv.clock;
  for (let i = 0; i < adv.steps; i++) {
    prev = curr;
    curr = step(curr);
  }

  // Rendering only reads simulation state, interpolated between steps.
  const a = adv.alpha;
  ballMesh.position.set(
    lerp(prev.pos.x, curr.pos.x, a),
    lerp(prev.pos.y, curr.pos.y, a),
    lerp(prev.pos.z, curr.pos.z, a),
  );
  renderer.render(scene, camera);

  frames++;
  physSteps += adv.steps;
  if (now - statsTime >= 500) {
    const sec = (now - statsTime) / 1000;
    stats.textContent = `${(frames / sec).toFixed(0)} fps · ${(physSteps / sec).toFixed(0)} steps/s`;
    frames = physSteps = 0;
    statsTime = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
