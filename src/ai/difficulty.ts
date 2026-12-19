// AI difficulty presets (PLAN §5). Starting points: tune live in the debug panel.
// Medium and Hard exist; M5 adds Easy and spin reading.

export interface AiPreset {
  /** Seconds after the player's hit before the AI starts reacting. */
  reactionDelay: number;
  /** Paddle movement limits while positioning (m/s, m/s²). */
  maxSpeed: number;
  maxAccel: number;
  /** Gaussian error of the first prediction of the contact point (m). */
  predictionErrorStd: number;
  /** The refined prediction (just before contact) has this fraction of that error. */
  refineErrorFactor: number;
  /** Gaussian error added to the chosen target on the player's half (m). */
  aimErrorStd: number;
  /** Paddle speed ranges per shot type (m/s). */
  blockMin: number;
  blockMax: number;
  driveMin: number;
  driveMax: number;
  topspinMin: number;
  topspinMax: number;
  smashMin: number;
  smashMax: number;
  /** Share of ordinary balls played as topspin instead of a drive (0..1). */
  topspinShare: number;
  /** Multiplies the shot types' brush: how much spin this level puts on the ball (1 = full). */
  spinScale: number;
  /** Drop shot: paddle speed range (m/s) and the share of eligible balls (slow, low, met near the table) it drops. */
  dropMin: number;
  dropMax: number;
  dropShare: number;
  /** Target depth on the player's half (z, m from the net). */
  targetDepth: number;
  /** Target x range: picks uniformly within ±targetSpread (then aim error). */
  targetSpread: number;
}

/** Medium: slower and less spin than Hard, softer smashes, more read and aim error. */
export const MEDIUM: AiPreset = {
  reactionDelay: 0.22,
  maxSpeed: 2.6,
  maxAccel: 20,
  predictionErrorStd: 0.08,
  refineErrorFactor: 0.3,
  aimErrorStd: 0.2,
  blockMin: 1.5,
  blockMax: 2.5,
  driveMin: 3,
  driveMax: 4.5,
  topspinMin: 3.5,
  topspinMax: 5,
  smashMin: 5,
  smashMax: 6.5,
  topspinShare: 0.3,
  spinScale: 0.5,
  dropMin: 0.8,
  dropMax: 1.5,
  dropShare: 0,
  targetDepth: 0.8,
  targetSpread: 0.25,
};

/** Hard: the M3 playtest AI ("perfect for hard"). */
export const HARD: AiPreset = {
  reactionDelay: 0.18,
  maxSpeed: 3.0,
  maxAccel: 25,
  predictionErrorStd: 0.06,
  refineErrorFactor: 0.25,
  aimErrorStd: 0.12,
  blockMin: 2,
  blockMax: 3,
  driveMin: 4,
  driveMax: 6,
  topspinMin: 5,
  topspinMax: 7,
  smashMin: 7,
  smashMax: 9,
  topspinShare: 0.5,
  spinScale: 1,
  dropMin: 1,
  dropMax: 1.8,
  dropShare: 0,
  targetDepth: 0.8,
  targetSpread: 0.3,
};

export const PRESETS = { medium: MEDIUM, hard: HARD };
export type Difficulty = keyof typeof PRESETS;
