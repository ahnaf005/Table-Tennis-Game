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
    km: 0.005,
    /** Spin decay rate: ω *= (1 - kw·dt). */
    kw: 0.1,
    /** Table bounce restitution and friction. */
    tableE: 0.89,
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
    radius: 0.08,
    hitRadius: 0.11,
  },

  camera: {
    position: { x: 0, y: 0.9, z: 2.6 },
    lookAt: { x: 0, y: 0, z: -0.6 },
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
  },
};

export type Config = typeof config;
