// Plain-DOM debug panel: launch controls, ball machine, live tuning sliders, view toggles.
import { config, type Config, type MachineSpin } from '../config';
import type { CameraView } from '../render/scene';
import { configDiff } from './configDiff';
import type { PaddleId } from '../game/gear';
import { PRESETS as AI_PRESETS, type AiPreset, type Difficulty } from '../ai/difficulty';

/** Defaults as loaded, before any slider moves (for 'copy changed values'). */
const DEFAULTS = structuredClone(config);

/** The config without the choices the menu saves for this player: those aren't tuning. */
function tuningOf(c: Config) {
  return {
    ...c,
    ai: { ...c.ai, difficulty: null },
    game: { ...c.game, bestOf: null },
    gear: { paddles: c.gear.paddles },
    sound: { ...c.sound, volume: null },
  };
}

export type Vec3Tuple = [number, number, number];

export interface LaunchSpec {
  p: Vec3Tuple;
  v: Vec3Tuple;
  w: Vec3Tuple;
}

export interface DebugState {
  launch: LaunchSpec;
  showPrediction: boolean;
  autoRelaunch: boolean;
  /** Keep simulating while the pointer isn't locked (sandbox watching). */
  runUnlocked: boolean;
  timeScale: number;
}

/**
 * Launch presets, all from just behind the player's end toward the far side.
 * Spin about x: negative = topspin for a ball moving toward -z.
 */
export const PRESETS: Record<string, LaunchSpec> = {
  Flat: { p: [0, 0.3, 1.6], v: [0, 1.2, -7], w: [0, 0, 0] },
  Topspin: { p: [0, 0.3, 1.6], v: [0, 2.2, -7], w: [-150, 0, 0] },
  Backspin: { p: [0, 0.3, 1.6], v: [0, 1.2, -5], w: [100, 0, 0] },
  'Side (curves left)': { p: [0.3, 0.3, 1.6], v: [0, 1.4, -6.5], w: [0, 120, 0] },
  'Side (curves right)': { p: [-0.3, 0.3, 1.6], v: [0, 1.4, -6.5], w: [0, -120, 0] },
  // Same launch, only the spin differs: compare landing spot and kick after the bounce.
  'Compare: no spin': { p: [0, 0.3, 1.6], v: [0, 3, -4], w: [0, 0, 0] },
  'Compare: topspin': { p: [0, 0.3, 1.6], v: [0, 3, -4], w: [-100, 0, 0] },
  'Compare: backspin': { p: [0, 0.3, 1.6], v: [0, 3, -4], w: [100, 0, 0] },
  'Net cord': { p: [0, 0.3, 1.6], v: [0, 1.05, -6], w: [0, 0, 0] },
  'Into net': { p: [0, 0.12, 0.6], v: [0, 0, -8], w: [0, 0, 0] },
  'Drop (e² test)': { p: [0, 0.52, -0.6], v: [0, 0, 0], w: [0, 0, 0] },
};

type NumKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

interface SliderDef<T> {
  key: NumKeys<T>;
  label: string;
  min: number;
  max: number;
  step: number;
}
const defs = <T,>(obj: T, list: SliderDef<T>[]) => ({ obj, list });

