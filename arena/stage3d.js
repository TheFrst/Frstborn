/*
 * FightTgthr arena: the 3D ring (three.js 0.170.0, self-hosted in ../lib).
 * Draws only. The fight itself is still engine.js; fight-ui.js feeds this the engine state every frame.
 * SF.arena.stage3d = { isReady, start(wrap, opts), render(st, dt, paused), onEvent(e, st), stop(),
 *                      setEnabled(on), setQuality('auto' | 'low' | 'medium' | 'high'), quality() }
 * If WebGL is missing, the model can't load, or 3D is switched off, isReady() stays false and the SVG ring is used.
 *
 * Look: a dark hall, one hard spotlight over the ring with haze in its cone, a cool rim light, a dark studio
 * environment for metal reflections, ACES tone mapping, bloom on eyes and sparks, a light vignette and film grain.
 */
import { THREE, loadTemplate, loadBestTemplate, loadBattered, loadEnvironment, loadHiRes, Robot3D, fighterStyle, fighterUrl } from '../lib/sf3d.js';
import { EffectComposer } from '../lib/three-0.170.0/EffectComposer.js';
import { RenderPass } from '../lib/three-0.170.0/RenderPass.js';
import { UnrealBloomPass } from '../lib/three-0.170.0/UnrealBloomPass.js';
import { OutputPass } from '../lib/three-0.170.0/OutputPass.js';
import { ShaderPass } from '../lib/three-0.170.0/ShaderPass.js';
import { buildHall } from './hall3d.js';

const SF = window.SF = window.SF || {};
const arena = SF.arena = SF.arena || {};

// The arena uses the v5 fighters when their files are there, else the v4 fighter (real PBR, knock-off plates), in the
// player's colours and wear. The hero is the stand-in: it loads first, and a fighter whose own style (brawler, speed,
// tank) has not finished loading when the fight starts walks in as the hero.
// The modular kit (the garage's part swaps) goes in here once it has the same detail + PBR pass: set ARENA_USE_KIT.
const ARENA_USE_KIT = false;
const MODEL_URLS = (ARENA_USE_KIT ? ['../assets/3d/steel-fighter-kit.glb'] : [])
  .concat(['../assets/3d/v5/steel-fighter-v5-hero.glb', '../assets/3d/steel-fighter-v4-anim.glb', '../assets/3d/steel-fighter-v4-game.glb']);
const PX = 0.005;                       // engine px -> metres
const RING_HALF = 2.55;                 // posts / ropes
const ROBOT_SCALE = 0.95;
const MOVE_REACH = { jab: 150, hook: 120, uppercut: 100 };
const PREF_KEY = 'fighttgthr-3d';
const QUALITY_KEY = 'fighttgthr-3d-quality';
const MAX_SPARKS = 180;
const BRAND_VIOLET = '#7c4dff';

function wx(px) { return (px - 500) * PX; }
function lerp0(a, b, t) { return a + (b - a) * t; }
function wz(px) { return (px - 500) * PX; }
// engine yaw (0 = +x, turning toward +z) -> three.js rotation.y for a model that faces +Z
function rotY(yaw) { return Math.PI / 2 - yaw; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function readPref(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
}
function writePref(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* storage blocked */ }
}

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

const isPhone = (function () {
  try { return window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900; } catch (e) { return false; }
})();

let template = null;
let batteredTex = null;
const USE_BATTERED = true;       // the dented, scorched set that matches the PBR maps
let batteredAsked = false;
let hiresTex = null;
const HDRI_URL = '../assets/3d/env/crossfit_gym_1k.hdr';       // Poly Haven "Crossfit Gym", CC0
const MAX_DEBRIS = 24;
const MAX_SMOKE = 90;
let failed = false;
let enabled = readPref(PREF_KEY, 'on') !== 'off';
let qualityPref = readPref(QUALITY_KEY, 'auto');
let stage = null;        // the scene, built once
let fight = null;        // the current fight's 3D bits

// one robot file per build style, fetched the first time a fighter of that style is coming up
const styleTemplates = {};
const styleAsked = {};
function preload(designs) {
  if (failed || !webglOK()) return;
  (designs || []).forEach(function (design) {
    if (!design) return;
    const style = fighterStyle(partsFor(design));
    if (styleAsked[style]) return;
    styleAsked[style] = true;
    loadTemplate(fighterUrl(style)).then(function (g) { styleTemplates[style] = g; }).catch(function () { /* the stand-in fights */ });
  });
}
function templateFor(design) {
  return styleTemplates[fighterStyle(partsFor(design))] || template;
}

function load() {
  if (!webglOK()) { failed = true; return; }
  if (template || failed) return;
  loadBestTemplate(MODEL_URLS).then(function (g) { template = g; }).catch(function () { failed = true; });
}

/* ---------- textures drawn in code ---------- */

function canvasTex(w, h, draw, srgb) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function rand(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawLogo(g, cx, cy, size, alpha) {
  // FightTgthr ring logo: a glove mark in a ring, and the word underneath
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = '#f2f2f5';
  g.lineWidth = size * 0.06;
  g.beginPath();
  g.arc(cx, cy, size * 0.62, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#ff7a1a';
  g.lineWidth = size * 0.035;
  g.beginPath();
  g.arc(cx, cy, size * 0.5, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#f2f2f5';
  g.font = '900 ' + Math.round(size * 0.34) + 'px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FIGHTTGTHR', cx, cy + size * 0.02);
  g.font = '700 ' + Math.round(size * 0.1) + 'px system-ui, sans-serif';
  g.fillText('ROBOT BOXING LEAGUE', cx, cy + size * 0.27);
  g.restore();
}

function matTextures() {
  const R = rand(11);
  const color = canvasTex(2048, 2048, function (g, w) {
    // canvas mat: dark slate cloth with a woven grain, stitched border, logo, scuffs and boot marks
    g.fillStyle = '#0f1014';
    g.fillRect(0, 0, w, w);
    const img = g.getImageData(0, 0, w, w);
    const d = img.data;
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const weave = ((x >> 1) + (y >> 1)) % 2 ? 6 : -6;
        const n = (R() - 0.5) * 14 + weave;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
    }
    g.putImageData(img, 0, 0);
    const vg = g.createRadialGradient(w / 2, w / 2, w * 0.1, w / 2, w / 2, w * 0.75);
    vg.addColorStop(0, 'rgba(255,255,255,0.03)');
    vg.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    vg.addColorStop(1, 'rgba(0,0,0,0.8)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, w);
    // border band and stitching
    g.strokeStyle = 'rgba(124,77,255,0.55)';
    g.lineWidth = 34;
    g.strokeRect(70, 70, w - 140, w - 140);
    g.setLineDash([18, 14]);
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 4;
    g.strokeRect(46, 46, w - 92, w - 92);
    g.strokeRect(94, 94, w - 188, w - 188);
    g.setLineDash([]);
    drawLogo(g, w / 2, w / 2, 520, 0.22);
    // old stains: oil, rust water, dried grime
    const stains = ['rgba(40,26,12,', 'rgba(70,38,18,', 'rgba(8,8,10,'];
    for (let i = 0; i < 70; i++) {
      const x = 180 + R() * (w - 360);
      const y = 180 + R() * (w - 360);
      const rr = 20 + R() * 110;
      const sg = g.createRadialGradient(x, y, 0, x, y, rr);
      const c = stains[i % stains.length];
      sg.addColorStop(0, c + (0.12 + R() * 0.18).toFixed(3) + ')');
      sg.addColorStop(1, c + '0)');
      g.fillStyle = sg;
      g.beginPath();
      g.ellipse(x, y, rr, rr * (0.4 + R() * 0.6), R() * 3, 0, Math.PI * 2);
      g.fill();
    }
    // scuffs: soft dark smears, rubber marks, a few resin dust patches
    for (let i = 0; i < 60; i++) {
      const x = 260 + R() * (w - 520);
      const y = 260 + R() * (w - 520);
      g.fillStyle = 'rgba(0,0,0,' + (0.03 + R() * 0.06).toFixed(3) + ')';
      g.beginPath();
      g.ellipse(x, y, 10 + R() * 40, 3 + R() * 10, R() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = 'rgba(10,10,12,' + (0.1 + R() * 0.15).toFixed(3) + ')';
      g.lineWidth = 2 + R() * 5;
      g.beginPath();
      const x = 300 + R() * (w - 600);
      const y = 300 + R() * (w - 600);
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (R() - 0.5) * 160, y + (R() - 0.5) * 160, x + (R() - 0.5) * 220, y + (R() - 0.5) * 220);
      g.stroke();
    }
  });
  const rough = canvasTex(512, 512, function (g, w) {
    g.fillStyle = '#e0e0e0';
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 80; i++) {
      g.fillStyle = 'rgba(90,90,90,' + (0.1 + R() * 0.25).toFixed(3) + ')';
      g.beginPath();
      g.ellipse(R() * w, R() * w, 4 + R() * 20, 2 + R() * 8, R() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }, false);
  return { color: color, rough: rough };
}

function apronTexture() {
  return canvasTex(2048, 128, function (g, w, h) {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#14161e');
    grd.addColorStop(1, '#0a0b10');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.fillStyle = BRAND_VIOLET;
    g.fillRect(0, 0, w, 6);
    g.font = '900 64px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let x = 40; x < w; x += 680) {
      g.fillStyle = '#f2f2f5';
      g.fillText('FIGHTTGTHR', x, h / 2 + 4);
      g.fillStyle = '#ff7a1a';
      g.fillText('·', x + 440, h / 2 + 4);
      g.fillStyle = 'rgba(242,242,245,0.55)';
      g.font = '700 40px system-ui, sans-serif';
      g.fillText('STEEL FIGHTERS', x + 470, h / 2 + 4);
      g.font = '900 64px system-ui, sans-serif';
    }
  });
}

function ledTexture() {
  const t = canvasTex(1024, 64, function (g, w, h) {
    g.fillStyle = '#05060a';
    g.fillRect(0, 0, w, h);
    const items = [['FIGHTTGTHR', '#a586ff'], ['STEEL FIGHTERS', '#ff7a1a'], ['MADE BY THEFRST', BRAND_VIOLET], ['ROBOT BOXING LEAGUE', '#f2f2f5']];
    g.font = '900 38px system-ui, sans-serif';
    g.textBaseline = 'middle';
    let x = 16;
    items.forEach(function (it) {
      g.fillStyle = it[1];
      g.fillText(it[0], x, h / 2 + 2);
      x += g.measureText(it[0]).width + 40;
      g.fillStyle = 'rgba(255,255,255,0.4)';
      g.fillRect(x - 24, h / 2 - 3, 6, 6);
    });
    // LED pixel grid
    g.fillStyle = 'rgba(0,0,0,0.45)';
    for (let i = 0; i < w; i += 4) g.fillRect(i, 0, 1, h);
    for (let j = 0; j < h; j += 4) g.fillRect(0, j, w, 1);
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/* ---------- the dark studio environment used for metal reflections ---------- */

function darkEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color('#040507');
  const box = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: '#07080b', side: THREE.BackSide }));
  box.position.y = 5;
  env.add(box);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2e0').multiplyScalar(5) }));
  top.rotation.x = Math.PI / 2;
  top.position.y = 9;
  env.add(top);
  // the spotlight itself: a small, very hot disc, so polished steel shows a sharp highlight
  const hot = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4e4').multiplyScalar(18) }));
  hot.rotation.x = Math.PI / 2;
  hot.position.set(0.3, 8.9, 0.6);
  env.add(hot);
  // the light rig's lamps: a ring of bright points for little glints
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0d8').multiplyScalar(8) }));
    l.position.set(Math.cos(a) * 3.2, 7.4, Math.sin(a) * 3.2);
    env.add(l);
  }
  const strips = [['#7fb2ff', -9, 4], ['#7fb2ff', 9, 4], ['#ff5a4d', 0, -9]];
  strips.forEach(function (s) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0] === '#ff5a4d' ? 10 : 0.6, 2.5),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(s[0]).multiplyScalar(1.8), side: THREE.DoubleSide }));
    m.position.set(s[1], 3, s[2]);
    m.lookAt(0, 2, 0);
    env.add(m);
  });
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a4f60').multiplyScalar(1.1) }));
  floorGlow.rotation.x = -Math.PI / 2;
  env.add(floorGlow);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  return tex;
}

