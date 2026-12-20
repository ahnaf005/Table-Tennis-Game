// M6: gear, hit quality, saved settings, sound mapping, narrow-window view.
import { describe, expect, it } from 'vitest';
import { voiceFor } from '../src/audio/sound';
import { config } from '../src/config';
import { BALL_STYLE, PADDLE_FEEL, playerGear, type PaddleId } from '../src/game/gear';
import { gradeOf, hitQuality } from '../src/game/quality';
import { riskDeg } from '../src/game/assist';
import { length, vec3 } from '../src/math/vec3';
import { fovFor } from '../src/render/scene';
import { parseSettings, serializeSettings, type Rules } from '../src/settings';
import type { MenuChoice } from '../src/ui/menu';
import { reference } from './reference';
import { swingAt, type Swing } from './swing';

describe('paddle choice', () => {
  /** Ball speed and spin right after a swing with a paddle (no assists, no risk). */
  const hit = (paddle: PaddleId, swing: Swing) => {
    const P = reference((c) => {
      c.gear.paddle = paddle;
      c.gear.paddles = structuredClone(PADDLE_FEEL);
      c.assist.level = 0;
    });
    const r = swingAt({ spinType: 'none', speed: 6 }, swing, P);
    expect(r.hit).toBe(true);
    return { speed: length(r.after!.v), spin: length(r.after!.w), afterAi: r.afterAi };
  };
  const flat: Swing = { forward: 4 };
  const loop: Swing = { forward: 4, left: true };

  it('All-round is exactly the tuned paddle', () => {
    const P = reference();
    expect(playerGear(P)).toEqual(P);
  });

  it('Power is faster than All-round, Control slower', () => {
    const base = hit('allround', flat).speed;
    expect(hit('power', flat).speed).toBeGreaterThan(base + 0.15);
    expect(hit('control', flat).speed).toBeLessThan(base - 0.15);
  });

  it('Spin puts the most spin on a loop', () => {
    const base = hit('allround', loop).spin;
    expect(hit('spin', loop).spin).toBeGreaterThan(base * 1.05);
    expect(hit('power', loop).spin).toBeLessThan(base);
  });

  it('hard hits stray most with Power and least with Control', () => {
    const risk = (paddle: PaddleId) => riskDeg(6, 100, playerGear({ ...config, gear: { ...config.gear, paddle } }).controls);
    expect(risk('control')).toBeLessThan(risk('allround'));
    expect(risk('power')).toBeGreaterThan(risk('allround'));
  });

  it('leaves the shared config (the AI, the ball, the table) alone', () => {
    const P = reference((c) => (c.gear.paddle = 'power'));
    const before = structuredClone(P);
    const G = playerGear(P);
    expect(P).toEqual(before);
    for (const k of ['physics', 'ball', 'table', 'net', 'ai', 'assist'] as const) expect(G[k]).toBe(P[k]);
  });

  it('every ball has marks that show its rotation', () => {
    for (const b of Object.values(BALL_STYLE)) expect(b.mark).not.toBe(b.base);
  });
});

describe('hit quality', () => {
  const F = reference().feedback;
  const v = vec3(0, 1, -8);

  it('a centered, uncorrected hit is perfect', () => {
    const q = hitQuality(0.01, v, v, F);
    expect(q).toEqual({ score: 1, why: null });
    expect(gradeOf(q.score, F)).toBe('perfect');
  });

  it('drops with the distance from the center, and says so', () => {
    const scores = [0.03, 0.08, 0.13, 0.2].map((o) => hitQuality(o, v, v, F).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(hitQuality(0.2, v, v, F)).toEqual({ score: 0, why: 'off-center' });
  });

  it('drops when the assists had to change the shot, and says so', () => {
    const q = hitQuality(0.01, v, vec3(0, 5, -8), F);
    expect(q.score).toBeLessThan(F.goodAt);
    expect(q.why).toBe('assisted');
  });
});

describe('saved settings', () => {
  const defaults: MenuChoice = { difficulty: 'medium', bestOf: 1, assist: 1, sensitivity: 0.0025, paddle: 'allround', ball: 'white', volume: 0.6 };
  const rules: Rules = {
    difficulty: ['easy', 'medium', 'hard'],
    bestOf: [1, 3, 5],
    assist: { min: 0, max: 1 },
    sensitivity: { min: 0.001, max: 0.005 },
    paddle: ['allround', 'spin', 'power', 'control'],
    ball: ['white', 'orange', 'twotone', 'striped'],
    volume: { min: 0, max: 1 },
  };

  it('come back as saved, and only the changed ones are stored', () => {
    const c: MenuChoice = { ...defaults, difficulty: 'hard', paddle: 'spin', volume: 0 };
    const raw = serializeSettings(c, defaults);
    expect(JSON.parse(raw)).toEqual({ difficulty: 'hard', paddle: 'spin', volume: 0 });
    expect(parseSettings(raw, defaults, rules)).toEqual(c);
  });

  it('an unchanged setting follows a new default', () => {
    const raw = serializeSettings({ ...defaults, ball: 'orange' }, defaults);
    expect(parseSettings(raw, { ...defaults, sensitivity: 0.003 }, rules)).toEqual({ ...defaults, sensitivity: 0.003, ball: 'orange' });
  });

  it('missing, broken or invalid data falls back to the defaults', () => {
    for (const raw of [null, '', '{oops', 'null', '5', '[]']) expect(parseSettings(raw, defaults, rules)).toEqual(defaults);
    const bad = JSON.stringify({ difficulty: 'insane', bestOf: 2, assist: 7, sensitivity: 'x', paddle: null, extra: 1, toString: 2, ball: 'orange' });
    expect(parseSettings(bad, defaults, rules)).toEqual({ ...defaults, ball: 'orange' });
  });
});

describe('sounds', () => {
  const S = reference().sound;

  it('faster contacts are higher and louder', () => {
    for (const kind of ['paddle', 'ai', 'table', 'net', 'floor'] as const) {
      const slow = voiceFor(kind, 1, S)!;
      const fast = voiceFor(kind, 4, S)!;
      expect(fast.freq).toBeGreaterThan(slow.freq);
      expect(fast.gain).toBeGreaterThan(slow.gain);
    }
  });

  it('an off-center paddle hit sounds duller', () => {
    expect(voiceFor('paddle', 8, S, 0)!.freq).toBeLessThan(voiceFor('paddle', 8, S, 1)!.freq);
  });

  it('a toss, a machine feed and a ball rolling on the table are silent', () => {
    expect(voiceFor('toss', 3, S)).toBeNull();
    expect(voiceFor('machine', 9, S)).toBeNull();
    expect(voiceFor('table', 0.05, S)).toBeNull();
  });
});

describe('narrow windows', () => {
  it('keep the same width in view; normal windows are unchanged', () => {
    expect(fovFor(16 / 9, 55, 1.3)).toBe(55);
    const width = (aspect: number) => Math.tan((fovFor(aspect, 55, 1.3) * Math.PI) / 360) * aspect;
    expect(width(0.6)).toBeCloseTo(width(1.3), 9);
  });
});
