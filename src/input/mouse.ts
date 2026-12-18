// Pointer lock + raw mouse deltas, buttons and wheel. Accumulates until consumed.

export interface MouseFrame {
  dx: number;
  dy: number;
  /** Wheel notches (+ = scrolled down). */
  wheel: number;
}

export interface Mouse {
  readonly left: boolean;
  readonly right: boolean;
  readonly locked: boolean;
  /** Take everything accumulated since the last call. */
  consume(): MouseFrame;
  onLockChange(cb: (locked: boolean) => void): void;
}

/** Wheel deltaY per notch in pixel mode (browsers use ~100). */
const PIXELS_PER_NOTCH = 100;

export function createMouse(target: HTMLElement): Mouse {
  let dx = 0;
  let dy = 0;
  let wheel = 0;
  let left = false;
  let right = false;
  let locked = false;
  const listeners: ((locked: boolean) => void)[] = [];

  target.addEventListener('click', () => {
    if (!locked) target.requestPointerLock();
  });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === target;
    if (!locked) left = right = false;
    listeners.forEach((cb) => cb(locked));
  });
  document.addEventListener('mousemove', (e) => {
    if (!locked) return;
    dx += e.movementX;
    dy += e.movementY;
  });
  document.addEventListener('mousedown', (e) => {
    if (!locked) return;
    if (e.button === 0) left = true;
    if (e.button === 2) right = true;
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) left = false;
    if (e.button === 2) right = false;
  });
  target.addEventListener('contextmenu', (e) => e.preventDefault());
  target.addEventListener(
    'wheel',
    (e) => {
      if (!locked) return;
      e.preventDefault();
      wheel += e.deltaMode === 0 ? e.deltaY / PIXELS_PER_NOTCH : Math.sign(e.deltaY);
    },
    { passive: false },
  );

  return {
    get left() {
      return left;
    },
    get right() {
      return right;
    },
    get locked() {
      return locked;
    },
    consume() {
      const f = { dx, dy, wheel };
      dx = dy = wheel = 0;
      return f;
    },
    onLockChange: (cb) => listeners.push(cb),
  };
}