/* ---------- haze in the spotlight cone ---------- */

function hazeCone(height, radius) {
  const geo = new THREE.ConeGeometry(radius, height, 48, 1, true);
  geo.translate(0, -height / 2, 0);     // apex at the origin, opening downward
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#ffe9cc') }, uStrength: { value: 0.16 }, uHeight: { value: height } },
    vertexShader: [
      'varying float vH;',
      'varying vec3 vN;',
      'varying vec3 vView;',
      'uniform float uHeight;',
      'void main() {',
      '  vH = -position.y / uHeight;',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vN = normalize(normalMatrix * normal);',
      '  vView = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'varying float vH;',
      'varying vec3 vN;',
      'varying vec3 vView;',
      'uniform vec3 uColor;',
      'uniform float uStrength;',
      'void main() {',
      '  float edge = pow(abs(dot(vN, vView)), 1.6);',
      '  float fade = smoothstep(0.0, 0.12, vH) * (1.0 - smoothstep(0.65, 1.0, vH));',
      '  gl_FragColor = vec4(uColor * uStrength * edge * fade, 1.0);',
      '}'
    ].join('\n'),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  });
  return new THREE.Mesh(geo, mat);
}

/* ---------- vignette + film grain (after tone mapping) ---------- */

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.32 }, uGrain: { value: 0.035 }, uFlash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: [
    'uniform sampler2D tDiffuse;',
    'uniform float uTime;',
    'uniform float uVignette;',
    'uniform float uGrain;',
    'uniform float uFlash;',
    'varying vec2 vUv;',
    'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 7.13) * 43758.5453); }',
    'void main() {',
    '  vec4 c = texture2D(tDiffuse, vUv);',
    '  vec2 d = vUv - 0.5;',
    '  float v = 1.0 - uVignette * smoothstep(0.25, 0.85, length(d * vec2(1.0, 1.15)) * 1.35);',
    '  c.rgb *= v;',
    '  c.rgb += (hash(vUv * 900.0) - 0.5) * uGrain;',
    '  c.rgb = mix(c.rgb, vec3(1.0, 0.96, 0.88), uFlash);',
    '  gl_FragColor = c;',
    '}'
  ].join('\n')
};

/* ---------- the scene (built once) ---------- */

function buildStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'ring3d';
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#020306');
  scene.fog = new THREE.FogExp2('#05070c', 0.03);
  // reflections: the dark studio at first, then the real HDRI (kept low, so the hall stays dark)
  scene.environment = darkEnvironment(renderer);
  scene.environmentIntensity = 1.0;
  loadEnvironment(renderer, HDRI_URL).then(function (tex) {
    if (!tex) return;
    scene.environment = tex;
    scene.environmentIntensity = 0.3;
  });

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);

  /* lights: one strong top spot, a cool rim from behind, faint corner colours, almost no fill */
  scene.add(new THREE.HemisphereLight('#56648a', '#0d0b0a', 0.2));
  const key = new THREE.SpotLight('#fff1dc', 520, 16, 0.31, 0.6, 1.4);
  key.position.set(0.3, 8.2, 0.6);
  key.target.position.set(0, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 11;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.035;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#8fb8ff', 2.4);
  rim.position.set(-1.5, 3.5, -6);
  const rimRed = new THREE.PointLight('#ff4d4d', 10, 7, 1.8);
  rimRed.position.set(-3.1, 2.2, -2.9);
  const rimBlue = new THREE.PointLight('#3d9bff', 10, 7, 1.8);
  rimBlue.position.set(3.1, 2.2, -2.9);
  // two broadcast light towers at opposite corners: they model the fighters from the sides, whatever the camera angle
  const towerA = new THREE.SpotLight('#ffe6c8', 380, 24, 0.3, 0.6, 1.4);
  towerA.position.set(7.5, 6.5, 6.5);
  towerA.target.position.set(0, 1, 0);
  const towerB = new THREE.SpotLight('#cfe0ff', 320, 24, 0.3, 0.6, 1.4);
  towerB.position.set(-7.5, 6.5, -6.5);
  towerB.target.position.set(0, 1, 0);
  scene.add(rim, rimRed, rimBlue, towerA, towerA.target, towerB, towerB.target);
  const flash = new THREE.PointLight('#ffd27a', 0, 3.5, 2);
  scene.add(flash);
  // a small light riding with the camera (like a broadcast camera light): highlights slide over the metal as it moves
  const glint = new THREE.PointLight('#fff6ea', 1.4, 4.5, 2);
  glint.position.set(0.35, 0.25, 0);
  camera.add(glint);
  scene.add(camera);

  const haze = hazeCone(8.2, 3.6);
  haze.material.uniforms.uStrength.value = 0.13;
  haze.position.copy(key.position);
  scene.add(haze);

  /* the ring */
  const ring = new THREE.Group();
  const mat = matTextures();
  const top = new THREE.MeshStandardMaterial({ map: mat.color, roughnessMap: mat.rough, roughness: 0.95, metalness: 0, envMapIntensity: 0.12, color: new THREE.Color(0.5, 0.5, 0.52) });
  const apronMat = new THREE.MeshStandardMaterial({ map: apronTexture(), roughness: 0.7, metalness: 0.1 });
  const side = new THREE.MeshStandardMaterial({ color: '#101218', roughness: 0.8 });
  const platform = new THREE.Mesh(new THREE.BoxGeometry(RING_HALF * 2 + 0.6, 0.75, RING_HALF * 2 + 0.6),
    [apronMat, apronMat, top, side, apronMat, apronMat]);
  platform.position.y = -0.375;
  platform.receiveShadow = true;
  ring.add(platform);
  const mirror = buildMirror(top);
  // canvas edge lip (the padded apron edge)
  const lipMat = new THREE.MeshStandardMaterial({ color: '#1a1d27', roughness: 0.6 });
  [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(function (d) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(d[0] ? 0.12 : RING_HALF * 2 + 0.72, 0.08, d[0] ? RING_HALF * 2 + 0.72 : 0.12), lipMat);
    lip.position.set(d[0] * (RING_HALF + 0.3), 0.01, d[1] * (RING_HALF + 0.3));
    lip.receiveShadow = true;
    ring.add(lip);
  });

  const steel = new THREE.MeshStandardMaterial({ color: '#cfd4de', metalness: 1, roughness: 0.32 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: '#5a606c', metalness: 1, roughness: 0.45 });
  const padMat = {
    red: new THREE.MeshStandardMaterial({ color: '#c42b2b', roughness: 0.5, metalness: 0 }),
    blue: new THREE.MeshStandardMaterial({ color: '#2466c8', roughness: 0.5, metalness: 0 }),
    white: new THREE.MeshStandardMaterial({ color: '#d9dbe2', roughness: 0.55, metalness: 0 })
  };
  const ROPE_Y = [0.48, 0.86, 1.24];
  const corners = [[-1, -1, 'red'], [1, -1, 'blue'], [-1, 1, 'white'], [1, 1, 'white']];
  const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.5, 16);
  const padGeo = new THREE.CapsuleGeometry(0.11, 0.95, 4, 12);
  const buckleGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.22, 10);
  buckleGeo.rotateX(Math.PI / 2);
  const eyeGeo = new THREE.TorusGeometry(0.03, 0.009, 6, 12);
  // one group per side of the ring (ropes + their turnbuckles), so a side can fade when the camera is behind it
  const ropeSides = [
    { nx: 0, nz: -1, group: new THREE.Group(), mats: [], k: 1 },
    { nx: 0, nz: 1, group: new THREE.Group(), mats: [], k: 1 },
    { nx: -1, nz: 0, group: new THREE.Group(), mats: [], k: 1 },
    { nx: 1, nz: 0, group: new THREE.Group(), mats: [], k: 1 }
  ];
  const cornerPosts = [];
  corners.forEach(function (c) {
    const px = c[0] * RING_HALF;
    const pz = c[1] * RING_HALF;
    const post = new THREE.Mesh(postGeo, steel.clone());
    post.position.set(px, 0.75, pz);
    post.castShadow = true;
    const pad = new THREE.Mesh(padGeo, padMat[c[2]].clone());
    pad.position.set(px - c[0] * 0.09, 0.86, pz - c[1] * 0.09);
    pad.castShadow = true;
    ring.add(post, pad);
    cornerPosts.push({ x: px, z: pz, objs: [post, pad], k: 1 });
    // turnbuckles: one per rope per side, pointing along that rope
    ROPE_Y.forEach(function (y) {
      [[0, -c[1]], [-c[0], 0]].forEach(function (dir) {
        const b = new THREE.Mesh(buckleGeo, darkSteel);
        b.position.set(px + dir[0] * 0.2, y, pz + dir[1] * 0.2);
        b.lookAt(px + dir[0], y, pz + dir[1]);
        const e = new THREE.Mesh(eyeGeo, steel);
        e.position.set(px + dir[0] * 0.33, y, pz + dir[1] * 0.33);
        e.lookAt(px, y, pz);
        e.rotateY(Math.PI / 2);
        // it runs along x -> it sits on a z side (the side of this corner), and the other way round
        const side = dir[0] !== 0
          ? ropeSides.find(function (sd) { return sd.nz === c[1]; })
          : ropeSides.find(function (sd) { return sd.nx === c[0]; });
        side.group.add(b, e);
      });
    });
  });
  // ropes: thick, sagging tubes between the turnbuckles
  ropeSides.forEach(function (sd) {
    const along = sd.nx !== 0 ? [0, 1] : [1, 0];
    ROPE_Y.forEach(function (y, i) {
      const a = new THREE.Vector3(sd.nx * RING_HALF - along[0] * (RING_HALF - 0.36), y, sd.nz * RING_HALF - along[1] * (RING_HALF - 0.36));
      const b = new THREE.Vector3(sd.nx * RING_HALF + along[0] * (RING_HALF - 0.36), y, sd.nz * RING_HALF + along[1] * (RING_HALF - 0.36));
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y -= 0.07;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const mat = new THREE.MeshStandardMaterial({ color: i === 1 ? '#ff7a1a' : '#e9e9ee', roughness: 0.55, transparent: true });
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.03, 10, false), mat);
      rope.castShadow = i === 2;
      sd.mats.push(mat);
      sd.group.add(rope);
    });
    ring.add(sd.group);
  });
  // steps at the near-left corner
  const stepMat = new THREE.MeshStandardMaterial({ color: '#181b24', roughness: 0.7, metalness: 0.2 });
  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25 * (i + 1), 0.32), stepMat);
    st.position.set(-RING_HALF + 0.2, -0.75 + 0.125 * (i + 1), RING_HALF + 0.3 + 0.34 * (3 - i));
    st.receiveShadow = true;
    ring.add(st);
  }
  scene.add(ring);

  /* the hall around the ring: stands, crowd, rafters, beams, screens, camera crews (hall3d.js) */
  const hall = buildHall(scene, { led: ledTexture(), hazeCone: hazeCone, violet: BRAND_VIOLET });
  const R = rand(7);

  // dust floating in the light cone
  const DUST = 220;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    const a = R() * Math.PI * 2;
    const rr = Math.sqrt(R()) * 2.6;
    dustPos[i * 3] = Math.cos(a) * rr;
    dustPos[i * 3 + 1] = 0.2 + R() * 6;
    dustPos[i * 3 + 2] = Math.sin(a) * rr;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.018, color: new THREE.Color('#fff0d8').multiplyScalar(0.7), transparent: true, opacity: 0.6,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
  scene.add(dust);

  // light truss with a ring of lamps above the ring
  const truss = new THREE.Group();
  const barMat = new THREE.MeshStandardMaterial({ color: '#1b1e26', metalness: 0.8, roughness: 0.45 });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3dc').multiplyScalar(7), toneMapped: false });
  const bar = new THREE.BoxGeometry(6.4, 0.1, 0.1);
  [-2.6, 2.6].forEach(function (z) {
    const b = new THREE.Mesh(bar, barMat);
    b.position.set(0, 7.4, z);
    truss.add(b);
    const b2 = new THREE.Mesh(bar, barMat);
    b2.rotation.y = Math.PI / 2;
    b2.position.set(z, 7.4, 0);
    truss.add(b2);
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.18, 12), lampMat);
    l.position.set(Math.cos(a) * 2.4, 7.25, Math.sin(a) * 2.4);
    truss.add(l);
  }
  scene.add(truss);

  /* sparks */
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 3), 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 3), 3));
  const sparkTex = canvasTex(32, 32, function (g, w) {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.7)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  }, false);
  const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
    size: 0.1, map: sparkTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
  }));
  sparkPts.frustumCulled = false;
  scene.add(sparkPts);
  const sparks = [];
  for (let i = 0; i < MAX_SPARKS; i++) sparks.push({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color() });

  /* smoke (soft sprites, normal blending) */
  const smokeTex = canvasTex(64, 64, function (g, w) {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(200,200,205,0.55)');
    grd.addColorStop(0.5, 'rgba(120,120,128,0.25)');
    grd.addColorStop(1, 'rgba(60,60,66,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
  const smokeMat = new THREE.SpriteMaterial({ map: smokeTex, color: '#8a8a90', transparent: true, depthWrite: false, opacity: 0.5 });
  const smoke = [];
  for (let i = 0; i < MAX_SMOKE; i++) {
    const sp = new THREE.Sprite(smokeMat.clone());
    sp.visible = false;
    scene.add(sp);
    smoke.push({ s: sp, life: 0, max: 1, v: new THREE.Vector3(), grow: 1 });
  }

  /* post-processing */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.2, 9.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FinishShader);
  composer.addPass(finish);

  // the mirror pass sees only layer 1: fighters, ropes, lamps and sparks (never the crowd)
  scene.traverse(function (o) { if (o.isLight) o.layers.enable(1); });
  ring.traverse(function (o) { o.layers.enable(1); });
  platform.layers.disable(1);
  truss.traverse(function (o) { o.layers.enable(1); });
  sparkPts.layers.enable(1);
  const feedCam = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 60);

  return {
    renderer: renderer, scene: scene, camera: camera, key: key, flash: flash, haze: haze,
    composer: composer, bloom: bloom, finish: finish,
    sparks: sparks, sparkGeo: sparkGeo, dust: dust, hall: hall, mirror: mirror, platform: platform,
    feedCam: feedCam, feedN: new THREE.Vector3(0, 0, 1), frameNo: 0,
    ropeSides: ropeSides, cornerPosts: cornerPosts,
    smoke: smoke,
    cam: { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 1, 0), shake: 0 },
    perf: { acc: 0, frames: 0, drops: 0 },
    quality: 'medium'
  };
}

/* ---------- quality levels (phones stay at 30+ fps) ---------- */

// live = draw the big screens' live picture every N frames (0 = show the logo); mirror = soft reflection on the mat
const QUALITY = {
  low: { ratio: 1, post: false, shadow: 1024, bloomScale: 0, live: 0, mirror: false },
  medium: { ratio: 1.35, post: true, shadow: 1024, bloomScale: 0.5, live: 5, mirror: false },
  high: { ratio: 2, post: true, shadow: 2048, bloomScale: 0.5, live: 2, mirror: true }
};

function startQuality() {
  if (qualityPref !== 'auto' && QUALITY[qualityPref]) return qualityPref;
  return isPhone ? 'medium' : 'high';
}

function applyQuality(level) {
  if (!stage || !QUALITY[level]) return;
  const Q = QUALITY[level];
  stage.quality = level;
  stage.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.ratio));
  if (stage.key.shadow.mapSize.x !== Q.shadow) {
    stage.key.shadow.mapSize.set(Q.shadow, Q.shadow);
    if (stage.key.shadow.map) { stage.key.shadow.map.dispose(); stage.key.shadow.map = null; }
  }
  stage.hall.setQuality(level);
  stage.hall.setLive(Q.live > 0);
  stage.mirror.u.uMirrorAmt.value = Q.mirror ? 0.17 : 0;
  measure();
}

function watchSpeed(dt) {
  const p = stage.perf;
  p.acc += dt;
  p.frames += 1;
  if (p.acc < 2.5) return;
  const fps = p.frames / p.acc;
  p.acc = 0;
  p.frames = 0;
  if (qualityPref !== 'auto') return;
  if (fps < 31) {
    if (stage.quality === 'high') applyQuality('medium');
    else if (stage.quality === 'medium') applyQuality('low');
  }
}

function measure() {
  if (!fight || !stage) return;
  const w = fight.wrap.clientWidth || 1;
  const h = fight.wrap.clientHeight || 1;
  fight.size = { w: w, h: h };
  stage.renderer.setSize(w, h, false);
  const ratio = stage.renderer.getPixelRatio();
  stage.composer.setPixelRatio(ratio);
  stage.composer.setSize(w, h);
  const bs = QUALITY[stage.quality].bloomScale || 0.5;
  stage.bloom.setSize(Math.max(64, Math.round(w * ratio * bs)), Math.max(64, Math.round(h * ratio * bs)));
  stage.camera.aspect = w / h;
  stage.camera.updateProjectionMatrix();
}

/* ---------- contact shadow under the feet (cheap AO blob) ---------- */

