/*
 * Steel Fighters in 3D: the shared robot (used by the FightTgthr arena and the Frstborn garage).
 * - loadTemplate(url): loads the rigged robot GLB once.
 * - new Robot3D(template, design): one robot you can paint, size from its parts, and pose.
 * Poses are made in code from the 12 rig bones (guard, jab, hook, uppercut, block, dodge, hit, fall, win).
 * When the GLB carries animation clips (idle_guard, walk, jab, ...), those play instead, blended.
 * Model space: +Z is forward, +Y up, +X is the robot's own left. 1 unit = 1 metre.
 */
import * as THREE from './three-0.170.0/three.module.min.js';
import { GLTFLoader } from './three-0.170.0/GLTFLoader.js';
import * as SkeletonUtils from './three-0.170.0/SkeletonUtils.js';
import { RGBELoader } from './three-0.170.0/RGBELoader.js';

export { THREE };

const BONES = ['root', 'hips', 'spine', 'spine_lower', 'spine_upper', 'neck', 'head', 'upper_arm.L', 'forearm.L',
  'hand.L', 'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'];
const PARTS = ['part_helmet', 'part_crest', 'part_chest_L', 'part_chest_R', 'part_shoulder_L', 'part_shoulder_R',
  'part_forearm_L', 'part_forearm_R', 'part_shin_L', 'part_shin_R'];
const CLIPS = ['idle_guard', 'walk', 'walk_back', 'strafe_left', 'strafe_right', 'turn_left', 'turn_right',
  'cross', 'hit_body', 'hit_head_left', 'hit_head_right', 'hit_uppercut', 'slip_left', 'slip_right', 'stumble_back',
  // skill clips from the Blender worker drop in under these names; until then the closest clip plus code poses are used
  'charge_rush', 'spinning_backfist', 'ground_pound', 'emp_stun', 'counter_parry', 'overdrive_powerup', 'rocket_fist',
  'pit_stop_repair',
  'limp_walk', 'limp_walk_back', 'limp_strafe_left', 'limp_strafe_right', 'limp_turn_left', 'limp_turn_right',
  'jab', 'hook', 'uppercut', 'block', 'dodge', 'hit_react', 'stagger_light', 'stagger_heavy',
  'knockdown', 'ko_collapse_destroyed', 'get_up', 'win'];
const LOOPS = {
  idle_guard: true, walk: true, walk_back: true, strafe_left: true, strafe_right: true, turn_left: true, turn_right: true,
  limp_walk: true, limp_walk_back: true, limp_strafe_left: true, limp_strafe_right: true, limp_turn_left: true,
  limp_turn_right: true, block: true
};

// bones the code layers touch after the clip player (hit springs, breathing, sagging guard, foot IK)
const LAYERED = ['hips', 'spine', 'head', 'upper_arm.L', 'upper_arm.R', 'forearm.L', 'forearm.R',
  'thigh.L', 'shin.L', 'thigh.R', 'shin.R', 'foot.L', 'foot.R'];

// Newer model files keep a hard paint mask in the coat map's green channel (red = gloss, green = 1 only on factory
// paint, blue = red). Older coat maps are grey (green = red). Told apart by looking at the picture once.
function hasPaintMask(tex) {
  if (!tex || !tex.image) return false;
  if (tex.userData.sfPaintMask !== undefined) return tex.userData.sfPaintMask;
  let found = false;
  try {
    const N = 64;
    const c = document.createElement('canvas');
    c.width = N; c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(tex.image, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    let differ = 0;
    for (let i = 0; i < d.length; i += 4) { if (Math.abs(d[i + 1] - d[i]) > 48) differ++; }
    found = differ > N * N * 0.003;
  } catch (e) { found = false; }
  tex.userData.sfPaintMask = found;
  return found;
}

let AO_FROM_ORM = false;   // the ORM red channel in v4 isn't real AO (it speckles); keep off
export function setAoFromOrm(on) { AO_FROM_ORM = !!on; }
const templates = {};

// Physically based steel: MeshPhysicalMaterial with the model's own maps, clearcoat for painted plates
// (masked in the shader so bare metal stays bare), and specular from the lights.
function toPhysical(src) {
  if (src.isMeshPhysicalMaterial || !src.isMeshStandardMaterial) return src;
  const m = new THREE.MeshPhysicalMaterial();
  ['name', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'side',
    'transparent', 'opacity', 'alphaTest', 'vertexColors', 'flatShading', 'envMapIntensity'].forEach(function (k) {
    if (src[k] !== undefined) m[k] = src[k];
  });
  m.color.copy(src.color);
  m.emissive.copy(src.emissive);
  m.emissiveIntensity = src.emissiveIntensity;
  m.normalScale.copy(src.normalScale);
  m.clearcoat = 0.7;
  m.clearcoatRoughness = 0.16;
  m.specularIntensity = 1;
  m.ior = 1.5;
  m.envMapIntensity = 1.25;
  return m;
}
const EYE = { x: 0.055, y: 0.13, z: 0.135 };   // eye spots in the head bone's space (metres)

// The battered texture set (same UVs as the main body): loaded once, shared by every robot.
let battered = null;
export function loadBattered(base) {
  if (!battered) {
    const L = new THREE.TextureLoader();
    const one = function (name, srgb) {
      return new Promise(function (resolve) {
        L.load(base + name, function (t) {
          t.flipY = false;
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          resolve(t);
        }, undefined, function () { resolve(null); });
      });
    };
    battered = Promise.all([one('sf-v4-pbr-battered-base-1k.jpg', true), one('sf-v4-pbr-battered-orm-1k.jpg', false),
      one('sf-v4-pbr-battered-normal-1k.jpg', false), one('sf-v4-pbr-battered-coat-1k.jpg', false)])
      .then(function (t) { return t[0] && t[1] && t[2] ? { model: 'v4', map: t[0], orm: t[1], normal: t[2], coat: t[3] } : null; });
  }
  return battered;
}

// The reflection environment: an HDRI turned into a PMREM once per renderer.
const envs = {};
export function loadEnvironment(renderer, url) {
  const key = url;
  if (!envs[key]) {
    envs[key] = new Promise(function (resolve) {
      new RGBELoader().load(url, function (hdr) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const tex = pmrem.fromEquirectangular(hdr).texture;
        hdr.dispose();
        pmrem.dispose();
        resolve(tex);
      }, undefined, function () { resolve(null); });
    });
  }
  return envs[key];
}

// The 2k texture set (same UVs) for laptops on High quality.
let hires = null;
export function loadHiRes(base) {
  if (!hires) {
    const L = new THREE.TextureLoader();
    const one = function (name, srgb) {
      return new Promise(function (resolve) {
        L.load(base + name, function (t) {
          t.flipY = false;
          t.anisotropy = 8;
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          resolve(t);
        }, undefined, function () { resolve(null); });
      });
    };
    hires = Promise.all([
      one('sf-v4-pbr-base-2k.jpg', true), one('sf-v4-pbr-orm-2k.jpg', false), one('sf-v4-pbr-normal-2k.jpg', false),
      one('sf-v4-pbr-emissive-2k.jpg', true), one('sf-v4-pbr-coat-2k.jpg', false)
    ]).then(function (t) {
      return t[0] && t[1] && t[2] ? { model: 'v4', map: t[0], orm: t[1], normal: t[2], emissive: t[3], coat: t[4] } : null;
    });
  }
  return hires;
}

// The four v5 fighters. A build made of one style all the way through (head, body, arms and legs all brawler, all
// speed or all tank) gets that style's robot; every mixed build, the starter robot included, gets the hero.
export const V5_STYLES = ['hero', 'brawler', 'speed', 'tank'];
export function fighterStyle(parts) {
  const P = parts || {};
  const kits = [P.head, P.body, P.arms, P.legs].map(function (p) { return p && p.kit ? p.kit : ''; });
  const same = kits[0] && kits.every(function (k) { return k === kits[0]; });
  return same && V5_STYLES.indexOf(kits[0]) > 0 ? kits[0] : 'hero';
}
export function fighterUrl(style) { return '../assets/3d/v5/steel-fighter-v5-' + style + '.glb'; }

export function loadTemplate(url) {
  if (!templates[url]) {
    templates[url] = new Promise(function (resolve, reject) {
      new GLTFLoader().load(url, function (gltf) {
        // which robot this is ('v4', 'v5-hero', 'kit'): the extra texture sets (2k, battered) only fit their own model
        const m = /steel-fighter-(v5-[a-z]+|v\d+|kit)/.exec(url);
        gltf.userData = gltf.userData || {};
        gltf.userData.sfModel = m ? m[1] : '';
        resolve(gltf);
      }, undefined, reject);
    });
  }
  return templates[url];
}

