/*
 * FightTgthr arena: the hall around the ring.
 * Two levels of stands, an animated crowd (one instanced mesh; the cheering is done in the vertex shader), a
 * ringside barrier, rafters, light clusters with visible beams, LED ribbon boards, four hanging screens that show
 * the fight live, ringside camera crews and phone flashes.
 * Draws only. stage3d.js owns the ring, the fighters, the cameras and the render passes.
 *
 * buildHall(scene, { led, hazeCone, violet }) -> { update(dt, t, excite), setQuality(level), setLive(on),
 *                                                  screens, screenTarget, cameraLimit }
 */
import { THREE, loadTemplate } from '../lib/sf3d.js';
import { mergeGeometries } from '../lib/three-0.170.0/BufferGeometryUtils.js';

const FLOOR_Y = -0.75;
const TAU = Math.PI * 2;
const BARRIER_R = 6.6;
const CROWD_SHARE = { low: 0.35, medium: 0.6, high: 1 };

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

/* ---------- one spectator: seated from the hips up, facing local +z, arms tagged so the shader can raise them ---------- */

// tags one part of a spectator: arm = 0 (body), 1 (left arm) or -1 (right arm); pivot = that arm's shoulder;
// gain = how much of the full cheer swing this arm does (arms that are already up only wave)
function tagPart(geo, arm, pivot, gain) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const piv = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { piv[i * 3] = pivot.x; piv[i * 3 + 1] = pivot.y; piv[i * 3 + 2] = pivot.z; }
  g.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n).fill(arm), 1));
  g.setAttribute('aPivot', new THREE.BufferAttribute(piv, 3));
  g.setAttribute('aGain', new THREE.BufferAttribute(new Float32Array(n).fill(gain), 1));
  Object.keys(g.attributes).forEach(function (k) {
    if (['position', 'normal', 'aArm', 'aPivot', 'aGain'].indexOf(k) === -1) g.deleteAttribute(k);
  });
  return g;
}

// a spectator from crowd-people.glb: a root with a body and two arms that hang from their shoulder pivots
function spectatorGeometry(rootNode, gain) {
  const parts = [];
  rootNode.children.forEach(function (child) {
    if (!child.isMesh) return;
    const isArm = /_arm_(L|R)$/.exec(child.name);
    const g = child.geometry.clone();
    g.translate(child.position.x, child.position.y, child.position.z);
    parts.push(tagPart(g, isArm ? (isArm[1] === 'L' ? 1 : -1) : 0, isArm ? child.position : new THREE.Vector3(0, 0.5, 0), gain));
  });
  return parts.length ? mergeGeometries(parts) : null;
}

function personGeometry() {
  const parts = [];
  function part(geo, arm) {
    parts.push(tagPart(geo, arm, new THREE.Vector3(arm * 0.235, 0.62, 0.02), 1));
  }
  // rounded shapes with smooth normals (about 85 triangles): shoulders wider than the waist, a round head, thin arms
  const torso = new THREE.CylinderGeometry(0.2, 0.15, 0.52, 7, 1, false);
  torso.scale(1, 1, 0.62);
  torso.translate(0, 0.36, 0);
  part(torso, 0);
  const head = new THREE.SphereGeometry(0.112, 6, 4);
  head.translate(0, 0.77, 0.02);
  part(head, 0);
  [1, -1].forEach(function (s) {
    const arm = new THREE.CylinderGeometry(0.05, 0.042, 0.44, 5, 1, true);
    arm.translate(s * 0.235, 0.40, 0.02);               // hangs from the shoulder (y 0.62)
    part(arm, s);
  });
  return mergeGeometries(parts);
}

