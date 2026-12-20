// The hall around the table: court mat, barriers, stands with a crowd, and a lit
// ring board. Static scenery, instanced so it costs only a few draw calls, and
// kept darker than the table so the ball stays easy to see.
import * as THREE from 'three';
import { config } from '../config';
import { rngNext } from '../math/rng';

const A = config.render.arena;
const FLOOR = config.table.floorY;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function floorPlane(w: number, d: number, y: number, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2;
  m.position.y = FLOOR + y;
  return m;
}

/** Hall floor, the colored court mat with its border line, and darkness closing in around the lit table. */
function createCourt(): THREE.Group {
  const g = new THREE.Group();
  const { halfX, halfZ, centerZ } = A.court;
  const mat = new THREE.MeshStandardMaterial({ color: A.matColor, roughness: 0.95 });
  const line = new THREE.MeshStandardMaterial({ color: A.matLineColor, roughness: 0.95 });
  const hall = floorPlane(60, 60, -0.01, new THREE.MeshStandardMaterial({ color: A.hallFloorColor, roughness: 1 }));
  const border = floorPlane(2 * halfX - 0.5, 2 * halfZ - 0.5, 0.002, line);
  const court = floorPlane(2 * halfX - 0.6, 2 * halfZ - 0.6, 0.004, mat);
  const falloff = canvasTexture(256, 256, (c) => {
    const r = c.createRadialGradient(128, 128, 20, 128, 128, 128);
    r.addColorStop(0, 'rgba(0,0,0,0)');
    r.addColorStop(1, `rgba(0,0,0,${A.falloff})`);
    c.fillStyle = r;
    c.fillRect(0, 0, 256, 256);
  });
  const shade = floorPlane(2 * halfX, 2 * halfZ, 0.006, new THREE.MeshBasicMaterial({ map: falloff, transparent: true, depthWrite: false }));
  for (const m of [border, court, shade]) m.position.z = centerZ;
  hall.receiveShadow = court.receiveShadow = true;
  g.add(hall, border, court, shade);
  return g;
}

/** Barrier panels around the court, with the hall's own lettering. */
function createBarriers(): THREE.Group {
  const g = new THREE.Group();
  const { halfX, halfZ, centerZ } = A.court;
  const h = A.barrierHeight;
  const face = canvasTexture(512, 192, (c) => {
    c.fillStyle = A.barrierColor;
    c.fillRect(0, 0, 512, 192);
    c.fillStyle = A.accentColor;
    c.fillRect(0, 176, 512, 16);
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillRect(0, 0, 5, 192); // seam between panels
    c.fillStyle = A.barrierTextColor;
    c.font = 'italic 900 58px Roboto, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('TABLE TENNIS', 258, 92);
  });
  const wall = (length: number, x: number, z: number, rotY: number) => {
    const map = face.clone();
    map.wrapS = THREE.RepeatWrapping;
    map.repeat.x = Math.round(length / A.barrierPanel);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(length, h), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
    m.position.set(x, FLOOR + h / 2, z);
    m.rotation.y = rotY;
    g.add(m);
  };
  wall(2 * halfX, 0, centerZ - halfZ, 0);
  wall(2 * halfZ, -halfX, centerZ, Math.PI / 2);
  wall(2 * halfZ, halfX, centerZ, -Math.PI / 2);
  return g;
}

