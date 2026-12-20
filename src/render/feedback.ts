// Hit-quality feedback: a ring that expands from the contact point and a short
// label next to it. Display only.
import * as THREE from 'three';
import { config } from '../config';
import type { Vec3 } from '../math/vec3';
import { gradeOf, type Grade, type HitQuality } from '../game/quality';

const LABEL: Record<Grade, string> = { perfect: 'Perfect!', good: 'Good', ok: 'OK', weak: 'Weak' };

export interface HitFeedback {
  show(p: Vec3, q: HitQuality): void;
  /** Advance the animation by dt seconds. */
  update(dt: number): void;
  clear(): void;
}

export function createHitFeedback(parent: HTMLElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera): HitFeedback {
  const F = config.feedback;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1, 40),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
  );
  ring.renderOrder = 3;
  ring.material.opacity = 0; // drawn (invisibly) from the start, so its shader is ready before the first hit
  scene.add(ring);
  const label = document.createElement('div');
  label.className = 'hit-label';
  label.hidden = true;
  parent.appendChild(label);

  let age = Infinity; // s since the last hit shown; Infinity = nothing showing
  const at = new THREE.Vector3();
  const clear = () => {
    age = Infinity;
    ring.material.opacity = 0;
    label.hidden = true;
  };
  return {
    clear,
    show(p, q) {
      if (!F.enabled) return;
      const grade = gradeOf(q.score, F);
      const color = config.render.quality[grade];
      age = 0;
      ring.position.set(p.x, p.y, p.z);
      ring.quaternion.copy(camera.quaternion);
      ring.material.color.set(color);
      at.set(p.x, p.y, p.z).project(camera);
      label.textContent = q.why ? `${LABEL[grade]} · ${q.why}` : LABEL[grade];
      label.style.color = color;
      label.style.left = `${((at.x + 1) / 2) * 100}%`;
      label.style.top = `${((1 - at.y) / 2) * 100}%`;
      label.hidden = false;
    },
    update(dt) {
      if (age === Infinity) return;
      age += dt;
      if (age >= F.labelTime) return clear();
      const k = Math.min(1, age / F.ringTime);
      ring.scale.setScalar(F.ringFrom + (F.ringTo - F.ringFrom) * k);
      ring.material.opacity = 1 - k;
      label.style.opacity = String(Math.min(1, 2 * (1 - age / F.labelTime)));
    },
  };
}
