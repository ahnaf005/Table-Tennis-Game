import * as THREE from 'three';
import { config } from '../config';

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

export function createFloor(): THREE.Mesh {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: R.floorColor, roughness: 0.9 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = T.floorY;
  floor.receiveShadow = true;
  return floor;
}

export function createBall(): THREE.Mesh {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(config.ball.radius, 24, 16),
    new THREE.MeshStandardMaterial({ color: R.ballColor, roughness: 0.4 }),
  );
  ball.castShadow = true;
  return ball;
}
