// All tunable constants live here. SI units (m, s, kg, rad/s).
// Coordinates: origin at the center of the table surface, +y up,
// +z toward the player, +x to the player's right.

export const config = {
  physics: {
    dt: 1 / 240,
    /** Max physics steps per rendered frame; avoids a spiral of death after a stall. */
    maxStepsPerFrame: 24,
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
  },

  paddle: {
    radius: 0.08,
    hitRadius: 0.11,
  },

  camera: {
    position: { x: 0, y: 0.9, z: 2.6 },
    lookAt: { x: 0, y: 0, z: -0.6 },
    fov: 55,
  },

  render: {
    background: 0x1d2330,
    tableColor: 0x1f5fa8,
    lineColor: 0xffffff,
    netColor: 0xeeeeee,
    floorColor: 0x3a3f4b,
    ballColor: 0xfff4e0,
  },
};

export type Config = typeof config;
