/*
 * FightTgthr arena: the 3D ring (three.js, self-hosted in ../lib).
 * Draws only. The fight itself is still engine.js; fight-ui.js feeds this the engine state every frame.
 * SF.arena.stage3d = { isReady, start(wrap, opts), render(st, dt, paused), onEvent(e, st), stop(), setEnabled }
 * If WebGL is missing, the model can't load, or 3D is switched off, isReady() stays false and the SVG ring is used.
 */
import { THREE, loadBestTemplate, Robot3D } from '../lib/sf3d.js';
import { RoomEnvironment } from '../lib/three-0.170.0/RoomEnvironment.js';

const SF = window.SF = window.SF || {};
const arena = SF.arena = SF.arena || {};

const MODEL_URLS = ['../assets/3d/steel-fighter-v4-game.glb'];
const PX = 0.005;                       // engine px -> metres
const RING_HALF = 2.55;                 // ropes
const ROBOT_SCALE = 0.95;
const MOVE_REACH = { jab: 150, hook: 120, uppercut: 100 };
const PREF_KEY = 'fighttgthr-3d';
const MAX_SPARKS = 160;

function wx(px) { return (px - 500) * PX; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function prefOn() {
  try { return localStorage.getItem(PREF_KEY) !== 'off'; } catch (e) { return true; }
}

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

let template = null;
let failed = false;
let enabled = prefOn();
let stage = null;        // the scene, built once
let fight = null;        // the current fight's 3D bits

function load() {
  if (template || failed || !webglOK()) { if (!webglOK()) failed = true; return; }
  loadBestTemplate(MODEL_URLS).then(function (g) { template = g; }).catch(function () { failed = true; });
}

/* ---------- the scene (built once) ---------- */

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(512, 512, 80, 512, 512, 720);
  grd.addColorStop(0, '#3a4256');
  grd.addColorStop(1, '#232838');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1024, 1024);
  // canvas weave
  g.globalAlpha = 0.05;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 1024; i += 6) { g.fillRect(i, 0, 2, 1024); g.fillRect(0, i, 1024, 2); }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 10;
  g.strokeRect(40, 40, 944, 944);
  g.beginPath();
  g.arc(512, 512, 190, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(46,230,197,0.35)';
  g.lineWidth = 12;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.font = '900 92px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FIGHTTGTHR', 512, 512);
  // scuffs
  g.globalAlpha = 0.07;
  g.fillStyle = '#000000';
  for (let i = 0; i < 60; i++) {
    g.beginPath();
    g.ellipse(200 + Math.random() * 624, 200 + Math.random() * 624, 10 + Math.random() * 40, 4 + Math.random() * 12, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.className = 'ring3d';
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0c12');
  scene.fog = new THREE.Fog('#0a0c12', 9, 22);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 1.0;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);

  // lights
  scene.add(new THREE.HemisphereLight('#b8c8e8', '#3a2c22', 1.1));
  const key = new THREE.SpotLight('#fff4e6', 420, 18, 0.62, 0.55, 1.6);
  key.position.set(0.6, 7.5, 2.2);
  key.target.position.set(0, 0.8, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 3;
  key.shadow.camera.far = 12;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const rimRed = new THREE.PointLight('#ff4d4d', 30, 9, 1.6);
  rimRed.position.set(-3.2, 2.6, -2.6);
  const rimBlue = new THREE.PointLight('#3d9bff', 30, 9, 1.6);
  rimBlue.position.set(3.2, 2.6, -2.6);
  const fill = new THREE.DirectionalLight('#cfe0ff', 1.6);
  fill.position.set(-2, 3, 6);
  scene.add(rimRed, rimBlue, fill);
  const flash = new THREE.PointLight('#ffd27a', 0, 3.5, 2);
  scene.add(flash);

  // ring
  const ring = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(RING_HALF * 2 + 0.5, 0.6, RING_HALF * 2 + 0.5),
    [
      new THREE.MeshStandardMaterial({ color: '#1a1d27', roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: '#1a1d27', roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.88, metalness: 0 }),
      new THREE.MeshStandardMaterial({ color: '#111', roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: '#c2412d', roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: '#1a1d27', roughness: 0.8 })
    ]);
  floor.position.y = -0.3;
  floor.receiveShadow = true;
  ring.add(floor);

  const postMat = new THREE.MeshStandardMaterial({ color: '#c9ced8', metalness: 0.9, roughness: 0.3 });
  const padMat = {
    red: new THREE.MeshStandardMaterial({ color: '#d93636', roughness: 0.55 }),
    blue: new THREE.MeshStandardMaterial({ color: '#2f7fe0', roughness: 0.55 }),
    white: new THREE.MeshStandardMaterial({ color: '#e8e8ee', roughness: 0.6 })
  };
  const corners = [[-1, -1, 'red'], [1, -1, 'blue'], [-1, 1, 'white'], [1, 1, 'white']];
  const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.55, 12);
  const padGeo = new THREE.BoxGeometry(0.2, 1.05, 0.2);
  corners.forEach(function (c) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(c[0] * RING_HALF, 0.78, c[1] * RING_HALF);
    post.castShadow = true;
    const pad = new THREE.Mesh(padGeo, padMat[c[2]]);
    pad.position.set(c[0] * (RING_HALF - 0.08), 0.85, c[1] * (RING_HALF - 0.08));
    pad.rotation.y = Math.PI / 4;
    ring.add(post, pad);
  });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#f2f2f5', roughness: 0.45 });
  const ropeMatHot = new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.45, emissive: '#ff7a1a', emissiveIntensity: 0.15 });
  [0.45, 0.85, 1.25].forEach(function (y, i) {
    const len = RING_HALF * 2;
    const geo = new THREE.CylinderGeometry(0.022, 0.022, len, 8);
    const mat = i === 1 ? ropeMatHot : ropeMat;
    [[0, -1], [-1, 0], [1, 0]].forEach(function (d) {      // no front ropes: they'd cross the camera
      const rope = new THREE.Mesh(geo, mat);
      rope.position.set(d[0] * RING_HALF, y, d[1] * RING_HALF);
      if (d[0] === 0) rope.rotation.z = Math.PI / 2; else rope.rotation.x = Math.PI / 2;
      rope.castShadow = i === 2;
      ring.add(rope);
    });
  });
  scene.add(ring);

  // the hall: dark floor, a crowd of simple shapes, a light rig above
  const hall = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#0d0f15', roughness: 1 }));
  hall.rotation.x = -Math.PI / 2;
  hall.position.y = -0.6;
  scene.add(hall);
  const crowdGeo = new THREE.CapsuleGeometry(0.2, 0.45, 2, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
  const N = 260;
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, N);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  const palette = ['#2a2f3d', '#3a3f4f', '#4a3d36', '#2f3a3a', '#3d2f3a', '#545a6b'];
  let n = 0;
  for (let row = 0; row < 4 && n < N; row++) {
    const r = 4.6 + row * 0.9;
    const count = Math.floor(2 * Math.PI * r / 0.62);
    for (let i = 0; i < count && n < N; i++) {
      const a = (i / count) * Math.PI * 2 + row * 0.2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z > 3.2 && Math.abs(x) < 4.5) continue;            // leave the camera side open
      m.makeTranslation(x + (Math.random() - 0.5) * 0.2, -0.3 + row * 0.35 + Math.random() * 0.08, z);
      crowd.setMatrixAt(n, m);
      crowd.setColorAt(n, col.set(palette[(Math.random() * palette.length) | 0]));
      n++;
    }
  }
  crowd.count = n;
  scene.add(crowd);
  const truss = new THREE.Group();
  const panelMat = new THREE.MeshBasicMaterial({ color: '#fff2d6' });
  const barMat = new THREE.MeshStandardMaterial({ color: '#20242e', metalness: 0.6, roughness: 0.5 });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(7, 0.12, 0.12), barMat);
  [-2.2, 2.2].forEach(function (z) {
    const b = bar.clone();
    b.position.set(0, 6.4, z);
    truss.add(b);
    for (let i = -3; i <= 3; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 0.2), panelMat);
      p.position.set(i * 1, 6.32, z);
      truss.add(p);
    }
  });
  scene.add(truss);

  // sparks
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkCol = new Float32Array(MAX_SPARKS * 3);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 0.07, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const sparkPts = new THREE.Points(sparkGeo, sparkMat);
  sparkPts.frustumCulled = false;
  scene.add(sparkPts);
  const sparks = [];
  for (let i = 0; i < MAX_SPARKS; i++) sparks.push({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color() });

  return {
    renderer: renderer, scene: scene, camera: camera, key: key, flash: flash,
    sparks: sparks, sparkGeo: sparkGeo, sparkPts: sparkPts,
    cam: { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 1, 0), shake: 0 },
    perf: { acc: 0, frames: 0, level: 0 }
  };
}

