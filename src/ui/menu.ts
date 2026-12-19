// Plain-DOM screens: main menu (match settings), pause, and game over.

export interface MenuChoice {
  difficulty: string;
  bestOf: number;
  /** Assist level 0..1. */
  assist: number;
  /** Mouse sensitivity (m of paddle travel per pixel). */
  sensitivity: number;
}

export interface MenuCallbacks {
  onStart(choice: MenuChoice): void;
  onPractice(choice: MenuChoice): void;
  onResume(): void;
  onQuit(): void;
}

export interface Menu {
  showMenu(): void;
  showPause(): void;
  showGameOver(title: string, detail: string): void;
  hide(): void;
}

const SENS_MIN = 0.001;
const SENS_MAX = 0.005;

export function createMenu(parent: HTMLElement, difficulties: string[], initial: MenuChoice, cb: MenuCallbacks): Menu {
  const root = document.createElement('div');
  root.className = 'screen hidden';
  parent.appendChild(root);

  const choice = { ...initial };
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

  function button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    b.addEventListener('click', onClick);
    return b;
  }

  function row(label: string, control: HTMLElement): HTMLElement {
    const r = document.createElement('label');
    r.className = 'field';
    const l = document.createElement('span');
    l.textContent = label;
    r.append(l, control);
    return r;
  }

  function select(options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
    const s = document.createElement('select');
    for (const [v, text] of options) s.add(new Option(text, v, false, v === value));
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }

  function range(min: number, max: number, stepSize: number, value: number, fmt: (v: number) => string, onChange: (v: number) => void) {
    const wrap = document.createElement('span');
    wrap.className = 'range';
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(stepSize), value: String(value) });
    const out = document.createElement('output');
    out.textContent = fmt(value);
    input.addEventListener('input', () => {
      out.textContent = fmt(Number(input.value));
      onChange(Number(input.value));
    });
    wrap.append(input, out);
    return wrap;
  }

  function card(...children: HTMLElement[]): HTMLElement {
    const c = document.createElement('div');
    c.className = 'card';
    c.append(...children);
    return c;
  }

  function text(tag: string, s: string): HTMLElement {
    const e = document.createElement(tag);
    e.textContent = s;
    return e;
  }

  function show(c: HTMLElement) {
    root.replaceChildren(c);
    root.classList.remove('hidden');
  }

  return {
    showMenu() {
      const buttons = document.createElement('div');
      buttons.className = 'buttons';
      buttons.append(button('Start match', () => cb.onStart({ ...choice }), true), button('Practice (ball machine)', () => cb.onPractice({ ...choice })));
      show(
        card(
          text('h1', 'Table Tennis'),
          row('Difficulty', select(difficulties.map((d) => [d, cap(d)]), choice.difficulty, (v) => (choice.difficulty = v))),
          row(
            'Match',
            select(
              [
                ['1', '1 game to 11'],
                ['3', 'Best of 3'],
                ['5', 'Best of 5'],
              ],
              String(choice.bestOf),
              (v) => (choice.bestOf = Number(v)),
            ),
          ),
          row('Assist', range(0, 1, 0.05, choice.assist, (v) => `${Math.round(v * 100)}%`, (v) => (choice.assist = v))),
          row(
            'Sensitivity',
            range(SENS_MIN, SENS_MAX, 0.0001, choice.sensitivity, (v) => `${(v * 1000).toFixed(1)} mm/px`, (v) => (choice.sensitivity = v)),
          ),
          buttons,
          text('p', 'Move: mouse · Topspin: hold left · Slice: hold right · Face angle: wheel · Serve: left click to toss · Pause: Esc'),
        ),
      );
    },
    showPause() {
      const buttons = document.createElement('div');
      buttons.className = 'buttons';
      buttons.append(button('Resume', cb.onResume, true), button('Quit to menu', cb.onQuit));
      show(card(text('h2', 'Paused'), buttons));
    },
    showGameOver(title, detail) {
      const buttons = document.createElement('div');
      buttons.className = 'buttons';
      buttons.append(button('Back to menu', cb.onQuit, true));
      show(card(text('h2', title), text('p', detail), buttons));
    },
    hide: () => root.classList.add('hidden'),
  };
}