let blobTex = null;
function contactShadow() {
  if (!blobTex) {
    blobTex = canvasTex(128, 128, function (g, w) {
      const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      grd.addColorStop(0, 'rgba(0,0,0,0.85)');
      grd.addColorStop(0.45, 'rgba(0,0,0,0.5)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, w);
    });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.006;
  m.renderOrder = 1;
  return m;
}

/* ---------- the punching bag (practice) ---------- */

function makeBag() {
  const pivot = new THREE.Group();
  pivot.position.y = 3.3;
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 6),
    new THREE.MeshStandardMaterial({ color: '#9aa0aa', metalness: 1, roughness: 0.3 }));
  chain.position.y = -0.5;
  const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.28, 1.35, 20),
    new THREE.MeshStandardMaterial({ color: '#5c1a1a', roughness: 0.6, metalness: 0.05 }));
  bag.position.y = -1.7;
  bag.castShadow = true;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.12, 20),
    new THREE.MeshStandardMaterial({ color: '#d9dbe2', roughness: 0.5 }));
  band.position.y = -1.4;
  pivot.add(chain, bag, band);
  const root = new THREE.Group();
  root.add(pivot);
  const sh = contactShadow();
  sh.scale.setScalar(0.7);
  root.add(sh);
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
  const r = new Robot3D(templateFor(entry.design));
  r.setScale(ROBOT_SCALE);
  const parts = partsFor(entry.design);
  r.setParts(parts);
  const paint = entry.design.paint || {};
  r.applyLook(Object.assign({}, entry.design, { paint: { main: paint.main || (side === 'red' ? '#ff7a1a' : '#5c8fd6'), glow: paint.glow } }), parts);
  if (hiresTex && stage && stage.quality === 'high') r.setTextures(hiresTex);
  r.root.rotation.y = side === 'red' ? Math.PI / 2 : -Math.PI / 2;
  r.hitPulse = 0;
  // the corner colour lives in a rim light behind the robot, not in its paint
  const rim = new THREE.PointLight(side === 'red' ? '#ff3b3b' : '#3d8bff', 7, 3.2, 1.6);
  rim.position.set(0, 1.9, -0.75);
  r.root.add(rim);
  r.root.traverse(function (o) { o.layers.enable(1); });
  r.root.add(contactShadow());
  return r;
}

/* ---------- damage: smoke, debris, plates coming off ---------- */

function puff(at, k, dark) {
  const s = stage;
  for (let i = 0; i < s.smoke.length; i++) {
    const p = s.smoke[i];
    if (p.life > 0) continue;
    p.life = p.max = 0.9 + Math.random() * 0.9;
    p.s.position.copy(at);
    p.s.position.x += (Math.random() - 0.5) * 0.08;
    p.s.position.z += (Math.random() - 0.5) * 0.08;
    p.v.set((Math.random() - 0.5) * 0.25, 0.35 + Math.random() * 0.35, (Math.random() - 0.5) * 0.25);
    p.size = (0.12 + Math.random() * 0.12) * (k || 1);
    p.grow = 1.4 + Math.random();
    p.s.material.color.set(dark ? '#3a3a40' : '#8a8a90');
    p.s.visible = true;
    return;
  }
}

function updateSmoke(dt) {
  stage.smoke.forEach(function (p) {
    if (p.life <= 0) return;
    p.life -= dt;
    if (p.life <= 0) { p.s.visible = false; return; }
    p.s.position.addScaledVector(p.v, dt);
    p.v.multiplyScalar(1 - 0.6 * dt);
    const a = p.life / p.max;
    const sz = p.size * (1 + (1 - a) * p.grow);
    p.s.scale.set(sz, sz, sz);
    p.s.material.opacity = 0.45 * a;
  });
}

// kit robots have no named plates: they shed a chunk of armour in their own paint instead
let chunkGeo = null;
function chunkFor(node, name) {
  if (!chunkGeo) chunkGeo = new THREE.BoxGeometry(0.16, 0.05, 0.12);
  const mat = new THREE.MeshPhysicalMaterial({ color: node.uniforms.uPaint.value.clone(), metalness: 0.6, roughness: 0.45, clearcoat: 0.5 });
  const m = new THREE.Mesh(chunkGeo, mat);
  m.castShadow = true;
  m.scale.set(0.7 + Math.random() * 0.8, 1, 0.7 + Math.random() * 0.8);
  const g = new THREE.Group();
  g.add(m);
  const where = name.indexOf('shoulder') !== -1 ? (name.slice(-1) === 'L' ? 'shoulderL' : 'shoulderR') : name.indexOf('shin') !== -1 ? 'hips' : 'neck';
  node.jointWorld(where, g.position);
  node.chunks = (node.chunks || 0) + 1;
  return node.chunks > 10 ? null : g;
}

function throwPiece(node, name, dirX, dirZ, power) {
  if (!fight || fight.debris.length >= MAX_DEBRIS) return;
  const piece = node.isKit ? chunkFor(node, name) : node.knockOff(name);
  if (!piece) return;
  stage.scene.add(piece);
  const sp = 1.6 + Math.random() * 1.4;
  fight.debris.push({
    o: piece, life: 0,
    v: new THREE.Vector3(dirX * sp * power + (Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 1.8 * power, dirZ * sp * power + (Math.random() - 0.5) * 0.8),
    w: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
    rest: false
  });
  burst(piece.position.clone(), dirX >= 0 ? 1 : -1, false, true);
  puff(piece.position, 1.4, true);
  if (arena.sound) arena.sound.play('clatter');
}

let shardGeo = null;
let shardMat = null;
function shards(at, dx, dz, count) {
  if (!fight) return;
  if (!shardGeo) {
    shardGeo = new THREE.TetrahedronGeometry(0.035);
    shardMat = new THREE.MeshStandardMaterial({ color: '#8a8f98', metalness: 1, roughness: 0.4 });
  }
  for (let i = 0; i < count && fight.debris.length < MAX_DEBRIS + 14; i++) {
    const m = new THREE.Mesh(shardGeo, shardMat);
    m.scale.set(0.6 + Math.random() * 1.2, 0.4 + Math.random(), 0.6 + Math.random() * 1.2);
    const g = new THREE.Group();
    g.add(m);
    g.position.copy(at);
    stage.scene.add(g);
    const sp = 2 + Math.random() * 2.5;
    fight.debris.push({
      o: g, life: 0, shard: true,
      v: new THREE.Vector3(dx * sp + (Math.random() - 0.5) * 1.6, 1 + Math.random() * 2.2, dz * sp + (Math.random() - 0.5) * 1.6),
      w: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30),
      rest: false
    });
  }
}

// Ground Pound: a shockwave ring on the mat, dust all round, a hard shake
function groundShock(at) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc890').multiplyScalar(10), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(at.x, 0.03, at.z);
  m.scale.setScalar(0.1);
  stage.scene.add(m);
  fight.rings.push({ m: m, t: 0, maxR: 1.9 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    puff(new THREE.Vector3(at.x + Math.cos(a) * 0.6, 0.1, at.z + Math.sin(a) * 0.6), 1.5, false);
  }
  stage.cam.shake = Math.max(stage.cam.shake, 0.85);
  fight.hitStop = Math.max(fight.hitStop, 0.08);
}

// an expanding ring on the mat (EMP pulse, parry flash)
function ringPulse(at, colour, maxR) {
  if (!fight) return;
  const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(12), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(at.x, 0.9, at.z);
  m.scale.setScalar(0.1);
  stage.scene.add(m);
  fight.rings.push({ m: m, t: 0, maxR: maxR || 1.2 });
}

function updateRings(dt) {
  fight.rings = fight.rings.filter(function (r) {
    r.t += dt;
    const k = r.t / 0.45;
    if (k >= 1) { stage.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); return false; }
    r.m.scale.setScalar(0.1 + r.maxR * k);
    r.m.material.opacity = 1 - k;
    return true;
  });
}

const qTmp = new THREE.Quaternion();
const vTmp = new THREE.Vector3();
function updateDebris(dt) {
  const lim = RING_HALF + 0.2;
  // chips are swept away after a few seconds, so the mat doesn't fill up
  fight.debris = fight.debris.filter(function (d) {
    if (!d.shard) return true;
    d.age = (d.age || 0) + dt;
    if (d.age < 4) return true;
    stage.scene.remove(d.o);
    return false;
  });
  fight.debris.forEach(function (d) {
    if (d.rest) return;
    d.life += dt;
    d.v.y -= 9.8 * dt;
    d.o.position.addScaledVector(d.v, dt);
    const wl = d.w.length();
    if (wl > 1e-3) {
      qTmp.setFromAxisAngle(vTmp.copy(d.w).divideScalar(wl), wl * dt);
      d.o.quaternion.premultiply(qTmp);
    }
    // the mat, then the ropes
    if (d.o.position.y < 0.05) {
      d.o.position.y = 0.05;
      if (d.v.y < 0) d.v.y *= -0.32;
      d.v.x *= 0.62; d.v.z *= 0.62;
      d.w.multiplyScalar(0.55);
      if (Math.abs(d.v.y) < 0.25 && Math.hypot(d.v.x, d.v.z) < 0.15) { d.rest = true; d.v.set(0, 0, 0); }
    }
    if (Math.abs(d.o.position.x) > lim) { d.o.position.x = Math.sign(d.o.position.x) * lim; d.v.x *= -0.4; }
    if (Math.abs(d.o.position.z) > lim) { d.o.position.z = Math.sign(d.o.position.z) * lim; d.v.z *= -0.4; }
  });
}

// where a punch lands decides which plate it can break
function pieceFor(move, hitSide) {
  const s = hitSide > 0 ? 'R' : 'L';
  if (move === 'uppercut') return Math.random() < 0.6 ? 'part_helmet' : 'part_crest';
  if (move === 'hook') return Math.random() < 0.55 ? 'part_shoulder_' + s : (Math.random() < 0.5 ? 'part_helmet' : 'part_forearm_' + s);
  return Math.random() < 0.5 ? 'part_chest_' + s : 'part_crest';
}