function crowdMaterial(uniforms) {
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = function (shader) {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCheer = uniforms.uCheer;
    shader.uniforms.uFlash = uniforms.uFlash;
    shader.vertexShader = [
      'attribute float aArm;',
      'attribute float aSeed;',
      'attribute vec3 aPivot;',
      'attribute float aGain;',
      'uniform float uTime;',
      'uniform float uCheer;',
      'uniform float uFlash;',
      'varying vec3 vCrowdLight;',
      ''
    ].join('\n') + shader.vertexShader.replace('#include <begin_vertex>', [
      '#include <begin_vertex>',
      // every spectator has their own rhythm; the more excited the hall, the more of them are up and waving
      'float sfPh = uTime * (2.4 + aSeed * 2.2) + aSeed * 40.0;',
      'float sfAmt = clamp(uCheer * 1.5 - aSeed * 0.75 + 0.1 * sin(uTime * 0.35 + aSeed * 23.0), 0.0, 1.0);',
      'if (abs(aArm) > 0.5) {',
      '  float sfAng = sfAmt * aGain * (2.3 + 0.45 * sin(sfPh * 1.3 + aArm));',
      '  vec3 sfP = transformed - aPivot;',
      '  float sfC = cos(sfAng);',
      '  float sfS = sin(sfAng);',
      '  sfP = vec3(sfP.x, sfP.y * sfC + sfP.z * sfS, -sfP.y * sfS + sfP.z * sfC);',
      '  transformed = sfP + aPivot + vec3(aArm * 0.06 * sin(sfPh * 2.0) * sfAmt, 0.0, 0.0);',
      '}',
      'transformed.y += abs(sin(sfPh)) * 0.1 * sfAmt;',
      'transformed.x += 0.015 * sin(sfPh * 0.4);',
      // light: the glow of the ring on whatever faces it, a cool wash from the roof, a little base
      'vec3 sfN = normalize(mat3(instanceMatrix) * normal);',
      'vec4 sfW = instanceMatrix * vec4(transformed, 1.0);',
      'vec3 sfToRing = normalize(vec3(-sfW.x, 2.5 - sfW.y, -sfW.z));',
      'float sfD = length(sfW.xz);',
      'float sfGlow = max(dot(sfN, sfToRing), 0.0) * (smoothstep(19.0, 7.0, sfD) + 0.12);',
      'float sfTop = max(sfN.y, 0.0);',
      'float sfOwn = 0.75 + 0.5 * fract(aSeed * 7.13);',
      'vCrowdLight = (vec3(0.03, 0.035, 0.05) + sfGlow * vec3(1.0, 0.86, 0.68) * 0.34 * (1.0 + 1.6 * uFlash) + sfTop * vec3(0.07, 0.1, 0.18)) * sfOwn;'
    ].join('\n'));
    shader.fragmentShader = 'varying vec3 vCrowdLight;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vCrowdLight;');
  };
  mat.customProgramCacheKey = function () { return 'sf-crowd-v4'; };
  return mat;
}

/* ---------- stands: stepped rings made with a lathe ---------- */

function steppedRing(rIn, yBase, yFirst, rows, depth, rise, closeUnder) {
  const pts = [new THREE.Vector2(rIn, yBase), new THREE.Vector2(rIn, yFirst)];
  for (let i = 0; i < rows; i++) {
    pts.push(new THREE.Vector2(rIn + (i + 1) * depth, yFirst + i * rise));
    if (i < rows - 1) pts.push(new THREE.Vector2(rIn + (i + 1) * depth, yFirst + (i + 1) * rise));
  }
  const rOut = rIn + rows * depth;
  pts.push(new THREE.Vector2(rOut, yBase));
  if (closeUnder) pts.push(new THREE.Vector2(rIn, yBase));
  return new THREE.LatheGeometry(pts, 72);
}

/* ---------- a camera operator (ringside) ---------- */