/** Sliders shared by every AI difficulty preset. */
const aiPresetSliders = (): SliderDef<AiPreset>[] => [
  { key: 'reactionDelay', label: 'reaction (s)', min: 0, max: 0.5, step: 0.01 },
  { key: 'maxSpeed', label: 'move speed', min: 0.5, max: 6, step: 0.1 },
  { key: 'maxAccel', label: 'move accel', min: 5, max: 60, step: 1 },
  { key: 'predictionErrorStd', label: 'read error (m)', min: 0, max: 0.2, step: 0.005 },
  { key: 'aimErrorStd', label: 'aim error (m)', min: 0, max: 0.4, step: 0.01 },
  { key: 'blockMin', label: 'block min (m/s)', min: 0.5, max: 10, step: 0.25 },
  { key: 'blockMax', label: 'block max', min: 0.5, max: 10, step: 0.25 },
  { key: 'driveMin', label: 'drive min', min: 0.5, max: 10, step: 0.25 },
  { key: 'driveMax', label: 'drive max', min: 0.5, max: 10, step: 0.25 },
  { key: 'topspinMin', label: 'topspin min', min: 0.5, max: 10, step: 0.25 },
  { key: 'topspinMax', label: 'topspin max', min: 0.5, max: 10, step: 0.25 },
  { key: 'smashMin', label: 'smash min', min: 0.5, max: 10, step: 0.25 },
  { key: 'smashMax', label: 'smash max', min: 0.5, max: 10, step: 0.25 },
  { key: 'topspinShare', label: 'topspin share', min: 0, max: 1, step: 0.05 },
  { key: 'spinScale', label: 'spin amount', min: 0, max: 1.5, step: 0.05 },
  { key: 'dropShare', label: 'drop shot share', min: 0, max: 1, step: 0.05 },
  { key: 'dropMin', label: 'drop min (m/s)', min: 0.2, max: 4, step: 0.1 },
  { key: 'dropMax', label: 'drop max', min: 0.2, max: 4, step: 0.1 },
  { key: 'refineErrorFactor', label: 'late read error ×', min: 0, max: 1, step: 0.05 },
  { key: 'targetDepth', label: 'target depth', min: 0.3, max: 1.3, step: 0.05 },
  { key: 'targetSpread', label: 'target spread ±x', min: 0, max: 0.7, step: 0.05 },
  { key: 'awayShare', label: 'aim away share', min: 0, max: 1, step: 0.05 },
  { key: 'depthVary', label: 'depth vary ±', min: 0, max: 0.4, step: 0.05 },
  { key: 'spinVary', label: 'spin vary ±', min: 0, max: 1, step: 0.05 },
  { key: 'smashHeight', label: 'smash above (m)', min: 0.15, max: 1.5, step: 0.01 },
  { key: 'spinRead', label: 'spin read', min: 0, max: 1, step: 0.05 },
  { key: 'unforcedError', label: 'unforced error', min: 0, max: 0.3, step: 0.005 },
  { key: 'reach', label: 'reach: net gap (m)', min: 0.3, max: 1.4, step: 0.05 },
];

/** A paddle's feel, as multipliers on the tuned paddle. */
const paddleSection = (id: PaddleId, name: string) => ({
  title: `Paddle choice: ${name}`,
  open: false,
  ...defs(config.gear.paddles[id], [
    { key: 'e', label: 'bounce ×', min: 0.7, max: 1.15, step: 0.01 },
    { key: 'mu', label: 'friction ×', min: 0.5, max: 1.6, step: 0.05 },
    { key: 'grip', label: 'grip ×', min: 0.5, max: 1.4, step: 0.05 },
    { key: 'risk', label: 'hard-hit risk ×', min: 0, max: 2, step: 0.05 },
  ]),
});