/* ---------- the punching bag (practice) ---------- */

function makeBag() {
  const pivot = new THREE.Group();
  pivot.position.y = 3.3;
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 6),
    new THREE.MeshStandardMaterial({ color: '#9aa0aa', metalness: 1, roughness: 0.3 }));
  chain.position.y = -0.5;
  const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.28, 1.35, 20),
    new THREE.MeshStandardMaterial({ color: '#7a1f1f', roughness: 0.55, metalness: 0.05 }));
  bag.position.y = -1.7;
  bag.castShadow = true;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.12, 20),
    new THREE.MeshStandardMaterial({ color: '#f2f2f5', roughness: 0.5 }));
  band.position.y = -1.4;
  pivot.add(chain, bag, band);
  const root = new THREE.Group();
  root.add(pivot);
  return { root: root, pivot: pivot, swing: 0, swingV: 0, isBag: true };
}

/* ---------- robots for one fight ---------- */

function partsFor(design) {
  const P = SF.PARTS || {};
  const d = design && design.parts ? design.parts : {};
  function find(list, id) { return (list || []).find(function (p) { return p.id === id; }) || null; }
  return { head: find(P.heads, d.head), body: find(P.bodies, d.body), arms: find(P.arms, d.arms), legs: find(P.legs, d.legs) };
}