// Loads the animated robot if it exists, otherwise the plain rigged one.
export function loadBestTemplate(urls) {
  const list = urls.slice();
  function next() {
    const url = list.shift();
    if (!url) return Promise.reject(new Error('no robot model could be loaded'));
    return loadTemplate(url).catch(next);
  }
  return next();
}

function v(x, y, z) { return new THREE.Vector3(x, y, z).normalize(); }
function clamp01(t) { return Math.max(0, Math.min(1, t)); }
function smooth(t) { t = clamp01(t); return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeOut(t) { t = clamp01(t); return 1 - (1 - t) * (1 - t) * (1 - t); }

// Arm poses: [upper arm direction, forearm direction] in model space for the LEFT arm (s = +1).
// The right arm uses the same numbers with x flipped.
const ARM = {
  guard: [[0.15, -0.8, 0.55], [-0.6, 0.7, 0.35]],
  block: [[0.05, -0.4, 0.9], [-0.45, 0.88, 0.15]],
  jabC: [[0.25, -0.75, 0.25], [-0.55, 0.75, 0.3]],
  jabX: [[-0.12, 0.08, 1], [-0.1, 0.06, 1]],
  hookC: [[0.65, -0.55, -0.1], [-0.15, 0.55, 0.8]],
  hookX: [[0.75, 0.12, 0.65], [-0.95, 0.06, 0.3]],
  upC: [[0.2, -0.95, -0.05], [-0.25, 0.25, 0.95]],
  upX: [[0.02, 0.05, 1], [-0.2, 1, 0.25]],
  win: [[0.35, 0.92, 0.1], [0.1, 1, 0.05]],
  down: [[0.6, -0.3, 0.2], [0.5, -0.6, 0.3]],
  hurt: [[0.45, -0.7, 0.35], [-0.2, 0.5, 0.6]]
};
const LEG = {
  leadT: [0.08, -0.95, 0.3], leadS: [0.02, -0.97, -0.18],
  backT: [-0.08, -0.97, -0.22], backS: [-0.02, -0.95, -0.38],
  standT: [0.05, -1, 0.02], standS: [0, -1, -0.04]
};

function mixDir(out, a, b, t) {
  out.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
  return out;
}

export class Robot3D {
  constructor(gltf, opts) {
    const o = opts || {};
    this.root = new THREE.Group();          // placed and turned in the world
    this.body = new THREE.Group();          // lunges, falls and recoils inside root
    this.root.add(this.body);
    this.scaler = new THREE.Group();
    this.body.add(this.scaler);
    this.modelTag = (gltf.userData && gltf.userData.sfModel) || '';
    this.model = SkeletonUtils.clone(gltf.scene);
    this.scaler.add(this.model);
    this.materials = [];
    this.baseColours = [];
    this.uniforms = {
      uPaint: { value: new THREE.Color(1, 1, 1) },
      uPaintAmt: { value: 0.0 },
      uDamage: { value: 0.0 },
      uCoatMask: { value: 1.0 }           // paint mask: 0 = orange hue, 1 = coat map's red + colour test, 2 = coat map's green (hard mask)
    };
    const self = this;
    this.model.traverse(function (obj) {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = o.receiveShadow !== false;
      obj.frustumCulled = false;
      obj.material = toPhysical(obj.material.clone());
      const mname = obj.material.name || '';
      if (mname === 'SF_Eyes' || mname === 'SF_Kit_Glow') { self.modelEyes = self.modelEyes || []; self.modelEyes.push(obj.material); return; }
      if (mname.indexOf('SF_Decal') === 0) {
        // numbers and marks on the plates: no paint shader, drawn just in front of the surface so they never flicker
        obj.castShadow = false;
        obj.material.polygonOffset = true;
        obj.material.polygonOffsetFactor = -2;
        obj.material.polygonOffsetUnits = -2;
        self.decalMats = self.decalMats || [];
        self.decalMats.push(obj.material);
        return;
      }
      if (mname.indexOf('SF_Kit_') === 0) {
        // painted steel, not plastic: lacquered paint, metallic trim, bare-metal joints
        const km = obj.material;
        if (mname === 'SF_Kit_Paint') { km.metalness = 0.35; km.roughness = 0.42; km.clearcoat = 0.8; km.clearcoatRoughness = 0.12; }
        else if (mname === 'SF_Kit_Trim') { km.metalness = 0.85; km.roughness = 0.32; km.clearcoat = 0.3; }
        else if (mname === 'SF_Kit_Metal') { km.metalness = 1; km.roughness = 0.26; km.clearcoat = 0; }
        km.envMapIntensity = 1.2;
        self.kitMats = self.kitMats || [];
        self.kitMats.push(km);
        return;
      }
      self._prepMaterial(obj.material);
      self.materials.push(obj.material);
      self.baseColours.push(obj.material.color.clone());
    });
    this._syncPaintMask();

    this.bones = {};
    this.model.traverse(function (obj) {
      if (!obj.isBone) return;
      BONES.forEach(function (name) {
        if (obj.name === name || obj.name === THREE.PropertyBinding.sanitizeNodeName(name)) self.bones[name] = obj;
      });
    });
    // the 20-bone rig splits the spine: the upper part carries the arms and the neck
    if (!this.bones.spine && this.bones.spine_upper) this.bones.spine = this.bones.spine_upper;
    // modular kit (steel-fighter-kit.glb): one mesh per style per slot, shown one at a time
    this.kit = {};
    ['head', 'torso', 'arms', 'legs'].forEach(function (slot) {
      ['brawler', 'speed', 'tank'].forEach(function (style) {
        const o = self.model.getObjectByName('kit_' + slot + '_' + style);
        if (o) { self.kit[slot] = self.kit[slot] || {}; self.kit[slot][style] = o; }
      });
    });
    this.isKit = Object.keys(this.kit).length > 0;
    if (this.isKit) this.setKit({});
    this.parts = {};
    PARTS.forEach(function (n) {
      const o = self.model.getObjectByName(n);
      if (o) self.parts[n] = o;
    });
    this.ok = ['spine', 'upper_arm.L', 'forearm.L', 'upper_arm.R', 'forearm.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R']
      .every(function (n) { return !!self.bones[n]; });

    // Rest data, measured with the robot at the origin and unturned.
    this.root.updateMatrixWorld(true);
    this.rest = {};
    Object.keys(this.bones).forEach(function (name) {
      const b = self.bones[name];
      const q = new THREE.Quaternion();
      b.getWorldQuaternion(q);
      self.rest[name] = {
        local: b.quaternion.clone(), pos: b.position.clone(), scale: b.scale.clone(),
        modelQ: q, dir: new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize()
      };
    });
    // Eyes: two small glowing lenses on the head bone (bloom picks them up; they flicker when hurt, go dark on a KO).
    this.eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#2ee6c5').multiplyScalar(2.2), toneMapped: false });
    this.eyes = new THREE.Group();
    const eyeGeo = new THREE.SphereGeometry(0.022, 10, 8);
    [-1, 1].forEach(function (sx) {
      const e = new THREE.Mesh(eyeGeo, self.eyeMat);
      e.position.set(sx * EYE.x, EYE.y, EYE.z);
      self.eyes.add(e);
    });
    if (this.bones.head) this.bones.head.add(this.eyes);
    if (this.modelEyes && this.modelEyes.length) this.eyes.visible = false;
    const box = new THREE.Box3().setFromObject(this.model);
    this.height = Math.max(0.5, box.max.y - box.min.y);
    this.spr = { sp: 0, spV: 0, sr: 0, srV: 0, hp: 0, hpV: 0, hr: 0, hrV: 0, hy: 0, hyV: 0, kn: 0, knV: 0 };
    this.hipsAnimated = (gltf.animations || []).some(function (c) {
      return c.tracks.some(function (tr) { return /(^|\/)hips\.position$/.test(tr.name); });
    });
    this._initFeet();

    // Animation clips (when the animated GLB is in).
    this.mixer = null;
    this.actions = {};
    if (gltf.animations && gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(this.model);
      gltf.animations.forEach(function (clip) {
        if (CLIPS.indexOf(clip.name) === -1) return;
        const a = self.mixer.clipAction(clip);
        if (!LOOPS[clip.name]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        self.actions[clip.name] = a;
      });
      if (!this.actions.idle_guard) this.mixer = null;
    }
    this.clip = null;
    this.clipKey = '';

    // Live pose state (smoothed directions per bone).
    this.cur = {};
    this.tgt = {};
    ['upper_arm.L', 'forearm.L', 'upper_arm.R', 'forearm.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R'].forEach(function (n) {
      self.cur[n] = self.rest[n] ? self.rest[n].dir.clone() : new THREE.Vector3(0, -1, 0);
      self.tgt[n] = self.cur[n].clone();
    });
    this.spine = { yaw: 0, lean: 0, roll: 0 };
    this.head = { pitch: 0 };
    this.hipsDrop = 0;
    this.lunge = 0;
    this.recoil = 0;          // 0..1, kicks back on a hit and fades
    this.fall = 0;            // 0 standing .. 1 flat on the back
    this.walkPhase = 0;
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._q3 = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
  }

  /* ---------- looks: paint and parts ---------- */

  // The real baked PBR textures stay (albedo, normal, roughness, metal). Paint is a gentle multiply only where the
  // surface is NOT metal (the painted plates), so bare steel stays worn steel. Roughness gets a realistic floor
  // (matte worn paint, never glossy plastic), and the ORM texture's red channel is used as ambient occlusion.
  _prepMaterial(m) {
    const u = this.uniforms = this.uniforms || {
      uPaint: { value: new THREE.Color(1, 1, 1) },
      uPaintAmt: { value: 0.0 },
      uDamage: { value: 0.0 },
      uCoatMask: { value: 1.0 }           // paint mask: 0 = orange hue, 1 = coat map's red + colour test, 2 = coat map's green (hard mask)
    };
    if (m.metalnessMap && !m.aoMap && AO_FROM_ORM) { m.aoMap = m.metalnessMap; m.aoMapIntensity = 0.8; }
    m.roughness = 1;
    m.metalness = 1;
    m.onBeforeCompile = function (shader) {
      shader.uniforms.uPaint = u.uPaint;
      shader.uniforms.uPaintAmt = u.uPaintAmt;
      shader.uniforms.uDamage = u.uDamage;
      shader.uniforms.uCoatMask = u.uCoatMask;
      shader.fragmentShader = 'uniform vec3 uPaint;\nuniform float uPaintAmt;\nuniform float uDamage;\nuniform float uCoatMask;\n' +
        shader.fragmentShader
          .replace('#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\n  float sfRoughRaw = roughnessFactor;')
          .replace('#include <metalnessmap_fragment>',
            '#include <metalnessmap_fragment>\n' +
            '  vec3 sfC = diffuseColor.rgb;\n' +
            '  float sfMax = max(sfC.r, max(sfC.g, sfC.b));\n' +
            '  float sfMin = min(sfC.r, min(sfC.g, sfC.b));\n' +
            '  float sfSat = (sfMax - sfMin) / max(sfMax, 1e-4);\n' +
            '  float sfWarm = smoothstep(0.0, 0.04, sfC.r - sfC.g) * smoothstep(0.0, 0.03, sfC.g - sfC.b);\n' +
            // Factory paint = coloured, bright enough, and on a painted plate. A model with a coat map marks its painted
            // plates there (red channel; worn paint goes down to about 0.1), whatever colour the paint is. Without one
            // the paint is found by its warm orange hue. White stripes, numbers and chips keep their own colour.
            '  float sfPlate = sfWarm;\n' +
            '#ifdef USE_CLEARCOATMAP\n' +
            '  vec4 sfCoatTex = texture2D(clearcoatMap, vClearcoatMapUv);\n' +
            '  sfPlate = mix(sfWarm, smoothstep(0.06, 0.16, sfCoatTex.r), min(uCoatMask, 1.0));\n' +
            '#endif\n' +
            '  float sfAccent = smoothstep(0.42, 0.62, sfSat) * smoothstep(0.08, 0.2, sfMax) * sfPlate;\n' +
            // a file with a hard paint mask (coat map's green channel): that mask is the answer, no colour test
            '#ifdef USE_CLEARCOATMAP\n' +
            '  sfAccent = mix(sfAccent, sfCoatTex.g, clamp(uCoatMask - 1.0, 0.0, 1.0));\n' +
            '#endif\n' +
            '  float sfLum = dot(sfC, vec3(0.299, 0.587, 0.114));\n' +
            '  float sfPL = max(dot(uPaint, vec3(0.299, 0.587, 0.114)), 0.06);\n' +
            '  vec3 sfPainted = min(uPaint * (sfLum / sfPL), vec3(1.0));\n' +
            '  diffuseColor.rgb = mix(sfC, sfPainted, 0.92 * uPaintAmt * sfAccent);\n' +
            '  float sfMetal = smoothstep(0.35, 0.8, metalnessFactor);\n' +
            '  roughnessFactor = mix(clamp(sfRoughRaw * 1.05 + 0.08, 0.42, 1.0), clamp(sfRoughRaw * 0.9 + 0.22, 0.5, 0.82), sfMetal);\n' +
            '  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.44, 0.47), sfMetal);\n' +
            '  diffuseColor.rgb *= 1.0 - 0.35 * uDamage;\n' +
            '  roughnessFactor = mix(roughnessFactor, 1.0, 0.4 * uDamage);\n' +
            '  float sfCoat = 0.35 * (1.0 - sfMetal) * (1.0 - 0.7 * uDamage);')
          .replace('#include <lights_physical_fragment>',
            '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= sfCoat;\n#endif');
    };
    m.customProgramCacheKey = function () { return 'sf-paint-v8'; };
  }

  setPaint(mainHex, glowHex) {
    this.uniforms.uPaint.value.set(mainHex || '#ff7a1a');
    this.uniforms.uPaintAmt.value = 0.92;
    this.glow = glowHex || '#2ee6c5';
    this.eyeColour = new THREE.Color(this.glow);
    this.setEyes(1);
  }

  // 0 = dark, 1 = full glow
  setEyes(k) {
    const c = this.eyeColour || new THREE.Color('#2ee6c5');
    this.eyeMat.color.copy(c).multiplyScalar(0.05 + 12 * Math.max(0, k));
    if (this.modelEyes) {
      const kk = Math.max(0, k);
      this.modelEyes.forEach(function (m) {
        m.emissive.copy(c);
        m.emissiveIntensity = 0.1 + 12 * kk;
        m.color.copy(c).multiplyScalar(kk > 0.05 ? 1 : 0.15);
      });
    }
  }

  setDamage(k) {
    const v = Math.max(this.wearBase || 0, Math.min(1, k));
    this.uniforms.uDamage.value = v;
    if (this.kitMats && Math.abs((this.kitDamage || 0) - v) > 0.02) {
      this.kitDamage = v;
      this.kitMats.forEach(function (m) {
        if (m.userData.baseRough === undefined) { m.userData.baseRough = m.roughness; m.userData.baseColor = m.color.clone(); }
        m.roughness = Math.min(1, m.userData.baseRough + 0.35 * v);
        m.color.copy(m.userData.baseColor).multiplyScalar(1 - 0.3 * v);
      });
    }
  }

  /* ---------- the modular kit: styles, per-part colours, wear ---------- */

  // styles = { head, torso, arms, legs } each 'brawler' | 'speed' | 'tank'
  setKit(styles) {
    const self = this;
    Object.keys(this.kit).forEach(function (slot) {
      const want = styles && self.kit[slot][styles[slot]] ? styles[slot] : 'brawler';
      Object.keys(self.kit[slot]).forEach(function (style) { self.kit[slot][style].visible = style === want; });
    });
    this.kitStyles = styles || {};
  }

  // colours for one kit slot (or every slot): main paint, trim, glow
  setFinish(slot, main, trim, glow) {
    const self = this;
    const slots = slot ? [slot] : Object.keys(this.kit);
    slots.forEach(function (sl) {
      Object.keys(self.kit[sl] || {}).forEach(function (style) {
        self.kit[sl][style].traverse(function (m) {
          if (!m.material) return;
          const n = m.material.name || '';
          if (n === 'SF_Kit_Paint' && main) { m.material.color.set(main); m.material.userData.baseColor = m.material.color.clone(); }
          else if (n === 'SF_Kit_Trim' && trim) { m.material.color.set(trim); m.material.userData.baseColor = m.material.color.clone(); }
          else if (n === 'SF_Kit_Glow' && glow) { m.material.emissive.set(glow); m.material.color.set(glow); }
        });
      });
    });
    this.kitDamage = -1;                                      // re-apply wear/damage on the new colours
  }

  // wear 0..3 (factory new .. scrapyard): looks only
  setWear(level) {
    this.wearBase = [0, 0.12, 0.3, 0.5][Math.max(0, Math.min(3, level | 0))];
    this.setDamage(0);
  }

  // the whole look from a design file
  applyLook(design, parts) {
    const d = design || {};
    const paint = d.paint || {};
    const look = d.look || {};
    const P = parts || {};
    const kitOf = function (slot, part) { return part && part.kit ? part.kit : 'brawler'; };
    if (this.isKit) {
      this.setKit({ head: kitOf('head', P.head), torso: kitOf('body', P.body), arms: kitOf('arms', P.arms), legs: kitOf('legs', P.legs) });
      const trim = look.trim || '#9aa3ad';
      this.setFinish(null, paint.main || '#ff7a1a', trim, paint.glow || '#2ee6c5');
      const map = { head: 'head', body: 'torso', arms: 'arms', legs: 'legs' };
      const per = look.parts || {};
      const self = this;
      Object.keys(map).forEach(function (k) {
        const o = per[k];
        if (o && (o.main || o.trim)) self.setFinish(map[k], o.main || paint.main, o.trim || trim, null);
      });
    }
    this.setPaint(paint.main, paint.glow);
    this.setWear(Number.isInteger(look.wear) ? look.wear : 1);
  }

  /* ---------- progressive damage: battered textures and plates that come off ---------- */

  // 2 when the coat maps in use carry a hard paint mask in green, else 1 (see the paint shader)
  _syncPaintMask() {
    let any = false;
    let all = true;
    this.materials.forEach(function (m) {
      if (!m.clearcoatMap) return;
      any = true;
      if (!hasPaintMask(m.clearcoatMap)) all = false;
    });
    this.uniforms.uCoatMask.value = any && all ? 2 : 1;
  }

  // swap in a sharper texture set (same UVs) on the textured body and plates
  setTextures(set) {
    if (!set || this.isBattered || this.isKit) return;
    if (set.model && set.model !== this.modelTag) return;      // made for another robot's texture layout
    this.materials.forEach(function (m) {
      if (!m.map) return;
      m.map = set.map;
      m.metalnessMap = m.roughnessMap = set.orm;
      if (m.aoMap) m.aoMap = set.orm;
      m.normalMap = set.normal;
      if (set.emissive && m.emissiveMap) m.emissiveMap = set.emissive;
      if (set.coat && m.clearcoatMap) m.clearcoatMap = set.coat;
    });
    this.cleanMaps = null;                                   // the battered swap restores to these from now on
    this._syncPaintMask();
  }

  // swap the main body (and the plates) to the dented, scorched texture set
  setBattered(tex, on) {
    if (!tex || this.isKit || this.isBattered === !!on) return;
    if (tex.model && tex.model !== this.modelTag) return;      // made for another robot's texture layout
    const self = this;
    if (!this.cleanMaps) {
      this.cleanMaps = this.materials.map(function (m) {
        return { map: m.map, mr: m.metalnessMap, n: m.normalMap, ao: m.aoMap, coat: m.clearcoatMap || null };
      });
    }
    this.materials.forEach(function (m, i) {
      const c = self.cleanMaps[i];
      if (!c.map) return;                                   // untextured parts (underframe) stay as they are
      m.map = on ? tex.map : c.map;
      m.metalnessMap = m.roughnessMap = on ? tex.orm : c.mr;
      m.normalMap = on ? tex.normal : c.n;
      if (c.ao) m.aoMap = on ? tex.orm : c.ao;
      if (c.coat && tex.coat) m.clearcoatMap = on ? tex.coat : c.coat;      // burnt or chipped paint loses its gloss
    });
    this.isBattered = !!on;
    this._syncPaintMask();
  }

  partsLeft() {
    const self = this;
    return Object.keys(this.parts).filter(function (n) { return self.parts[n].visible; });
  }

  // Hide one plate and return a loose rigid copy at the exact place it was (for the stage's debris physics).
  knockOff(name) {
    const o = this.parts[name];
    if (!o || !o.visible) return null;
    this.root.updateMatrixWorld(true);
    const meshes = [];
    o.traverse(function (m) { if (m.isSkinnedMesh || m.isMesh) meshes.push(m); });
    if (!meshes.length) return null;
    const group = new THREE.Group();
    let placed = false;
    meshes.forEach(function (sm) {
      const geo = sm.geometry;
      let M = new THREE.Matrix4().copy(sm.matrixWorld);
      if (sm.isSkinnedMesh && sm.skeleton && geo.attributes.skinIndex) {
        // a plate rides one bone: world = bone * boneInverse * bindMatrix
        const bi = geo.attributes.skinIndex.getX(0);
        const bone = sm.skeleton.bones[bi];
        bone.updateWorldMatrix(true, false);
        M = new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, sm.skeleton.boneInverses[bi]).multiply(sm.bindMatrix);
      }
      const g2 = geo.clone();
      g2.deleteAttribute('skinIndex');
      g2.deleteAttribute('skinWeight');
      g2.computeBoundingBox();
      const c = g2.boundingBox.getCenter(new THREE.Vector3());
      g2.translate(-c.x, -c.y, -c.z);
      const mesh = new THREE.Mesh(g2, sm.material);
      mesh.castShadow = true;
      if (!placed) {
        M.multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
        M.decompose(group.position, group.quaternion, group.scale);
        placed = true;
        group.add(mesh);
      } else {
        // extra primitives keep their offset from the first one
        const inv = new THREE.Matrix4().compose(group.position, group.quaternion, group.scale).invert();
        const Mi = M.clone().multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
        inv.multiply(Mi).decompose(mesh.position, mesh.quaternion, mesh.scale);
        group.add(mesh);
      }
    });
    o.visible = false;
    return group;
  }

  // A dent / scorch mark left where a heavy hit landed. `where` picks the part ('head' or 'chest'); the mark sits on
  // its surface on the side the blow came from, so it never floats.
  addDent(fromWorld, size, where) {
    this.dents = this.dents || [];
    if (this.dents.length >= 10) return;
    const B = this.bones;
    const best = where === 'head' ? (B.head || B.spine) : B.spine;
    if (!best) return;
    const tmp = new THREE.Vector3();
    const centre = best.getWorldPosition(new THREE.Vector3());
    if (where === 'head') centre.y += 0.1 * (this.scaler.scale.x || 1);
    const dir = tmp.copy(fromWorld).sub(centre);
    dir.y *= 0.3;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const r = (where === 'head' ? 0.13 : 0.24) * (this.scaler.scale.x || 1);
    const worldPos = centre.addScaledVector(dir, r);
    worldPos.x += (Math.random() - 0.5) * 0.08;
    worldPos.y += (Math.random() - 0.5) * 0.12;
    if (!Robot3D.dentTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      grd.addColorStop(0, 'rgba(0,0,0,0.9)');
      grd.addColorStop(0.5, 'rgba(10,8,6,0.6)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      Robot3D.dentTex = new THREE.CanvasTexture(c);
    }
    const mat = new THREE.SpriteMaterial({ map: Robot3D.dentTex, transparent: true, depthWrite: false, opacity: 0.8 });
    const sp = new THREE.Sprite(mat);
    const k = (size || 0.16) / (this.scaler.scale.x || 1);
    sp.scale.set(k, k, k);
    best.worldToLocal(tmp.copy(worldPos));
    sp.position.copy(tmp);
    best.add(sp);
    this.dents.push(sp);
  }

  // world position of a joint (for smoke and sparks): 'neck', 'shoulderL', 'shoulderR', 'hips'
  jointWorld(which, out) {
    const B = this.bones;
    const b = which === 'shoulderL' ? B['upper_arm.L'] : which === 'shoulderR' ? B['upper_arm.R'] :
      which === 'hips' ? B.hips : (B.neck || B.head || B.spine);
    if (!b) return this.root.getWorldPosition(out);
    return b.getWorldPosition(out);
  }

  // Sizes from the real part numbers (cm). The model's own proportions are the "Barrel / Piston / Stance" baseline.
  setParts(parts) {
    const p = parts || {};
    const B = this.bones;
    const R = this.rest;
    const set = function (name, sx, sy, sz) {
      if (!B[name]) return;
      B[name].scale.set(R[name].scale.x * sx, R[name].scale.y * sy, R[name].scale.z * sz);
    };
    const armK = p.arms && p.arms.length_cm ? Math.max(0.8, Math.min(1.25, p.arms.length_cm / 70)) : 1;
    const legK = p.legs && p.legs.height_cm ? Math.max(0.7, Math.min(1.2, p.legs.height_cm / 75)) : 1;
    const bodyW = p.body && p.body.size_cm ? Math.max(0.82, Math.min(1.25, p.body.size_cm[0] / 50)) : 1;
    const bodyD = p.body && p.body.size_cm ? Math.max(0.82, Math.min(1.25, p.body.size_cm[2] / 35)) : 1;
    const headK = p.head && p.head.size_cm ? Math.max(0.85, Math.min(1.2, p.head.size_cm[0] / 25)) : 1;
    const armThick = p.arms && p.arms.mass_kg ? Math.max(0.85, Math.min(1.3, Math.sqrt(p.arms.mass_kg / 16))) : 1;
    const legThick = p.legs && p.legs.mass_kg ? Math.max(0.85, Math.min(1.3, Math.sqrt(p.legs.mass_kg / 18))) : 1;
    // Spine scale carries the arms and head, so undo it on them.
    set('spine', bodyW, 1, bodyD);
    set('head', headK / bodyW, headK, headK / bodyD);
    ['upper_arm.L', 'upper_arm.R'].forEach(function (n) { set(n, armThick / bodyW, armK, armThick / bodyD); });
    ['forearm.L', 'forearm.R'].forEach(function (n) { set(n, 1, 1, 1); });
    ['thigh.L', 'thigh.R'].forEach(function (n) { set(n, legThick, legK, legThick); });
    // Legs change the standing height: lift the hips so the feet stay on the floor.
    if (B.hips) B.hips.position.y = R.hips.pos.y + (legK - 1) * (R.hips.pos.y - 0.06);
    this.legK = legK;
    this.armK = armK;
    // re-measure the feet with the new leg size (at rest, before any pose)
    const saved = {};
    const self2 = this;
    Object.keys(this.bones).forEach(function (n) { saved[n] = self2.bones[n].quaternion.clone(); self2.bones[n].quaternion.copy(self2.rest[n].local); });
    const rootRot = this.root.rotation.y;
    const rootPos = this.root.position.clone();
    this.root.rotation.y = 0;
    this.root.position.set(0, 0, 0);
    this._initFeet();
    this.root.rotation.y = rootRot;
    this.root.position.copy(rootPos);
    Object.keys(saved).forEach(function (n) { self2.bones[n].quaternion.copy(saved[n]); });
  }

  setScale(k) { this.scaler.scale.setScalar(k); }

  /* ---------- bone helpers ---------- */

  _modelQ(obj, out) {
    obj.getWorldQuaternion(out);
    this.body.getWorldQuaternion(this._q3);
    // Undo the scaler too (it has no rotation), and the body/root turn.
    return out.premultiply(this._q3.invert());
  }

  _aim(name, dir) {
    const b = this.bones[name];
    const r = this.rest[name];
    if (!b || !r) return;
    const delta = this._q.setFromUnitVectors(r.dir, this._v.copy(dir).normalize());
    const desired = delta.multiply(r.modelQ);           // model-space orientation we want
    const parentQ = this._modelQ(b.parent, this._q2);
    b.quaternion.copy(parentQ.invert().multiply(desired));
  }

  /* ---------- the fight pose ---------- */

  // f = an engine fighter view ({action, move, progress, punchId, blocking, ...}); extras = {moving, speed, reach, dt, t}
  poseFight(f, x) {
    const dt = Math.min(0.1, x.dt);
    const t = x.t;
    const tg = this.tgt;
    let L = ARM.guard, Lb = null, Lt = 0;
    let Rr = ARM.guard, Rb = null, Rt = 0;
    let yaw = -0.3, lean = 0.08, roll = 0, drop = 0.06, lunge = 0, headPitch = 0.05;
    let fall = 0;
    let rate = 18;

    const action = f.action;
    const move = f.move;
    const p = clamp01(f.progress || 0);
    const hand = this._hand(move, f.punchId);           // 'L' or 'R'

    if (action === 'windup' || action === 'recover') {
      const C = move === 'jab' ? ARM.jabC : move === 'hook' ? ARM.hookC : ARM.upC;
      const X = move === 'jab' ? ARM.jabX : move === 'hook' ? ARM.hookX : ARM.upX;
      let from, to, k;
      if (action === 'windup') {
        // load up for the first 55%, then fire
        if (p < 0.55) { from = ARM.guard; to = C; k = smooth(p / 0.55); }
        else { from = C; to = X; k = easeOut((p - 0.55) / 0.45); }
      } else {
        from = X; to = ARM.guard; k = smooth(p);
      }
      const ext = action === 'windup' ? (p < 0.55 ? 0 : easeOut((p - 0.55) / 0.45)) : 1 - smooth(p);
      const sideSign = hand === 'L' ? 1 : -1;
      if (hand === 'L') { L = from; Lb = to; Lt = k; } else { Rr = from; Rb = to; Rt = k; }
      // body turn: the punching shoulder goes forward
      const twist = move === 'jab' ? 0.25 : move === 'hook' ? 0.75 : 0.45;
      const load = action === 'windup' && p < 0.55 ? smooth(p / 0.55) : 0;
      yaw = -0.3 * (1 - ext) + (-sideSign) * twist * ext + sideSign * 0.25 * load;
      lean = 0.08 + 0.14 * ext;
      if (move === 'uppercut') { drop = 0.06 + 0.12 * load - 0.04 * ext; lean = 0.05 + 0.1 * ext - 0.08 * load; }
      lunge = (Math.min(0.55, Math.max(0, (x.reachNeed || 0))) + (move === 'hook' ? 0.1 : move === 'uppercut' ? 0.14 : 0.03)) * ext;
      roll = move === 'hook' ? -sideSign * 0.12 * ext : 0;
      rate = 34;
    } else if (f.blocking) {
      L = ARM.block; Rr = ARM.block;
      yaw = -0.15; lean = 0.2; drop = 0.1; headPitch = 0.3;
    } else if (action === 'dodge') {
      const k = Math.sin(Math.PI * p);
      lean = -0.28 * k; roll = 0.22 * k; drop = 0.1 + 0.06 * k; yaw = -0.5;
      L = ARM.block; Rr = ARM.guard;
      rate = 26;
    } else if (action === 'stagger') {
      const w = Math.sin(t * 22) * (1 - p);
      L = ARM.hurt; Rr = ARM.hurt;
      lean = -0.25 + 0.08 * w; roll = 0.15 * w; drop = 0.12; headPitch = -0.3;
    } else if (action === 'down') {
      fall = 1;
      L = ARM.down; Rr = ARM.down;
      rate = 8;
    }
    if (x.win) { L = ARM.win; Rr = ARM.win; yaw = 0; lean = -0.1; drop = 0; headPitch = -0.25; rate = 8; }

    // footwork
    const moving = x.moving || 0;
    this.walkPhase += dt * (moving ? 9 + (f.stats ? f.stats.speed : 2) : 3);
    const bounce = Math.sin(this.walkPhase * 2) * (moving ? 0.025 : 0.012);
    const stride = moving ? Math.sin(this.walkPhase) * 0.35 * moving : 0;

    const sL = 1, sR = -1;
    mixDir(tg['upper_arm.L'], L[0], Lb ? Lb[0] : L[0], Lt); tg['upper_arm.L'].x *= sL;
    mixDir(tg['forearm.L'], L[1], Lb ? Lb[1] : L[1], Lt); tg['forearm.L'].x *= sL;
    mixDir(tg['upper_arm.R'], Rr[0], Rb ? Rb[0] : Rr[0], Rt); tg['upper_arm.R'].x *= sR;
    mixDir(tg['forearm.R'], Rr[1], Rb ? Rb[1] : Rr[1], Rt); tg['forearm.R'].x *= sR;
    // a little breathing in the guard
    if (action === 'idle' && !f.blocking && !x.win) {
      const br = Math.sin(t * 3.1 + (x.seed || 0)) * 0.05;
      tg['forearm.L'].y += br; tg['forearm.R'].y -= br;
    }
    tg['thigh.L'].set(LEG.leadT[0], LEG.leadT[1], LEG.leadT[2] + stride);
    tg['shin.L'].set(LEG.leadS[0], LEG.leadS[1], LEG.leadS[2] + stride * 0.4);
    tg['thigh.R'].set(LEG.backT[0], LEG.backT[1], LEG.backT[2] - stride);
    tg['shin.R'].set(LEG.backS[0], LEG.backS[1], LEG.backS[2] - stride * 0.4);
    if (x.win) {
      tg['thigh.L'].set(LEG.standT[0], LEG.standT[1], LEG.standT[2]);
      tg['thigh.R'].set(-LEG.standT[0], LEG.standT[1], LEG.standT[2]);
      tg['shin.L'].set(LEG.standS[0], LEG.standS[1], LEG.standS[2]);
      tg['shin.R'].set(-LEG.standS[0], LEG.standS[1], LEG.standS[2]);
    }
    if (fall > 0) {
      tg['thigh.L'].set(0.15, -0.6, 0.8); tg['shin.L'].set(0.1, -1, 0.1);
      tg['thigh.R'].set(-0.2, -0.9, 0.4); tg['shin.R'].set(-0.1, -1, -0.2);
    }

    // hit recoil: snaps back, then fades
    if (!this.mixer) this.recoil = Math.max(0, this.recoil - dt * 3.2);
    const rc = this.recoil;
    lean -= 0.45 * rc;
    headPitch -= 0.6 * rc;
    if (rc > 0.05) {
      tg['forearm.L'].x += 0.4 * rc; tg['forearm.R'].x -= 0.4 * rc;
    }

    // smooth everything toward the targets
    const k = 1 - Math.exp(-dt * rate);
    const self = this;
    Object.keys(tg).forEach(function (n) {
      self.cur[n].lerp(tg[n].normalize(), k).normalize();
    });
    this.spine.yaw = lerp(this.spine.yaw, yaw, k);
    this.spine.lean = lerp(this.spine.lean, lean, Math.max(k, rc > 0.5 ? 0.6 : 0));
    this.spine.roll = lerp(this.spine.roll, roll, k);
    this.head.pitch = lerp(this.head.pitch, headPitch, Math.max(k, rc > 0.5 ? 0.6 : 0));
    this.hipsDrop = lerp(this.hipsDrop, drop - bounce, k);
    this.lunge = lerp(this.lunge, lunge - 0.14 * rc, Math.min(1, k * 1.4));
    // falling: quick drop, slow get-up
    const fk = fall > this.fall ? 1 - Math.exp(-dt * 5) : 1 - Math.exp(-dt * 3);
    this.fall = lerp(this.fall, fall, fk);

    if (this.mixer) this._playClips(f, Object.assign({ t: t }, x), dt);
    else this._applyPose();
  }

  _hand(move, punchId) {
    if (move === 'jab') return (punchId || 0) % 2 ? 'R' : 'L';     // odd punches are the rear-hand cross
    if (move === 'uppercut' || move === 'rush' || move === 'rocket' || move === 'backfist') return 'R';
    if (move === 'hook') return (punchId || 0) % 2 ? 'R' : 'L';
    return 'L';
  }

  _applyPose() {
    const B = this.bones;
    if (!this.ok) return;
    if (B.hips) B.hips.position.y = (this._hipsBase()) - this.hipsDrop;
    this._e.set(this.spine.lean, this.spine.yaw, this.spine.roll, 'YXZ');
    B.spine.quaternion.copy(this.rest.spine.local).multiply(this._q.setFromEuler(this._e));
    if (B.head) {
      this._e.set(this.head.pitch, -this.spine.yaw * 0.5, 0, 'YXZ');
      B.head.quaternion.copy(this.rest.head.local).multiply(this._q.setFromEuler(this._e));
    }
    const self = this;
    ['upper_arm.L', 'forearm.L', 'upper_arm.R', 'forearm.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R'].forEach(function (n) {
      self._aim(n, self.cur[n]);
    });
    this._placeBody();
  }

  _hipsBase() {
    const R = this.rest.hips;
    const legK = this.legK || 1;
    return R.pos.y + (legK - 1) * (R.pos.y - 0.06);
  }

  _placeBody(clips) {
    // Code poses: fall backwards around the heels. With clips the knockdown clip does the falling.
    const fa = clips ? 0 : this.fall;
    this.body.rotation.x = -1.45 * smooth(fa);
    this.body.rotation.y = this.spinAngle || 0;
    this.body.position.set(0, 0.12 * Math.sin(Math.PI * fa) * 0.5, this.lunge - 0.35 * fa);
  }

  // Clip player: picks the clip for the engine state, cross-fades, and times punches so the fist lands exactly
  // when the engine says the punch lands. Hit recoil, low-health sag and a head twitch are layered on top.
  _fade(name, dur, speed, fromStart) {
    const next = this.actions[name];
    if (!next) return;
    const prev = this.clip;
    if (prev !== next || fromStart) {
      next.reset();
      next.enabled = true;
      next.setEffectiveWeight(1);
      next.play();
      if (prev && prev !== next) prev.crossFadeTo(next, dur, false);
    }
    next.setEffectiveTimeScale(speed);
    this.clip = next;
    this.clipName = name;
  }

  _clipDone() {
    const c = this.clip;
    return !c || c.time >= c.getClip().duration - 0.02 || !c.isRunning();
  }

  _playClips(f, x, dt) {
    const IMPACT = { jab: 0.23, cross: 0.27, hook: 0.40, uppercut: 0.60 };
    const hurt = x.hurt || 0;
    const cur = this.clipName;
    const A0 = this.actions;
    if (x.win) {
      if (cur !== 'win') this._fade('win', 0.3, 1, true);
    } else if (x.taunt && f.action === 'idle') {
      // the other robot is down: arms up for the crowd
      if (cur !== 'win') this._fade('win', 0.25, 1.2, true);
    } else if (f.action === 'rush') {
      // Charge Rush: a hard run in, leaning forward (its own clip when the model has one)
      if (A0.charge_rush) { if (cur !== 'charge_rush') this._fade('charge_rush', 0.06, 1, true); }
      else if (cur !== 'walk') this._fade('walk', 0.06, 2.6, true);
      else this.clip.setEffectiveTimeScale(2.6);
    } else if (f.action === 'repair') {
      // Pit Stop: kneel and work on itself
      const rc = A0.pit_stop_repair ? 'pit_stop_repair' : 'block';
      if (cur !== rc) this._fade(rc, 0.15, 1, true);
    } else if (f.action === 'down') {
      const fallClip = x.ko && this.actions.ko_collapse_destroyed ? 'ko_collapse_destroyed' : 'knockdown';
      if (cur !== fallClip && !(cur === 'knockdown' && fallClip === 'ko_collapse_destroyed')) this._fade(fallClip, 0.08, 1.1, true);
      this.wasDown = true;
    } else if (f.action === 'windup' || f.action === 'recover') {
      const key = 'p' + f.punchId;
      if (this.punchKey !== key && f.action === 'windup') {
        this.punchKey = key;
        const total = (f.timerMs / 1000) / Math.max(0.05, 1 - (f.progress || 0));
        // jabs alternate with the rear-hand cross; the rush ends in a cross
        let clipName = f.move;
        let impact = 0;
        if (f.move === 'rush') clipName = A0.cross ? 'cross' : 'hook';
        else if (f.move === 'rocket') clipName = A0.rocket_fist ? 'rocket_fist' : (A0.cross ? 'cross' : 'hook');
        else if (f.move === 'backfist') clipName = A0.spinning_backfist ? 'spinning_backfist' : 'hook';
        else if (f.move === 'pound') clipName = A0.ground_pound ? 'ground_pound' : 'uppercut';
        else if (f.move === 'jab' && (f.punchId % 2) && A0.cross) clipName = 'cross';
        // a skill's own clip: the hit lands about 55% of the way through
        if (!IMPACT[clipName] && A0[clipName]) impact = A0[clipName].getClip().duration * 0.55;
        this.spinMove = f.move === 'backfist' && !A0.spinning_backfist;
        this.slamMove = f.move === 'pound' && !A0.ground_pound;
        this._fade(clipName, f.move === 'jab' ? 0.05 : 0.08, (impact || IMPACT[clipName] || 0.3) / Math.max(0.08, total), true);
      } else if (f.action === 'recover' && this.clip) {
        this.clip.setEffectiveTimeScale(1.3);
      }
    } else if (this.wasDown) {
      this.wasDown = false;
      this._fade('get_up', 0.1, 1.6, true);
    } else if (f.action === 'dodge') {
      if (cur !== 'dodge') this._fade('dodge', 0.06, 1, true);
    } else if (f.action === 'stagger') {
      const st = this.actions.stagger_heavy ? 'stagger_heavy' : 'hit_react';
      if (cur !== st) this._fade(st, 0.06, 1.1, true);
    } else {
      // free: one-shots (get_up, hit_react, a finished punch) play out, then guard / walk / block
      const oneShot = cur === 'get_up' || cur === 'hit_react' || cur === 'dodge' || cur === 'stagger_light' ||
        cur === 'stagger_heavy' || cur === 'hit_body' || cur === 'hit_head_left' || cur === 'hit_head_right' ||
        cur === 'hit_uppercut' || cur === 'stumble_back' || cur === 'slip_left' || cur === 'slip_right' ||
        cur === 'emp_stun' || cur === 'counter_parry' || cur === 'overdrive_powerup' || cur === 'rocket_fist' ||
        cur === 'spinning_backfist' || cur === 'ground_pound' || cur === 'charge_rush' || cur === 'pit_stop_repair' ||
        (cur === 'block' && !f.blocking && this._clipDone()) ||
        (cur === 'win' && !x.taunt && !x.win) || !!IMPACT[cur];
      // a punch whiffed past: slip away from it
      if (this.slipPulse) {
        const sl = this.slipPulse > 0 ? 'slip_right' : 'slip_left';
        this.slipPulse = 0;
        if (A0[sl] && !f.blocking && (cur === 'idle_guard' || cur === 'walk' || cur === 'walk_back' || cur === 'strafe_left' || cur === 'strafe_right')) {
          this._fade(sl, 0.06, 1.5, true);
          return this._finishClips(f, x, dt, hurt);
        }
      }
      // after taking a shot: shake it off (a quick head shake) once the reaction has played
      if (this.shakeOff && this._clipDone()) {
        this.shakeOff = false;
        this.spr.hyV += 9;
        this.spr.hrV -= 4;
      }
      // standing in guard: now and then a feint or a shoulder roll
      this.fidget = (this.fidget === undefined ? 2 + Math.random() * 3 : this.fidget) - dt;
      if (this.fidget <= 0 && cur === 'idle_guard' && !f.blocking && hurt < 0.5) {
        this.fidget = 2.5 + Math.random() * 4;
        const pick = Math.random() < 0.5 ? 'slip_left' : 'slip_right';
        if (A0[pick]) { this._fade(pick, 0.12, 0.8, true); return this._finishClips(f, x, dt, hurt); }
      }
      if (this.hitPulse !== this.hitSeen) {
        this.hitSeen = this.hitPulse;
        if (!f.blocking && this.recoil > 0.45) {
          const A = this.actions;
          const hs = this.hitSide || 0;
          let react = 'hit_react';
          if (this.recoil > 0.9 && A.stumble_back) react = 'stumble_back';
          else if (this.hitMove === 'uppercut' && A.hit_uppercut) react = 'hit_uppercut';
          else if (Math.abs(hs) > 0.35 && A.hit_head_left && A.hit_head_right) react = hs > 0 ? 'hit_head_right' : 'hit_head_left';
          else if (this.hitMove === 'jab' && A.hit_body && (this.hitPulse % 2)) react = 'hit_body';
          else if (this.recoil > 0.8 && A.stagger_light) react = 'stagger_light';
          this._fade(react, 0.05, 1.2, true);
          this.shakeOff = this.recoil > 0.6;
        }
      } else if (!oneShot || this._clipDone()) {
        const mf = x.moveDir || 0;
        const ms = x.moveSide || 0;
        const amt = Math.hypot(mf, ms);
        if (f.blocking) { if (cur !== 'block') this._fade('block', 0.1, 1, true); }
        else if (amt > 0.08) {
          let base = Math.abs(ms) > Math.abs(mf) * 1.2 ? (ms > 0 ? 'strafe_right' : 'strafe_left') : (mf >= 0 ? 'walk' : 'walk_back');
          if (!this.actions[base]) base = 'walk';
          const name = hurt > 0.45 && this.actions['limp_' + base] ? 'limp_' + base : base;
          // clip playback matched to how fast the robot really moves over the mat, so the feet don't skate
          const native = (base === 'walk' ? 0.6 : base === 'walk_back' ? 0.5 : 0.35) * (this.legK || 1) * (this.scaler.scale.x || 1);
          const sp = x.groundSpeed ? Math.max(0.4, Math.min(2.4, x.groundSpeed / native)) :
            (0.8 + 0.25 * (f.stats ? f.stats.speed : 2)) * (1 - 0.3 * hurt) * Math.max(0.55, Math.min(1.25, amt * 1.3));
          if (cur !== name) this._fade(name, 0.16, sp, false);
          else this.clip.setEffectiveTimeScale(sp);
        } else if (cur !== 'idle_guard') this._fade('idle_guard', 0.2, 1 - 0.25 * hurt, false);
      }
    }
    return this._finishClips(f, x, dt, hurt);
  }

  // The mixer only writes a bone when its clip value changed since the last frame. On a still pose (lying on the mat,
  // a clip held on its last frame, a track a slimmed file leaves out) the code layers would then pile up frame after
  // frame. So: put last frame's clip pose back, let the mixer write what changed, and remember the result.
  _mixerStep(dt) {
    const B = this.bones;
    const P = this.clipPose || (this.clipPose = {});
    for (let i = 0; i < LAYERED.length; i++) {
      const n = LAYERED[i];
      if (B[n] && P[n]) B[n].quaternion.copy(P[n]);
    }
    if (B.hips && P.hipsPos) B.hips.position.copy(P.hipsPos);
    this.mixer.update(dt);
    for (let i = 0; i < LAYERED.length; i++) {
      const n = LAYERED[i];
      if (B[n]) (P[n] || (P[n] = new THREE.Quaternion())).copy(B[n].quaternion);
    }
    if (B.hips) (P.hipsPos || (P.hipsPos = new THREE.Vector3())).copy(B.hips.position);
  }

  _finishClips(f, x, dt, hurt) {
    this._mixerStep(dt);
    this._layer(x, dt, hurt);
    this._placeBody(true);
    const n = this.clipName;
    // Spinning Backfist without its own clip: a full turn of the body while the arm swings
    const spinning = this.spinMove && f.move === 'backfist' && f.action === 'windup';
    this.spinAngle = spinning ? smooth(f.progress || 0) * Math.PI * 2 : 0;
    this.body.rotation.y = this.spinAngle;
    const stand = !spinning && !x.win && !x.taunt && f.action !== 'down' && f.action !== 'dodge' && f.action !== 'stagger' && f.action !== 'rush' &&
      Math.hypot(x.moveDir || 0, x.moveSide || 0) < 0.08 && n !== 'get_up' && n !== 'stumble_back' && n !== 'win';
    this._feet(dt, stand);
  }

  // Ground Pound lands: the body drives down and forward, then springs back
  slam() {
    this.spr.knV -= 3.2;
    this.spr.spV += 7;
  }

  // a one-shot skill clip (emp_stun, counter_parry, overdrive_powerup) when the model has it
  playOnce(name) {
    if (this.mixer && this.actions[name]) this._fade(name, 0.08, 1, true);
  }

  // Pit Stop: one lost plate goes back on. Returns its name, or null when nothing was missing.
  refitOne() {
    const names = Object.keys(this.parts);
    for (let i = 0; i < names.length; i++) {
      if (!this.parts[names[i]].visible) { this.parts[names[i]].visible = true; return names[i]; }
    }
    if (this.chunks) this.chunks = Math.max(0, this.chunks - 1);
    return null;
  }

  /* ---------- physics-flavoured hits: springs on spine and head ---------- */

  // dirX/dirZ: world direction the blow travels (attacker -> defender); strength 0..1.5
  hitImpulse(dirX, dirZ, strength, ko) {
    const yaw = this.root.rotation.y;                       // model +Z in world = (sin yaw, cos yaw)
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const back = -(dirX * fx + dirZ * fz);                  // + = pushed backwards
    const side = dirX * -fz + dirZ * fx;                    // + = pushed toward the robot's own left (+X)
    const S = this.spr;
    this.hitSide = side;                                    // + = blow came from the robot's right
    S.spV -= 7.5 * strength * Math.max(0.3, back);          // spine snaps back
    S.srV += 6 * strength * side;
    S.hpV -= 13 * strength * Math.max(0.3, back);           // head snaps harder
    S.hrV += 10 * strength * side;
    S.hyV += 6 * strength * side;
    if (strength > 0.85) S.knV -= 1.6 * strength;            // knees buckle on a big shot
    if (ko) this.limp = 1;
  }

  _springs(dt) {
    const S = this.spr;
    const step = function (a, v, k, c) {
      const acc = -k * S[a] - c * S[v];
      S[v] += acc * dt;
      S[a] += S[v] * dt;
    };
    const n = Math.max(1, Math.ceil(dt / 0.008));           // small sub-steps keep the springs stable
    const h = dt / n;
    const save = dt;
    dt = h;
    for (let i = 0; i < n; i++) {
      step('sp', 'spV', 85, 8.5); step('sr', 'srV', 85, 8.5);
      step('hp', 'hpV', 150, 10); step('hr', 'hrV', 150, 10); step('hy', 'hyV', 150, 10);
      step('kn', 'knV', 60, 9);
    }
    dt = save;
    ['sp', 'sr', 'hp', 'hr', 'hy'].forEach(function (k) { S[k] = Math.max(-0.9, Math.min(0.9, S[k])); });
    S.kn = Math.max(-0.22, Math.min(0.05, S.kn));
  }

  /* ---------- feet: plant on the mat with two-bone IK while standing ---------- */

  _footWorld(side, out) {
    const F = this.bones['foot.' + side];
    if (F) return F.getWorldPosition(out);
    const S = this.bones['shin.' + side];
    S.updateWorldMatrix(true, false);
    return out.set(0, this.footLen[side], 0).applyMatrix4(S.matrixWorld);
  }

  _legIK(side, target) {
    const T = this.bones['thigh.' + side];
    const S = this.bones['shin.' + side];
    const V = this._ik;
    const H = T.getWorldPosition(V.h);
    const K0 = S.getWorldPosition(V.k);
    const F0 = this._footWorld(side, V.f);
    const a = H.distanceTo(K0);
    const b = K0.distanceTo(F0);
    const toT = V.t.copy(target).sub(H);
    let d = toT.length();
    if (d < 1e-4) return;
    const dir = toT.divideScalar(d);
    d = Math.max(Math.abs(a - b) + 0.01, Math.min(a + b - 0.002, d));
    // bend the knee the way it already bends (pole from the clip's knee)
    const pole = V.p.copy(K0).sub(H);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y));
    pole.normalize();
    const xx = (a * a - b * b + d * d) / (2 * d);
    const hh = Math.sqrt(Math.max(0, a * a - xx * xx));
    const K = V.k2.copy(H).addScaledVector(dir, xx).addScaledVector(pole, hh);
    const Fp = V.f2.copy(H).addScaledVector(dir, d);
    // world directions -> model space (undo the body/root turn)
    this.body.getWorldQuaternion(this._q3);
    const inv = this._q3.invert();
    const thighDir = V.d1.copy(K).sub(H).normalize().applyQuaternion(inv);
    this._aim('thigh.' + side, thighDir);
    this.body.getWorldQuaternion(this._q3);
    const inv2 = this._q3.invert();
    const shinDir = V.d2.copy(Fp).sub(K).normalize().applyQuaternion(inv2);
    const F = this.bones['foot.' + side];
    const keep = F ? F.getWorldQuaternion(this._ik.q || (this._ik.q = new THREE.Quaternion())) : null;
    this._aim('shin.' + side, shinDir);
    if (F && keep) {
      // the foot keeps the angle the clip gave it (flat on the mat), whatever the knee did
      const sq = this.bones['shin.' + side].getWorldQuaternion(this._ik.q2 || (this._ik.q2 = new THREE.Quaternion()));
      F.quaternion.copy(sq.invert().multiply(keep));
    }
  }

  _feet(dt, stand) {
    if (!this.footLen) return;
    this.root.updateMatrixWorld(true);
    const self = this;
    // blend the IK in and out so nothing pops
    this.ikW = Math.max(0, Math.min(1, (this.ikW || 0) + (stand ? dt / 0.15 : -dt / 0.1)));
    ['L', 'R'].forEach(function (side) {
      const clipFoot = self._footWorld(side, self._ik['c' + side]);
      if (!stand) { self.plant[side] = null; return; }
      const p = self.plant[side];
      // re-plant (take a step) when the clip foot drifts too far from where the foot stands
      if (!p || p.distanceTo(clipFoot) > 0.32) {
        self.plant[side] = clipFoot.clone();
        self.plant[side].y = Math.max(self.footY, Math.min(clipFoot.y, self.footY + 0.02));
      }
    });
    if (this.ikW <= 0.001) return;
    ['L', 'R'].forEach(function (side) {
      const p = self.plant[side];
      if (!p) return;
      const clipFoot = self._footWorld(side, self._ik['c' + side]);
      const target = self._ik.tt.copy(clipFoot).lerp(p, self.ikW);
      self._legIK(side, target);
    });
  }

  _initFeet() {
    const self = this;
    this.root.updateMatrixWorld(true);
    this.footLen = {};
    let ok = true;
    ['L', 'R'].forEach(function (side) {
      const S = self.bones['shin.' + side];
      if (!S) { ok = false; return; }
      const w = S.getWorldPosition(new THREE.Vector3());
      const Fb = self.bones['foot.' + side];
      if (Fb) self.footY = Math.max(0.03, Fb.getWorldPosition(new THREE.Vector3()).y);
      // the ankle sits about 7 cm above the floor at rest
      const local = S.worldToLocal(new THREE.Vector3(w.x, 0.07, w.z));
      self.footLen[side] = Math.abs(local.y) > 0.05 ? Math.abs(local.y) : 0.4;
    });
    if (!ok) this.footLen = null;
    if (!this.bones['foot.L']) this.footY = 0.07;
    this.plant = { L: null, R: null };
    const V = function () { return new THREE.Vector3(); };
    this._ik = { h: V(), k: V(), f: V(), t: V(), p: V(), k2: V(), f2: V(), d1: V(), d2: V(), cL: V(), cR: V(), tt: V() };
  }

  // Additive touches after the clip: recoil snaps the spine and head back; low health sags the guard and twitches.
  _layer(x, dt, hurt) {
    const B = this.bones;
    const t = x.t || 0;
    this.recoil = Math.max(0, this.recoil - dt * 3.2);
    this._springs(dt);
    const S = this.spr;
    this.twitch = Math.max(0, (this.twitch || 0) - dt * 6);
    if (hurt > 0.3 && Math.random() < dt * 1.5 * hurt) this.twitch = 1;
    const tw = this.twitch * Math.sin(t * 60) * 0.25;
    // weight shift: lean into the direction of travel (smoothed)
    const kL = 1 - Math.exp(-dt * 6);
    this.leanF = lerp(this.leanF || 0, x.rush ? 0.42 : x.kneel ? 0.3 : 0.13 * (x.moveDir || 0), kL);
    this.leanS = lerp(this.leanS || 0, -0.1 * (x.moveSide || 0), kL);
    const breathe = Math.sin(t * 2.1 + (x.seed || 0)) * 0.018;
    if (B.hips) {
      const bob = Math.sin(t * 4.2 + (x.seed || 0)) * 0.006 - Math.abs(this.leanF) * 0.03 + S.kn - (x.rush ? 0.06 : 0) -
        (x.kneel ? 0.2 : 0);
      // clips that key the hips' position reset it every frame; otherwise add to the rest height (never pile up)
      if (this.hipsAnimated) B.hips.position.y += bob;
      else B.hips.position.y = this._hipsBase() + bob;
    }
    if (B.spine) {
      this._e.set(S.sp + this.leanF + breathe, 0, S.sr + this.leanS + 0.12 * hurt * Math.sin(t * 1.7), 'YXZ');
      B.spine.quaternion.multiply(this._q.setFromEuler(this._e));
    }
    if (B.head) {
      this._e.set(S.hp + 0.15 * hurt - breathe * 0.5, S.hy + tw, S.hr + 0.1 * tw, 'YXZ');
      B.head.quaternion.multiply(this._q.setFromEuler(this._e));
    }
    // KO: a moment of limp, ragdoll-like flop on top of the collapse clip
    this.limp = Math.max(0, (this.limp || 0) - dt * 1.4);
    if (this.limp > 0) {
      const lw = Math.min(1, this.limp * 1.5) * 0.6;
      ['upper_arm.L', 'upper_arm.R', 'forearm.L', 'forearm.R'].forEach(function (n) {
        if (B[n]) B[n].quaternion.slerp(this.rest[n].local, lw);
      }, this);
      if (B.head) {
        this._e.set(0.5 * lw, 0, 0.35 * lw * Math.sin(t * 3), 'YXZ');
        B.head.quaternion.multiply(this._q.setFromEuler(this._e));
      }
    }
    if (hurt > 0 && B['upper_arm.L'] && B['upper_arm.R']) {
      const sag = 0.3 * hurt;      // sagging guard: the upper arms drop a little toward their rest
      B['upper_arm.L'].quaternion.slerp(this.rest['upper_arm.L'].local, sag);
      B['upper_arm.R'].quaternion.slerp(this.rest['upper_arm.R'].local, sag);
    }
  }

  /* ---------- the garage pose (calm guard, slow breathing) ---------- */

  poseShowroom(t, dt) {
    const tg = this.tgt;
    const br = Math.sin(t * 1.6) * 0.04;
    mixDir(tg['upper_arm.L'], ARM.guard[0], ARM.guard[0], 0);
    mixDir(tg['forearm.L'], ARM.guard[1], ARM.guard[1], 0);
    mixDir(tg['upper_arm.R'], ARM.guard[0], ARM.guard[0], 0); tg['upper_arm.R'].x *= -1;
    mixDir(tg['forearm.R'], ARM.guard[1], ARM.guard[1], 0); tg['forearm.R'].x *= -1;
    tg['forearm.L'].y += br; tg['forearm.R'].y += br;
    tg['thigh.L'].set(0.06, -1, 0.14); tg['shin.L'].set(0.02, -1, -0.08);
    tg['thigh.R'].set(-0.06, -1, -0.1); tg['shin.R'].set(-0.02, -1, -0.16);
    const k = 1 - Math.exp(-Math.min(0.1, dt) * 10);
    const self = this;
    Object.keys(tg).forEach(function (n) { self.cur[n].lerp(tg[n].normalize(), k).normalize(); });
    this.spine.yaw = -0.12; this.spine.lean = 0.04 + br * 0.3; this.spine.roll = 0;
    this.head.pitch = 0.02; this.hipsDrop = 0.03 + br * 0.2; this.lunge = 0; this.fall = 0;
    if (this.mixer && this.actions.idle_guard) {
      if (this.clipName !== 'idle_guard') this._fade('idle_guard', 0.2, 0.8, true);
      this.mixer.update(dt);
      this._placeBody(true);
    } else {
      this._applyPose();
    }
  }

  // World position of a fist (for sparks): 'L' or 'R'.
  fistWorld(hand, out) {
    const b = this.bones['forearm.' + hand];
    if (!b) return this.root.getWorldPosition(out);
    b.updateWorldMatrix(true, false);
    return out.set(0, 0.36, 0).applyMatrix4(b.matrixWorld);
  }

  headWorld(out) {
    const b = this.bones.head || this.bones.spine;
    b.updateWorldMatrix(true, false);
    return out.set(0, 0.12, 0).applyMatrix4(b.matrixWorld);
  }

  dispose() {
    this.materials.forEach(function (m) { m.dispose(); });
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}

