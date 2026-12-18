// Plain-DOM debug panel: launch controls, live physics sliders, view toggles.
import { config } from '../config';
import type { CameraView } from '../render/scene';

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

type PhysicsKey = keyof typeof config.physics;

const SLIDERS: { key: PhysicsKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'tableE', label: 'e (table)', min: 0.5, max: 1, step: 0.01 },
  { key: 'tableMu', label: 'μ (table)', min: 0, max: 0.8, step: 0.01 },
  { key: 'kd', label: 'k_d (drag)', min: 0, max: 0.4, step: 0.005 },
  { key: 'km', label: 'k_m (Magnus)', min: 0, max: 0.02, step: 0.0005 },
  { key: 'kw', label: 'k_ω (spin decay)', min: 0, max: 2, step: 0.05 },
  { key: 'netE', label: 'e (net)', min: 0, max: 0.8, step: 0.01 },
  { key: 'netDamping', label: 'net damping', min: 0, max: 1, step: 0.05 },
];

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
  /** Update the live readout line. */
  setReadout(text: string): void;
}

const VIEWS: readonly CameraView[] = ['player', 'side', 'top'];

export interface DebugCallbacks {
  onLaunch(): void;
  onView(view: CameraView): void;
}

export function createDebugPanel(parent: HTMLElement, { onLaunch, onView }: DebugCallbacks): DebugPanel {
  const state: DebugState = {
    launch: structuredClone(PRESETS.Topspin),
    showPrediction: true,
    autoRelaunch: false,
    timeScale: 1,
  };

  const root = el('details', { className: 'debug', open: true }, el('summary', {}, 'Debug'));

  // Launch vector inputs.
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

  const presetSelect = el(
    'select',
    {
      onchange: () => {
        state.launch = structuredClone(PRESETS[presetSelect.value]);
        syncInputs();
        onLaunch();
      },
    },
    ...Object.keys(PRESETS).map((name) => el('option', { value: name }, name)),
  );
  presetSelect.value = 'Topspin';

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

  // Physics sliders, bound directly to config.physics (live).
  const sliderRows = SLIDERS.map(({ key, label, min, max, step }) => {
    const value = el('span', { className: 'val' }, fmt(config.physics[key]));
    const input = el('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(config.physics[key]),
      oninput: () => {
        config.physics[key] = parseFloat(input.value);
        value.textContent = fmt(config.physics[key]);
      },
    });
    return el('div', { className: 'row' }, el('label', {}, label), input, value);
  });

  const checkbox = (label: string, key: 'showPrediction' | 'autoRelaunch') =>
    el(
      'label',
      { className: 'row check' },
      el('input', {
        type: 'checkbox',
        checked: state[key],
        onchange: (e: Event) => (state[key] = (e.target as HTMLInputElement).checked),
      }),
      label,
    );

  const timeVal = el('span', { className: 'val' }, '1');
  const timeInput = el('input', {
    type: 'range',
    min: '0.05',
    max: '1',
    step: '0.05',
    value: '1',
    oninput: () => {
      state.timeScale = parseFloat(timeInput.value);
      timeVal.textContent = fmt(state.timeScale);
    },
  });

  const viewSelect = el(
    'select',
    { onchange: () => onView(viewSelect.value as CameraView) },
    ...VIEWS.map((v) => el('option', { value: v }, v)),
  );

  const readout = el('pre', { className: 'readout' });

  root.append(
    el('h4', {}, 'Launch'),
    el('div', { className: 'row' }, el('label', {}, 'preset'), presetSelect),
    vecRow('p', 'pos (m)', 0.05),
    vecRow('v', 'vel (m/s)', 0.1),
    vecRow('w', 'spin (rad/s)', 10),
    el('div', { className: 'row' }, launchBtn),
    el('h4', {}, 'Physics'),
    ...sliderRows,
    el('h4', {}, 'View'),
    el('div', { className: 'row' }, el('label', {}, 'camera'), viewSelect),
    checkbox('predicted trajectory', 'showPrediction'),
    checkbox('auto-relaunch', 'autoRelaunch'),
    el('div', { className: 'row' }, el('label', {}, 'time scale'), timeInput, timeVal),
    readout,
  );
  parent.appendChild(root);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing =
      t instanceof HTMLSelectElement ||
      t instanceof HTMLButtonElement ||
      (t instanceof HTMLInputElement && t.type !== 'range');
    if (e.code === 'Space' && !typing) {
      e.preventDefault();
      onLaunch();
    }
  });

  return { state, setReadout: (t) => (readout.textContent = t) };
}