/** A block of stepped rows with spectators, facing local +z; its front edge is at z = 0. */
function createStand(length: number, seed: number): THREE.Group {
  const S = A.stand;
  const g = new THREE.Group();
  const steps = new THREE.InstancedMesh(new THREE.BoxGeometry(length, 1, S.depth), new THREE.MeshLambertMaterial({ color: S.color }), S.rows);
  const perRow = Math.floor(length / S.seat);
  const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.26, 2, 8), new THREE.MeshLambertMaterial(), S.rows * perRow);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.105, 8, 6), new THREE.MeshLambertMaterial(), S.rows * perRow);
  const at = new THREE.Matrix4();
  const color = new THREE.Color();
  let rng = seed;
  const u = () => {
    const [x, next] = rngNext(rng);
    rng = next;
    return x;
  };
  const pick = (colors: readonly number[]) => colors[Math.floor(u() * colors.length)];
  let n = 0;
  for (let r = 0; r < S.rows; r++) {
    const top = S.firstRow + r * S.rise;
    const z = -(r + 0.5) * S.depth;
    const dim = S.crowdLight * (1 - (S.fade * r) / S.rows); // further rows fade into the dark
    steps.setMatrixAt(r, at.makeScale(1, top, 1).setPosition(0, FLOOR + top / 2, z));
    for (let i = 0; i < perRow; i++) {
      if (u() > S.filled) continue;
      const x = -length / 2 + (i + 0.5) * S.seat + (u() - 0.5) * 0.12;
      const y = FLOOR + top + 0.3 + (u() - 0.5) * 0.08;
      body.setMatrixAt(n, at.makeTranslation(x, y, z));
      body.setColorAt(n, color.set(pick(S.shirts)).multiplyScalar(dim));
      head.setMatrixAt(n, at.makeTranslation(x + (u() - 0.5) * 0.05, y + 0.4, z + 0.03));
      head.setColorAt(n, color.set(pick(S.skins)).multiplyScalar(dim));
      n++;
    }
  }
  body.count = head.count = n;
  g.add(steps, body, head);
  return g;
}

/** Back wall of the hall with a glowing ring board along it. */
function createWall(length: number): THREE.Group {
  const g = new THREE.Group();
  const W = A.wall;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, W.height), new THREE.MeshBasicMaterial({ color: W.color }));
  wall.position.y = FLOOR + W.height / 2;
  const map = canvasTexture(1024, 64, (c) => {
    const bg = c.createLinearGradient(0, 0, 1024, 0);
    bg.addColorStop(0, W.boardFrom);
    bg.addColorStop(0.5, W.boardTo);
    bg.addColorStop(1, W.boardFrom);
    c.fillStyle = bg;
    c.fillRect(0, 0, 1024, 64);
    c.fillStyle = W.boardText;
    c.font = 'italic 900 33px Roboto, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('TABLE TENNIS ARENA', 256, 34);
    c.fillText('SPIN  ·  SPEED  ·  CONTROL', 768, 34);
  });
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = Math.max(1, Math.round(length / (W.boardHeight * 16)));
  const board = new THREE.Mesh(new THREE.PlaneGeometry(length, W.boardHeight), new THREE.MeshBasicMaterial({ map }));
  board.position.set(0, W.boardY, 0.05);
  g.add(wall, board);
  return g;
}

/** Everything around the table. Nothing here moves or casts shadows. */
export function createArena(): THREE.Group {
  const arena = new THREE.Group();
  const { halfX, halfZ, centerZ } = A.court;
  const S = A.stand;
  const deep = S.gap + S.rows * S.depth;
  /** One side of the hall: a stand and the wall behind it, its front edge at distance `dist`, turned by rotY. */
  const side = (length: number, dist: number, rotY: number, z: number, seed: number) => {
    const g = new THREE.Group();
    const stand = createStand(length, seed);
    stand.position.z = -dist - S.gap;
    const wall = createWall(2 * (Math.max(halfX, halfZ) + deep));
    wall.position.z = -dist - deep;
    g.add(stand, wall);
    g.rotation.y = rotY;
    g.position.z = z;
    arena.add(g);
  };
  side(2 * (halfX + deep), halfZ, 0, centerZ, 11); // the far stand also fills the corners
  side(2 * halfZ, halfX, Math.PI / 2, centerZ, 22);
  side(2 * halfZ, halfX, -Math.PI / 2, centerZ, 33);
  arena.add(createCourt(), createBarriers());
  arena.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return arena;
}