/** Live sliders, bound directly to the config sections (read every step). */
const SECTIONS = () => [
  {
    title: 'Ball machine',
    open: true,
    ...defs(config.machine, [
      { key: 'speed', label: 'speed (m/s)', min: 2, max: 14, step: 0.5 },
      { key: 'spin', label: 'spin (rad/s)', min: 0, max: 250, step: 5 },
      { key: 'depth', label: 'depth (z)', min: 0.2, max: 1.3, step: 0.05 },
      { key: 'spread', label: 'spread ±x', min: 0, max: 0.7, step: 0.05 },
      { key: 'delay', label: 'delay (s)', min: 0.1, max: 3, step: 0.1 },
    ]),
  },
  {
    title: 'AI (Easy)',
    open: false,
    ...defs(config.ai.presets.easy, aiPresetSliders()),
  },
  {
    title: 'AI (Medium)',
    open: false,
    ...defs(config.ai.presets.medium, aiPresetSliders()),
  },
  {
    title: 'AI (Hard)',
    open: false,
    ...defs(config.ai.presets.hard, aiPresetSliders()),
  },
  {
    title: 'AI shots (all levels)',
    open: false,
    ...defs(config.ai, [
      { key: 'blunderPitchDeg', label: 'unforced error face (°)', min: 0, max: 30, step: 1 },
      { key: 'blockSpeed', label: 'block above (m/s)', min: 4, max: 20, step: 0.5 },
      { key: 'loopBackspin', label: 'loop backspin >', min: 0, max: 300, step: 5 },
      { key: 'brushBlock', label: 'brush block', min: -0.5, max: 1.5, step: 0.05 },
      { key: 'brushDrive', label: 'brush drive', min: -0.5, max: 1.5, step: 0.05 },
      { key: 'brushTopspin', label: 'brush topspin', min: -0.5, max: 1.5, step: 0.05 },
      { key: 'brushSmash', label: 'brush smash', min: -0.5, max: 1.5, step: 0.05 },
      { key: 'brushDrop', label: 'brush drop', min: -1.5, max: 0.5, step: 0.05 },
      { key: 'dropFromZ', label: 'drop if met z ≥', min: -2, max: -0.2, step: 0.05 },
      { key: 'dropMaxSpeed', label: 'drop if ball <', min: 1, max: 12, step: 0.5 },
      { key: 'dropDepth', label: 'drop depth (m)', min: 0.15, max: 0.8, step: 0.05 },
      { key: 'netClearMin', label: 'net clear min', min: 0, max: 0.3, step: 0.01 },
      { key: 'netClearMax', label: 'net clear max', min: 0.05, max: 0.6, step: 0.01 },
      { key: 'bounceMin', label: 'bounce min (m)', min: 0, max: 0.4, step: 0.01 },
      { key: 'bounceMax', label: 'bounce max (m)', min: 0.15, max: 0.8, step: 0.01 },
      { key: 'errSpeedGain', label: 'err × speed', min: 0, max: 0.5, step: 0.01 },
      { key: 'errSpinGain', label: 'err × spin', min: 0, max: 1, step: 0.01 },
      { key: 'errMoveGain', label: 'err × move', min: 0, max: 2, step: 0.05 },
      { key: 'swingDist', label: 'backswing (m)', min: 0.1, max: 1, step: 0.05 },
    ]),
  },
  {
    title: 'Paddle',
    open: false,
    ...defs(config.paddle, [
      { key: 'e', label: 'e (rubber)', min: 0.5, max: 1, step: 0.01 },
      { key: 'mu', label: 'μ (rubber)', min: 0, max: 1.5, step: 0.05 },
      { key: 'grip', label: 'grip', min: 0.5, max: 2, step: 0.05 },
      { key: 'hitRadius', label: 'hit radius', min: 0.08, max: 0.3, step: 0.005 },
    ]),
  },
  {
    title: 'Controls',
    open: false,
    ...defs(config.controls, [
      { key: 'sensitivity', label: 'sensitivity', min: 0.0005, max: 0.006, step: 0.0001 },
      { key: 'velocityTau', label: 'swing smooth τ', min: 0.005, max: 0.1, step: 0.005 },
      { key: 'brush', label: 'brush', min: 0, max: 1.5, step: 0.05 },
      { key: 'baseFaceDeg', label: 'base face °', min: -15, max: 25, step: 1 },
      { key: 'aimYawGain', label: 'aim gain', min: 0, max: 1.2, step: 0.05 },
      { key: 'maxYawDeg', label: 'aim max °', min: 0, max: 45, step: 1 },
      { key: 'aimTau', label: 'aim smooth τ', min: 0.02, max: 0.2, step: 0.01 },
      { key: 'sideBrush', label: 'side brush', min: 0, max: 4, step: 0.1 },
      { key: 'topspinCloseDeg', label: 'topspin close °', min: 0, max: 40, step: 1 },
      { key: 'sliceOpenDeg', label: 'slice open °', min: 0, max: 50, step: 1 },
      { key: 'baseHeight', label: 'base height', min: 0.05, max: 0.4, step: 0.01 },
      { key: 'heightTau', label: 'height τ', min: 0.01, max: 0.2, step: 0.01 },
      { key: 'maxSwingSpeed', label: 'swing cap (m/s)', min: 2, max: 15, step: 0.5 },
      { key: 'riskFreeSpeed', label: 'risk-free below', min: 0, max: 8, step: 0.25 },
      { key: 'riskDegPerMps', label: 'risk °/(m/s)', min: 0, max: 5, step: 0.1 },
      { key: 'riskDegPer100Spin', label: 'risk °/100 spin', min: 0, max: 3, step: 0.1 },
    ]),
  },
  {
    title: 'Match and serve',
    open: false,
    ...defs(config.game, [
      { key: 'pointOverTime', label: 'point pause (s)', min: 0.3, max: 3, step: 0.1 },
      { key: 'tossHeight', label: 'toss height', min: 0.1, max: 0.6, step: 0.02 },
      { key: 'holdUp', label: 'ball above', min: 0, max: 0.35, step: 0.01 },
      { key: 'holdForward', label: 'ball in front', min: 0.04, max: 0.35, step: 0.01 },
    ]),
  },
  {
    title: 'AI serve',
    open: false,
    ...defs(config.ai, [
      { key: 'serveDelay', label: 'wait (s)', min: 0.3, max: 3, step: 0.1 },
      { key: 'serveSpeedMin', label: 'speed min', min: 1, max: 6, step: 0.1 },
      { key: 'serveSpeedMax', label: 'speed max', min: 1, max: 8, step: 0.1 },
      { key: 'serveBrush', label: 'spin brush', min: 0, max: 1.2, step: 0.05 },
      { key: 'serveBackspinShare', label: 'backspin share', min: 0, max: 1, step: 0.05 },
      { key: 'serveDepth', label: 'target depth', min: 0.3, max: 1.3, step: 0.05 },
      { key: 'serveSpread', label: 'target spread', min: 0, max: 0.7, step: 0.05 },
    ]),
  },
  paddleSection('spin', 'Spin'),
  paddleSection('power', 'Power'),
  paddleSection('control', 'Control'),
  {
    title: 'Hit quality',
    open: false,
    ...defs(config.feedback, [
      { key: 'sweetSpot', label: 'sweet spot (m)', min: 0, max: 0.1, step: 0.005 },
      { key: 'edge', label: 'zero at (m)', min: 0.1, max: 0.3, step: 0.01 },
      { key: 'fullFix', label: 'assist zero at', min: 0.1, max: 1.5, step: 0.05 },
      { key: 'perfectAt', label: 'perfect ≥', min: 0.5, max: 1, step: 0.01 },
      { key: 'goodAt', label: 'good ≥', min: 0.2, max: 0.9, step: 0.01 },
      { key: 'okAt', label: 'ok ≥', min: 0, max: 0.6, step: 0.01 },
    ]),
  },
  {
    title: 'Sound',
    open: false,
    ...defs(config.sound, [
      { key: 'volume', label: 'volume', min: 0, max: 1, step: 0.05 },
      { key: 'dull', label: 'off-center dull', min: 0, max: 0.8, step: 0.05 },
    ]),
  },
  {
    title: 'Assist',
    open: false,
    ...defs(config.assist, [
      { key: 'level', label: 'level', min: 0, max: 1, step: 0.05 },
      { key: 'height', label: 'height follow', min: 0, max: 1, step: 0.05 },
      { key: 'aimMaxDeg', label: 'aim fix max °', min: 0, max: 25, step: 1 },
      { key: 'maxLift', label: 'max lift', min: 0, max: 4, step: 0.1 },
      { key: 'maxDrop', label: 'max drop (long)', min: 0, max: 4, step: 0.1 },
      { key: 'maxPace', label: 'max pace change', min: 0, max: 0.6, step: 0.05 },
      { key: 'reachMax', label: 'reach pull (m)', min: 0, max: 0.4, step: 0.01 },
      { key: 'serveVy', label: 'serve fix ± m/s', min: 0, max: 5, step: 0.25 },
      { key: 'servePace', label: 'serve pace fix', min: 0, max: 1.5, step: 0.05 },
      { key: 'maxSideDeg', label: 'max sideways °', min: 10, max: 80, step: 1 },
      { key: 'forwardMaxDeg', label: 'forward fix max °', min: 0, max: 180, step: 5 },
    ]),
  },
  {
    title: 'Physics',
    open: false,
    ...defs(config.physics, [
      { key: 'tableE', label: 'e (table)', min: 0.5, max: 1, step: 0.01 },
      { key: 'tableMu', label: 'μ (table)', min: 0, max: 0.8, step: 0.01 },
      { key: 'kd', label: 'k_d (drag)', min: 0, max: 0.4, step: 0.005 },
      { key: 'km', label: 'k_m (Magnus)', min: 0, max: 0.02, step: 0.0005 },
      { key: 'magnusMaxG', label: 'Magnus max (g)', min: 0.1, max: 3, step: 0.05 },
      { key: 'kw', label: 'k_ω (spin decay)', min: 0, max: 2, step: 0.05 },
      { key: 'netE', label: 'e (net)', min: 0, max: 0.8, step: 0.01 },
      { key: 'netDamping', label: 'net damping', min: 0, max: 1, step: 0.05 },
    ]),
  },
];