function cameraOperator(kneel) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: '#15171d', roughness: 0.9 });
  const vest = new THREE.MeshStandardMaterial({ color: '#2b2f3a', roughness: 0.8 });
  const kit = new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.45, metalness: 0.5 });
  const legH = kneel ? 0.45 : 0.86;
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.34, legH, 0.24), cloth);
  legs.position.y = legH / 2;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.6, 0.26), vest);
  torso.position.y = legH + 0.3;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 1), cloth);
  head.position.set(0, legH + 0.73, 0.02);
  // the camera on the right shoulder, lens toward +z (the ring)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.46), kit);
  body.position.set(0.2, legH + 0.72, 0.16);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.22, 12), kit);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0.2, legH + 0.72, 0.5);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), new THREE.MeshStandardMaterial({ color: '#1a2a44', roughness: 0.05, metalness: 1 }));
  glass.position.set(0.2, legH + 0.72, 0.612);
  const tally = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 0.4, 0.2), toneMapped: false }));
  tally.position.set(0.2, legH + 0.84, 0.36);
  g.add(legs, torso, head, body, lens, glass, tally);
  return g;
}

/* ---------- the hall ---------- */

export function buildHall(scene, opts) {
  const R = rand(5);
  const hall = new THREE.Group();
  scene.add(hall);
  const uniforms = { uTime: { value: 0 }, uCheer: { value: 0.12 }, uFlash: { value: 0 } };
  const dark = new THREE.MeshStandardMaterial({ color: '#0b0c11', roughness: 0.9, side: THREE.DoubleSide });
  const steel = new THREE.MeshStandardMaterial({ color: '#171a21', roughness: 0.5, metalness: 0.7 });

  // floor
  const floor = new THREE.Mesh(new THREE.CircleGeometry(21, 64), new THREE.MeshStandardMaterial({ color: '#090a0e', roughness: 0.45, metalness: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  hall.add(floor);

  // LED boards on the floor round the ring (all four sides: the camera goes all the way round)
  const led = opts.led;
  led.repeat.set(1.4, 1);
  const ledMat = new THREE.MeshBasicMaterial({ map: led, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5) });
  const backMat = new THREE.MeshStandardMaterial({ color: '#101218', roughness: 0.8 });
  [[0, -4.4, 0], [0, 4.4, Math.PI], [-4.4, 0, Math.PI / 2], [4.4, 0, -Math.PI / 2]].forEach(function (b) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 0.55), ledMat);
    board.position.set(b[0], -0.35, b[1]);
    board.rotation.y = b[2];
    const back = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.75, 0.15), backMat);
    back.position.set(b[0], -0.37, b[1]);
    back.rotation.y = b[2];
    back.translateZ(-0.09);
    hall.add(board, back);
  });

  // the ringside barrier, with a thin light strip on its top edge
  const barrier = new THREE.Mesh(new THREE.CylinderGeometry(BARRIER_R, BARRIER_R, 1.0, 72, 1, true), dark);
  barrier.position.y = FLOOR_Y + 0.5;
  const strip = new THREE.Mesh(new THREE.CylinderGeometry(BARRIER_R - 0.02, BARRIER_R - 0.02, 0.07, 72, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(opts.violet || '#7c4dff').multiplyScalar(2.2), toneMapped: false, side: THREE.BackSide }));
  strip.position.y = FLOOR_Y + 0.96;
  hall.add(barrier, strip);

  // stands: a lower bowl and an upper deck
  const LOW = { rIn: 7.2, rows: 8, depth: 0.82, rise: 0.44, y0: FLOOR_Y + 0.55 };
  const UP = { rIn: 14.4, rows: 6, depth: 0.8, rise: 0.6, y0: 5.3 };
  const lower = new THREE.Mesh(steppedRing(LOW.rIn, FLOOR_Y, LOW.y0, LOW.rows, LOW.depth, LOW.rise, false), dark);
  const upper = new THREE.Mesh(steppedRing(UP.rIn, 4.3, UP.y0, UP.rows, UP.depth, UP.rise, true), dark);
  hall.add(lower, upper);
  // a scrolling LED ribbon on the front of the upper deck (a strong depth cue)
  const ribbon = led.clone();
  ribbon.needsUpdate = true;
  ribbon.wrapS = THREE.RepeatWrapping;
  ribbon.repeat.set(-11, 1);                              // seen from inside the cylinder, so mirrored back
  const ribbonMesh = new THREE.Mesh(new THREE.CylinderGeometry(UP.rIn - 0.03, UP.rIn - 0.03, 0.5, 96, 1, true),
    new THREE.MeshBasicMaterial({ map: ribbon, toneMapped: false, side: THREE.BackSide, color: new THREE.Color(1.3, 1.3, 1.3) }));
  ribbonMesh.position.y = 4.78;
  hall.add(ribbonMesh);
  // the outer wall
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(20.5, 20.5, 16, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#07080b', roughness: 1, side: THREE.BackSide }));
  wall.position.y = FLOOR_Y + 8;
  hall.add(wall);

  // rafters
  const beamX = new THREE.BoxGeometry(41, 0.28, 0.28);
  const beamZ = new THREE.BoxGeometry(0.28, 0.28, 41);
  for (let k = -3; k <= 3; k++) {
    const a = new THREE.Mesh(beamX, steel);
    a.position.set(0, 11, k * 4.2);
    const b = new THREE.Mesh(beamZ, steel);
    b.position.set(k * 4.2, 11.3, 0);
    hall.add(a, b);
  }

  // four light clusters in the roof, each with a visible beam on the ring
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1da').multiplyScalar(9), toneMapped: false });
  const beams = [];
  [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(function (d, i) {
    const p = new THREE.Vector3(d[0] * 7.2, 9.6, d[1] * 7.2);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.5), steel);
    bar.position.copy(p);
    bar.lookAt(0, p.y, 0);
    hall.add(bar);
    for (let j = -1; j <= 1; j++) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.2, 12), lampMat);
      lamp.position.set(j * 0.5, -0.16, 0);
      bar.add(lamp);
    }
    if (opts.hazeCone) {
      const target = new THREE.Vector3(d[0] * 1.5, 0.2, d[1] * 1.5);
      const dir = target.clone().sub(p);
      const len = dir.length();
      const cone = opts.hazeCone(len, 1.25);              // narrow shafts: seen from the side, never a veil over the camera
      cone.material.uniforms.uStrength.value = 0.2;
      cone.material.uniforms.uColor.value.set(i % 2 ? '#d6e4ff' : '#ffe9cc');
      cone.position.copy(p);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
      hall.add(cone);
      beams.push({ cone: cone, base: cone.quaternion.clone(), ph: i * 1.7 });
    }
  });

  /* the crowd */
  const seats = [];
  function addRows(spec, aisles, spacing) {
    for (let i = 0; i < spec.rows; i++) {
      const r = spec.rIn + i * spec.depth + 0.44;
      const y = spec.y0 + i * spec.rise;
      const count = Math.floor(TAU * r / spacing);
      const aisleHalf = 0.55 / r;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU + i * 0.21;
        const inAisle = Math.abs(((a % (TAU / aisles)) + TAU / aisles) % (TAU / aisles) - TAU / aisles / 2) < aisleHalf;
        if (inAisle || R() < 0.12) continue;
        const rr = r + (R() - 0.5) * 0.14;
        const aa = a + (R() - 0.5) * 0.25 / r;
        seats.push({ x: Math.cos(aa) * rr, y: y, z: Math.sin(aa) * rr, a: aa });
      }
    }
  }
  addRows(LOW, 10, 0.56);
  addRows(UP, 16, 0.58);
  // shuffle, so drawing fewer of them (lower quality) thins the crowd evenly
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    const t = seats[i]; seats[i] = seats[j]; seats[j] = t;
  }
  const N = seats.length;
  const palette = ['#3a3d48', '#4a4e5c', '#555a66', '#5f5a66', '#6e5a56', '#56685f', '#44566e', '#756550', '#62676f', '#4d5468'];
  const bright = ['#8d9098', '#8a6a56', '#62788f', '#9a5a2a', '#6a55a8', '#9a9aa0', '#8a4444'];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const people = [];
  const flashSeats = [];
  for (let i = 0; i < N; i++) {
    const s = seats[i];
    const standing = R() < 0.08;
    const k = 0.86 + R() * 0.3;
    pos.set(s.x, s.y + (standing ? 0.3 : 0), s.z);
    q.setFromAxisAngle(up, Math.atan2(-Math.cos(s.a), -Math.sin(s.a)) + (R() - 0.5) * 0.35);
    sc.set(k, k * (0.94 + R() * 0.14), k);
    people.push({
      m: new THREE.Matrix4().compose(pos, q, sc),
      c: new THREE.Color(R() < 0.07 ? bright[(R() * bright.length) | 0] : palette[(R() * palette.length) | 0]),
      seed: R(),
      pick: R()
    });
    if (i < 420) flashSeats.push(new THREE.Vector3(s.x, s.y + 0.75, s.z));
  }
  const crowdMat = crowdMaterial(uniforms);
  let crowdMeshes = [];
  let crowdShare = 1;
  function crowdMesh(geo, list) {
    const mesh = new THREE.InstancedMesh(geo, crowdMat, Math.max(1, list.length));
    const seed = new Float32Array(Math.max(1, list.length));
    list.forEach(function (person, i) {
      mesh.setMatrixAt(i, person.m);
      mesh.setColorAt(i, person.c);
      seed[i] = person.seed;
    });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
    mesh.frustumCulled = false;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData.full = list.length;
    mesh.count = Math.floor(list.length * crowdShare);
    hall.add(mesh);
    return mesh;
  }
  // simple built-in spectators first; the modelled ones (4 poses, a 22 KB file) replace them as soon as they load
  crowdMeshes = [crowdMesh(personGeometry(), people)];
  loadTemplate('../assets/3d/crowd-people.glb').then(function (gltf) {
    // [node, how far the arms swing when cheering, share of the crowd]
    const variants = [['person_1_sit', 1, 0.55], ['person_3_clap', 0.35, 0.2], ['person_4_point', 0.3, 0.15], ['person_2_cheer', 0.12, 0.1]];
    const geos = variants.map(function (v) {
      const node = gltf.scene.getObjectByName(v[0]);
      return node ? spectatorGeometry(node, v[1]) : null;
    });
    if (geos.some(function (g) { return !g; })) return;
    const lists = variants.map(function () { return []; });
    people.forEach(function (person) {
      let r = person.pick;
      let at = 0;
      while (at < variants.length - 1 && r > variants[at][2]) { r -= variants[at][2]; at++; }
      lists[at].push(person);
    });
    const old = crowdMeshes;
    crowdMeshes = geos.map(function (g, i) { return crowdMesh(g, lists[i]); });
    old.forEach(function (m) { hall.remove(m); m.geometry.dispose(); });
  }).catch(function () { /* the simple spectators stay */ });
  // a cool top light, so heads and shoulders read as silhouettes
  const house = new THREE.DirectionalLight('#6f86c4', 0.35);
  house.position.set(0, 14, 0);
  house.target.position.set(0, 0, 0);
  hall.add(house, house.target);

  // phone flashes in the crowd
  const FL = 60;
  const flashGeo = new THREE.BufferGeometry();
  flashGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FL * 3), 3));
  flashGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(FL * 3), 3));
  const flashPts = new THREE.Points(flashGeo, new THREE.PointsMaterial({
    size: 4, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false
  }));
  flashPts.frustumCulled = false;
  hall.add(flashPts);
  const flashes = [];
  for (let i = 0; i < FL; i++) flashes.push({ life: 0, seat: 0 });

  /* four hanging screens that show the fight live */
  const screenTarget = new THREE.WebGLRenderTarget(384, 216, { depthBuffer: true });
  const brandTex = (function () {
    const c = document.createElement('canvas');
    c.width = 384; c.height = 216;
    const g = c.getContext('2d');
    g.fillStyle = '#07080c';
    g.fillRect(0, 0, 384, 216);
    g.fillStyle = '#f2f2f5';
    g.font = '900 54px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('FIGHTTGTHR', 192, 96);
    g.fillStyle = opts.violet || '#7c4dff';
    g.font = '700 20px system-ui, sans-serif';
    g.fillText('STEEL FIGHTERS', 192, 142);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const screenMat = new THREE.MeshBasicMaterial({ map: brandTex, toneMapped: false, color: new THREE.Color(1.2, 1.2, 1.2) });
  const screens = [];
  const cable = new THREE.CylinderGeometry(0.015, 0.015, 5.2, 6);
  [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(function (d) {
    const g = new THREE.Group();
    g.position.set(d[0] * 10.2, 4.9, d[1] * 10.2);
    g.lookAt(0, 2.4, 0);                                // faces the ring, tilted down a little
    const frame = new THREE.Mesh(new THREE.BoxGeometry(4.9, 2.86, 0.2), steel);
    frame.position.z = -0.12;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.59), screenMat);
    g.add(frame, screen);
    [-2, 2].forEach(function (x) {
      const c = new THREE.Mesh(cable, steel);
      c.position.set(x, 1.43 + 2.6, -0.1);
      g.add(c);
    });
    hall.add(g);
    screens.push(screen);
  });

  /* camera crews at ringside (they stand on the hall floor, so only chest and camera show above the apron) */
  [[1.7, 3.9, false], [-2.2, 4.0, true], [3.95, -1.2, false], [-4.0, 1.6, false], [0.6, -3.95, true], [-3.9, -2.6, false]].forEach(function (c) {
    const op = cameraOperator(c[2]);
    op.position.set(c[0], FLOOR_Y, c[1]);
    op.lookAt(0, FLOOR_Y, 0);
    hall.add(op);
  });

  let cheer = 0.12;
  let live = false;

  function update(dt, t, excite) {
    uniforms.uTime.value = t;
    const want = 0.14 + 0.86 * Math.max(0, Math.min(1, excite));
    cheer += (want - cheer) * Math.min(1, dt * (want > cheer ? 6 : 0.8));     // up fast, down slowly
    uniforms.uCheer.value = cheer;
    uniforms.uFlash.value = Math.max(0, excite - 0.55) * 2;
    led.offset.x = (led.offset.x + dt * 0.04) % 1;
    ribbon.offset.x = (ribbon.offset.x + dt * 0.012) % 1;
    // the beams breathe a little
    beams.forEach(function (b) {
      b.cone.material.uniforms.uStrength.value = 0.19 + 0.03 * Math.sin(t * 0.6 + b.ph) + 0.08 * excite;
    });
    // phone flashes: more of them when something big happens
    const p = flashGeo.attributes.position.array;
    const c = flashGeo.attributes.color.array;
    const rate = 1.5 + excite * 40;
    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      if (f.life > 0) f.life -= dt;
      else if (Math.random() < rate * dt / flashes.length * 4) {
        f.life = 0.07 + Math.random() * 0.12;
        f.seat = (Math.random() * flashSeats.length) | 0;
      }
      const seat = flashSeats[f.seat];
      const on = f.life > 0 ? 9 : 0;
      p[i * 3] = seat.x; p[i * 3 + 1] = on ? seat.y : -50; p[i * 3 + 2] = seat.z;
      c[i * 3] = on; c[i * 3 + 1] = on; c[i * 3 + 2] = on * 1.05;
    }
    flashGeo.attributes.position.needsUpdate = true;
    flashGeo.attributes.color.needsUpdate = true;
  }

  function setQuality(level) {
    crowdShare = CROWD_SHARE[level] || 1;
    crowdMeshes.forEach(function (m) { m.count = Math.floor(m.userData.full * crowdShare); });
  }

  // the screens show the live feed (rendered by stage3d into screenTarget) or the logo
  function setLive(on) {
    if (live === !!on) return;
    live = !!on;
    screenMat.map = live ? screenTarget.texture : brandTex;
    screenMat.color.setScalar(live ? 2.4 : 1.2);
    screenMat.needsUpdate = true;
  }

  return {
    update: update, setQuality: setQuality, setLive: setLive,
    screens: screens, screenTarget: screenTarget,
    cameraLimit: BARRIER_R - 0.5, people: N
  };
}