// health-driven wear while a robot fights on: battered look, smoke and joint sparks
function wear(node, f, dt) {
  if (node.isBag || !f.maxIntegrity) return;
  const health = f.integrity / f.maxIntegrity;
  // the battered textures download only once a robot is getting hurt (saves data when a fight is short)
  if (USE_BATTERED && !batteredAsked && health < 0.62 && node.modelTag === 'v4') {
    batteredAsked = true;
    loadBattered('../assets/3d/').then(function (t) { batteredTex = t; });
  }
  if (batteredTex && USE_BATTERED) node.setBattered(batteredTex, health < 0.5 || node.partsLeft().length < Object.keys(node.parts).length - 2);
  node.smokeT = (node.smokeT || 0) - dt;
  if (health < 0.35 && node.smokeT <= 0) {
    node.smokeT = 0.12 + health * 0.6;
    puff(node.jointWorld(Math.random() < 0.5 ? 'neck' : (Math.random() < 0.5 ? 'shoulderL' : 'shoulderR'), new THREE.Vector3()), 1, health < 0.15);
  }
  node.sparkT = (node.sparkT || 0) - dt;
  if (health < 0.4 && node.sparkT <= 0) {
    node.sparkT = 0.5 + Math.random() * 1.6;
    const at = node.jointWorld(Math.random() < 0.5 ? 'shoulderL' : 'shoulderR', new THREE.Vector3());
    smallSparks(at);
  }
}

function skillFx(node, f, dt) {
  if (node.isBag) return;
  if (!node.heat) {
    node.heat = new THREE.PointLight('#ff7a1a', 0, 2.6, 2);
    node.heat.position.set(0, 1.2, 0.2);
    node.heat.layers.enable(1);
    node.root.add(node.heat);
  }
  const charging = f.action === 'windup' && f.move === 'rocket';
  const repairing = f.action === 'repair';
  const want = charging ? 6 + 14 * (f.progress || 0) : f.overdrive ? 9 + Math.sin(fight.t * 30) * 2 :
    (f.parry || f.counter) ? 5 : repairing ? 4 + Math.random() * 6 : 0;
  node.heat.color.set(charging ? '#ffb347' : (f.parry || f.counter) ? '#bfe0ff' : repairing ? '#9fd8ff' : '#ff7a1a');
  if (charging) {
    node.fistWorld('R', vTmp);
    node.root.worldToLocal(vTmp);
    node.heat.position.copy(vTmp);
  } else {
    node.heat.position.set(0, 1.2, 0.2);
  }
  node.heat.intensity += (want - node.heat.intensity) * Math.min(1, dt * 10);
  node.fxT = (node.fxT || 0) - dt;
  if (node.fxT > 0) return;
  if (f.overdrive) {
    node.fxT = 0.12;
    smallSparks(node.jointWorld(Math.random() < 0.5 ? 'shoulderL' : 'shoulderR', new THREE.Vector3()), '#ffb020');
  } else if (f.action === 'rush') {
    node.fxT = 0.04;
    const p = node.root.position.clone();
    p.y = 0.12;
    puff(p, 1.3, false);
  } else if (charging) {
    // the rocket fist spools up: exhaust sparks at the fist
    node.fxT = 0.05;
    smallSparks(node.fistWorld('R', new THREE.Vector3()), '#ffb020');
  } else if (repairing) {
    // welding sparks at the joints
    node.fxT = 0.09;
    smallSparks(node.jointWorld(['neck', 'shoulderL', 'shoulderR', 'hips'][(Math.random() * 4) | 0], new THREE.Vector3()), '#bfe6ff');
  }
}

function smallSparks(at, colour) {
  const s = stage;
  let made = 0;
  for (let i = 0; i < s.sparks.length && made < 6; i++) {
    const p = s.sparks[i];
    if (p.life > 0) continue;
    p.p.copy(at);
    p.v.set((Math.random() - 0.5) * 2.5, 0.5 + Math.random() * 2, (Math.random() - 0.5) * 2.5);
    p.max = p.life = 0.15 + Math.random() * 0.25;
    p.c.set(colour || (Math.random() < 0.5 ? '#9fd8ff' : '#ffe08a')).multiplyScalar(12);
    made++;
  }
}

/* ---------- effects ---------- */

function burst(at, dir, blocked, big, dx, dz) {
  const s = stage;
  const aimed = dx !== undefined;
  const n = blocked ? 12 : big ? 44 : 22;
  const cols = blocked ? ['#e6ecff', '#c9bcff', '#a586ff'] : ['#ffe08a', '#ffb020', '#ff7a1a', '#fff6d0'];
  let made = 0;
  for (let i = 0; i < s.sparks.length && made < n; i++) {
    const p = s.sparks[i];
    if (p.life > 0) continue;
    p.p.copy(at);
    const sp = (blocked ? 2 : 3.5) + Math.random() * (big ? 5 : 3);
    if (aimed) {
      // a cone along the direction of the punch
      const f = (0.5 + Math.random()) * sp * 0.75;
      p.v.set(dx * f + (Math.random() - 0.5) * sp * 0.45, (Math.random() - 0.15) * sp * 0.6, dz * f + (Math.random() - 0.5) * sp * 0.45);
    } else {
      p.v.set(dir * (0.4 + Math.random()) * sp * 0.6, (Math.random() - 0.2) * sp * 0.7, (Math.random() - 0.5) * sp * 0.8);
    }
    p.max = p.life = 0.18 + Math.random() * 0.32;
    p.c.set(cols[made % cols.length]).multiplyScalar(14);
    made++;
  }
  s.flash.position.copy(at);
  s.flash.color.set(blocked ? '#c9bcff' : '#ffc46b');
  s.flash.intensity = blocked ? 6 : big ? 20 : 11;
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
      if (p.p.y < 0.02) { p.p.y = 0.02; p.v.y *= -0.35; }
    }
    const a = Math.max(0, p.life / p.max);
    pos[i * 3] = p.p.x; pos[i * 3 + 1] = p.life > 0 ? p.p.y : -50; pos[i * 3 + 2] = p.p.z;
    colr[i * 3] = p.c.r * a; colr[i * 3 + 1] = p.c.g * a; colr[i * 3 + 2] = p.c.b * a;
  }
  s.sparkGeo.attributes.position.needsUpdate = true;
  s.sparkGeo.attributes.color.needsUpdate = true;
  s.flash.intensity = Math.max(0, s.flash.intensity - dt * 140);
}

function updateHall(dt, t, excitement) {
  const s = stage;
  s.hall.update(dt, t, excitement);
  s.dust.rotation.y += dt * 0.02;
  s.finish.uniforms.uTime.value = t % 100;
}

/* ---------- the big screens' live picture: a TV camera side-on to both fighters ---------- */

function renderFeed(st) {
  const s = stage;
  const M = fighterPos(st.red, camTmp.a);
  const O = fighterPos(st.blue, camTmp.b);
  const mid = camTmp.c.copy(M).add(O).multiplyScalar(0.5);
  const d = M.distanceTo(O);
  const n = camTmp.d.set(-(O.z - M.z), 0, O.x - M.x);
  if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
  n.normalize();
  if (n.dot(s.feedN) < 0) n.negate();                      // never flip sides
  s.feedN.lerp(n, 0.1).normalize();
  const dist = clamp(3.4 + d, 3.4, 7);
  s.feedCam.position.copy(mid).addScaledVector(s.feedN, dist).setY(1.5);
  s.feedCam.lookAt(mid.x, 1.1, mid.z);
  const r = s.renderer;
  s.hall.screens.forEach(function (m) { m.visible = false; });
  const auto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.setRenderTarget(s.hall.screenTarget);
  r.render(s.scene, s.feedCam);
  r.setRenderTarget(null);
  r.shadowMap.autoUpdate = auto;
  s.hall.screens.forEach(function (m) { m.visible = true; });
}

/* ---------- a soft mirror image on the mat (High quality): the scene drawn again from under the floor ---------- */

