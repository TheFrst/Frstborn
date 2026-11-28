/*
 * Frstborn robot garage: Steel Fighter drawing.
 * SF.drawRobot(svg, design) clears the <svg> and draws the whole robot (viewBox 0 0 200 260).
 * Helpers for the screen: SF.drawPart, SF.drawGear (mini drawings for cards) and SF.hexPath.
 * Every shape is made with createElementNS; the race number goes in with textContent only.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};

  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#1b1f2a';
  const TRIM = '#8a93a6';
  const TRIM_DARK = shade(TRIM, 0.75);
  const STEEL_LIGHT = '#c3cad7';
  const RUBBER = '#363c48';
  const CARBON = '#2b303b';
  const GLASS = '#11141b';
  const DOME = '#dff4ff';
  const DEFAULT_MAIN = '#ff7a1a';
  const DEFAULT_GLOW = '#2ee6c5';
  const GLOW_YELLOW = '#ffd23f';  // the soft yellow halo around every LED (fixed, so the player's colour only changes the light itself)
  const HEX_RE = /^#[0-9a-f]{6}$/i;
  const MIRROR = 'translate(200 0) scale(-1 1)';
  const FONT = 'ui-rounded, system-ui, sans-serif';
  let uid = 0;

  /* ---------- small helpers ---------- */

  function shade(hex, factor) {
    const n = parseInt(hex.slice(1), 16);
    return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      const c = Math.round(v * factor);
      return (c < 16 ? '0' : '') + c.toString(16);
    }).join('');
  }

  // Mix a #rrggbb colour toward white (t 0..1).
  function tint(hex, t) {
    const n = parseInt(hex.slice(1), 16);
    return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      const c = Math.round(v + (255 - v) * t);
      return (c < 16 ? '0' : '') + c.toString(16);
    }).join('');
  }

  function r2(n) { return Math.round(n * 100) / 100; }

  // Hue (degrees) and saturation (0..1) of a #rrggbb colour.
  function hueSat(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (!d) return [0, 0];
    const l = (max + min) / 2;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return [h, d / (1 - Math.abs(2 * l - 1))];
  }

  function pad2(n) {
    return Number.isInteger(n) && n >= 0 && n <= 99 ? (n < 10 ? '0' : '') + n : '00';
  }

  function pick(table, key, fallback) {
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : table[fallback];
  }

  /* ---------- SVG building blocks (shapes inherit the dark outline from the root group) ---------- */

  function mk(parent, tag, attrs) {
    const node = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, String(attrs[key])); });
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function group(p, attrs) { return mk(p, 'g', attrs); }
  // Machined look: corners are only slightly rounded, and big painted panels get a panel line and screws.
  function rect(p, x, y, w, h, rx, fill) {
    const r = Math.min(rx * 0.5, 4.5);
    const node = mk(p, 'rect', { x: x, y: y, width: w, height: h, rx: r, fill: fill });
    if (typeof fill === 'string' && fill.indexOf('-main)') !== -1 && w >= 16 && h >= 12) {
      const i = Math.min(2.4, h / 5);
      mk(p, 'rect', { x: r2(x + i), y: r2(y + i), width: r2(w - 2 * i), height: r2(h - 2 * i), rx: r2(Math.max(0.5, r * 0.5)),
        fill: 'none', stroke: '#000000', 'stroke-opacity': 0.28, 'stroke-width': 0.7 });
      if (w >= 30 && h >= 18) {
        [[x + i + 2.2, y + i + 2.2], [x + w - i - 2.2, y + i + 2.2], [x + i + 2.2, y + h - i - 2.2], [x + w - i - 2.2, y + h - i - 2.2]]
          .forEach(function (pt) { mk(p, 'circle', { cx: r2(pt[0]), cy: r2(pt[1]), r: 0.9, fill: INK, 'fill-opacity': 0.55, stroke: 'none' }); });
      }
    }
    return node;
  }
  function circle(p, cx, cy, r, fill) { return mk(p, 'circle', { cx: cx, cy: cy, r: r, fill: fill }); }
  function ellipse(p, cx, cy, rx, ry, fill) { return mk(p, 'ellipse', { cx: cx, cy: cy, rx: rx, ry: ry, fill: fill }); }
  function path(p, d, fill) { return mk(p, 'path', { d: d, fill: fill }); }
  function poly(p, pts, fill) { return mk(p, 'polygon', { points: pts.map(r2).join(' '), fill: fill }); }
  function flat(node) { node.setAttribute('stroke', 'none'); return node; }
  function seam(p, x1, y1, x2, y2, color, width) {
    return mk(p, 'line', { x1: x1, y1: y1, x2: x2, y2: y2, stroke: color, 'stroke-width': width });
  }
  function rivet(p, x, y) { return flat(circle(p, x, y, 1.8, INK)); }

  // Cut the corners of a polygon (points as [x, y] pairs) by about cc units.
  function chamfer(pts, cc) {
    const out = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const v = pts[i];
      const u = pts[(i + n - 1) % n];
      const w = pts[(i + 1) % n];
      const tu = Math.min(0.45, cc / (Math.hypot(u[0] - v[0], u[1] - v[1]) || 1));
      const tw = Math.min(0.45, cc / (Math.hypot(w[0] - v[0], w[1] - v[1]) || 1));
      out.push(v[0] + (u[0] - v[0]) * tu, v[1] + (u[1] - v[1]) * tu, v[0] + (w[0] - v[0]) * tw, v[1] + (w[1] - v[1]) * tw);
    }
    return out;
  }

  // A machined bar from (x1,y1) to (x2,y2), half-width r, with chamfered ends.
  function cap(p, x1, y1, x2, y2, r, fill) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * r;
    const ny = ux * r;
    const e = r * 0.55;
    const ax = x1 - ux * e;
    const ay = y1 - uy * e;
    const bx = x2 + ux * e;
    const by = y2 + uy * e;
    return poly(p, chamfer([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]], Math.min(r * 0.55, 3.2)), fill);
  }

  // A coil spring: dark outline under a bright steel wire.
  function spring(p, pts) {
    const points = pts.join(' ');
    mk(p, 'polyline', { points: points, fill: 'none', stroke: INK, 'stroke-width': 6 });
    mk(p, 'polyline', { points: points, fill: 'none', stroke: STEEL_LIGHT, 'stroke-width': 2.4 });
  }

  // A toothed gear wheel.
  function cog(p, cx, cy, outer, inner, teeth, fill) {
    const pts = [];
    const step = Math.PI * 2 / teeth;
    for (let i = 0; i < teeth; i++) {
      const a = i * step;
      [[inner, -0.34], [outer, -0.2], [outer, 0.2], [inner, 0.34]].forEach(function (pt) {
        pts.push(cx + Math.cos(a + pt[1] * step) * pt[0], cy + Math.sin(a + pt[1] * step) * pt[0]);
      });
    }
    return poly(p, pts, fill);
  }

  // Rounded hexagon path (used for bolts and badges).
  function hexPath(cx, cy, r, round, pointy) {
    const v = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i + (pointy ? -90 : 0));
      v.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    const t = Math.min(0.45, round / r);
    const f = function (pt) { return r2(pt[0]) + ' ' + r2(pt[1]); };
    let d = '';
    for (let i = 0; i < 6; i++) {
      const cur = v[i];
      const prev = v[(i + 5) % 6];
      const next = v[(i + 1) % 6];
      const a = [cur[0] + (prev[0] - cur[0]) * t, cur[1] + (prev[1] - cur[1]) * t];
      const b = [cur[0] + (next[0] - cur[0]) * t, cur[1] + (next[1] - cur[1]) * t];
      d += (i ? 'L' : 'M') + f(a) + 'Q' + f(cur) + ' ' + f(b);
    }
    return d + 'Z';
  }

  /* ---------- LED glow ---------- */

  function glowDot(parent, c, cx, cy, r) {
    const p = group(parent, { 'data-live': 1 });
    // LED glow: a blurred halo, on the lights only (no background glow)
    mk(p, 'circle', { cx: cx, cy: cy, r: r * 2.6, fill: GLOW_YELLOW, stroke: 'none', opacity: 0.9, filter: c.blur });
    mk(p, 'circle', { cx: cx, cy: cy, r: r * 1.5, fill: GLOW_YELLOW, stroke: 'none', opacity: 0.7 });
    mk(p, 'circle', { cx: cx, cy: cy, r: r, fill: c.glow, stroke: 'none' });
    mk(p, 'circle', { cx: cx, cy: cy, r: r * 0.55, fill: '#ffffff', 'fill-opacity': 0.85, stroke: 'none' }); // hot white core
  }

  function glowStrip(parent, c, x, y, w, h) {
    const p = group(parent, { 'data-live': 1 });
    mk(p, 'rect', { x: x - 3.5, y: y - 3.5, width: w + 7, height: h + 7, rx: Math.min(w, h) / 2 + 3.5,
      fill: GLOW_YELLOW, stroke: 'none', opacity: 0.9, filter: c.blur });
    mk(p, 'rect', { x: x, y: y, width: w, height: h, rx: Math.min(w, h) / 2, fill: c.glow, stroke: 'none' });
    const cw = Math.max(1, w - 2);
    const ch = Math.max(1, h * 0.45);
    mk(p, 'rect', { x: x + 1, y: y + (h - ch) / 2, width: cw, height: ch, rx: ch / 2, fill: '#ffffff', 'fill-opacity': 0.8, stroke: 'none' }); // hot white core
  }

  function chestLight(p, c, cx, cy) {
    circle(p, cx, cy, 6, TRIM);
    glowDot(p, c, cx, cy, 3.2);
  }

  /* ---------- drawing context ---------- */

  function begin(svg, design, viewBox) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('viewBox', viewBox);
    const id = 'sf-art-' + (++uid);
    const defs = mk(svg, 'defs');
    const filter = mk(defs, 'filter', { id: id + '-glow', filterUnits: 'userSpaceOnUse', x: -60, y: -60, width: 320, height: 380 });
    mk(filter, 'feGaussianBlur', { stdDeviation: 2.6 });
    const bevel = mk(defs, 'filter', { id: id + '-bevel', filterUnits: 'userSpaceOnUse', x: -20, y: -20, width: 260, height: 320 });
    mk(bevel, 'feColorMatrix', { in: 'SourceGraphic', type: 'matrix', result: 'lum',
      values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.33 0.59 0.11 0 0' });
    mk(bevel, 'feGaussianBlur', { in: 'lum', stdDeviation: 0.8, result: 'height' });
    const light = mk(bevel, 'feDiffuseLighting', { in: 'height', surfaceScale: 2.6, diffuseConstant: 1, 'lighting-color': '#ffffff', result: 'lit' });
    mk(light, 'feDistantLight', { azimuth: 225, elevation: 58 });
    mk(bevel, 'feComposite', { in: 'SourceGraphic', in2: 'lit', operator: 'arithmetic', k1: 1.28, k2: 0, k3: 0, k4: 0 });
    const root = group(svg, { stroke: INK, 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const d = design || {};
    const paint = d.paint || {};
    const main = HEX_RE.test(paint.main) ? paint.main : DEFAULT_MAIN;
    const glow = HEX_RE.test(paint.glow) ? paint.glow : DEFAULT_GLOW;
    // Painted panels get a soft light-to-shadow gradient, so the metal is not one flat colour.
    const paintGrad = mk(defs, 'linearGradient', { id: id + '-main', x1: 0, y1: 0, x2: 0.8, y2: 1 });
    mk(paintGrad, 'stop', { offset: 0, 'stop-color': tint(main, 0.3) });
    mk(paintGrad, 'stop', { offset: 0.45, 'stop-color': main });
    mk(paintGrad, 'stop', { offset: 1, 'stop-color': shade(main, 0.82) });
    // Part pictures are painted Forge Orange; any other paint is a hue shift of the picture (greys stay grey).
    let tintRef = null;
    if (main.toLowerCase() !== DEFAULT_MAIN) {
      const hs = hueSat(main);
      const tf = mk(defs, 'filter', { id: id + '-tint', 'color-interpolation-filters': 'sRGB' });
      mk(tf, 'feColorMatrix', { type: 'hueRotate', values: r2(hs[0] - ART_HUE) });
      mk(tf, 'feColorMatrix', { type: 'saturate', values: r2(Math.min(1.15, hs[1])) });
      tintRef = 'url(#' + id + '-tint)';
    }
    return { svg: svg, defs: defs, root: root, id: id, blur: 'url(#' + id + '-glow)', bevel: 'url(#' + id + '-bevel)', tint: tintRef, live: svg.id === 'robot-view',
      main: 'url(#' + id + '-main)', dark: shade(main, 0.75), glow: glow, design: d };
  }

  /* ---------- workshop stage: lamp glow, blueprint grid, turntable ---------- */

  const HEAD_TOP = { optic_dome: 19, visor_block: 13, twin_lens: 6, vent_crown: 8 };

  function drawStage(c) {
    const stage = group(c.root, { stroke: 'none' });
    const fine = group(stage, { stroke: '#9aa1b2', 'stroke-opacity': 0.07, 'stroke-width': 1 });
    // The grid runs past the 200x260 box, so a stage wider or taller than the robot (the home screen) is filled too.
    for (let x = -200; x <= 400; x += 10) mk(fine, 'line', { x1: x, y1: -130, x2: x, y2: 390 });
    for (let y = -130; y <= 390; y += 10) mk(fine, 'line', { x1: -200, y1: y, x2: 400, y2: y });
    const major = group(stage, { stroke: '#9aa1b2', 'stroke-opacity': 0.16, 'stroke-width': 1 });
    for (let x = -200; x <= 400; x += 50) mk(major, 'line', { x1: x, y1: -130, x2: x, y2: 390 });
    for (let y = -140; y <= 390; y += 50) mk(major, 'line', { x1: -200, y1: y, x2: 400, y2: y });

    const table = group(c.root, { 'data-part': 'turntable' });
    ellipse(table, 100, 250.5, 84, 8, '#191c24');
    ellipse(table, 100, 247.5, 84, 8, '#2a303c');
    for (let i = 0; i <= 16; i++) {                              // dial ticks on the front rim
      const a = Math.PI * i / 16;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      mk(table, 'line', { x1: r2(100 + cs * 79), y1: r2(247.5 + sn * 7.5), x2: r2(100 + cs * 83), y2: r2(247.5 + sn * 7.9),
        stroke: '#9aa1b2', 'stroke-opacity': 0.45, 'stroke-width': 1 });
    }
    const ring = mk(table, 'ellipse', { cx: 100, cy: 247.5, rx: 64, ry: 5.6, fill: 'none', stroke: '#9aa1b2', 'stroke-opacity': 0.5, 'stroke-width': 1.5 });
    if (c.live) ring.setAttribute('class', 'sf-ring');
    mk(table, 'ellipse', { cx: 100, cy: 248, rx: 48, ry: 3.6, fill: INK, stroke: 'none', opacity: 0.5 });
    mk(table, 'ellipse', { cx: 100, cy: 247, rx: 40, ry: 3, fill: '#000000', stroke: 'none', opacity: 0.25 });

    if (c.live) drawRuler(c);
  }

  // A height gauge down the right edge, labelled with the real height from SF.calc.
  function drawRuler(c) {
    let cm = null;
    try { cm = SF.calc(c.design).totals.height_cm; } catch (e) { cm = null; }
    const parts = c.design.parts || {};
    const top = pick(HEAD_TOP, parts.head, 'optic_dome');
    const ruler = group(c.root, { 'data-part': 'ruler', stroke: '#9aa1b2', 'stroke-opacity': 0.55, 'stroke-width': 1, fill: 'none' });
    mk(ruler, 'line', { x1: 194, y1: top, x2: 194, y2: 247 });
    [top, 247].forEach(function (y) { mk(ruler, 'line', { x1: 190, y1: y, x2: 198, y2: y }); });
    for (let y = 247 - 24; y > top + 6; y -= 24) mk(ruler, 'line', { x1: 192, y1: y, x2: 196, y2: y });
    if (typeof cm === 'number') {
      const mid = (top + 247) / 2;
      const t = mk(ruler, 'text', { x: 189, y: mid, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 8.5,
        'font-weight': 800, fill: '#9aa1b2', 'fill-opacity': 0.9, stroke: 'none', transform: 'rotate(-90 189 ' + r2(mid) + ')' });
      t.setAttribute('class', 'ruler-text');
      t.textContent = cm + ' cm';
    }
  }

  /* ---------- realistic part pictures ---------- */
  // A part listed here has a realistic cut-out picture at img/parts/<slot>-<id>.webp. The four numbers are the
  // box it fills in the 200x260 drawing (x, y, width, height). Parts not listed are drawn in code as before.
  const ART = {
    head: { optic_dome: [67, 19, 66, 52], visor_block: [65, 13, 70, 58], twin_lens: [63, 7, 74, 64], vent_crown: [72, 8.5, 56, 62.5] },
    body: { barrel_frame: [49, 69, 102, 92], forge_frame: [49, 69, 102, 92], wasp_frame: [49, 69, 102, 91], vault_frame: [49, 69, 102, 92] },
    arms: { piston_arms: [20, 77, 39, 110], spring_arms: [20, 77, 39, 110], long_reach_arms: [14.5, 77.5, 44, 109.5], heavy_arms: [14.3, 77, 44.7, 111.5] },
    legs: { stance_legs: [53, 159, 94, 90], spring_legs: [61, 159, 78, 90], track_base: [51, 159, 98, 90], stride_legs: [66, 159, 68, 90] }
  };
  const ART_HUE = 25;

  function own(table, key) { return Object.prototype.hasOwnProperty.call(table, key); }
  function idOf(table, key, fallback) { return own(table, key) ? key : fallback; }
  function artBox(slot, id) { return own(ART[slot], id) ? ART[slot][id] : null; }

  // Where the pictures live, seen from the page. The garage leaves SF.ASSET_BASE unset (same folder); another page
  // such as the arena sets it once, e.g. '../robots/'. Only a plain relative folder path is accepted.
  function assetBase() {
    const base = SF.ASSET_BASE;
    return typeof base === 'string' && /^(?:\.\.?\/|[\w-]+\/)*$/.test(base) ? base : '';
  }

  function artImage(p, c, slot, id) {
    const b = artBox(slot, id);
    const img = mk(p, 'image', { href: assetBase() + 'img/parts/' + slot + '-' + id.replace(/_/g, '-') + '.webp',
      x: b[0], y: b[1], width: b[2], height: b[3], preserveAspectRatio: 'none', stroke: 'none' });
    if (c.tint) img.setAttribute('filter', c.tint);
    return img;
  }

  // One part: its picture when there is one, with only the lights and the number still drawn in code
  // (the player chooses those); otherwise the code drawing with the metal bevel.
  function drawSlot(p, c, slot, id, vector) {
    if (!artBox(slot, id)) {
      vector(group(p, { filter: c.bevel }));
      return;
    }
    artImage(p, c, slot, id);
    const live = group(p);
    vector(live);
    Array.prototype.slice.call(live.childNodes).forEach(function (node) {
      if (!node.hasAttribute('data-live')) live.removeChild(node);
    });
  }

  /* ---------- heads (box 60,8 80x62, neck at 100,70) ---------- */

  const HEADS = {
    optic_dome: function (p, c) {
      rect(p, 93, 56, 14, 14, 3, TRIM);                        // neck
      rect(p, 76, 25, 48, 25, 6, c.main);                      // camera housing
      rect(p, 80, 30, 40, 13, 3, GLASS);                       // sensor bar
      [90, 110].forEach(function (x) {                         // stereo lens ports
        circle(p, x, 36.5, 5, TRIM_DARK);
        circle(p, x, 36.5, 3.4, GLASS);
        glowDot(p, c, x, 36.5, 1.7);
      });
      seam(p, 100, 31, 100, 42, TRIM_DARK, 1.2);
      mk(p, 'path', { d: 'M70 50A30 30 0 0 1 130 50Z', fill: DOME, 'fill-opacity': 0.24 }); // polycarbonate dome
      mk(p, 'path', { d: 'M79 39A22 22 0 0 1 92 27', fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.6, 'stroke-width': 3 });
      rect(p, 68, 47, 64, 15, 7.5, c.dark);                    // collar
      rect(p, 73, 51.5, 54, 6, 3, GLASS);
      glowStrip(p, c, 75, 53, 50, 3);                          // LED ring
      rivet(p, 71.5, 54.5);
      rivet(p, 128.5, 54.5);
    },

    visor_block: function (p, c) {
      rect(p, 90, 57, 20, 13, 3, TRIM);                        // neck
      rect(p, 68, 14, 64, 46, 6, c.main);                      // steel box
      rect(p, 66, 21, 68, 10, 3, TRIM);                        // armoured brow
      rivet(p, 72, 26);
      rivet(p, 128, 26);
      [84, 92, 100, 108, 116].forEach(function (x) { seam(p, x, 22.5, x - 4, 29.5, INK, 1.5); }); // brow stencil
      rect(p, 73, 34, 54, 10, 3, GLASS);                       // visor slit
      glowStrip(p, c, 77, 37.5, 46, 3);
      path(p, 'M74 48L126 48L120 63L80 63Z', TRIM);             // jaw guard
      [89, 98.5, 108].forEach(function (x) { flat(rect(p, x, 52, 3, 8, 1.5, INK)); });
    },

    twin_lens: function (p, c) {
      rect(p, 96, 44, 8, 26, 3, TRIM);                         // slim neck
      rect(p, 91, 61, 18, 7, 3, TRIM_DARK);
      seam(p, 100, 13, 100, 8, TRIM, 2);                       // antenna
      glowDot(p, c, 100, 7, 1.6);
      rect(p, 94, 13, 12, 10, 3, c.dark);                      // zoom motor
      rect(p, 71, 19, 58, 34, 10, c.main);                     // head plate
      rect(p, 64, 26, 10, 12, 3, TRIM_DARK);                   // lens motors
      rect(p, 126, 26, 10, 12, 3, TRIM_DARK);
      [92, 97.5, 103].forEach(function (x) { flat(rect(p, x - 1.25, 46, 2.5, 4.5, 1.2, INK)); }); // speaker slots
      [86, 114].forEach(function (x) {                         // zoom lenses
        circle(p, x, 32, 11, TRIM);
        circle(p, x, 32, 8, GLASS);
        circle(p, x, 32, 5.2, TRIM_DARK);
        glowDot(p, c, x, 32, 2.6);
        flat(circle(p, x - 2.6, 29.2, 1, '#ffffff'));
      });
    },

    vent_crown: function (p, c) {
      rect(p, 91, 57, 18, 13, 3, TRIM);                        // neck
      rect(p, 85, 27, 30, 9, 2, TRIM_DARK);                    // fan mount
      path(p, 'M73 61L127 61L122 36Q121 32 117 32L83 32Q79 32 78 36Z', c.main); // housing
      [45, 50, 55].forEach(function (y) {                      // cheek vents
        flat(rect(p, 79, y, 9, 2.5, 1.2, INK));
        flat(rect(p, 112, y, 9, 2.5, 1.2, INK));
      });
      rect(p, 82, 38, 16, 9, 3, GLASS);                        // eyes
      rect(p, 102, 38, 16, 9, 3, GLASS);
      glowStrip(p, c, 85, 41, 10, 3);
      glowStrip(p, c, 105, 41, 10, 3);
      circle(p, 100, 23, 13.5, TRIM);                          // top cooling fan
      circle(p, 100, 23, 10, GLASS);
      [20, 110, 200, 290].forEach(function (a) {
        mk(p, 'ellipse', { cx: 100, cy: 17.6, rx: 3, ry: 5, fill: c.main, 'stroke-width': 1.5, transform: 'rotate(' + a + ' 100 23)' });
      });
      circle(p, 100, 23, 3, TRIM);
    }
  };

  /* ---------- bodies (box 50,70 100x90; neck 100,70; shoulders 54,84 / 146,84; hips 78,160 / 122,160) ---------- */

  const BODIES = {
    barrel_frame: {
      badge: [100, 123],
      mounts: [[76, 128], [124, 128]],
      draw: function (p, c) {
        rect(p, 70, 143, 60, 17, 5, TRIM_DARK);                // pelvis
        rect(p, 50, 77, 100, 14, 7, TRIM);                     // shoulder yoke
        poly(p, [66, 74, 134, 74, 144, 88, 144, 138, 134, 156, 66, 156, 56, 138, 56, 88], c.main); // armoured torso
        seam(p, 84, 92, 84, 139, c.dark, 1.6);                 // panel joints
        seam(p, 116, 92, 116, 139, c.dark, 1.6);
        rect(p, 62, 81, 76, 6, 2, TRIM);                       // shoulder strap
        rect(p, 62, 143, 76, 6, 2, TRIM);                      // belt strap
        [62, 68, 74].forEach(function (y) { flat(rect(p, 124, y + 28, 14, 2, 1, INK)); }); // side vents
        [62, 68, 74].forEach(function (y) { flat(rect(p, 62, y + 28, 14, 2, 1, INK)); });
        chestLight(p, c, 100, 100);
      }
    },

    forge_frame: {
      badge: [100, 129],
      mounts: [[66, 108], [134, 108]],
      draw: function (p, c) {
        rect(p, 68, 145, 64, 15, 4, c.dark);                   // pelvis
        rect(p, 80, 132, 40, 16, 3, TRIM_DARK);                // waist
        poly(p, [50, 76, 150, 76, 141, 122, 124, 140, 76, 140, 59, 122], c.main); // wide chest
        rivet(p, 62, 82);
        rivet(p, 138, 82);
        rect(p, 77, 93, 46, 27, 4, TRIM);                      // radiator grille
        rect(p, 81, 97, 38, 19, 2, GLASS);
        for (let i = 0; i < 4; i++) flat(rect(p, 81, 99 + i * 4.5, 38, 2, 1, TRIM));
        chestLight(p, c, 100, 84);
      }
    },

    wasp_frame: {
      badge: [100, 100],
      mounts: [[78, 97], [122, 97]],
      draw: function (p, c) {
        rect(p, 50, 79, 100, 10, 5, CARBON);                   // carbon shoulder bar
        path(p, 'M74 133L126 133L131 150Q131 159 122 159L78 159Q69 159 69 150Z', c.main); // hip pod
        flat(rect(p, 75, 139, 50, 4.5, 2, c.dark));           // stripes
        flat(rect(p, 73, 148, 54, 4.5, 2, c.dark));
        rect(p, 90, 112, 20, 25, 3, CARBON);                   // narrow carbon waist
        seam(p, 92, 117, 108, 124, TRIM, 1.5).setAttribute('stroke-opacity', 0.4);
        seam(p, 92, 125, 108, 132, TRIM, 1.5).setAttribute('stroke-opacity', 0.4);
        path(p, 'M70 75L130 75Q139 76 137 88L129 109Q124 117 113 117L87 117Q76 117 71 109L63 88Q61 76 70 75Z', c.main); // chest pod
        rect(p, 88, 79, 24, 8, 4, GLASS);                      // chest light bar
        glowStrip(p, c, 91, 81.5, 18, 3);
      }
    },

    vault_frame: {
      badge: [100, 107],
      mounts: [[72, 105], [128, 105]],
      draw: function (p, c) {
        rect(p, 68, 148, 64, 12, 3, TRIM_DARK);                // pelvis
        rect(p, 54, 72, 92, 86, 7, c.main);                    // thick steel box
        rect(p, 62, 80, 76, 70, 4, c.dark);                    // armour panel
        rivet(p, 58, 76);
        rivet(p, 142, 76);
        rivet(p, 58, 154);
        rivet(p, 142, 154);
        chestLight(p, c, 100, 88);
        rect(p, 76, 127, 48, 16, 3, GLASS);                    // big battery gauge
        for (let i = 0; i < 4; i++) glowStrip(p, c, 79.5 + i * 11, 131, 8, 8);
      }
    }
  };

  /* ---------- arms (left box 8,78 50x112; shoulder 54,84; hand at the bottom) ---------- */
  // fore = the forearm line, used to place the guard plate. hand = fist size.

  const ARMS = {
    piston_arms: {
      fore: [[37, 131], [33, 160]],
      hand: 1,
      draw: function (p, c) {
        cap(p, 32, 97, 30, 121, 3.5, TRIM);                    // side linear actuator
        cap(p, 48, 94, 38, 124, 7.5, c.main);                  // upper actuator housing
        rect(p, 34, 78, 24, 17, 5, c.dark);                    // shoulder block
        rivet(p, 40, 86.5);
        cap(p, 34, 146, 33, 159, 4, STEEL_LIGHT);              // piston rod
        cap(p, 37, 131, 34.5, 148, 8, c.main);                 // cylinder
        rect(p, 27, 144, 16, 5, 2, TRIM_DARK);                 // rod gland
        circle(p, 37, 128, 7, TRIM);                           // elbow
        rivet(p, 37, 128);
      }
    },

    spring_arms: {
      fore: [[35, 130], [33, 160]],
      hand: 1,
      draw: function (p, c) {
        cap(p, 46, 91, 36, 122, 6, c.main);                    // upper arm
        ellipse(p, 47, 87, 11, 9, c.dark);                     // shoulder cap
        cap(p, 34.5, 131, 33, 158, 2.5, TRIM_DARK);            // guide rod
        spring(p, [27, 137, 41, 140, 27, 143, 41, 146, 27, 149, 41, 152]);
        rect(p, 27, 129, 16, 7, 3, c.main);                    // spring seats
        rect(p, 25, 152, 16, 7, 3, c.main);
        circle(p, 35, 126, 6, TRIM);                           // elbow
        rivet(p, 35, 126);
      }
    },

    long_reach_arms: {
      fore: [[40, 136], [32, 160]],
      hand: 1,
      draw: function (p, c) {
        cap(p, 50, 86, 22, 108, 5, c.main);                    // three long segments
        cap(p, 22, 108, 40, 136, 5, c.main);
        cap(p, 40, 136, 32, 159, 4.5, c.main);
        [[50, 86, 7.5], [22, 108, 6.5], [40, 136, 6.5]].forEach(function (j) { // three joints
          circle(p, j[0], j[1], j[2], TRIM);
          flat(circle(p, j[0], j[1], 2.4, INK));
        });
      }
    },

    heavy_arms: {
      fore: [[31, 135], [33, 160]],
      hand: 1.15,
      draw: function (p, c) {
        cap(p, 44, 99, 32, 121, 10, c.main);                   // thick upper arm
        poly(p, [21, 137, 41, 135, 44, 158, 22, 160], c.main); // thick forearm
        seam(p, 26, 146, 40, 145, c.dark, 3);
        rect(p, 36, 116, 15, 21, 3, c.dark);                   // gearmotor can
        cog(p, 30, 128, 15, 11.5, 9, TRIM);                    // big elbow gear
        circle(p, 30, 128, 6.5, TRIM_DARK);
        rivet(p, 30, 128);
        path(p, 'M58 80L58 99L28 101Q20 101 20 93L20 89Q20 78 31 78L56 78Q58 78 58 80Z', c.dark); // shoulder armour
        rivet(p, 27, 89);
        rivet(p, 51, 89);
      }
    }
  };

  /* ---------- hands and arm gear (left-arm coordinates; hand centre 32,176) ---------- */

  function drawFist(p) {
    rect(p, 21, 165, 22, 21, 6, TRIM);
    const pad = flat(rect(p, 23.5, 167, 17, 4, 2, STEEL_LIGHT));    // knuckle pad
    pad.setAttribute('fill-opacity', 0.6);
    seam(p, 28, 177, 28, 184, INK, 2);
    seam(p, 36, 177, 36, 184, INK, 2);
  }

  function drawGlove(p, c) {
    ellipse(p, 48, 171, 5.5, 8, c.dark);                       // thumb
    path(p, 'M23 158L41 158Q48 158 48 166L48 180Q48 188 40 188L24 188Q16 188 16 180L16 166Q16 158 23 158Z', c.dark);
    mk(p, 'path', { d: 'M21 172Q32 177 43 172', fill: 'none', 'stroke-width': 2 }); // padding seam
    rect(p, 19, 155, 26, 8, 3, TRIM);                          // cuff
  }

  function drawCaps(p, onGlove) {
    const x = onGlove ? 18 : 21;
    const w = onGlove ? 28 : 22;
    const y = onGlove ? 178 : 177;
    rect(p, x, y, w, 9, 3, STEEL_LIGHT);
    [0.25, 0.5, 0.75].forEach(function (f) { rivet(p, x + w * f, y + 4.5); });
  }

  function drawRamPlate(p) {
    rect(p, 20, 166, 24, 22, 3, TRIM);
    rect(p, 24, 170, 16, 14, 2, TRIM_DARK);
    rivet(p, 23.5, 169.5);
    rivet(p, 40.5, 169.5);
    rivet(p, 23.5, 184.5);
    rivet(p, 40.5, 184.5);
  }

  function drawRamCylinder(p) {
    cap(p, 19, 157, 22, 167, 2, STEEL_LIGHT);                  // ram rod
    cap(p, 18, 134, 19, 157, 4.5, TRIM);                       // air cylinder
    rect(p, 14, 130, 9, 6, 2, TRIM_DARK);                      // air fitting
  }

  function drawGuardPlate(p, c, fore) {
    const a = fore[0];
    const b = fore[1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const h = len / 2 + 1;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI - 90;
    const g = group(p, { transform: 'translate(' + r2((a[0] + b[0]) / 2) + ' ' + r2((a[1] + b[1]) / 2) + ') rotate(' + r2(angle) + ')' });
    poly(g, [-10, -h + 4, -4, -h, 4, -h, 10, -h + 4, 10, h - 3, 4, h + 1, -4, h + 1, -10, h - 3], c.main);
    rect(g, -2.5, -h + 4, 5, 2 * h - 7, 2, TRIM);
    rivet(g, -6, -h + 6);
    rivet(g, 6, -h + 6);
    rivet(g, -6, h - 4);
    rivet(g, 6, h - 4);
  }

  function drawHand(p, c, arm, gear, withRam, art) {
    const s = arm.hand || 1;
    const h = s === 1 ? p : group(p, {
      transform: 'translate(32 176) scale(' + s + ') translate(-32 -176)',
      'stroke-width': r2(1.6 / s)
    });
    if (!art) rect(h, 24, 158, 16, 9, 3, TRIM_DARK);           // wrist cuff
    const gloves = gear.indexOf('weighted_gloves') !== -1;
    if (gloves) drawGlove(h, c); else if (!art) drawFist(h);   // a part picture already has its own fist
    if (gear.indexOf('steel_knuckle_caps') !== -1) drawCaps(h, gloves);
    if (withRam && gear.indexOf('ram_fist') !== -1) drawRamPlate(h);
  }

  // The front arm carries the guard plate, the back (power) arm carries the ram fist.
  // flip: a mirror transform for the second arm. It goes INSIDE the bevel group, because the lighting
  // filter turns black when it is applied to a mirrored group.
  function drawArm(p, c, armKey, gear, front, flip) {
    const armId = idOf(ARMS, armKey, 'spring_arms');
    const arm = ARMS[armId];
    const art = !!artBox('arms', armId);
    if (art) {
      const img = artImage(p, c, 'arms', armId);
      if (flip) img.setAttribute('transform', flip);
    }
    const outer = group(p, { filter: c.bevel });               // code-drawn arm and gear
    const g = flip ? group(outer, { transform: flip }) : outer;
    if (!art) arm.draw(g, c);
    if (front && gear.indexOf('guard_plate') !== -1) drawGuardPlate(g, c, arm.fore);
    if (!front && gear.indexOf('ram_fist') !== -1) drawRamCylinder(g);
    drawHand(g, c, arm, gear, !front, art);
  }

  /* ---------- legs (box 50,160 100x88; hips 78,160 / 122,160; feet on y 248) ---------- */
  // draw() draws the left leg; it is mirrored for the right. after() draws shared parts.

  const LEGS = {
    stance_legs: {
      draw: function (p, c) {
        rect(p, 68, 160, 20, 10, 4, TRIM_DARK);                // hip joint
        rect(p, 66, 165, 24, 33, 7, c.main);                   // thick thigh
        rect(p, 66, 205, 25, 27, 6, c.main);                   // thick shin
        rect(p, 63, 194, 30, 14, 6, c.dark);                   // knee guard
        rivet(p, 78, 201);
        rect(p, 71, 229, 14, 7, 2, TRIM);                      // ankle
        rect(p, 57, 232, 40, 9, 4, c.dark);                    // foot
        rect(p, 54, 239, 45, 9, 4, RUBBER);                    // wide rubber sole
        for (let x = 60; x < 96; x += 6) flat(rect(p, x, 243, 2.4, 5, 1, INK)); // tread
      }
    },

    spring_legs: {
      draw: function (p, c) {
        rect(p, 70, 160, 16, 9, 4, TRIM_DARK);                 // hip joint
        cap(p, 78, 170, 80, 194, 9, c.main);                   // thigh
        cap(p, 80, 200, 78, 220, 8, c.main);                   // shin
        circle(p, 80, 197, 6.5, TRIM);                         // knee
        rivet(p, 80, 197);
        cap(p, 78, 222, 78, 239, 2.5, TRIM_DARK);              // ankle rod
        spring(p, [71, 226, 85, 229, 71, 232, 85, 235, 71, 238]);
        rect(p, 70, 220, 16, 6, 3, c.dark);                    // spring seat
        poly(p, [64, 239, 92, 239, 98, 244, 98, 248, 62, 248, 62, 243], c.dark); // blade foot
        flat(rect(p, 63, 245.5, 34, 2.5, 1, RUBBER));
      }
    },

    track_base: {
      draw: function (p, c) {
        rect(p, 71, 166, 14, 12, 3, TRIM);                     // hip strut
        rect(p, 69, 160, 18, 9, 4, TRIM_DARK);                 // hip joint
        rect(p, 70, 196, 16, 16, 2, TRIM_DARK);                // track mount
        rect(p, 52, 208, 46, 40, 20, RUBBER);                  // rubber track
        rect(p, 57, 213, 36, 30, 15, '#262a33');
        cog(p, 64, 228, 8.5, 6.5, 8, TRIM);                    // drive sprocket
        flat(circle(p, 64, 228, 2.2, INK));
        circle(p, 86, 228, 6.5, TRIM);                         // idler wheel
        rivet(p, 86, 228);
        circle(p, 75, 236, 4.5, TRIM_DARK);                    // road wheel
      },
      after: function (p, c) {
        rect(p, 62, 172, 76, 30, 9, c.main);                   // low chassis
        rect(p, 70, 181, 60, 8, 3, TRIM);                      // ballast plate
        rivet(p, 76, 185);
        rivet(p, 100, 185);
        rivet(p, 124, 185);
      }
    },

    stride_legs: {
      draw: function (p, c) {
        rect(p, 71, 160, 14, 8, 4, TRIM_DARK);                 // hip joint
        cap(p, 78, 169, 80, 202, 6.5, c.main);                 // long slim thigh
        cap(p, 80, 208, 78, 235, 5.5, c.main);                 // long slim shin
        seam(p, 79.6, 214, 78.4, 229, c.dark, 3);
        circle(p, 80, 205, 5, TRIM);                           // knee
        circle(p, 78, 238, 4, TRIM);                           // ankle
        poly(p, [67, 248, 70, 241, 86, 241, 92, 248], c.dark); // small foot
        flat(rect(p, 68, 245.5, 23, 2.5, 1, RUBBER));          // toe pad
      }
    }
  };

  // A short dark hydraulic hose at each hip, so the legs look plumbed in.
  function hipHose(p) {
    const d = 'M85 161Q93 166 87 174';
    mk(p, 'path', { d: d, fill: 'none', stroke: INK, 'stroke-width': 5.5 });
    mk(p, 'path', { d: d, fill: 'none', stroke: CARBON, 'stroke-width': 2.5 });
  }

  function drawLegs(p, c, legsKey) {
    const legsId = idOf(LEGS, legsKey, 'stride_legs');
    const legs = LEGS[legsId];
    drawSlot(p, c, 'legs', legsId, function (g) {
      legs.draw(g, c);
      const mirrored = group(g, { transform: MIRROR });
      legs.draw(mirrored, c);
      if (!legs.after) { hipHose(g); hipHose(mirrored); }
      if (legs.after) legs.after(g, c);
    });
  }

  /* ---------- body gear ---------- */

  function drawHipSkirt(p, c) {
    poly(p, [64, 154, 85, 154, 83, 175, 67, 171], TRIM);       // hinged steel plates
    poly(p, [115, 154, 136, 154, 133, 171, 117, 175], TRIM);
    poly(p, [87, 154, 113, 154, 111, 179, 89, 179], TRIM);
    flat(rect(p, 68, 166, 14, 3, 1.5, TRIM_DARK));
    flat(rect(p, 118, 166, 14, 3, 1.5, TRIM_DARK));
    flat(rect(p, 91, 172, 18, 3, 1.5, TRIM_DARK));
    rect(p, 62, 147, 76, 10, 4, c.dark);                       // belt
    [70, 85, 100, 115, 130].forEach(function (x) { flat(circle(p, x, 152, 1.8, TRIM)); });
  }

  // Small boxes bolted to the chest, drawn around (0,0), 20 x 16.
  const CHEST = {
    gyro_stabiliser: function (p, c) {
      rect(p, -10, -8, 20, 16, 3, TRIM);
      circle(p, 0, 0, 5.8, GLASS);
      mk(p, 'ellipse', { cx: 0, cy: 0, rx: 4.6, ry: 1.8, fill: 'none', stroke: c.glow, 'stroke-width': 1.4, transform: 'rotate(-28)' });
      glowDot(p, c, 0, 0, 1.4);
    },
    cooling_pack: function (p, c) {
      rect(p, -10, -8, 20, 16, 3, c.dark);
      circle(p, 0, 0, 5.8, GLASS);
      [0, 120, 240].forEach(function (a) {
        flat(mk(p, 'ellipse', { cx: 0, cy: -2.6, rx: 1.6, ry: 2.6, fill: TRIM, transform: 'rotate(' + a + ')' }));
      });
      flat(circle(p, 0, 0, 1.3, STEEL_LIGHT));
    },
    spare_cell: function (p, c) {
      rect(p, -6.5, -10, 4, 3, 1, TRIM_DARK);                  // terminals
      rect(p, 2.5, -10, 4, 3, 1, TRIM_DARK);
      rect(p, -10, -7.5, 20, 15, 2.5, TRIM);
      rect(p, -7, -4.5, 14, 9, 1.5, GLASS);
      [-5.5, -1.5, 2.5].forEach(function (x) { glowStrip(p, c, x, -3, 3, 6); });
    }
  };

  function drawBadge(p, cx, cy, number) {
    path(p, hexPath(cx, cy, 11.5, 2.5, false), TRIM);
    const t = mk(p, 'text', { x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-family': FONT,
      'font-size': 11, 'font-weight': 900, fill: INK, stroke: 'none', 'data-live': 1 });
    t.textContent = pad2(number);
  }

  function drawBody(p, c, body, number) {
    rect(p, 89, 70, 22, 9, 3, TRIM_DARK);                      // neck socket
    body.draw(p, c);
    circle(p, 54, 84, 4, TRIM_DARK);                           // shoulder sockets
    circle(p, 146, 84, 4, TRIM_DARK);
    drawBadge(p, body.badge[0], body.badge[1], number);
  }

  /* ---------- public: the whole robot ---------- */

  SF.drawRobot = function (svg, design) {
    const c = begin(svg, design, '0 0 200 260');
    const d = c.design;
    const parts = d.parts || {};
    const gear = Array.isArray(d.gear) ? d.gear : [];
    const bodyId = idOf(BODIES, parts.body, 'barrel_frame');
    const body = BODIES[bodyId];
    const headId = idOf(HEADS, parts.head, 'optic_dome');

    drawStage(c);
    const robot = group(c.root, { 'data-part': 'robot' });

    drawLegs(group(robot, { 'data-part': 'legs' }), c, parts.legs);
    drawArm(group(robot, { 'data-part': 'arm-back' }), c, parts.arms, gear, false, MIRROR);

    const torso = group(robot, { 'data-part': 'body' });
    drawSlot(torso, c, 'body', bodyId, function (g) { drawBody(g, c, body, d.number); });
    gear.filter(function (id) { return own(CHEST, id); }).slice(0, 2)
      .forEach(function (id, i) {
        const m = body.mounts[i];
        CHEST[id](group(group(torso, { filter: c.bevel }), { transform: 'translate(' + m[0] + ' ' + m[1] + ')' }), c);
      });
    if (gear.indexOf('hip_skirt') !== -1) drawHipSkirt(group(robot, { 'data-part': 'hip-skirt', filter: c.bevel }), c);

    drawSlot(group(robot, { 'data-part': 'head' }), c, 'head', headId, function (g) { HEADS[headId](g, c); });
    drawArm(group(robot, { 'data-part': 'arm-front' }), c, parts.arms, gear, true);
  };

  /* ---------- public: mini drawings for part and gear cards ---------- */

  const PART_VIEWS = { head: '54 4 92 70', body: '44 64 112 100', arms: '2 74 112 120', legs: '44 154 112 98' };

  SF.drawPart = function (svg, slot, id, design) {
    const c = begin(svg, design, PART_VIEWS[slot] || '0 0 200 260');
    const g = c.root;
    if (slot === 'head') {
      const headId = idOf(HEADS, id, 'optic_dome');
      drawSlot(g, c, 'head', headId, function (v) { HEADS[headId](v, c); });
    } else if (slot === 'body') {
      const bodyId = idOf(BODIES, id, 'barrel_frame');
      drawSlot(g, c, 'body', bodyId, function (v) { drawBody(v, c, BODIES[bodyId], c.design.number); });
    } else if (slot === 'arms') {
      drawArm(group(g), c, id, [], true, 'translate(116 0) scale(-1 1)');
      drawArm(group(g), c, id, [], true);
    } else if (slot === 'legs') {
      drawLegs(g, c, id);
    }
  };

  const GEAR_CARDS = {
    steel_knuckle_caps: { view: '14 152 36 40', draw: function (g) { rect(g, 24, 158, 16, 9, 3, TRIM_DARK); drawFist(g); drawCaps(g, false); } },
    weighted_gloves: { view: '10 150 44 44', draw: function (g, c) { drawGlove(g, c); } },
    ram_fist: { view: '6 126 46 66', draw: function (g) { drawRamCylinder(g); rect(g, 24, 158, 16, 9, 3, TRIM_DARK); drawFist(g); drawRamPlate(g); } },
    guard_plate: { view: '10 120 46 50', draw: function (g, c) { cap(g, 35, 127, 33, 162, 6, TRIM_DARK); drawGuardPlate(g, c, [[35, 130], [33, 160]]); } },
    hip_skirt: { view: '58 142 84 40', draw: drawHipSkirt },
    gyro_stabiliser: { view: '-15 -14 30 28', draw: CHEST.gyro_stabiliser },
    cooling_pack: { view: '-15 -14 30 28', draw: CHEST.cooling_pack },
    spare_cell: { view: '-15 -14 30 28', draw: CHEST.spare_cell }
  };

  SF.drawGear = function (svg, id, design) {
    const card = pick(GEAR_CARDS, id, 'steel_knuckle_caps');
    const c = begin(svg, design, card.view);
    card.draw(group(c.root, { filter: c.bevel }), c);
  };

  SF.hexPath = hexPath;
})();
