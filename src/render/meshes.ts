import * as THREE from 'three';
import { config } from '../config';
import type { BallStyle, PaddleStyle } from '../game/gear';

const { table: T, net: N, render: R } = config;

function box(w: number, h: number, d: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.6 }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createTable(): THREE.Group {
  const group = new THREE.Group();

  // Top: its upper face sits at y = 0.
  const top = box(T.width, T.thickness, T.length, R.tableColor);
  top.position.y = -T.thickness / 2;
  group.add(top);

  // White lines: side lines, end lines, center line (slightly above the surface).
  const lineY = 0.0005;
  const lw = T.lineWidth;
  const line = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ color: R.lineColor, roughness: 0.6 }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, lineY, z);
    m.receiveShadow = true;
    group.add(m);
  };
  line(lw, T.length, -T.width / 2 + lw / 2, 0);
  line(lw, T.length, T.width / 2 - lw / 2, 0);
  line(T.width, lw, 0, -T.length / 2 + lw / 2);
  line(T.width, lw, 0, T.length / 2 - lw / 2);
  line(lw / 2, T.length, 0, 0);

  // Legs.
  const legH = -T.floorY - T.thickness;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = box(0.05, legH, 0.05, 0x222222);
      leg.position.set(
        sx * (T.width / 2 - T.legInset),
        T.floorY + legH / 2,
        sz * (T.length / 2 - T.legInset),
      );
      group.add(leg);
    }
  }
  return group;
}

export function createNet(): THREE.Group {
  const group = new THREE.Group();
  const span = T.width + 2 * N.overhang;

  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(span, N.height, N.thickness),
    new THREE.MeshStandardMaterial({
      color: R.netColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    }),
  );
  mesh.position.y = N.height / 2;
  mesh.castShadow = true;
  group.add(mesh);

  const tape = box(span, 0.012, N.thickness * 1.5, 0xffffff);
  tape.position.y = N.height - 0.006;
  group.add(tape);

  for (const sx of [-1, 1]) {
    const post = box(0.02, N.height, 0.02, 0x333333);
    post.position.set((sx * span) / 2, N.height / 2, 0);
    group.add(post);
  }
  return group;
}

/** Paint a ball's look (equirectangular), with marks that make its rotation visible. */
function paintBall(canvas: HTMLCanvasElement, s: BallStyle) {
  const g = canvas.getContext('2d')!;
  g.fillStyle = s.base;
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = s.mark;
  if (s.pattern === 'halves') g.fillRect(0, 0, 64, 64);
  else if (s.pattern === 'stripes') for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 14, 64);
  else {
    g.fillRect(0, 28, 128, 8); // band around the equator
    g.beginPath();
    g.arc(32, 14, 7, 0, Math.PI * 2); // logo dot
    g.fill();
  }
}

export type BallMesh = THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;

export function createBall(style: BallStyle): BallMesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(config.ball.radius, 24, 16),
    new THREE.MeshStandardMaterial({ map, roughness: 0.4 }),
  );
  ball.castShadow = true;
  setBallStyle(ball, style);
  return ball;
}

/** Repaint a ball made by createBall. */
export function setBallStyle(ball: BallMesh, style: BallStyle) {
  const map = ball.material.map!;
  paintBall(map.image as HTMLCanvasElement, style);
  map.needsUpdate = true;
  ball.userData.glow = style.glow;
}

/** Polyline with a fixed vertex budget; update with setLinePoints. */
export function createTrajectoryLine(maxPoints: number): THREE.Line {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPoints * 3), 3));
  geom.setDrawRange(0, 0);
  const line = new THREE.Line(
    geom,
    new THREE.LineBasicMaterial({ color: R.trajectoryColor, transparent: true, opacity: 0.8 }),
  );
  line.frustumCulled = false;
  return line;
}

export function setLinePoints(line: THREE.Line, pts: readonly { x: number; y: number; z: number }[]) {
  const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  const n = Math.min(pts.length, attr.count);
  for (let i = 0; i < n; i++) attr.setXYZ(i, pts[i].x, pts[i].y, pts[i].z);
  attr.needsUpdate = true;
  line.geometry.setDrawRange(0, n);
}

export interface PaddleLook {
  /** Rubber color on the side the face normal points to, and on the other side. */
  normalSide: number;
  otherSide: number;
  wood: number;
  opacity: number;
}

/** The player's paddle: see-through, its colored side toward the camera. */
export const playerPaddleLook = (s: PaddleStyle): PaddleLook => ({
  normalSide: s.face,
  otherSide: s.back,
  wood: s.wood,
  opacity: R.paddleOpacity,
});

