// Paddles and balls to choose from in the menu. Paddles change how the player's
// hits play (never the AI's); balls only change the look.
import type { Config } from '../config';

/** Multipliers on the tuned paddle (config.paddle) and on the hard-hit risk; 1 = unchanged. */
export interface PaddleGear {
  e: number;
  mu: number;
  grip: number;
  risk: number;
}

/** Feel of each paddle. All-round is exactly the tuned paddle; the others stay close to it. */
export const PADDLE_FEEL = {
  allround: { e: 1, mu: 1, grip: 1, risk: 1 },
  spin: { e: 0.96, mu: 1.2, grip: 1.15, risk: 1.1 },
  power: { e: 1.08, mu: 0.95, grip: 0.9, risk: 1.3 },
  control: { e: 0.88, mu: 0.95, grip: 0.9, risk: 0.5 },
} satisfies Record<string, PaddleGear>;
export type PaddleId = keyof typeof PADDLE_FEEL;

export interface PaddleStyle {
  name: string;
  blurb: string;
  /** Rubber the player sees, rubber facing the opponent, and the wood. */
  back: number;
  face: number;
  wood: number;
}

export const PADDLE_STYLE: Record<PaddleId, PaddleStyle> = {
  allround: { name: 'All-round', blurb: 'Balanced: the standard paddle', back: 0xd6336c, face: 0x1a1a1a, wood: 0xc9a66b },
  spin: { name: 'Spin', blurb: 'Grippy rubber: more spin, a bit harder to control', back: 0x1c7ed6, face: 0x1a1a1a, wood: 0x8a5a33 },
  power: { name: 'Power', blurb: 'Fast and lively, but hard hits stray more', back: 0xf76707, face: 0x1a1a1a, wood: 0x7d7d8a },
  control: { name: 'Control', blurb: 'Soft and steady: slower, hard hits stray less', back: 0x7048e8, face: 0x1a1a1a, wood: 0xe3cfa4 },
};

export interface BallStyle {
  name: string;
  base: string;
  mark: string;
  pattern: 'band' | 'halves' | 'stripes';
  /** Extra glow for the spin tint (0..1): a colored ball hides a plain tint. */
  glow: number;
}

const BALLS = {
  white: { name: 'White', base: '#fff4e0', mark: '#e8590c', pattern: 'band', glow: 0 },
  orange: { name: 'Orange', base: '#ff922b', mark: '#ffffff', pattern: 'band', glow: 0.35 },
  twotone: { name: 'Two-tone', base: '#ffffff', mark: '#339af0', pattern: 'halves', glow: 0.2 },
  striped: { name: 'Striped', base: '#ffe066', mark: '#364fc7', pattern: 'stripes', glow: 0.3 },
} satisfies Record<string, BallStyle>;
export type BallId = keyof typeof BALLS;
export const BALL_STYLE: Record<BallId, BallStyle> = BALLS;

/** The config the player's hits use: the chosen paddle's multipliers applied (the AI keeps the plain config). */
export function playerGear(P: Config): Config {
  const g = P.gear.paddles[P.gear.paddle];
  return {
    ...P,
    paddle: { ...P.paddle, e: P.paddle.e * g.e, mu: P.paddle.mu * g.mu, grip: P.paddle.grip * g.grip },
    controls: {
      ...P.controls,
      riskDegPerMps: P.controls.riskDegPerMps * g.risk,
      riskDegPer100Spin: P.controls.riskDegPer100Spin * g.risk,
    },
  };
}
