/*
 * Frstborn garage: the 3D showroom.
 * Shows the player's Steel Fighter in 3D in place of the drawn picture: drag to turn, pinch or scroll to zoom,
 * a slow spin when nobody touches it. Paint and part choices change the 3D robot (colour, arm and leg length,
 * body width, head size). Saves and the design file are untouched: this only reads SF.garageDesign().
 * No WebGL, or the model can't load: the drawn picture simply stays.
 */
import { THREE, loadBestTemplate, loadEnvironment, Robot3D } from '../lib/sf3d.js';
import { OrbitControls } from '../lib/three-0.170.0/OrbitControls.js';
import { RoomEnvironment } from '../lib/three-0.170.0/RoomEnvironment.js';

const SF = window.SF = window.SF || {};
const MODEL_URLS = ['../assets/3d/steel-fighter-kit.glb', '../assets/3d/steel-fighter-v4-anim.glb', '../assets/3d/steel-fighter-v4-game.glb'];

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

function partsFor(design) {
  const P = SF.PARTS || {};
  const d = design && design.parts ? design.parts : {};
  function find(list, id) { return (list || []).find(function (p) { return p.id === id; }) || null; }
  return { head: find(P.heads, d.head), body: find(P.bodies, d.body), arms: find(P.arms, d.arms), legs: find(P.legs, d.legs) };
}

function start(gltf) {
  const svg = document.getElementById('robot-view');
  if (!svg || typeof SF.garageDesign !== 'function') return;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const canvas = renderer.domElement;
  canvas.className = 'robot-view robot-view-3d';
  canvas.width = 400;
  canvas.height = 520;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Your Steel Fighter in 3D. Drag to turn it, pinch or scroll to zoom. Arrow keys turn it too.');

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 1.0;
  pmrem.dispose();
  // the real HDRI for metal reflections (Poly Haven "Crossfit Gym", CC0); the room above is the fallback
  loadEnvironment(renderer, '../assets/3d/env/crossfit_gym_1k.hdr').then(function (tex) {
    if (!tex) return;
    scene.environment = tex;
    scene.environmentIntensity = 0.8;
  });

  // studio lights: key, fill, a coloured rim from behind, soft sky
  scene.add(new THREE.HemisphereLight('#c8d6f0', '#2a2018', 1.0));
  const key = new THREE.DirectionalLight('#fff3e0', 3.2);
  key.position.set(2.2, 4.5, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -1.6; key.shadow.camera.right = 1.6;
  key.shadow.camera.top = 2.6; key.shadow.camera.bottom = -0.4;
  key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  key.shadow.normalBias = 0.02;
  const fill = new THREE.DirectionalLight('#cfe0ff', 1.2);
  fill.position.set(-3, 2, 2);
  const rim = new THREE.SpotLight('#a586ff', 40, 10, 0.7, 0.6, 1.5);
  rim.position.set(-1.2, 3.2, -2.8);
  rim.target.position.set(0, 1, 0);
  scene.add(key, fill, rim, rim.target);

  // turntable floor: a catcher for the shadow plus a soft glow ring
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.5, 48), new THREE.ShadowMaterial({ opacity: 0.45 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const ringMat = new THREE.MeshBasicMaterial({ color: '#7c4dff', transparent: true, opacity: 0.6 });
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.82, 0.88, 64), ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.004;
  scene.add(floor, ringMesh);

  const camera = new THREE.PerspectiveCamera(34, 200 / 260, 0.1, 30);
  camera.position.set(1.3, 1.45, 3.75);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.95, 0);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.0;
  controls.maxDistance = 6;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.62;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.4;
  controls.listenToKeyEvents(canvas);
  controls.keyRotateSpeed = 1.5;
  let idleTimer = 0;
  controls.addEventListener('start', function () { controls.autoRotate = false; clearTimeout(idleTimer); });
  controls.addEventListener('end', function () {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { controls.autoRotate = true; }, 5000);
  });
  controls.update();

  const robot = new Robot3D(gltf);
  scene.add(robot.root);
  let lastKey = '';

  function applyDesign() {
    const d = SF.garageDesign();
    if (!d) return;
    const paint = d.paint || {};
    const parts = d.parts || {};
    const keyNow = JSON.stringify([paint, parts, d.look || null]);
    if (keyNow === lastKey) return;
    lastKey = keyNow;
    const P = partsFor(d);
    robot.setParts(P);
    robot.applyLook(d, P);
    // the floor ring and rim stay in the UI accent (Orbit Violet); the glow colour shows in the robot's eyes
  }
  applyDesign();
  window.addEventListener('sf:design', applyDesign);

  // swap the drawn picture for the 3D one (same place, same size rules)
  svg.parentNode.insertBefore(canvas, svg.nextSibling);
  svg.setAttribute('hidden', '');
  svg.setAttribute('aria-hidden', 'true');

  function size() {
    const w = canvas.clientWidth || 200;
    const h = canvas.clientHeight || 260;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  size();
  if (window.ResizeObserver) new ResizeObserver(size).observe(canvas);
  else window.addEventListener('resize', size);

  // draw only while it's on screen and the tab is visible
  let visible = true;
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; }).observe(canvas);
  }
  const clock = new THREE.Clock();
  let t = 0;
  function frame() {
    const dt = Math.min(0.1, clock.getDelta());
    if (visible && document.visibilityState !== 'hidden') {
      t += dt;
      controls.update(dt);
      robot.poseShowroom(t, dt);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

if (webglOK()) {
  loadBestTemplate(MODEL_URLS).then(function (gltf) {
    try { start(gltf); } catch (e) { /* keep the drawn robot */ }
  }).catch(function () { /* keep the drawn robot */ });
}