/** Paddle: a blade whose local +z axis is the face normal (toward the opponent). */
export function createPaddle(look: PaddleLook): THREE.Group {
  const { radius: r, thickness: t } = config.paddle;
  const group = new THREE.Group();
  const mat = (color: number) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.7,
      transparent: true,
      opacity: look.opacity,
      depthWrite: look.opacity >= 1,
    });
  const face = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mat(look.normalSide));
  face.position.z = t / 2;
  const back = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mat(look.otherSide));
  back.position.z = -t / 2;
  back.rotation.y = Math.PI;
  const edge = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, 40, 1, true), mat(look.wood));
  edge.rotation.x = Math.PI / 2;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.1, 0.022), edge.material);
  handle.position.y = -r - 0.045;
  group.userData.mats = { normalSide: face.material, otherSide: back.material, wood: edge.material };
  group.add(face, back, edge, handle);
  group.renderOrder = 2; // draw after the ball so the ball shows through
  return group;
}

/** Recolor a paddle made by createPaddle. */
export function setPaddleLook(paddle: THREE.Group, look: PaddleLook) {
  const mats = paddle.userData.mats as Record<'normalSide' | 'otherSide' | 'wood', THREE.MeshStandardMaterial>;
  for (const k of ['normalSide', 'otherSide', 'wood'] as const) mats[k].color.set(look[k]);
}

const UP = new THREE.Vector3(0, 1, 0);
const bx = new THREE.Vector3();
const by = new THREE.Vector3();
const bz = new THREE.Vector3();
const basis = new THREE.Matrix4();

/** Orient the paddle: local +z = face normal, local +y as close to world up as possible (handle down). */
export function setPaddlePose(paddle: THREE.Object3D, p: Vec3Like, n: Vec3Like) {
  paddle.position.set(p.x, p.y, p.z);
  bz.set(n.x, n.y, n.z);
  bx.crossVectors(UP, bz).normalize();
  by.crossVectors(bz, bx);
  paddle.quaternion.setFromRotationMatrix(basis.makeBasis(bx, by, bz));
}

type Vec3Like = { x: number; y: number; z: number };

/** Fading polyline of recent paddle positions. */
export function createTrail(frames: number): THREE.Line {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(frames * 3), 3));
  const colors = new Float32Array(frames * 3);
  const c = new THREE.Color(R.trailColor);
  const bg = new THREE.Color(R.background);
  for (let i = 0; i < frames; i++) {
    const k = i / (frames - 1); // 0 = oldest
    const mix = bg.clone().lerp(c, k);
    colors.set([mix.r, mix.g, mix.b], i * 3);
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setDrawRange(0, 0);
  const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ vertexColors: true }));
  line.frustumCulled = false;
  return line;
}

/** Push the newest point (oldest drops off). */
export function pushTrail(trail: THREE.Line, p: Vec3Like, count: { n: number }) {
  const attr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  const max = attr.count;
  if (count.n < max) count.n++;
  arr.copyWithin(0, 3); // shift left
  arr.set([p.x, p.y, p.z], (max - 1) * 3);
  attr.needsUpdate = true;
  // Draw only the filled tail.
  trail.geometry.setDrawRange(max - count.n, count.n);
}

/** Soft round shadow drawn on the table (or floor) under the ball. */
export function createBlobShadow(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** Place the blob under the ball: on the table if over it, else on the floor. */
export function setBlobShadow(shadow: THREE.Mesh, ball: Vec3Like) {
  const T = config.table;
  const overTable = Math.abs(ball.x) <= T.width / 2 && Math.abs(ball.z) <= T.length / 2 && ball.y >= 0;
  const surfaceY = overTable ? 0 : T.floorY;
  const h = Math.max(0, ball.y - surfaceY);
  const size = config.ball.radius * 2.4 * (1 + h * 1.5);
  shadow.position.set(ball.x, surfaceY + 0.0015, ball.z);
  shadow.scale.set(size, size, 1);
  (shadow.material as THREE.MeshBasicMaterial).opacity = 1 / (1 + h * 4);
}

const white = new THREE.Color(0xffffff);
const tints = {
  top: new THREE.Color(R.topspinTint),
  back: new THREE.Color(R.backspinTint),
  side: new THREE.Color(R.sidespinTint),
};

/** Tint the ball by its spin: red topspin, blue backspin, green side; strength by rate. */
export function setBallTint(ball: BallMesh, topspin: number, side: number) {
  const mat = ball.material;
  const k = (x: number) => Math.min(1, Math.abs(x) / R.spinTintAt);
  const top = Math.abs(topspin) >= Math.abs(side);
  const tint = !top ? tints.side : topspin > 0 ? tints.top : tints.back;
  const strength = k(top ? topspin : side);
  mat.color.copy(white).lerp(tint, 0.75 * strength);
  mat.emissive.copy(tint).multiplyScalar((ball.userData.glow as number) * strength);
}