function buildMirror(topMat) {
  const rt = new THREE.WebGLRenderTarget(384, 384, { depthBuffer: true, type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera();
  cam.layers.set(1);
  const u = { tMirror: { value: rt.texture }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorAmt: { value: 0 } };
  topMat.onBeforeCompile = function (shader) {
    shader.uniforms.tMirror = u.tMirror;
    shader.uniforms.uMirrorMatrix = u.uMirrorMatrix;
    shader.uniforms.uMirrorAmt = u.uMirrorAmt;
    shader.vertexShader = 'uniform mat4 uMirrorMatrix;\nvarying vec4 vMirrorUv;\n' +
      shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n  vMirrorUv = uMirrorMatrix * modelMatrix * vec4(transformed, 1.0);');
    shader.fragmentShader = 'uniform sampler2D tMirror;\nuniform float uMirrorAmt;\nvarying vec4 vMirrorUv;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>',
        '  if (uMirrorAmt > 0.0) {\n' +
        '    vec2 sfUv = vMirrorUv.xy / vMirrorUv.w;\n' +
        '    vec3 sfMir = texture2D(tMirror, sfUv).rgb * 0.36;\n' +
        '    sfMir += texture2D(tMirror, sfUv + vec2(0.006, 0.0)).rgb * 0.16;\n' +
        '    sfMir += texture2D(tMirror, sfUv - vec2(0.006, 0.0)).rgb * 0.16;\n' +
        '    sfMir += texture2D(tMirror, sfUv + vec2(0.0, 0.008)).rgb * 0.16;\n' +
        '    sfMir += texture2D(tMirror, sfUv - vec2(0.0, 0.008)).rgb * 0.16;\n' +
        '    float sfFres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.5);\n' +
        '    outgoingLight += min(sfMir, vec3(4.0)) * uMirrorAmt * (0.3 + 0.7 * sfFres);\n' +
        '  }\n#include <opaque_fragment>');
  };
  topMat.customProgramCacheKey = function () { return 'sf-mat-mirror-v2'; };
  return { rt: rt, cam: cam, u: u, plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(), rot: new THREE.Matrix4() };
}

function renderMirror() {
  const s = stage;
  const M = s.mirror;
  const camera = s.camera;
  camera.updateMatrixWorld();
  const C = camTmp.a.setFromMatrixPosition(camera.matrixWorld);
  if (C.y < 0.1) return;
  M.rot.extractRotation(camera.matrixWorld);
  const L = camTmp.b.set(0, 0, -1).applyMatrix4(M.rot).add(C);
  const vc = M.cam;
  vc.position.set(C.x, -C.y, C.z);                        // the camera, mirrored in the floor
  vc.up.set(0, 1, 0).applyMatrix4(M.rot);
  vc.up.y *= -1;
  vc.lookAt(L.x, -L.y, L.z);
  vc.far = camera.far;
  vc.updateMatrixWorld();
  vc.projectionMatrix.copy(camera.projectionMatrix);
  M.u.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
  // an oblique near plane at the floor, so nothing below the mat is drawn (Lengyel's method, as three's Reflector does)
  M.plane.setFromNormalAndCoplanarPoint(camTmp.c.set(0, 1, 0), camTmp.d.set(0, 0.012, 0)).applyMatrix4(vc.matrixWorldInverse);
  M.clip.set(M.plane.normal.x, M.plane.normal.y, M.plane.normal.z, M.plane.constant);
  const pm = vc.projectionMatrix;
  M.q.x = (Math.sign(M.clip.x) + pm.elements[8]) / pm.elements[0];
  M.q.y = (Math.sign(M.clip.y) + pm.elements[9]) / pm.elements[5];
  M.q.z = -1;
  M.q.w = (1 + pm.elements[10]) / pm.elements[14];
  M.clip.multiplyScalar(2 / M.clip.dot(M.q));
  pm.elements[2] = M.clip.x;
  pm.elements[6] = M.clip.y;
  pm.elements[10] = M.clip.z + 1 - 0.003;
  pm.elements[14] = M.clip.w;
  const r = s.renderer;
  const auto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  const bg = s.scene.background;
  const fog = s.scene.fog;
  s.scene.fog = null;                                     // the mirror image is close: no fog in it
  r.setRenderTarget(M.rt);
  r.render(s.scene, vc);
  r.setRenderTarget(null);
  s.scene.fog = fog;
  s.scene.background = bg;
  r.shadowMap.autoUpdate = auto;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

/* ---------- camera ---------- */

const camTmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3() };

function fighterPos(f, out) { return out.set(wx(f.x), 0, wz(f.z === undefined ? 500 : f.z)); }

// handheld sway: a few slow sines, never a jerk
function sway(t, k) {
  return {
    x: (Math.sin(t * 0.7) * 0.6 + Math.sin(t * 1.9 + 1) * 0.25) * k,
    y: (Math.sin(t * 0.9 + 2) * 0.5 + Math.sin(t * 2.3) * 0.2) * k
  };
}

// The gameplay camera (what the controls are relative to): behind and over the right shoulder of your robot,
// or, with no player (Auto Battle), a TV camera side-on to the two fighters that orbits as they circle.
function gameplayShot(st, dt) {
  const me = st[fight.me || 'red'];
  const op = st[fight.me === 'blue' ? 'red' : 'blue'];
  const M = fighterPos(me, camTmp.a);
  const O = fighterPos(op, camTmp.b);
  const u = camTmp.c.copy(O).sub(M);
  const d = Math.max(0.3, u.length());
  u.divideScalar(d);
  const right = camTmp.d.set(-u.z, 0, u.x);           // screen right when looking along u
  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const tight = fight.excite;                          // dolly in on exchanges
  if (fight.me) {
    const back = 2.3 + 0.26 * d - 0.4 * tight;
    pos.copy(M).addScaledVector(u, -back).addScaledVector(right, 1.2).setY(2.05 + 0.05 * d);
    look.copy(M).addScaledVector(u, d * 0.7).addScaledVector(right, 0.15).setY(1.1);
  } else {
    // side-on: pick the side of the fighter line nearest to where the camera already is (no flips)
    const mid = M.clone().add(O).multiplyScalar(0.5);
    const n = right.clone();
    const cur = stage.cam.pos.clone().sub(mid);
    if (cur.dot(n) < 0) n.negate();
    const aspect = fight.size.w / Math.max(1, fight.size.h);
    const vf = THREE.MathUtils.degToRad(aspect < 1 ? 54 : 42);
    const hHalf = Math.atan(Math.tan(vf / 2) * aspect);
    const dist = clamp(Math.max((d / 2 + 0.85 - 0.15 * tight) / Math.tan(hHalf), 1.3 / Math.tan(vf / 2)), 2.8, 5.9);
    pos.copy(mid).addScaledVector(n, dist).setY(1.45 + dist * 0.07);
    look.copy(mid).setY(1.05);
  }
  keepInside(pos);
  return { pos: pos, look: look, fov: fight.size.w / fight.size.h < 1 ? 54 : 42 };
}

// the camera never leaves the floor area inside the ringside barrier (the crowd starts just behind it)
function keepInside(pos) {
  const lim = stage.hall.cameraLimit;
  const r = Math.hypot(pos.x, pos.z);
  if (r > lim) { pos.x *= lim / r; pos.z *= lim / r; }
  return pos;
}

// Broadcast moments: quick cuts that hold for a beat, then cut back.
function cutTo(kind, st, side) {
  const f = st[side];
  const P = fighterPos(f, new THREE.Vector3());
  const yaw = f.yaw === undefined ? 0 : f.yaw;
  const fwd = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const shot = { until: fight.t + 0.9, pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, kind: kind };
  if (kind === 'impact') {
    // a side-on close-up of the robot taking the hit, with the fist coming in
    const o = st[side === 'red' ? 'blue' : 'red'];
    const O = fighterPos(o, new THREE.Vector3());
    const toAtt = O.clone().sub(P);
    if (toAtt.lengthSq() < 1e-4) toAtt.copy(fwd);
    toAtt.normalize();
    const sideV = new THREE.Vector3(-toAtt.z, 0, toAtt.x);
    const sgn = stage.cam.pos.clone().sub(P).dot(sideV) >= 0 ? 1 : -1;   // stay on the camera's side of the action
    shot.pos.copy(P).addScaledVector(sideV, sgn * 2.15).addScaledVector(toAtt, 0.45).setY(1.3);
    shot.look.copy(P).addScaledVector(toAtt, 0.3).setY(1.42);
    shot.fov = 42;
    shot.until = fight.t + 0.75;
  } else if (kind === 'knockdown') {
    // low and side-on: the fallen robot across the frame, the one still standing over it
    const o = st[side === 'red' ? 'blue' : 'red'];
    const O = fighterPos(o, new THREE.Vector3());
    const away = P.clone().sub(O);
    if (away.lengthSq() < 1e-4) away.copy(fwd).negate();
    away.normalize();
    const sideV = new THREE.Vector3(-away.z, 0, away.x);
    const sgn = stage.cam.pos.clone().sub(P).dot(sideV) >= 0 ? 1 : -1;
    shot.pos.copy(P).addScaledVector(away, 0.9).addScaledVector(sideV, sgn * 3.3).setY(0.55);
    shot.look.copy(P).addScaledVector(away, 0.9).setY(0.6);
    shot.fov = 56;
    shot.wide = true;                                     // may stand outside the ropes (that side fades out)
    shot.until = fight.t + 2.6;
  }
  if (shot.pos.y < 1.6 && !shot.wide) {
    const lim = RING_HALF - 0.35;
    shot.pos.x = clamp(shot.pos.x, -lim, lim);
    shot.pos.z = clamp(shot.pos.z, -lim, lim);
  } else keepInside(shot.pos);
  fight.cut = shot;
  stage.cam.pos.copy(shot.pos);                      // a cut is instant
  stage.cam.look.copy(shot.look);
  if (stage.cam.vel) { stage.cam.vel.set(0, 0, 0); stage.cam.lookVel.set(0, 0, 0); }
  stage.camera.fov = shot.fov;
  stage.camera.updateProjectionMatrix();
}

function updateCamera(st, dt, t) {
  const s = stage;
  const cam = s.camera;
  const result = st.result;
  let target;
  let k = 1 - Math.exp(-dt * 3.6);
  if (result && result.winner) {
    // slow orbit around the winner
    fight.endT += dt;
    const W = fighterPos(st[result.winner], new THREE.Vector3());
    const a = fight.endT * 0.32 + (fight.endA || 0);
    target = { pos: keepInside(new THREE.Vector3(W.x + Math.sin(a) * 3.3, 2.45, W.z + Math.cos(a) * 3.3)),
      look: W.clone().setY(1.05), fov: 44 };
    k = 1 - Math.exp(-dt * 1.8);
  } else if (fight.cut && t < fight.cut.until) {
    target = fight.cut;
    k = 1 - Math.exp(-dt * 0.8);                       // a cut drifts a little while it holds
  } else {
    const wasCut = !!fight.cut;
    fight.cut = null;
    target = gameplayShot(st, dt);
    if (wasCut) {
      // cut back to the gameplay camera (instant, like a broadcast switch)
      s.cam.pos.copy(target.pos);
      s.cam.look.copy(target.look);
      if (s.cam.vel) { s.cam.vel.set(0, 0, 0); s.cam.lookVel.set(0, 0, 0); }
    }
  }
  // spring-damped follow: a little inertia and lag on fast moves, never a jerk
  if (!s.cam.vel) { s.cam.vel = new THREE.Vector3(); s.cam.lookVel = new THREE.Vector3(); }
  const cut = !!(fight.cut && t < fight.cut.until);
  const kS = cut ? 3 : (result && result.winner ? 4 : 16);
  const cS = 2 * Math.sqrt(kS) * 0.92;
  const kL = cut ? 6 : 30;
  const cL = 2 * Math.sqrt(kL);
  const sub = Math.max(1, Math.ceil(dt / 0.01));
  const h = dt / sub;
  for (let i = 0; i < sub; i++) {
    s.cam.vel.addScaledVector(camTmp.a.copy(target.pos).sub(s.cam.pos), kS * h).addScaledVector(s.cam.vel, -cS * h);
    s.cam.pos.addScaledVector(s.cam.vel, h);
    s.cam.lookVel.addScaledVector(camTmp.b.copy(target.look).sub(s.cam.look), kL * h).addScaledVector(s.cam.lookVel, -cL * h);
    s.cam.look.addScaledVector(s.cam.lookVel, h);
  }
  void k;
  fight.fovKick = Math.max(0, fight.fovKick - dt * 3.2);
  const wantFov = target.fov - 7 * fight.fovKick;
  if (Math.abs(cam.fov - wantFov) > 0.05) {
    cam.fov += (wantFov - cam.fov) * (1 - Math.exp(-dt * (fight.fovKick > 0.05 ? 18 : 4)));
    cam.updateProjectionMatrix();
  }
  s.cam.shake = Math.max(0, s.cam.shake - dt * 1.6);
  const sh = s.cam.shake * s.cam.shake;
  const hand = sway(t, 0.035);
  cam.position.copy(s.cam.pos);
  cam.position.x += hand.x + (Math.random() - 0.5) * sh * 0.5;
  cam.position.y += hand.y + (Math.random() - 0.5) * sh * 0.5;
  cam.lookAt(s.cam.look);
  cam.rotation.z += (Math.random() - 0.5) * sh * 0.05;
  const camR = Math.hypot(cam.position.x, cam.position.z);
  const inBeam = 1 - clamp((camR - 2.2) / 2.6, 0, 1);
  s.haze.material.uniforms.uStrength.value = 0.15 - 0.115 * inBeam;
  // ropes: the side the camera is behind fades out, so no rope ever crosses the fighters
  const cp = cam.position;
  s.ropeSides.forEach(function (sd) {
    const outside = (cp.x * sd.nx + cp.z * sd.nz) > RING_HALF - 0.15 && cp.y < 4;
    sd.k += ((outside ? 0 : 1) - sd.k) * Math.min(1, dt * 9);
    const vis = sd.k > 0.03;
    if (sd.group.visible !== vis) sd.group.visible = vis;
    if (vis) sd.mats.forEach(function (m) { m.opacity = sd.k; });
  });
  s.cornerPosts.forEach(function (c) {
    const near = Math.hypot(cp.x - c.x, cp.z - c.z) < 1.5 && (Math.abs(cp.x) > RING_HALF - 0.2 || Math.abs(cp.z) > RING_HALF - 0.2);
    c.k += ((near ? 0 : 1) - c.k) * Math.min(1, dt * 9);
    c.objs.forEach(function (o) {
      o.visible = c.k > 0.03;
      o.material.transparent = c.k < 0.99;
      o.material.opacity = c.k;
    });
  });
  // remember the gameplay camera's floor directions for screen-relative controls
  const g = fight.cut || (result && result.winner) ? fight.basisShot : target;
  if (!fight.cut && !(result && result.winner)) fight.basisShot = target;
  if (g) {
    const f = g.look.clone().sub(g.pos).setY(0);
    if (f.lengthSq() > 1e-6) {
      f.normalize();
      fight.basis = { fx: f.x, fz: f.z, rx: -f.z, rz: f.x };
    }
  }
}

/* ---------- public ---------- */

function isReady() { return enabled && !!template && !failed; }

function start(wrap, opts) {
  if (!isReady()) return false;
  preload([opts && opts.red && opts.red.design, opts && opts.blue && opts.blue.design]);   // ready for the next fight at the latest
  try {
    if (!stage) stage = buildStage();
  } catch (e) {
    failed = true;
    return false;
  }
  stop();
  fight = {
    wrap: wrap, opts: opts, popups: [], size: { w: 1, h: 1 }, t: 0, endT: 0, lastX: {}, hitStop: 0, excite: 0,
    me: opts.playerSide || null, cut: null, basis: null, basisShot: null, endA: Math.random() * 6.28, debris: [], rings: [],
    fovKick: 0,
    red: makeFighter(opts.red, 'red'),
    blue: makeFighter(opts.blue, 'blue')
  };
  stage.scene.add(fight.red.root, fight.blue.root);
  wrap.insertBefore(stage.renderer.domElement, wrap.firstChild);
  wrap.classList.add('is-3d');
  stage.cam.pos.set(opts.playerSide === 'blue' ? 4.5 : -4.5, 2.4, 2.2);
  stage.cam.look.set(0, 1, 0);
  stage.cam.shake = 0;
  stage.perf.acc = 0;
  stage.perf.frames = 0;
  applyQuality(startQuality());
  // laptops on High get the 2k texture set
  if (stage.quality === 'high' && !isPhone && [fight.red, fight.blue].some(function (n) { return n && n.modelTag === 'v4'; })) {
    loadHiRes('../assets/3d/tex2k/').then(function (t) {
      hiresTex = t;
      if (t && fight) ['red', 'blue'].forEach(function (sd) { if (fight[sd].setTextures) fight[sd].setTextures(t); });
    });
  }
  window.addEventListener('resize', measure);
  return true;
}

function poseOne(node, f, st, side, dt) {
  const x = wx(f.x);
  const z = wz(f.z === undefined ? 500 : f.z);
  node.root.position.set(x, 0, z);
  if (f.yaw !== undefined) node.root.rotation.y = rotY(f.yaw);
  if (node.isBag) {
    node.swingV += -node.swing * 40 * dt;
    node.swingV *= 1 - 1.8 * dt;
    node.swing += node.swingV * dt;
    node.pivot.rotation.z = node.swing;
    return;
  }
  const last = fight.lastX[side];
  fight.lastX[side] = { x: f.x, z: f.z || 500 };
  const yaw = f.yaw === undefined ? (side === 'red' ? 0 : Math.PI) : f.yaw;
  let fwd = 0;
  let sideMove = 0;
  let groundSpeed = 0;
  if (last && dt > 0) {
    const vx = (f.x - last.x) / dt;            // px per second
    const vz = ((f.z || 500) - last.z) / dt;
    // smooth the measured speed a little (frame times wobble)
    node.vx = lerp0(node.vx || 0, vx, 0.35);
    node.vz = lerp0(node.vz || 0, vz, 0.35);
    const dx = node.vx / 160;
    const dz = node.vz / 160;
    fwd = clamp(dx * Math.cos(yaw) + dz * Math.sin(yaw), -1, 1);
    sideMove = clamp(-dx * Math.sin(yaw) + dz * Math.cos(yaw), -1, 1);
    groundSpeed = Math.hypot(node.vx, node.vz) * PX;
  }
  // a shove from a hit is not walking: don't play steps for it
  if (f.action === 'stagger' || node.recoil > 0.5) { fwd *= 0.3; sideMove *= 0.3; }
  const other = st[side === 'red' ? 'blue' : 'red'];
  const centers = Math.hypot(other.x - f.x, (other.z || 500) - (f.z || 500)) * PX;
  let reachNeed = 0;
  if (f.move && MOVE_REACH[f.move]) reachNeed = Math.min(centers - 1.0, MOVE_REACH[f.move] * PX - 0.3);
  const health = f.maxIntegrity ? f.integrity / f.maxIntegrity : 1;
  const hurt = f.action === 'down' ? 0 : clamp((0.35 - health) / 0.3, 0, 1);
  const win = !!(st.result && st.result.winner === side);
  node.poseFight(f, {
    dt: dt, t: fight.t, moving: Math.hypot(fwd, sideMove), moveDir: fwd, moveSide: sideMove, reachNeed: reachNeed,
    groundSpeed: groundSpeed,
    win: win, hurt: hurt, seed: side === 'red' ? 0 : 2, rush: f.action === 'rush', kneel: f.action === 'repair',
    taunt: st.phase === 'count' && other.action === 'down' && f.action !== 'down',
    ko: !!(st.result && st.result.method === 'ko' && st.result.winner !== side)
  });
  // eyes: flicker when badly hurt, dim when down, dark after a KO
  let eyes = 1;
  if (st.result && st.result.method === 'ko' && st.result.winner !== side) eyes = 0;
  else if (f.action === 'down') eyes = Math.random() < 0.15 ? 0.6 : 0.15;
  else if (hurt > 0) eyes = Math.random() < 0.08 * hurt * 4 ? 0.1 : 1 - 0.4 * hurt;
  node.setEyes(eyes);
  node.setDamage(clamp(1 - health, 0, 1) * 0.8);
}

function timeScale() {
  return fight && fight.slow > 0 ? 0.28 : 1;
}

function render(st, dt, paused) {
  if (!fight) return;
  const real = paused ? 0 : dt / 1000;
  if (fight.slow > 0) fight.slow -= real;
  const d = real * timeScale();
  fight.t += d;
  fight.flash = Math.max(0, (fight.flash || 0) - real * 3);
  stage.finish.uniforms.uFlash.value = fight.flash * 0.55;
  if (!QUALITY[stage.quality].post && fight.flash > 0.05) stage.flash.intensity = Math.max(stage.flash.intensity, 30 * fight.flash);
  let poseDt = d;
  if (fight.hitStop > 0) { fight.hitStop -= d; poseDt = d * 0.15; }
  fight.excite = Math.max(0, fight.excite - d * 0.8);
  poseOne(fight.red, st.red, st, 'red', poseDt);
  poseOne(fight.blue, st.blue, st, 'blue', poseDt);
  wear(fight.red, st.red, d);
  wear(fight.blue, st.blue, d);
  updateDebris(d);
  updateRings(d);
  updateSmoke(d);
  skillFx(fight.red, st.red, d);
  skillFx(fight.blue, st.blue, d);
  updateCamera(st, d, fight.t);
  updateSparks(d);
  updateHall(d, fight.t, fight.excite);
  const Q = QUALITY[stage.quality];
  stage.frameNo += 1;
  if (Q.live && stage.frameNo % Q.live === 0) renderFeed(st);
  if (Q.mirror) renderMirror();
  if (Q.post) stage.composer.render(d);
  else stage.renderer.render(stage.scene, stage.camera);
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
    if (att.isBag) at = tmpV.set(wx(st[e.side].x) + dir * 0.4, 1.4, wz(st[e.side].z || 500));
    else at = att.fistWorld(att._hand(e.move, st[e.side].punchId), tmpV);
    const pdx = st[e.target].x - st[e.side].x;
    const pdz = (st[e.target].z || 500) - (st[e.side].z || 500);
    const pl = Math.hypot(pdx, pdz) || 1;
    burst(at.clone(), dir, e.blocked, big, pdx / pl, pdz / pl);
    if (!e.blocked && e.damage >= 6) shards(at, pdx / pl, pdz / pl, e.damage >= 10 ? 5 : 2);
    if (!e.blocked && e.damage >= 8 && def.addDent) {
      def.addDent(at, e.damage >= 11 ? 0.2 : 0.14, e.move === 'uppercut' || e.move === 'hook' || e.move === 'backfist' ? 'head' : 'chest');
    }
    if (e.move === 'pound') {
      // Ground Pound: the shockwave shakes a loose plate off
      if (att.slam) att.slam();
      groundShock(att.root.position);
      if (!def.isBag && Math.random() < 0.6) throwPiece(def, pieceFor('jab', Math.random() < 0.5 ? 1 : -1), pdx / pl, pdz / pl, 0.8);
    } else if (e.move === 'rocket' && !e.blocked) {
      fight.hitStop = Math.max(fight.hitStop, 0.14);
      stage.cam.shake = Math.max(stage.cam.shake, 0.9);
      shards(at, pdx / pl, pdz / pl, 6);
      if (!fight.cut) cutTo('impact', st, e.target);
    }
    // the camera punches in with the power of the hit
    if (!e.blocked) fight.fovKick = Math.max(fight.fovKick, clamp(e.damage / 14, 0.15, 1));
    if (def.isBag) def.swingV += -dir * (e.move === 'uppercut' ? 2.6 : e.move === 'hook' ? 2 : 1.4);
    else {
      // recoil scales with the hit's real damage
      def.recoil = e.blocked ? 0.22 : clamp(e.damage / 13, 0.3, 1);
      def.hitPulse = (def.hitPulse || 0) + 1;
      const A = st[e.side];
      const D = st[e.target];
      let hx = (D.x - A.x);
      let hz = ((D.z || 500) - (A.z || 500));
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl; hz /= hl;
      // a hook comes in from the side of the punching hand
      if (e.move === 'hook') {
        const hand = att._hand ? att._hand('hook', st[e.side].punchId) : 'L';
        const sgn = hand === 'L' ? 1 : -1;
        const sx = -hz * sgn;
        const sz = hx * sgn;
        hx = hx * 0.5 + sx * 0.85; hz = hz * 0.5 + sz * 0.85;
      }
      def.hitMove = e.move;
      def.hitImpulse(hx, hz, e.blocked ? 0.25 : clamp(e.damage / 11, 0.35, 1.4), false);
      // a heavy clean hit can break a plate off where it lands; more likely as the robot gets weaker
      const health = D.maxIntegrity ? D.integrity / D.maxIntegrity : 1;
      if (!e.blocked && (e.damage >= 9 || e.finisher) && health < 0.7) {
        const chance = (e.finisher ? 0.9 : 0) + (0.75 - health) * 0.9;
        if (Math.random() < chance) throwPiece(def, pieceFor(e.move, def.hitSide || 0), hx, hz, e.finisher ? 1.4 : 1);
      }
    }
    stage.cam.shake = Math.max(stage.cam.shake, e.blocked ? 0.15 : clamp(e.damage / 18, 0.25, 0.8));
    // hit-stop scaled to the punch
    if (!e.blocked) fight.hitStop = Math.max(fight.hitStop, e.move === 'uppercut' ? 0.12 : e.move === 'hook' ? 0.08 : 0.035);
    if (e.finisher) {
      // the finisher: slow motion, a white flash and the close-up, every time
      fight.slow = 0.9;
      fight.flash = 0.7;                                     // the only full-screen flash besides the KO
      stage.cam.shake = 1;
      cutTo('impact', st, e.target);
    } else if (!e.blocked && (e.move === 'uppercut' || e.damage >= 9 || e.combo >= 2) && !fight.cut && Math.random() < 0.7) {
      cutTo('impact', st, e.target);
    }
    fight.excite = Math.min(1, fight.excite + (e.blocked ? 0.05 : big ? 0.35 : 0.12));
  } else if (e.type === 'miss') {
    // a whiff: no text; the other robot slips away from it
    const target = fight[e.side === 'red' ? 'blue' : 'red'];
    if (!target.isBag && !e.dodged && e.move !== 'pound') target.slipPulse = Math.random() < 0.5 ? 1 : -1;
    if (e.move === 'pound') {
      const a2 = fight[e.side];
      if (a2.slam) a2.slam();
      groundShock(a2.root.position);
    }
  } else if (e.type === 'skill') {
    const node = fight[e.side];
    if (e.id === 'emp_shock') { ringPulse(node.root.position, '#7fc8ff', 1.3); if (node.playOnce) node.playOnce('emp_stun'); }
    else if (e.id === 'counter_parry') { ringPulse(node.root.position, '#ffffff', 0.5); if (node.playOnce) node.playOnce('counter_parry'); }
    else if (e.id === 'overdrive') {
      for (let k = 0; k < 4; k++) smallSparks(node.jointWorld(k % 2 ? 'shoulderL' : 'shoulderR', new THREE.Vector3()), '#ff7a1a');
      if (node.playOnce) node.playOnce('overdrive_powerup');
    }
  } else if (e.type === 'repaired') {
    const node = fight[e.side];
    if (node.refitOne) node.refitOne();
    ringPulse(node.root.position, '#9fe8b0', 0.7);
  } else if (e.type === 'stun') {
    const t = fight[e.target];
    if (!t.isBag) {
      for (let k = 0; k < 5; k++) smallSparks(t.jointWorld(['neck', 'shoulderL', 'shoulderR', 'hips'][k % 4], new THREE.Vector3()), '#9fd8ff');
      t.hitImpulse(0, 0, 0.5, false);
    }
    stage.cam.shake = Math.max(stage.cam.shake, 0.4);
  } else if (e.type === 'parry') {
    const d = fight[e.side];
    const at = d.isBag ? d.root.position.clone().setY(1.3) : d.fistWorld('L', new THREE.Vector3());
    burst(at, 1, true, true);
    ringPulse(d.root.position, '#ffffff', 0.9);
    fight.hitStop = Math.max(fight.hitStop, 0.1);
    fight.fovKick = Math.max(fight.fovKick, 0.5);
  } else if (e.type === 'breaker') {
    const d = fight[e.side];
    ringPulse(d.root.position, '#a586ff', 1.1);
    stage.cam.shake = Math.max(stage.cam.shake, 0.5);
    const t = fight[e.target];
    if (t.hitImpulse) {
      const dx = t.root.position.x - d.root.position.x;
      const dz = t.root.position.z - d.root.position.z;
      const l = Math.hypot(dx, dz) || 1;
      t.hitImpulse(dx / l, dz / l, 0.9, false);
    }
  } else if (e.type === 'knockdown') {
    cutTo('knockdown', st, e.side);
    stage.cam.shake = 1;
    fight.hitStop = 0.25;
    fight.excite = 1;
  } else if (e.type === 'ko') {
    const loser = fight[e.side];
    if (loser && loser.hitImpulse) {
      const w = fight[e.side === 'red' ? 'blue' : 'red'];
      const dx = loser.root.position.x - w.root.position.x;
      const dz = loser.root.position.z - w.root.position.z;
      const l = Math.hypot(dx, dz) || 1;
      loser.hitImpulse(dx / l, dz / l, 1.5, true);
      // heavy destruction: the remaining plates fly off with sparks and a burst of smoke
      const left = loser.isKit ? ['part_helmet', 'part_shoulder_L', 'part_shoulder_R', 'part_chest_L', 'part_shin_R'] :
        loser.partsLeft().filter(function (n) { return n.indexOf('shin') === -1 || Math.random() < 0.5; });
      left.sort(function () { return Math.random() - 0.5; }).slice(0, 5).forEach(function (n) { throwPiece(loser, n, dx / l, dz / l, 1.5); });
      const at = loser.jointWorld('neck', new THREE.Vector3());
      for (let i = 0; i < 10; i++) puff(at, 2, true);
      burst(at, dx >= 0 ? 1 : -1, false, true);
      if (batteredTex && USE_BATTERED) loser.setBattered(batteredTex, true);
    }
    fight.slow = 1.4;
    fight.flash = 0.8;
    stage.cam.shake = 1.1;
    fight.hitStop = 0.5;
    fight.excite = 1;
  }
}