function makeFighter(entry, side) {
  if (entry.dummy || !entry.design) return makeBag();
  const r = new Robot3D(template);
  r.setScale(ROBOT_SCALE);
  r.setParts(partsFor(entry.design));
  const paint = entry.design.paint || {};
  r.setPaint(paint.main || (side === 'red' ? '#ff7a1a' : '#5c8fd6'), paint.glow);
  r.root.rotation.y = side === 'red' ? Math.PI / 2 : -Math.PI / 2;
  return r;
}

/* ---------- effects ---------- */

function burst(at, dir, blocked, big) {
  const s = stage;
  const n = blocked ? 10 : big ? 34 : 20;
  const cols = blocked ? ['#cfeaff', '#7fd8ff', '#2ee6c5'] : ['#ffe08a', '#ffb020', '#ff7a1a', '#fff6d0'];
  let made = 0;
  for (let i = 0; i < s.sparks.length && made < n; i++) {
    const p = s.sparks[i];
    if (p.life > 0) continue;
    p.p.copy(at);
    const sp = (blocked ? 2 : 3.5) + Math.random() * (big ? 5 : 3);
    p.v.set(dir * (0.4 + Math.random()) * sp * 0.6, (Math.random() - 0.2) * sp * 0.7, (Math.random() - 0.5) * sp * 0.8);
    p.max = p.life = 0.18 + Math.random() * 0.32;
    p.c.set(cols[made % cols.length]);
    made++;
  }
  s.flash.position.copy(at);
  s.flash.color.set(blocked ? '#9fdcff' : '#ffc46b');
  s.flash.intensity = blocked ? 6 : big ? 26 : 14;
}

