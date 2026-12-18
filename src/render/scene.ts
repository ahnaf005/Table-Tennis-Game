import * as THREE from 'three';
import { config } from '../config';

export interface SceneContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}

export type CameraView = 'player' | 'side' | 'top';

export function setCameraView(camera: THREE.PerspectiveCamera, view: CameraView) {
  const { position: p, lookAt: l } = view === 'player' ? config.camera : config.camera[view];
  camera.position.set(p.x, p.y, p.z);
  camera.lookAt(l.x, l.y, l.z);
}

export function createScene(container: HTMLElement): SceneContext {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(config.render.background);

  const camera = new THREE.PerspectiveCamera(config.camera.fov, 1, 0.05, 50);
  setCameraView(camera, 'player');

  scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.2));

  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1.5, 4, 1.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const s = key.shadow.camera;
  s.left = -2.5;
  s.right = 2.5;
  s.top = 2.5;
  s.bottom = -2.5;
  s.near = 0.5;
  s.far = 10;
  scene.add(key);

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  return { renderer, scene, camera };
}
