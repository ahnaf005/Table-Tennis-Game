// All tunable constants live here. SI units (m, s, kg, rad/s).
// Coordinates: origin at the center of the table surface, +y up,
// +z toward the player, +x to the player's right.

export const config = {
  physics: {
    dt: 1 / 240,
    /** Max physics steps per rendered frame; avoids a spiral of death after a stall. */
    maxStepsPerFrame: 24,
    gravity: 9.81,
    /** Quadratic drag: a = -kd·|v|·v (≈ ½ρC_dA/m). */
    kd: 0.14,
    /** Magnus: a = km·(ω × v). */
    km: 0.004,
    /** Spin decay rate: ω *= (1 - kw·dt). */
    kw: 0.1,
    /** Table bounce restitution and friction. */
    tableE: 0.88,
    tableMu: 0.25,
    /** Net: low restitution plus extra tangential damping so balls trickle or drop. */
    netE: 0.15,
    netMu: 0.4,
    netDamping: 0.5,
    /** Floor bounce (only cosmetic: the ball is already out of play). */
    floorE: 0.6,
    floorMu: 0.3,
  },

  table: {
    length: 2.74, // along z
    width: 1.525, // along x
    thickness: 0.03,
    floorY: -0.76,
    lineWidth: 0.02,
    legInset: 0.25,
  },

  net: {
    height: 0.1525,
    overhang: 0.1525, // how far the net extends past each side line
    thickness: 0.004,
  },

  ball: {
    radius: 0.02,
    mass: 0.0027,
    /** I = k·m·R². Thin hollow shell → 2/3. */
    inertiaFactor: 2 / 3,
  },

  debug: {
    /** Seconds of flight drawn by the predicted-trajectory line. */
    predictSeconds: 2,
    /** Relaunch this many seconds after the ball leaves play (auto-relaunch on). */
    relaunchDelay: 0.8,
    /** Ball is out of play when |z| exceeds this. */
    outOfPlayZ: 4,
  },

  paddle: {
    /** Visual radius of the blade. */
    radius: 0.08,
    /** Collision radius at full assist (forgiving). At assist 0 the visual radius is used. */
    hitRadius: 0.15,
    /** Normal restitution of ball vs rubber. */
    e: 0.9,
    /** Rubber friction coefficient (caps the tangential impulse). */
    mu: 0.8,
    /**
     * Tangential grip: 1 = friction stops the contact point slipping (rolling);
     * > 1 lets the rubber's elastic rebound add spin beyond rolling.
     */
    grip: 1.8,
    /** Ignore further paddle contacts for this long after a hit (s). */
    hitCooldown: 0.15,
    thickness: 0.012,
  },

  controls: {
    /** Meters of paddle travel per pixel of mouse movement. */
    sensitivity: 0.0025,
    /** Paddle x range and z range (z: near the end line ↔ far back). */
    xRange: 1.1,
    zMin: 1.2,
    zMax: 2.4,
    start: { x: 0.2, z: 1.75 },
    /** Paddle center height when there is no assist target (m above the table). */
    baseHeight: 0.18,
    minHeight: 0.04,
    /** Height follow time constant toward the target height (s). */
    heightTau: 0.04,
    /** Swing velocity smoothing time constant (s). ~2–3 τ ≈ the 50–80 ms window. */
    velocityTau: 0.025,
    /** With a button held, vertical brush speed = brush · horizontal swing speed. */
    brush: 0.6,
    /** Face pitch in degrees; + = open (normal tilts up). */
    baseFaceDeg: 6,
    topspinCloseDeg: 15,
    sliceOpenDeg: 10,
    /** Aiming: the face yaws toward the swing path (deg of face per deg of swing direction). */
    aimYawGain: 0.45,
    maxYawDeg: 41,
    /** Smoothing of the swing path used for aiming (s). Slower than velocityTau, so a
     *  swing that curves at the end leaves the face behind → sidespin. */
    aimTau: 0.1,
    /** Sidespin brush: extra sideways paddle speed = sideBrush · (fast swing − swing path).
     *  Zero for a straight swing in any direction; a swing that hooks at the end brushes the ball. */
    sideBrush: 1.7,
    /** Swing speed (m/s) at which the aim yaw fully applies. */
    aimSpeedFull: 1.5,
    wheelStepDeg: 1.5,
    wheelMaxDeg: 15,
  },

  assist: {
    /** Master assist level 0..1 (player only; never the AI). Settings menu in M4. */
    level: 0.9,
    /** Paddle height follows the predicted ball height: 1 = fully, 0 = fixed base height (manual). */
    height: 1,
    /** Max correction (deg, scaled by level) that turns a shot heading wide back onto the table. */
    aimMaxDeg: 17,
    aimStepDeg: 1,
    /** How far inside the side line the correction aims (m). */
    aimMargin: 0.08,
    /** Max extra upward velocity added so returns clear the net (m/s, scaled by level). */
    maxLift: 2.8,
    liftStep: 0.1,
  },

  machine: {
    enabled: true,
    origin: { x: 0, y: 0.25, z: -1.7 },
    /** Forward speed toward the player (m/s). */
    speed: 9.5,
    /** 'none' | 'top' | 'back' | 'sideL' | 'sideR' — relative to the ball's travel. */
    spinType: 'top' as MachineSpin,
    spin: 80,
    /** Target landing z on the player's half. */
    depth: 0.85,
    /** Random ±x spread of the target (m). */
    spread: 0.3,
    /** Seconds after the ball dies before the next one is fired. */
    delay: 0.7,
    seed: 12345,
  },

  camera: {
    // Further back than PLAN's ≈(0, 0.9, 2.6) so the paddle's hitting zone (z ≈ 1.5–2) stays on screen.
    position: { x: 0, y: 1.1, z: 3.2 },
    lookAt: { x: 0, y: 0, z: -0.4 },
    fov: 55,
    /** Extra debug views (the player view above is the game camera). */
    side: { position: { x: 2.8, y: 0.35, z: 0 }, lookAt: { x: 0, y: 0.1, z: 0 } },
    top: { position: { x: 0, y: 3.6, z: 0.01 }, lookAt: { x: 0, y: 0, z: 0 } },
  },

  render: {
    background: 0x1d2330,
    tableColor: 0x1f5fa8,
    lineColor: 0xffffff,
    netColor: 0xeeeeee,
    floorColor: 0x3a3f4b,
    ballColor: 0xfff4e0,
    ballMarkColor: '#e8590c',
    trajectoryColor: 0xffd43b,
    paddleFace: 0xd6336c,
    paddleBack: 0x1a1a1a,
    paddleOpacity: 0.65,
    trailColor: 0x9ad1ff,
    trailFrames: 14,
    /** Ball tint when spinning hard (blended by spin rate up to spinTintAt rad/s). */
    topspinTint: 0xff4d4d,
    backspinTint: 0x4d8dff,
    sidespinTint: 0x4dff88,
    spinTintAt: 150,
  },
};

export type MachineSpin = 'none' | 'top' | 'back' | 'sideL' | 'sideR';
export type Config = typeof config;