function updateSparks(dt) {
  const s = stage;
  const pos = s.sparkGeo.attributes.position.array;
  const colr = s.sparkGeo.attributes.color.array;
  for (let i = 0; i < s.sparks.length; i++) {
    const p = s.sparks[i];
    if (p.life > 0) {
      p.life -= dt;
      p.v.y -= 9 * dt;
      p.v.multiplyScalar(1 - 2.5 * dt);
      p.p.addScaledVector(p.v, dt);
    }
    const a = Math.max(0, p.life / p.max);
    pos[i * 3] = p.p.x; pos[i * 3 + 1] = p.life > 0 ? p.p.y : -50; pos[i * 3 + 2] = p.p.z;
    colr[i * 3] = p.c.r * a; colr[i * 3 + 1] = p.c.g * a; colr[i * 3 + 2] = p.c.b * a;
  }
  s.sparkGeo.attributes.position.needsUpdate = true;
  s.sparkGeo.attributes.color.needsUpdate = true;
  s.flash.intensity = Math.max(0, s.flash.intensity - dt * 120);
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function popup(text, worldPos, kind) {
  if (!fight) return;
  const el = document.createElement('span');
  el.className = 'pop3d' + (kind ? ' pop3d-' + kind : '');
  el.textContent = text;
  fight.wrap.appendChild(el);
  fight.popups.push({ el: el, pos: worldPos.clone(), life: 0.9, max: 0.9 });
}

function updatePopups(dt) {
  const w = fight.size.w;
  const h = fight.size.h;
  fight.popups = fight.popups.filter(function (p) {
    p.life -= dt;
    if (p.life <= 0) { p.el.remove(); return false; }
    p.pos.y += dt * 0.6;
    tmpV.copy(p.pos).project(stage.camera);
    const x = (tmpV.x * 0.5 + 0.5) * w;
    const y = (-tmpV.y * 0.5 + 0.5) * h;
    p.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)';
    p.el.style.opacity = String(Math.min(1, p.life / 0.3));
    return true;
  });
}

/* ---------- camera ---------- */

function updateCamera(st, dt, t) {
  const s = stage;
  const cam = s.camera;
  const aspect = fight.size.w / Math.max(1, fight.size.h);
  const rx = wx(st.red.x);
  const bx = wx(st.blue.x);
  let mx = (rx + bx) / 2;
  const sep = Math.abs(bx - rx);
  const vfov = THREE.MathUtils.degToRad(cam.fov);
  const hHalf = Math.atan(Math.tan(vfov / 2) * aspect);
  const needHalfW = sep / 2 + 0.8;
  let dist = needHalfW / Math.tan(hHalf);
  dist = Math.max(dist, 1.25 / Math.tan(vfov / 2));          // keep the full robot height in view
  dist = clamp(dist, 3.2, 11);
  let lookY = 1.0;
  let height = 1.35 + dist * 0.08;
  let sway = Math.sin(t * 0.23) * 0.5;
  // moments: a knockdown pulls in on the fallen robot; the end orbits the winner
  const result = st.result;
  if (st.phase === 'count' || (result && result.method === 'ko')) {
    const downSide = st.red.action === 'down' ? 'red' : st.blue.action === 'down' ? 'blue' : null;
    if (downSide) {
      mx = mx * 0.4 + wx(st[downSide].x) * 0.6;
      dist = Math.max(3.4, dist * 0.75);
      lookY = 0.7;
      height = 2.6;
    }
  }
  if (result && result.winner) {
    fight.endT += dt;
    const wxp = wx(st[result.winner].x);
    const a = fight.endT * 0.35;
    const target = tmpV.set(wxp + Math.sin(a) * 3.6, 1.8, Math.cos(a) * 3.6);
    s.cam.pos.lerp(target, 1 - Math.exp(-dt * 2));
    s.cam.look.lerp(tmpV2.set(wxp, 1.2, 0), 1 - Math.exp(-dt * 3));
  } else {
    const target = tmpV.set(mx + sway, height, dist);
    const k = 1 - Math.exp(-dt * 3.2);
    s.cam.pos.lerp(target, k);
    s.cam.look.lerp(tmpV2.set(mx, lookY, 0), 1 - Math.exp(-dt * 5));
  }
  s.cam.shake = Math.max(0, s.cam.shake - dt * 1.6);
  const sh = s.cam.shake * s.cam.shake;
  cam.position.copy(s.cam.pos);
  cam.position.x += (Math.random() - 0.5) * sh * 0.5;
  cam.position.y += (Math.random() - 0.5) * sh * 0.5;
  cam.lookAt(s.cam.look);
  cam.rotation.z += (Math.random() - 0.5) * sh * 0.05;
}

