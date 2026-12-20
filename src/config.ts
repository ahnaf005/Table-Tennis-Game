import { PRESETS, type Difficulty } from './ai/difficulty';
import { PADDLE_FEEL, type BallId, type PaddleGear, type PaddleId } from './game/gear';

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
    /** Magnus saturates toward this (in g): the most a spin can lift or dip the ball. 0 = no cap. */
    magnusMaxG: 0.5,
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
    /** The debug panel folds when the window gets narrower than this (px). */
    panelMinWidth: 1100,
    /** Seconds of flight drawn by the predicted-trajectory line. */
    predictSeconds: 2,
    /** Relaunch this many seconds after the ball leaves play (auto-relaunch on). */
    relaunchDelay: 0.8,
    /** Ball is out of play when |z| exceeds this. */
    outOfPlayZ: 4,
    /** Telemetry: log every shot and point to the console and show the summary in the panel. */
    telemetry: true,
    /** Bounce peaks (ball-center height above the table, m) above this count as "too high". */
    highBounce: 0.45,
    /** Average rally length over this many recent rallies. */
    rallyWindow: 20,
    /** AI paddle further than this from its planned contact point (m) at contact time = LATE. */
    lateTolerance: 0.04,
    /** Telemetry records kept for the summary. */
    historyMax: 2000,
    /** Recent shot/point lines included by the telemetry Copy button. */
    copyRecords: 60,
  },

  paddle: {
    /** Visual radius of the blade. */
    radius: 0.08,
    /** Collision radius at full assist (forgiving). At assist 0 the visual radius is used. */
    hitRadius: 0.2,
    /** Normal restitution of ball vs rubber. */
    e: 0.9,
    /** Rubber friction coefficient (caps the tangential impulse). */
    mu: 0.8,
    /**
     * Tangential grip: 1 = friction stops the contact point slipping (rolling);
     * > 1 lets the rubber's elastic rebound add spin beyond rolling.
     */
    grip: 1.8,
    /** Depth range of the player's paddle center: from just inside the end line (minZ) to ~1 m behind it (maxZ). */
    minZ: 1.2,
    maxZ: 2.4,
    /** Ignore further paddle contacts for this long after a hit (s). */
    hitCooldown: 0.15,
    thickness: 0.012,
  },

  controls: {
    /** Meters of paddle travel per pixel of mouse movement. */
    sensitivity: 0.0025,
    /** Paddle x range (the depth range is paddle.minZ/maxZ). */
    xRange: 1.1,
    start: { x: 0.2, z: 1.75 },
    /** Paddle center height when there is no assist target (m above the table). */
    baseHeight: 0.18,
    /** Paddle center height limits (m): minHeight keeps it ball radius + 2 cm clear of the table. */
    minHeight: 0.04,
    maxHeight: 0.6,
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
    /** Soft cap on paddle speed (m/s): speed → max·tanh(speed/max). */
    maxSwingSpeed: 7,
    /** Risk on hard hits: direction spread (deg, 1 std) = riskDegPerMps·(paddle speed − riskFreeSpeed)
     *  + riskDegPer100Spin per 100 rad/s of spin on the ball. Height spread is half of it. */
    riskFreeSpeed: 3,
    riskDegPerMps: 1.5,
    riskDegPer100Spin: 0.6,
    wheelStepDeg: 1.5,
    wheelMaxDeg: 15,
  },

  assist: {
    /** Master assist level 0..1 (player only; never the AI). Settings menu in M4. */
    level: 1,
    /** Paddle height follows the predicted ball height: 1 = fully, 0 = fixed base height (manual). */
    height: 1,
    /** Max correction (deg, scaled by level) that turns a shot heading wide back onto the table. */
    aimMaxDeg: 17,
    aimStepDeg: 1,
    /** How far inside the side line the correction aims (m). */
    aimMargin: 0.08,
    /** Depth assist: max extra up velocity so returns clear the net, max down velocity so they don't
     *  go long (m/s), max change of forward pace (fraction); all scaled by level. */
    maxLift: 0.9,
    maxDrop: 1.4,
    maxPace: 0.45,
    liftStep: 0.1,
    paceStep: 0.05,
    /** Reach assist: the paddle drifts sideways toward the incoming ball by up to reachMax·level (m). */
    reachMax: 0.24,
    /** Serve assist: how far it may change the serve's vertical velocity (m/s, ±) and its pace (fraction), × level. */
    serveVy: 3,
    servePace: 1,
    /** …and its first bounce must land at least this far in front of the contact (m), or it kicks back into the paddle. */
    serveBounceGap: 0.3,
    reachTau: 0.06,
    /** Forward assist: a return leaving more than maxSideDeg off straight at the opponent (sideways, or even
     *  back onto your own half) is turned toward the opponent by up to forwardMaxDeg·level (180 = any direction), keeping its speed. */
    maxSideDeg: 35,
    forwardMaxDeg: 180,
  },

  game: {
    /** A game is won at pointsToWin with a lead of winBy. */
    pointsToWin: 11,
    winBy: 2,
    /** Serves in a row before the serve passes (every point once both reach pointsToWin − 1). */
    servesPerTurn: 2,
    /** Match length: best of 1, 3 or 5 games (menu). */
    bestOf: 1 as 1 | 3 | 5,
    /** Seconds the point result is shown before the next serve. */
    pointOverTime: 1.2,
    /** The server holds the ball this far above (holdUp) and in front of (holdForward) the paddle center (m);
     *  while holding, the player's paddle stays at least holdForward behind the ball. */
    holdUp: 0.2,
    holdForward: 0.2,
    /** The toss starts at least this far behind the end line (m). */
    serveBehind: 0.03,
    /** How high the toss rises above the hold point (m). */
    tossHeight: 0.3,
  },

  gear: {
    /** The player's paddle and the ball's look (menu). */
    paddle: 'allround' as PaddleId,
    ball: 'white' as BallId,
    /** Live-tunable copies of the paddles' feel (game/gear.ts). */
    paddles: structuredClone(PADDLE_FEEL) as Record<PaddleId, PaddleGear>,
  },

  /** Hit-quality feedback (display and sound only). */
  feedback: {
    enabled: true,
    /** A contact within sweetSpot of the blade center (m) is perfect; at `edge` or beyond it scores 0. */
    sweetSpot: 0.03,
    edge: 0.2,
    /** Assist correction, as a share of the ball's speed: up to freeFix costs nothing, fullFix scores 0. */
    freeFix: 0.05,
    fullFix: 0.6,
    /** Lowest score (0..1) of each grade; below okAt is weak. */
    perfectAt: 0.85,
    goodAt: 0.6,
    okAt: 0.3,
    /** Ring radius (m) and times (s). */
    ringFrom: 0.03,
    ringTo: 0.16,
    ringTime: 0.3,
    labelTime: 0.8,
  },

  sound: {
    /** Master volume 0..1 (menu). */
    volume: 0.6,
    /** Softer contacts (m/s) are silent, and the same kind can't sound again within minGap (s): a rolling ball stays quiet. */
    minSpeed: 0.25,
    minGap: 0.03,
    /** Stereo position per meter sideways. */
    panPerMeter: 0.5,
    /** How much an off-center hit lowers the paddle's pitch (fraction at quality 0). */
    dull: 0.35,
    /** Per contact: pitch (Hz) when soft, its rise (fraction) at fullSpeed (m/s), loudness, decay (s), share of noise. */
    voices: {
      paddle: { freq: 620, pitchUp: 0.7, fullSpeed: 14, gain: 0.9, decay: 0.07, noise: 0.45 },
      ai: { freq: 560, pitchUp: 0.7, fullSpeed: 14, gain: 0.55, decay: 0.07, noise: 0.45 },
      table: { freq: 1050, pitchUp: 0.35, fullSpeed: 5, gain: 0.6, decay: 0.05, noise: 0.25 },
      net: { freq: 240, pitchUp: 0.3, fullSpeed: 8, gain: 0.4, decay: 0.09, noise: 0.85 },
      floor: { freq: 420, pitchUp: 0.3, fullSpeed: 5, gain: 0.3, decay: 0.06, noise: 0.3 },
    },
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

  ai: {
    enabled: true,
    difficulty: 'medium' as Difficulty,
    /** Live-tunable copies of the presets (ai/difficulty.ts). */
    presets: structuredClone(PRESETS),
    seed: 777,
    /** Where the AI waits between shots: centered, ~0.4 m behind its end line. */
    ready: { x: 0, y: 0.2, z: -1.77 },
    /** The ready x leans toward the x the player last hit from (fraction of it). */
    readyBias: 0.3,
    /** Contact depth range: from the level's reach (preset.reach, how close to the net it may come) to ~1 m behind
     *  the end line (zFar). Paddle reach: |x| ≤ xRange, center ≥ minPaddleY over the table. */
    zFar: -2.4,
    xRange: 1.1,
    minPaddleY: 0.04,
    /** Re-predict the incoming ball this often (s) until the shot is solved, and once right after its bounce. */
    replanInterval: 0.05,
    /** Refine the prediction this long before contact (s). */
    refineLead: 0.3,
    /** Lowest ball height (m above the table) the AI will still try to hit. */
    minContactY: 0.1,
    /** Safety factor on the AI's own travel-time estimate when choosing where to hit. */
    reachMargin: 1.1,
    /** Longest stroke (s): a straight, constant-acceleration motion into the contact point… */
    swingTime: 0.2,
    /** …plus a follow-through (s). */
    followTime: 0.1,
    /** Swing limits (higher than positioning limits). */
    maxSwingSpeed: 10,
    maxSwingAccel: 150,
    /** Backswing length (m): a stroke accelerates from rest over this distance (shorter when slow, see swingTime). */
    swingDist: 0.45,
    /** Positioning: desired velocity = distance / posTau (s), then capped. */
    posTau: 0.08,
    /** During the swing: how fast it pulls back onto the swing line (s). */
    catchTau: 0.03,
    /** Cap on the swing-line catch-up speed (m/s), so the swing stays close to plan. */
    maxCatchSpeed: 2.5,
    /** Seconds before contact for the last face re-aim. */
    wristLead: 0.04,
    /** Shot solver: face pitch/yaw search bounds (deg), iterations, success tolerance (m). */
    maxPitchDeg: 45,
    maxYawDeg: 35,
    solveIterations: 6,
    solveTolerance: 0.12,
    /** Unforced error (preset.unforcedError): the face is this far off (deg), open (long) or closed (net). */
    blunderPitchDeg: 12,
    /** Shot choice: block a ball at least this fast (m/s); loop (topspin) backspin above loopBackspin (rad/s).
     *  Smash height and speed ranges per shot type are per difficulty. */
    blockSpeed: 10,
    loopBackspin: 60,
    /** Vertical brush per shot type, as a fraction of the forward swing (+ = topspin). */
    brushBlock: 0.1,
    brushDrive: 0.35,
    brushTopspin: 0.9,
    brushSmash: 0.1,
    brushDrop: -0.4,
    /** Drop shots: only for a ball met at z ≥ dropFromZ (close to the table) and no faster than dropMaxSpeed;
     *  aimed dropDepth past the net, with their own net-clearance and bounce bands (m). */
    dropFromZ: -1.1,
    dropMaxSpeed: 6,
    dropDepth: 0.35,
    dropClearMin: 0.02,
    dropClearMax: 0.15,
    dropBounceMin: 0.08,
    dropBounceMax: 0.3,
    /** Face pitch (deg, + = open) the drop search starts from. */
    dropPitchDeg: 20,
    /** Serving: hold the ball this long (s), then toss. The serve is solved like a shot: paddle speed range (m/s),
     *  vertical brush (fraction of the speed; backspin with serveBackspinShare, else topspin), and a target on the
     *  player's half (depth z, ±spread x). */
    serveDelay: 1,
    serveSpeedMin: 2.5,
    serveSpeedMax: 4.5,
    serveBrush: 0.5,
    serveBackspinShare: 0.6,
    serveDepth: 0.9,
    serveSpread: 0.45,
    /** Safe-shot bands: ball bottom over the net top (m) and bounce peak on the player's half (ball center, m).
     *  Solutions outside are thrown out unless nothing else works. */
    netClearMin: 0.05,
    netClearMax: 0.25,
    bounceMin: 0.15,
    bounceMax: 0.4,
    /** Read and aim errors scale by 1 + speedGain·max(0, |v| − speedRef) + spinGain·|ω|/100 + moveGain·(m moved). */
    errSpeedRef: 6,
    errSpeedGain: 0.08,
    errSpinGain: 0.15,
    errMoveGain: 0.3,
  },

  camera: {
    // Further back than PLAN's ≈(0, 0.9, 2.6) so the paddle's hitting zone (z ≈ 1.5–2) stays on screen.
    position: { x: 0, y: 1.1, z: 3.2 },
    lookAt: { x: 0, y: 0, z: -0.4 },
    fov: 55,
    /** On windows narrower than this (width / height) the view widens, so the table's sides stay visible. */
    minAspect: 1.3,
    /** Extra debug views (the player view above is the game camera). */
    side: { position: { x: 2.8, y: 0.35, z: 0 }, lookAt: { x: 0, y: 0.1, z: 0 } },
    top: { position: { x: 0, y: 3.6, z: 0.01 }, lookAt: { x: 0, y: 0, z: 0 } },
  },

  render: {
    background: 0x0b0e16,
    tableColor: 0x1f5fa8,
    lineColor: 0xffffff,
    netColor: 0xeeeeee,
    /** The hall around the table (render/arena.ts). Kept darker than the table so the ball stays easy to see. */
    arena: {
      /** Court area inside the barriers: half sizes and center (m). */
      court: { halfX: 5.5, halfZ: 6, centerZ: 0.5 },
      matColor: 0x6b2436,
      matLineColor: 0xb9a9ae,
      hallFloorColor: 0x14171f,
      /** Darkness at the edge of the court (0..1). */
      falloff: 0.65,
      accentColor: '#f0468a',
      barrierHeight: 0.75,
      barrierPanel: 2,
      barrierColor: '#16306b',
      barrierTextColor: '#4f69b0',
      stand: {
        rows: 7,
        depth: 0.8,
        rise: 0.3,
        firstRow: 0.35,
        /** Gap between the barriers and the first row (m). */
        gap: 0.9,
        /** Width per seat (m) and share of seats taken. */
        seat: 0.52,
        filled: 0.88,
        color: 0x2a3040,
        /** Crowd brightness, and how much of it the back row loses (0..1). */
        crowdLight: 0.2,
        fade: 0.6,
        shirts: [0xd9485f, 0x4c6ef5, 0xf1f3f5, 0x22b8cf, 0xfab005, 0x7950f2, 0x868e96, 0x343a40, 0x2f9e44],
        skins: [0xf2c9a1, 0xd9a066, 0xa86f3d, 0x7a4a24],
      },
      wall: {
        color: 0x0d111b,
        height: 9,
        boardY: 2.75,
        boardHeight: 0.55,
        boardFrom: '#24105c',
        boardTo: '#8a1f5c',
        boardText: '#f3d9ff',
      },
    },
    trajectoryColor: 0xffd43b,
    paddleBack: 0x1a1a1a,
    paddleOpacity: 0.65,
    aiPaddleFace: 0x2f9e44,
    trailColor: 0x9ad1ff,
    trailFrames: 14,
    /** Ball tint when spinning hard (blended by spin rate up to spinTintAt rad/s). */
    topspinTint: 0xff4d4d,
    backspinTint: 0x4d8dff,
    sidespinTint: 0x4dff88,
    spinTintAt: 150,
    /** Hit-quality colors. */
    quality: { perfect: '#ffd43b', good: '#63e6a0', ok: '#ced4da', weak: '#ff8787' },
  },
};

export type MachineSpin = 'none' | 'top' | 'back' | 'sideL' | 'sideR';
export type Config = typeof config;