const MACHINE_SPINS: MachineSpin[] = ['none', 'top', 'back', 'sideL', 'sideR'];

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

const fmt = (x: number) => String(Math.round(x * 1e4) / 1e4);

export interface DebugPanel {
  state: DebugState;
  /** Hidden until opened from the menu. */
  readonly visible: boolean;
  setVisible(on: boolean): void;
  /** Update the live readout line. */
  setReadout(text: string): void;
  /** Show the config's current values (after the menu changed some). */
  sync(): void;
  /** Update the telemetry summary. */
  setTelemetry(text: string): void;
}

const VIEWS: readonly CameraView[] = ['player', 'side', 'top'];

export interface DebugCallbacks {
  onLaunch(): void;
  onView(view: CameraView): void;
  onResetTelemetry(): void;
  /** Text for the telemetry Copy button (summary + recent records). */
  telemetryText(): string;
}

export function createDebugPanel(parent: HTMLElement, { onLaunch, onView, onResetTelemetry, telemetryText }: DebugCallbacks): DebugPanel {
  const state: DebugState = {
    launch: structuredClone(PRESETS.Topspin),
    showPrediction: false,
    autoRelaunch: false,
    runUnlocked: false,
    timeScale: 1,
  };

  // On a narrow window it would cover the menu: fold it when the window shrinks.
  const narrow = window.matchMedia(`(max-width: ${config.debug.panelMinWidth}px)`);
  narrow.addEventListener('change', () => narrow.matches && (root.open = false));
  const root = el('details', { className: 'debug', hidden: true }, el('summary', {}, 'Debug (Esc to use · click to fold)'));
  const section = (title: string, open: boolean, ...rows: Node[]) =>
    el('details', { open }, el('summary', {}, title), ...rows);
  const row = (label: string, ...children: Node[]) =>
    el('div', { className: 'row' }, el('label', {}, label), ...children);

  /** Run by sync(): each re-reads its value from the config. */
  const syncers: (() => void)[] = [];

  /** Range slider bound to obj[key]; writes through on every input. */
  const slider = <T,>(obj: T, { key, label, min, max, step }: SliderDef<T>) => {
    const rec = obj as Record<string, number>;
    const k = key as string;
    const value = el('span', { className: 'val' }, fmt(rec[k]));
    const input = el('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(rec[k]),
      oninput: () => {
        rec[k] = parseFloat(input.value);
        value.textContent = fmt(rec[k]);
      },
    });
    syncers.push(() => {
      input.value = String(rec[k]);
      value.textContent = fmt(rec[k]);
    });
    return row(label, input, value);
  };

  /** Checkbox bound to obj[key]. */
  const checkbox = <T extends object>(label: string, obj: T, key: keyof T) => {
    const input = el('input', {
      type: 'checkbox',
      checked: Boolean(obj[key]),
      onchange: () => ((obj as Record<keyof T, boolean>)[key] = input.checked),
    });
    syncers.push(() => (input.checked = Boolean(obj[key])));
    return el('label', { className: 'row check' }, input, label);
  };

  const select = <V extends string>(values: readonly V[], value: V, onChange: (v: V) => void) => {
    const s = el(
      'select',
      { onchange: () => onChange(s.value as V) },
      ...values.map((v) => el('option', { value: v }, v)),
    );
    s.value = value;
    return s;
  };

  // --- Launch (sandbox) ---
  const vecInputs: Record<keyof LaunchSpec, HTMLInputElement[]> = { p: [], v: [], w: [] };
  const vecRow = (key: keyof LaunchSpec, label: string, step: number) => {
    const inputs = [0, 1, 2].map((i) =>
      el('input', {
        type: 'number',
        step: String(step),
        value: fmt(state.launch[key][i]),
        oninput: (e: Event) => {
          const x = parseFloat((e.target as HTMLInputElement).value);
          if (Number.isFinite(x)) state.launch[key][i] = x;
        },
      }),
    );
    vecInputs[key] = inputs;
    return el('div', { className: 'row vec' }, el('label', {}, label), ...inputs);
  };
  const syncInputs = () => {
    for (const key of ['p', 'v', 'w'] as const)
      vecInputs[key].forEach((inp, i) => (inp.value = fmt(state.launch[key][i])));
  };
  const presetSelect = select(Object.keys(PRESETS), 'Topspin', (name) => {
    state.launch = structuredClone(PRESETS[name]);
    syncInputs();
    onLaunch();
  });
  const launchBtn = el(
    'button',
    {
      onclick: () => {
        onLaunch();
        launchBtn.blur(); // so Space doesn't also "click" the focused button
      },
    },
    'Launch (Space)',
  );

  // --- Tuning sections ---
  const difficulty = select(Object.keys(AI_PRESETS) as Difficulty[], config.ai.difficulty, (v) => (config.ai.difficulty = v));
  syncers.push(() => (difficulty.value = config.ai.difficulty));
  const tuning = SECTIONS().map(({ title, open, obj, list }) => {
    const extra: Node[] =
      obj === config.machine
        ? [
            checkbox('machine on', config.machine, 'enabled'),
            row('spin type', select(MACHINE_SPINS, config.machine.spinType, (v) => (config.machine.spinType = v))),
          ]
        : obj === config.ai.presets.easy
          ? [
              checkbox('AI on', config.ai, 'enabled'),
              row('difficulty', difficulty),
            ]
          : [];
    return section(title, open, ...extra, ...list.map((d) => slider(obj, d as SliderDef<typeof obj>)));
  });

  // --- View ---
  const timeScale = slider(state, { key: 'timeScale', label: 'time scale', min: 0.05, max: 1, step: 0.05 });
  const readout = el('pre', { className: 'readout' });

  // --- Telemetry ---
  const telemetryOut = el('pre', { className: 'readout telemetry-out' });
  const copyTelBtn = el(
    'button',
    {
      onclick: async () => {
        copyTelBtn.blur();
        try {
          await navigator.clipboard.writeText(telemetryText());
          copyTelBtn.textContent = 'Copied ✓';
        } catch {
          copyTelBtn.textContent = 'Copy blocked: select the text';
        }
        setTimeout(() => (copyTelBtn.textContent = 'Copy'), 1500);
      },
    },
    'Copy',
  );
  const resetBtn = el(
    'button',
    {
      onclick: () => {
        resetBtn.blur();
        onResetTelemetry();
      },
    },
    'Reset stats',
  );

  // --- Copy changed values ---
  const copyOut = el('pre', { className: 'readout copy-out' });
  copyOut.hidden = true;
  const copyBtn = el(
    'button',
    {
      onclick: async () => {
        copyBtn.blur();
        const diff = configDiff(tuningOf(DEFAULTS), tuningOf(config));
        const text = diff === undefined ? '(no changes from defaults)' : JSON.stringify(diff, null, 2);
        copyOut.hidden = false;
        copyOut.textContent = text;
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.textContent = 'Copied ✓';
        } catch {
          copyBtn.textContent = 'Copy blocked: select the text below';
        }
        setTimeout(() => (copyBtn.textContent = 'Copy changed values'), 1500);
      },
    },
    'Copy changed values',
  );

  root.append(
    el('div', { className: 'row' }, copyBtn),
    copyOut,
    section(
      'Telemetry',
      true,
      checkbox('on (log shots + points to console)', config.debug, 'telemetry'),
      telemetryOut,
      el('div', { className: 'row' }, copyTelBtn, resetBtn),
    ),
    ...tuning,
    section(
      'Sandbox launch',
      false,
      row('preset', presetSelect),
      vecRow('p', 'pos (m)', 0.05),
      vecRow('v', 'vel (m/s)', 0.1),
      vecRow('w', 'spin (rad/s)', 10),
      el('div', { className: 'row' }, launchBtn),
      checkbox('auto-relaunch (machine off)', state, 'autoRelaunch'),
    ),
    section(
      'View',
      true,
      row('camera', select(VIEWS, 'player', onView)),
      checkbox('predicted trajectory', state, 'showPrediction'),
      checkbox('run while unlocked', state, 'runUnlocked'),
      timeScale,
      readout,
    ),
  );
  parent.appendChild(root);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing =
      t instanceof HTMLSelectElement ||
      t instanceof HTMLButtonElement ||
      (t instanceof HTMLInputElement && t.type !== 'range');
    if (e.code === 'Space' && !typing && !root.hidden) {
      e.preventDefault();
      onLaunch();
    }
  });

  return {
    state,
    get visible() {
      return !root.hidden;
    },
    setVisible(on) {
      root.hidden = !on;
      root.open = on;
    },
    sync: () => syncers.forEach((f) => f()),
    setReadout: (t) => (readout.textContent = t),
    // Only rewrite on change: rewriting every frame would clear a text selection.
    setTelemetry: (t) => {
      if (telemetryOut.textContent !== t) telemetryOut.textContent = t;
    },
  };
}