/* ---------- adaptive quality: keep 30+ fps ---------- */

function watchSpeed(dt) {
  const p = stage.perf;
  p.acc += dt;
  p.frames += 1;
  if (p.acc < 2) return;
  const fps = p.frames / p.acc;
  p.acc = 0;
  p.frames = 0;
  if (fps < 32 && p.level < 2) {
    p.level += 1;
    const r = stage.renderer;
    if (p.level === 1) r.setPixelRatio(1);
    if (p.level === 2) { r.shadowMap.type = THREE.BasicShadowMap; stage.key.shadow.mapSize.set(512, 512); stage.key.shadow.map && stage.key.shadow.map.dispose(); stage.key.shadow.map = null; r.setPixelRatio(0.8); }
    measure();
  }
}

function measure() {
  if (!fight) return;
  const w = fight.wrap.clientWidth || 1;
  const h = fight.wrap.clientHeight || 1;
  fight.size = { w: w, h: h };
  stage.renderer.setSize(w, h, false);
  stage.camera.aspect = w / h;
  stage.camera.fov = w / h < 1 ? 50 : 38;   // a wider lens on a tall phone screen
  stage.camera.updateProjectionMatrix();
}

/* ---------- public ---------- */

function isReady() { return enabled && !!template && !failed; }

function start(wrap, opts) {
  if (!isReady()) return false;
  try {
    if (!stage) stage = buildStage();
  } catch (e) {
    failed = true;
    return false;
  }
  stop();
  fight = {
    wrap: wrap, opts: opts, popups: [], size: { w: 1, h: 1 }, t: 0, endT: 0, lastX: {}, hitStop: 0,
    red: makeFighter(opts.red, 'red'),
    blue: makeFighter(opts.blue, 'blue')
  };
  stage.scene.add(fight.red.root, fight.blue.root);
  wrap.insertBefore(stage.renderer.domElement, wrap.firstChild);
  wrap.classList.add('is-3d');
  stage.cam.pos.set(0, 2.2, 8);
  stage.cam.look.set(0, 1, 0);
  stage.cam.shake = 0;
  measure();
  window.addEventListener('resize', measure);
  return true;
}

function poseOne(node, f, st, side, dt) {
  const x = wx(f.x);
  if (node.isBag) {
    node.root.position.set(x, 0, 0);
    node.swingV += -node.swing * 40 * dt;
    node.swingV *= 1 - 1.8 * dt;
    node.swing += node.swingV * dt;
    node.pivot.rotation.z = node.swing;
    return;
  }
  node.root.position.set(x, 0, 0);
  const last = fight.lastX[side];
  fight.lastX[side] = f.x;
  const moving = last === undefined || dt <= 0 ? 0 : clamp(Math.abs(f.x - last) / (dt * 200), 0, 1);
  const other = st[side === 'red' ? 'blue' : 'red'];
  const centers = Math.abs(other.x - f.x) * PX;
  let reachNeed = 0;
  if (f.move && MOVE_REACH[f.move]) reachNeed = Math.min(centers - 1.0, MOVE_REACH[f.move] * PX - 0.3);
  const win = !!(st.result && st.result.winner === side);
  node.poseFight(f, { dt: dt, t: fight.t, moving: moving, reachNeed: reachNeed, win: win, seed: side === 'red' ? 0 : 2 });
}

