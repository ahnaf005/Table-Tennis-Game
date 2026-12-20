// A fixed reference tuning for gameplay tests (shot feel, aiming, assists).
// The live defaults in config.ts are tuned by hand and will keep changing; these
// tests check the mechanics against this frozen tuning so tuning never breaks them.
import { config, type Config } from '../src/config';

export function reference(patch: (c: Config) => void = () => {}): Config {
  const c = structuredClone(config);
  Object.assign(c.physics, { km: 0.005, tableE: 0.89 });
  Object.assign(c.paddle, { hitRadius: 0.11, e: 0.85, mu: 0.9, grip: 1.3 });
  Object.assign(c.controls, {
    brush: 0.6,
    topspinCloseDeg: 14,
    sliceOpenDeg: 22,
    aimYawGain: 0.35,
    maxYawDeg: 30,
    aimTau: 0.1,
    sideBrush: 1.5,
    // Soft cap and hard-hit risk off: mechanics tests check the raw swing (they have their own tests).
    maxSwingSpeed: 0,
    riskDegPerMps: 0,
    riskDegPer100Spin: 0,
  });
  Object.assign(c.assist, {
    level: 0.6,
    height: 1,
    aimMaxDeg: 10,
    maxLift: 2.5,
    maxDrop: 1.4,
    maxPace: 0.45,
    reachMax: 0.24,
    serveVy: 3,
    servePace: 1,
    serveBounceGap: 0.3,
    maxSideDeg: 35,
    forwardMaxDeg: 180,
  });
  Object.assign(c.paddle, { minZ: 1.2, maxZ: 2.4 });
  Object.assign(c.machine, { speed: 6, spin: 80, depth: 0.85 });
  c.ai.enabled = true;
  c.ai.difficulty = 'medium';
  c.ai.presets.medium = {
    reactionDelay: 0.18,
    maxSpeed: 3,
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
    // M5 level traits off: mechanics tests see a plain, error-free AI that stays behind its end line.
    awayShare: 0,
    depthVary: 0,
    spinVary: 0,
    smashHeight: 0.35,
    spinRead: 1,
    unforcedError: 0,
    reach: 1.2,
  };
  Object.assign(c.ai, { blunderPitchDeg: 12 });
  c.gear.paddle = 'allround';
  patch(c);
  return c;
}

export const REF = reference();