function stop() {
  if (!fight) return;
  window.removeEventListener('resize', measure);
  ['red', 'blue'].forEach(function (side) {
    const n = fight[side];
    if (n.dispose) n.dispose();
    else if (n.root.parent) n.root.parent.remove(n.root);
  });
  if (stage.renderer.domElement.parentNode) stage.renderer.domElement.parentNode.removeChild(stage.renderer.domElement);
  fight.wrap.classList.remove('is-3d');
  stage.sparks.forEach(function (p) { p.life = 0; });
  stage.smoke.forEach(function (p) { p.life = 0; p.s.visible = false; });
  fight.rings.forEach(function (r) { stage.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); });
  fight.debris.forEach(function (d) {
    if (d.o.parent) d.o.parent.remove(d.o);
    d.o.traverse(function (m) {
      if (m.geometry && m.geometry !== chunkGeo && m.geometry !== shardGeo) m.geometry.dispose();
      if (m.material && m.material.isMeshPhysicalMaterial && !m.material.name) m.material.dispose();
    });
  });
  fight = null;
}

function setEnabled(on) {
  enabled = !!on;
  writePref(PREF_KEY, on ? 'on' : 'off');
  if (on) load();
}

function setQuality(level) {
  if (level !== 'auto' && !QUALITY[level]) return;
  qualityPref = level;
  writePref(QUALITY_KEY, level);
  if (fight) applyQuality(startQuality());
}

arena.stage3d = {
  isReady: isReady,
  isEnabled: function () { return enabled; },
  isSupported: function () { return !failed && webglOK(); },
  start: start, render: render, onEvent: onEvent, stop: stop, setEnabled: setEnabled,
  preload: preload,
  setQuality: setQuality,
  floorBasis: function () { return fight && fight.basis ? fight.basis : null; },
  timeScale: timeScale,
  quality: function () { return { setting: qualityPref, now: stage ? stage.quality : startQuality() }; },
  isActive: function () { return !!fight; }
};

load();