function render(st, dt, paused) {
  if (!fight) return;
  const d = paused ? 0 : dt / 1000;
  fight.t += d;
  let poseDt = d;
  if (fight.hitStop > 0) { fight.hitStop -= d; poseDt = d * 0.15; }
  poseOne(fight.red, st.red, st, 'red', poseDt);
  poseOne(fight.blue, st.blue, st, 'blue', poseDt);
  updateCamera(st, d, fight.t);
  updateSparks(d);
  updatePopups(d);
  stage.renderer.render(stage.scene, stage.camera);
  if (!paused) watchSpeed(dt / 1000);
}

function onEvent(e, st) {
  if (!fight) return;
  if (e.type === 'hit') {
    const att = fight[e.side];
    const def = fight[e.target];
    const dir = e.side === 'red' ? 1 : -1;
    const big = e.move === 'uppercut' || (e.move === 'hook' && !e.blocked);
    let at;
    if (att.isBag) at = tmpV.set(wx(st[e.side].x) + dir * 0.4, 1.4, 0);
    else at = att.fistWorld(att._hand(e.move, st[e.side].punchId), tmpV);
    burst(at.clone(), dir, e.blocked, big);
    if (def.isBag) def.swingV += -dir * (e.move === 'uppercut' ? 2.6 : e.move === 'hook' ? 2 : 1.4);
    else def.recoil = e.blocked ? 0.3 : (e.move === 'uppercut' ? 1 : e.move === 'hook' ? 0.85 : 0.6);
    stage.cam.shake = Math.max(stage.cam.shake, e.blocked ? 0.15 : e.move === 'uppercut' ? 0.75 : e.move === 'hook' ? 0.5 : 0.28);
    if (!e.blocked && e.move !== 'jab') fight.hitStop = 0.07;
    const head = def.isBag ? tmpV2.set(wx(st[e.target].x), 2.1, 0) : def.headWorld(tmpV2);
    popup((e.blocked ? 'Block ' : '') + (Math.round(e.damage * 10) / 10).toFixed(1), head.add(new THREE.Vector3(0, 0.35, 0)), e.blocked ? 'block' : 'hit');
  } else if (e.type === 'miss') {
    const target = fight[e.side === 'red' ? 'blue' : 'red'];
    const pos = target.isBag ? tmpV2.set(wx(st[e.side === 'red' ? 'blue' : 'red'].x), 2.1, 0) : target.headWorld(tmpV2);
    popup(e.dodged ? 'Dodged!' : 'Miss', pos.add(new THREE.Vector3(0, 0.35, 0)), 'miss');
  } else if (e.type === 'knockdown') {
    stage.cam.shake = 1;
    fight.hitStop = 0.25;
  } else if (e.type === 'ko') {
    stage.cam.shake = 1.1;
  }
}

function stop() {
  if (!fight) return;
  window.removeEventListener('resize', measure);
  fight.popups.forEach(function (p) { p.el.remove(); });
  ['red', 'blue'].forEach(function (side) {
    const n = fight[side];
    if (n.dispose) n.dispose();
    else if (n.root.parent) n.root.parent.remove(n.root);
  });
  if (stage.renderer.domElement.parentNode) stage.renderer.domElement.parentNode.removeChild(stage.renderer.domElement);
  fight.wrap.classList.remove('is-3d');
  stage.sparks.forEach(function (p) { p.life = 0; });
  fight = null;
}

function setEnabled(on) {
  enabled = !!on;
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
  if (on) load();
}

arena.stage3d = {
  isReady: isReady,
  isEnabled: function () { return enabled; },
  isSupported: function () { return !failed && webglOK(); },
  start: start, render: render, onEvent: onEvent, stop: stop, setEnabled: setEnabled,
  isActive: function () { return !!fight; }
};

load();
