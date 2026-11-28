/*
 * FightTgthr arena: the fight screen.
 * Draws the ring, the robots (with SF.drawRobot), sparks, the HUD and the controls.
 * Drawing uses requestAnimationFrame; the engine still moves in fixed 1/60 s steps.
 * SF.arena.fightUI.start(opts) / stop() / isActive()
 * SF.arena.sound: small sound effects made in code (Web Audio). Muted until switched on.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#1b1f2a';
  const STEP_MS = 1000 / 60;
  const MAX_FRAME_MS = 250;
  const GROUND_Y = 500;
  const ROBOT = { w: 230, h: 299, feet: 285 };            // robot drawing size in ring units; feet line
  const BODY_HALF = 70;
  const CORNER = { red: '#ff4d4d', blue: '#3d9bff' };
  const COST = { jab: 10, hook: 18, uppercut: 28, dodge: 15 };
  const PUNCH_REACH = { jab: [46, 0], hook: [36, -14], uppercut: [22, -46] };
  const HIT_HEIGHT = { jab: 225, hook: 235, uppercut: 255 };
  const HOLDS = ['left', 'right', 'block'];
  const KEYS = { a: 'left', d: 'right', s: 'block', j: 'jab', k: 'hook', l: 'uppercut', ' ': 'dodge' };
  const END_DELAY_MS = 2600;
  const MAX_PARTICLES = 90;

  /* ---------- sound ---------- */

  const sound = (function () {
    let enabled = false;
    let ctx = null;
    let noiseBuffer = null;

    function context() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }

    function noiseData(c) {
      if (!noiseBuffer) {
        noiseBuffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      return noiseBuffer;
    }

    function envelope(c, vol, attack, dur) {
      const g = c.createGain();
      const t = c.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(c.destination);
      return g;
    }

    function tone(c, from, to, dur, type, vol) {
      const t = c.currentTime;
      const osc = c.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(from, t);
      if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      osc.connect(envelope(c, vol, 0.01, dur));
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    function noise(c, dur, freq, vol, attack) {
      const t = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = noiseData(c);
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      src.connect(filter);
      filter.connect(envelope(c, vol, attack || 0.01, dur));
      src.start(t);
      src.stop(t + dur + 0.05);
    }

    const SOUNDS = {
      bell: function (c) { tone(c, 880, 880, 1.3, 'sine', 0.22); tone(c, 1318, 1318, 0.9, 'sine', 0.1); },
      thud: function (c) { tone(c, 150, 48, 0.2, 'sine', 0.55); noise(c, 0.08, 900, 0.25); },
      block: function (c) { tone(c, 640, 380, 0.12, 'square', 0.06); noise(c, 0.06, 3200, 0.12); },
      whoosh: function (c) { noise(c, 0.16, 1500, 0.07, 0.04); },
      crowd: function (c) { noise(c, 1.6, 650, 0.16, 0.45); noise(c, 1.4, 1300, 0.08, 0.4); }
    };

    return {
      // The audio context is only created when a sound first plays, after the player has tapped something.
      setEnabled: function (on) {
        enabled = !!on;
      },
      isEnabled: function () { return enabled; },
      play: function (name) {
        if (!enabled || !SOUNDS[name]) return;
        try {
          const c = context();
          if (c) SOUNDS[name](c);
        } catch (e) {
          // sound is a bonus; never let it stop the fight
        }
      }
    };
  })();
  arena.sound = sound;

  /* ---------- helpers ---------- */

  function $(id) { return document.getElementById(id); }

  function svgEl(parent, tag, attrs) {
    const node = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(node);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setAttr(node, name, value, cache, key) {
    if (cache[key] === value) return;
    cache[key] = value;
    node.setAttribute(name, value);
  }

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function f1(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  function clockText(ms) {
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
  }

  // A circle as path data, so a whole crowd row can be one element.
  function blob(x, y, rx, ry) {
    return 'M' + (x - rx).toFixed(1) + ' ' + y.toFixed(1) +
      'a' + rx + ' ' + ry + ' 0 1 0 ' + (2 * rx) + ' 0a' + rx + ' ' + ry + ' 0 1 0 ' + (-2 * rx) + ' 0';
  }

  /* ---------- page elements (found once) ---------- */

  const ui = {};
  let run = null;

  function grabUi() {
    if (ui.root) return;
    ui.root = $('fight');
    ui.ring = $('ring');
    ui.ringWrap = $('ring-wrap');
    ui.banner = $('banner');
    ui.count = $('count');
    ui.round = $('hud-round');
    ui.clock = $('hud-clock');
    ui.pauseBtn = $('pause-btn');
    ui.pause = $('pause');
    ui.pauseNote = $('pause-note');
    ui.resumeBtn = $('resume-btn');
    ui.leaveBtn = $('leave-btn');
    ui.controls = $('controls');
    ui.practice = $('practice-readout');
    ui.practiceLast = $('practice-last');
    ui.practiceBest = $('practice-best');
    ui.practiceTotal = $('practice-total');
    ui.side = {};
    ['red', 'blue'].forEach(function (side) {
      ui.side[side] = {
        box: $('hud-' + side),
        name: $('hud-' + side + '-name'),
        tag: $('hud-' + side + '-tag'),
        int: $('hud-' + side + '-int'),
        intText: $('hud-' + side + '-int-text'),
        en: $('hud-' + side + '-en'),
        kd: Array.prototype.slice.call($('hud-' + side + '-kd').children),
        combo: $('hud-' + side + '-combo')
      };
    });
    ui.buttons = {};
    Array.prototype.slice.call(document.querySelectorAll('#controls [data-ctl]')).forEach(bindButton);
    bindKeys();
    ui.pauseBtn.addEventListener('click', function () { if (run) setPaused(!run.paused); });
    ui.resumeBtn.addEventListener('click', function () { if (run) setPaused(false); });
    ui.leaveBtn.addEventListener('click', onLeave);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && run && !run.endAt) setPaused(true);
    });
    window.addEventListener('resize', measure);
    window.addEventListener('blur', releaseAll);
  }

  /* ---------- controls: touch, mouse and keyboard ---------- */

  function bindButton(btn) {
    const ctl = btn.getAttribute('data-ctl');
    ui.buttons[ctl] = btn;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (!run || run.paused || !run.playerSide) return;
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }
      pressControl(ctl, 'p' + e.pointerId);
    });
    const up = function (e) { releaseControl(ctl, 'p' + e.pointerId); };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) {
      // Enter / Space on a focused button (no pointer): one press.
      if (e.detail === 0 && run && !run.paused && HOLDS.indexOf(ctl) === -1) pressControl(ctl, 'kb-click');
    });
  }

  function bindKeys() {
    window.addEventListener('keydown', function (e) {
      if (!run || run.endAt || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setPaused(!run.paused);
        return;
      }
      const ctl = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!ctl) return;
      e.preventDefault();
      if (run.paused || !run.playerSide) return;
      if (e.repeat && HOLDS.indexOf(ctl) === -1) return;
      pressControl(ctl, 'key-' + ctl);
    });
    window.addEventListener('keyup', function (e) {
      if (!run) return;
      const ctl = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (ctl) releaseControl(ctl, 'key-' + ctl);
    });
  }

  function pressControl(ctl, source) {
    const btn = ui.buttons[ctl];
    if (HOLDS.indexOf(ctl) !== -1) {
      run.holds[ctl][source] = true;
      if (btn) btn.classList.add('is-down');
      return;
    }
    if (run.queue.length < 2) run.queue.push(ctl);
    if (btn) {
      btn.classList.add('is-down');
      setTimeout(function () { btn.classList.remove('is-down'); }, 130);
    }
  }

  function releaseControl(ctl, source) {
    if (!run || HOLDS.indexOf(ctl) === -1) return;
    delete run.holds[ctl][source];
    if (!Object.keys(run.holds[ctl]).length && ui.buttons[ctl]) ui.buttons[ctl].classList.remove('is-down');
  }

  function releaseAll() {
    if (!run) return;
    HOLDS.forEach(function (ctl) {
      run.holds[ctl] = {};
      if (ui.buttons[ctl]) ui.buttons[ctl].classList.remove('is-down');
    });
  }

  function held(ctl) { return Object.keys(run.holds[ctl]).length > 0; }

  function playerInputs() {
    if (!run.playerSide) return {};
    const input = { left: held('left'), right: held('right'), block: held('block'), press: run.queue.shift() || null };
    const out = {};
    out[run.playerSide] = input;
    return out;
  }

  function flashButton(move) {
    const btn = ui.buttons[move];
    if (!btn) return;
    btn.classList.remove('is-empty');
    void btn.offsetWidth;
    btn.classList.add('is-empty');
    setTimeout(function () { btn.classList.remove('is-empty'); }, 450);
  }

  /* ---------- pause and leave ---------- */

  function setPaused(on) {
    if (!run || run.endAt) return;
    run.paused = !!on;
    releaseAll();
    run.queue = [];
    run.leaveArmed = false;
    ui.pause.hidden = !run.paused;
    ui.pauseNote.hidden = true;
    ui.leaveBtn.textContent = run.opts.mode === 'practice' ? 'End practice' : 'Leave fight';
    if (run.paused) ui.resumeBtn.focus();
  }

  function onLeave() {
    if (!run) return;
    if (run.opts.leaveWarning && !run.leaveArmed) {
      run.leaveArmed = true;
      ui.pauseNote.textContent = run.opts.leaveWarning;
      ui.pauseNote.hidden = false;
      ui.leaveBtn.textContent = 'Leave and lose';
      return;
    }
    const onLeft = run.opts.onLeave;
    stop();
    if (onLeft) onLeft();
  }

  /* ---------- the ring ---------- */

  function buildRing() {
    const svg = ui.ring;
    clear(svg);
    const defs = svgEl(svg, 'defs');
    const beam = svgEl(defs, 'linearGradient', { id: 'ft-beam', x1: 0, y1: 0, x2: 0, y2: 1 });
    svgEl(beam, 'stop', { offset: 0, 'stop-color': '#ffffff', 'stop-opacity': 0.0 });
    svgEl(beam, 'stop', { offset: 0.5, 'stop-color': '#fff6e0', 'stop-opacity': 0.07 });
    svgEl(beam, 'stop', { offset: 1, 'stop-color': '#fff6e0', 'stop-opacity': 0.16 });
    const lamp = svgEl(defs, 'radialGradient', { id: 'ft-lamp', cx: 0.5, cy: 0.5, r: 0.5 });
    svgEl(lamp, 'stop', { offset: 0, 'stop-color': '#ff7a1a', 'stop-opacity': 0.22 });
    svgEl(lamp, 'stop', { offset: 1, 'stop-color': '#ff7a1a', 'stop-opacity': 0 });

    const world = svgEl(svg, 'g');
    svgEl(world, 'rect', { x: -900, y: -900, width: 2800, height: 1700, fill: '#090b10' });

    // The crowd: a few rows, each colour drawn as one path so phones stay fast.
    const rand = arena.engine.rng(20270101);
    const tints = ['#232836', '#2a2f3e', '#30283a', '#263330', '#352c2a'];
    for (let row = 0; row < 8; row++) {
      const y = -330 + row * 70;
      const heads = tints.map(function () { return ''; });
      const bodies = tints.map(function () { return ''; });
      for (let x = -520 + (row % 2) * 22; x < 1520; x += 44) {
        const c = Math.floor(rand() * tints.length);
        const jx = x + rand() * 10;
        const jy = y + rand() * 8;
        heads[c] += blob(jx, jy, 12, 12);
        bodies[c] += blob(jx, jy + 30, 21, 17);
      }
      const rowGroup = svgEl(world, 'g', { opacity: (0.55 + row * 0.06).toFixed(2) });
      tints.forEach(function (tint, i) {
        if (bodies[i]) svgEl(rowGroup, 'path', { d: bodies[i], fill: tint });
        if (heads[i]) svgEl(rowGroup, 'path', { d: heads[i], fill: tint });
      });
    }
    const flashes = svgEl(world, 'g', { class: 'crowd-flashes' });
    for (let i = 0; i < 24; i++) {
      svgEl(flashes, 'circle', {
        cx: (-450 + rand() * 1900).toFixed(0), cy: (-320 + rand() * 520).toFixed(0), r: 3,
        fill: rand() < 0.5 ? '#ffffff' : '#2ee6c5', class: 'flash flash-' + (i % 4)
      });
    }

    // LED boards around the ring.
    svgEl(world, 'rect', { x: -900, y: 300, width: 2800, height: 64, fill: '#10131b', stroke: '#1f2533', 'stroke-width': 3 });
    for (let x = -700, i = 0; x < 1800; x += 500, i++) {
      const t = svgEl(world, 'text', {
        x: x, y: 345, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 900, 'letter-spacing': 6,
        fill: i % 2 ? '#2ee6c5' : '#ff7a1a', 'font-family': 'ui-rounded, system-ui, sans-serif'
      });
      t.textContent = i % 3 === 2 ? 'THEFRST' : 'FIGHTTGTHR';
    }

    // Spotlights and a warm work-lamp glow.
    [180, 500, 820].forEach(function (x) {
      svgEl(world, 'polygon', { points: [x - 50, -900, x + 50, -900, x + 300, 520, x - 300, 520].join(' '), fill: 'url(#ft-beam)' });
    });
    svgEl(world, 'ellipse', { cx: 500, cy: 380, rx: 620, ry: 260, fill: 'url(#ft-lamp)' });

    // Ring: back posts and ropes, corner pads, canvas, apron.
    const ring = svgEl(world, 'g', { stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round' });
    svgEl(ring, 'rect', { x: 50, y: 268, width: 12, height: 164, rx: 3, fill: '#3a4252' });
    svgEl(ring, 'rect', { x: 938, y: 268, width: 12, height: 164, rx: 3, fill: '#3a4252' });
    ['#ff7a1a', '#f2f2f5', '#2ee6c5'].forEach(function (colour, i) {
      const y = 296 + i * 40;
      svgEl(ring, 'line', { x1: 56, y1: y, x2: 944, y2: y, stroke: INK, 'stroke-width': 9, 'stroke-linecap': 'round' });
      svgEl(ring, 'line', { x1: 56, y1: y, x2: 944, y2: y, stroke: colour, 'stroke-width': 5, 'stroke-linecap': 'round' });
    });
    svgEl(ring, 'rect', { x: 8, y: 280, width: 26, height: 200, rx: 8, fill: CORNER.red });
    svgEl(ring, 'rect', { x: 966, y: 280, width: 26, height: 200, rx: 8, fill: CORNER.blue });
    svgEl(ring, 'polygon', { points: '40,432 960,432 1030,520 -30,520', fill: '#262c3a' });
    svgEl(ring, 'ellipse', { cx: 500, cy: 474, rx: 170, ry: 30, fill: 'none', stroke: '#2ee6c5', 'stroke-opacity': 0.25 });
    const logo = svgEl(ring, 'text', {
      x: 500, y: 484, 'text-anchor': 'middle', 'font-size': 30, 'font-weight': 900, 'letter-spacing': 8,
      fill: '#ffffff', 'fill-opacity': 0.08, stroke: 'none', 'font-family': 'ui-rounded, system-ui, sans-serif'
    });
    logo.textContent = 'FIGHTTGTHR';
    svgEl(ring, 'rect', { x: -30, y: 520, width: 1060, height: 60, fill: '#141823' });
    svgEl(ring, 'rect', { x: -30, y: 520, width: 1060, height: 6, fill: '#ff7a1a', stroke: 'none' });
    const apron = svgEl(ring, 'text', {
      x: 500, y: 556, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 900, 'letter-spacing': 5,
      fill: '#9aa1b2', stroke: 'none', 'font-family': 'ui-rounded, system-ui, sans-serif'
    });
    apron.textContent = 'FIGHTTGTHR ROBOT BOXING LEAGUE';

    const layers = {
      robots: svgEl(svg, 'g'),
      effects: svgEl(svg, 'g', { 'font-family': 'ui-rounded, system-ui, sans-serif', 'font-weight': 900, 'text-anchor': 'middle' })
    };
    return layers;
  }

  // Keep only the robot from SF.drawRobot (drop the garage turntable and grid behind it).
  function stripStage(art) {
    const robot = art.querySelector('[data-part="robot"]');
    if (!robot || !robot.parentNode) return;
    Array.prototype.slice.call(robot.parentNode.children).forEach(function (child) {
      if (child !== robot && child.tagName.toLowerCase() !== 'defs') robot.parentNode.removeChild(child);
    });
  }

  function armRef(art, part) {
    const el = art.querySelector('[data-part="' + part + '"]');
    return el ? { el: el, base: el.getAttribute('transform') || '', last: '' } : null;
  }

  function drawBag(pose) {
    const stand = svgEl(pose, 'g', { stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round' });
    svgEl(stand, 'rect', { x: -74, y: -12, width: 148, height: 12, rx: 4, fill: '#3a4252' });
    svgEl(stand, 'rect', { x: 56, y: -330, width: 12, height: 322, rx: 3, fill: '#4b5466' });
    svgEl(stand, 'rect', { x: -8, y: -338, width: 76, height: 12, rx: 3, fill: '#4b5466' });
    const swing = svgEl(pose, 'g', { stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round' });
    svgEl(swing, 'line', { x1: 0, y1: -326, x2: 0, y2: -298, stroke: '#8a93a6', 'stroke-width': 5 });
    svgEl(swing, 'rect', { x: -44, y: -300, width: 88, height: 226, rx: 32, fill: '#c2412d' });
    svgEl(swing, 'rect', { x: -44, y: -262, width: 88, height: 12, fill: '#20242f' });
    svgEl(swing, 'rect', { x: -44, y: -126, width: 88, height: 12, fill: '#20242f' });
    svgEl(swing, 'circle', { cx: 0, cy: -190, r: 20, fill: 'none', stroke: '#f2c230', 'stroke-width': 5 });
    svgEl(swing, 'circle', { cx: 0, cy: -190, r: 5, fill: '#f2c230', stroke: 'none' });
    return swing;
  }

  function makeRobot(layer, side, entry) {
    const g = svgEl(layer, 'g');
    const shadow = svgEl(g, 'ellipse', { cx: 0, cy: 2, rx: 86, ry: 11, fill: '#000000', opacity: 0.45 });
    const pose = svgEl(g, 'g');
    const node = { side: side, g: g, pose: pose, shadow: shadow, arms: null, bag: null, fall: 0, recoil: 0,
      swing: 0, swingV: 0, cache: {} };
    if (entry.dummy) {
      node.bag = drawBag(pose);
    } else {
      const art = svgEl(pose, 'svg', {
        x: -ROBOT.w / 2, y: -ROBOT.feet, width: ROBOT.w, height: ROBOT.h, viewBox: '0 0 200 260', overflow: 'visible'
      });
      SF.drawRobot(art, entry.design);
      stripStage(art);
      node.arms = {
        near: armRef(art, side === 'red' ? 'arm-back' : 'arm-front'),
        far: armRef(art, side === 'red' ? 'arm-front' : 'arm-back')
      };
    }
    const d = side === 'red' ? 1 : -1;
    node.guard = svgEl(pose, 'path', {
      d: 'M' + (70 * d) + ' -270Q' + (118 * d) + ' -205 ' + (70 * d) + ' -140',
      fill: 'none', stroke: '#2ee6c5', 'stroke-width': 9, 'stroke-linecap': 'round', opacity: 0
    });
    return node;
  }

  /* ---------- effects: sparks and floating numbers ---------- */

  function sparks(x, y, dir, blocked, big) {
    const n = blocked ? 7 : (big ? 16 : 11);
    const colours = blocked ? ['#f2f7ff', '#9fdcff', '#2ee6c5'] : ['#ffd75e', '#ffb020', '#ff7a1a', '#fff1c2'];
    for (let i = 0; i < n && run.particles.length < MAX_PARTICLES; i++) {
      const angle = (Math.random() - 0.5) * 2.4;
      const speed = 0.22 + Math.random() * 0.5;
      const life = 260 + Math.random() * 260;
      run.particles.push({
        el: svgEl(run.layers.effects, 'circle', { cx: x, cy: y, r: (2.5 + Math.random() * 4).toFixed(1), fill: colours[i % colours.length] }),
        x: x, y: y, vx: Math.cos(angle) * speed * dir, vy: Math.sin(angle) * speed - 0.18, life: life, max: life
      });
    }
  }

  function popText(text, x, y, colour, size) {
    const el = svgEl(run.layers.effects, 'text', {
      x: x, y: y, 'font-size': size || 34, fill: colour, stroke: INK, 'stroke-width': 7, 'paint-order': 'stroke'
    });
    el.textContent = text;
    run.popups.push({ el: el, y: y, life: 900, max: 900 });
  }

  function updateEffects(dt) {
    run.particles = run.particles.filter(function (p) {
      p.life -= dt;
      if (p.life <= 0) { p.el.remove(); return false; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 0.0014 * dt;
      p.el.setAttribute('cx', p.x.toFixed(1));
      p.el.setAttribute('cy', p.y.toFixed(1));
      p.el.setAttribute('opacity', (p.life / p.max).toFixed(2));
      return true;
    });
    run.popups = run.popups.filter(function (p) {
      p.life -= dt;
      if (p.life <= 0) { p.el.remove(); return false; }
      p.y -= 0.07 * dt;
      p.el.setAttribute('y', p.y.toFixed(1));
      p.el.setAttribute('opacity', Math.min(1, p.life / 300).toFixed(2));
      return true;
    });
  }

  /* ---------- banners ---------- */

  function banner(text, ms, kind) {
    ui.banner.textContent = text;
    ui.banner.className = 'banner' + (kind ? ' banner-' + kind : '');
    ui.banner.hidden = false;
    run.bannerUntil = performance.now() + ms;
  }

  function showCount(n) {
    ui.count.textContent = n ? String(n) : '';
    ui.count.hidden = !n;
  }

  /* ---------- engine events ---------- */

  function onHit(e, st) {
    const att = st[e.side];
    const node = run.nodes[e.target];
    const dir = e.side === 'red' ? 1 : -1;
    const x = att.x + dir * (BODY_HALF + 14);
    const y = GROUND_Y - HIT_HEIGHT[e.move];
    sparks(x, y, dir, e.blocked, e.move === 'uppercut');
    popText((e.blocked ? 'Block ' : '') + f1(e.damage), st[e.target].x, GROUND_Y - 330, e.blocked ? '#9fdcff' : '#ffd75e', e.blocked ? 28 : 36);
    node.recoil = e.blocked ? 0.35 : 1;
    if (node.bag) node.swingV += dir * (e.move === 'uppercut' ? 0.026 : e.move === 'hook' ? 0.02 : 0.014);
    sound.play(e.blocked ? 'block' : 'thud');
    if (e.combo >= 1) {
      const combo = ui.side[e.side].combo;
      combo.textContent = 'Combo ×' + (e.combo + 1);
      combo.hidden = false;
      run.comboUntil[e.side] = performance.now() + 900;
    }
    if (run.opts.mode === 'practice' && e.side === run.playerSide) {
      run.practice.total += e.damage;
      run.practice.best = Math.max(run.practice.best, e.combo + 1);
      setText(ui.practiceLast, f1(e.damage) + ' (' + e.move + (e.blocked ? ', blocked' : '') + ')');
      setText(ui.practiceBest, '×' + run.practice.best);
      setText(ui.practiceTotal, f1(run.practice.total));
    }
  }

  function handleEvents(events, st) {
    events.forEach(function (e) {
      switch (e.type) {
        case 'roundStart':
          showCount(0);
          banner(run.opts.mode === 'practice' ? 'Training…' : 'Round ' + e.round + '…', 1500);
          break;
        case 'fight':
          banner('FIGHT!', 900, 'hot');
          sound.play('bell');
          break;
        case 'hit':
          onHit(e, st);
          break;
        case 'miss':
          popText(e.dodged ? 'Dodged!' : 'Miss', st[e.side === 'red' ? 'blue' : 'red'].x, GROUND_Y - 330, '#f2f2f5', 26);
          sound.play('whoosh');
          break;
        case 'knockdown':
          banner('Knockdown!', 1400, 'hot');
          sound.play('crowd');
          break;
        case 'count':
          showCount(e.count);
          break;
        case 'getup':
          showCount(0);
          banner('Back on its feet!', 1300);
          break;
        case 'ko':
          showCount(0);
          banner('KO!', END_DELAY_MS, 'hot');
          sound.play('crowd');
          break;
        case 'roundEnd':
          sound.play('bell');
          if (e.round < st.rounds) banner('End of round ' + e.round, 2000);
          break;
        case 'decision':
          banner('The judges decide…', END_DELAY_MS);
          break;
        case 'noEnergy':
          if (e.side === run.playerSide) flashButton(e.move);
          break;
        case 'end':
          if (e.method === 'draw') banner('It\'s a draw!', END_DELAY_MS);
          run.endAt = performance.now() + END_DELAY_MS;
          break;
        default:
          break;
      }
    });
  }

  /* ---------- drawing each frame ---------- */

  function approach(value, target, amount) {
    return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
  }

  function poseRobot(node, f, now, dt) {
    const dir = node.side === 'red' ? 1 : -1;
    let rot = 0;
    let sink = 0;
    let shift = 0;
    let near = [0, 0];
    let far = [0, 0];
    node.fall = approach(node.fall, f.action === 'down' ? 1 : 0, dt / (f.action === 'down' ? 550 : 380));
    node.recoil = Math.max(0, node.recoil - dt / 220);

    if (!node.bag) {
      if (f.action === 'windup') {
        const p = f.progress;
        rot -= 4 * p * dir;
        near = [-12 * p * dir, f.move === 'uppercut' ? 14 * p : 4 * p];
      } else if (f.action === 'recover' && PUNCH_REACH[f.move]) {
        const e = 1 - f.progress;
        near = [PUNCH_REACH[f.move][0] * e * dir, PUNCH_REACH[f.move][1] * e];
        rot += 6 * e * dir;
      } else if (f.action === 'dodge') {
        rot -= 12 * dir;
      } else if (f.action === 'recover' && f.move === 'dodge') {
        rot -= 12 * (1 - f.progress) * dir;
      } else if (f.action === 'stagger') {
        rot += Math.sin(now / 28) * 5 - 3 * dir;
      }
      if (f.blocking) {
        near = [-10 * dir, -34];
        far = [10 * dir, -34];
      }
      if (f.action !== 'down') sink += Math.sin(now / 260 + (dir > 0 ? 0 : 1.7)) * 2;
      rot -= 7 * node.recoil * dir;
      shift -= 16 * node.recoil * dir;
      rot -= 26 * node.fall * dir;
      sink += 56 * node.fall;
    } else {
      // The practice bag swings on a spring.
      node.swingV += (-0.00012 * node.swing - 0.006 * node.swingV) * dt;
      node.swing = Math.max(-0.45, Math.min(0.45, node.swing + node.swingV * dt * 0.06));
      setAttr(node.bag, 'transform', 'rotate(' + (node.swing * 57.3).toFixed(2) + ' 0 -326)', node.cache, 'bag');
    }

    setAttr(node.g, 'transform', 'translate(' + (f.x + shift).toFixed(1) + ' ' + GROUND_Y + ')', node.cache, 'g');
    setAttr(node.pose, 'transform', 'translate(0 ' + sink.toFixed(1) + ') rotate(' + rot.toFixed(2) + ')', node.cache, 'pose');
    setAttr(node.guard, 'opacity', f.blocking ? '0.6' : '0', node.cache, 'guard');
    setAttr(node.shadow, 'rx', (86 + 40 * node.fall).toFixed(1), node.cache, 'shadow');
    if (node.arms) {
      [['near', near], ['far', far]].forEach(function (pair) {
        const arm = node.arms[pair[0]];
        if (!arm) return;
        const t = 'translate(' + pair[1][0].toFixed(1) + ' ' + pair[1][1].toFixed(1) + ') ' + arm.base;
        if (arm.last !== t) {
          arm.last = t;
          arm.el.setAttribute('transform', t);
        }
      });
    }
  }

  function measure() {
    if (!run) return;
    run.size = { w: ui.ringWrap.clientWidth || 1, h: ui.ringWrap.clientHeight || 1 };
  }

  // A TV-style camera: zooms in when the robots are close, always shows both.
  function updateCamera(st, dt) {
    const aspect = run.size.h / run.size.w;
    let w = Math.max(520, Math.abs(st.blue.x - st.red.x) + 420);
    let h = w * aspect;
    if (h < 430) { h = 430; w = h / aspect; }
    if (h > 980) { h = 980; w = h / aspect; }
    let cx = (st.red.x + st.blue.x) / 2;
    cx = Math.max(-250 + w / 2, Math.min(1250 - w / 2, cx));
    if (w > 1500) cx = 500;
    const target = { x: cx - w / 2, y: 566 - h, w: w, h: h };
    if (!run.cam) run.cam = target;
    const k = 1 - Math.exp(-dt / 170);
    ['x', 'y', 'w', 'h'].forEach(function (key) { run.cam[key] += (target[key] - run.cam[key]) * k; });
    const box = [run.cam.x, run.cam.y, run.cam.w, run.cam.h].map(function (n) { return n.toFixed(1); }).join(' ');
    setAttr(ui.ring, 'viewBox', box, run.cache, 'viewBox');
  }

  function updateHud(st, now) {
    ['red', 'blue'].forEach(function (side) {
      const f = st[side];
      const h = ui.side[side];
      const intPct = Math.max(0, Math.min(100, f.integrity / f.maxIntegrity * 100));
      const enPct = Math.max(0, Math.min(100, f.energy));
      const intKey = intPct.toFixed(1);
      const enKey = enPct.toFixed(1);
      if (run.cache[side + 'int'] !== intKey) {
        run.cache[side + 'int'] = intKey;
        h.int.style.width = intKey + '%';
        h.int.classList.toggle('is-low', intPct < 25);
      }
      if (run.cache[side + 'en'] !== enKey) {
        run.cache[side + 'en'] = enKey;
        h.en.style.width = enKey + '%';
      }
      setText(h.intText, String(Math.ceil(f.integrity)));
      h.kd.forEach(function (mark, i) { mark.classList.toggle('is-on', i < f.knockdowns); });
      if (!h.combo.hidden && now > (run.comboUntil[side] || 0)) h.combo.hidden = true;
    });
    if (st.practice) {
      setText(ui.round, 'Practice');
      setText(ui.clock, 'No timer');
    } else {
      setText(ui.round, 'Round ' + Math.max(1, st.round) + '/' + st.rounds);
      setText(ui.clock, st.phase === 'break' ? 'Break ' + clockText(st.phaseMs) : clockText(st.clockMs));
    }
    if (run.playerSide) {
      const energy = st[run.playerSide].energy;
      Object.keys(COST).forEach(function (move) {
        const btn = ui.buttons[move];
        if (btn) btn.classList.toggle('is-low', energy < COST[move]);
      });
    }
    if (!ui.banner.hidden && now > run.bannerUntil) ui.banner.hidden = true;
  }

  function frame(now) {
    if (!run) return;
    const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - run.last));
    run.last = now;
    if (!run.paused) {
      run.acc += dt;
      while (run.acc >= STEP_MS) {
        run.acc -= STEP_MS;
        const events = run.engine.step(playerInputs());
        if (events.length) handleEvents(events, run.engine.state());
      }
    }
    const st = run.engine.state();
    updateCamera(st, dt);
    poseRobot(run.nodes.red, st.red, now, run.paused ? 0 : dt);
    poseRobot(run.nodes.blue, st.blue, now, run.paused ? 0 : dt);
    updateEffects(run.paused ? 0 : dt);
    updateHud(st, now);
    if (run.endAt && now >= run.endAt) {
      finish(run.engine.result());
      return;
    }
    run.raf = requestAnimationFrame(frame);
  }

  function finish(result) {
    const onEnd = run.opts.onEnd;
    const summary = { result: result, state: run.engine.state() };
    stop();
    if (onEnd) onEnd(summary.result, summary.state);
  }

  /* ---------- start / stop ---------- */

  function start(opts) {
    grabUi();
    stop();
    const engine = arena.createFight({
      red: { design: opts.red.design, stats: opts.red.stats, control: opts.red.control },
      blue: { design: opts.blue.design, stats: opts.blue.stats, control: opts.blue.control },
      seed: opts.seed, mode: opts.mode
    });
    const playerSide = opts.red.control === 'player' ? 'red' : (opts.blue.control === 'player' ? 'blue' : null);
    run = {
      opts: opts, engine: engine, playerSide: playerSide,
      paused: false, endAt: 0, acc: 0, last: performance.now(), raf: 0,
      holds: { left: {}, right: {}, block: {} }, queue: [], particles: [], popups: [],
      cam: null, cache: {}, size: { w: 1, h: 1 }, bannerUntil: 0, comboUntil: {},
      names: { red: opts.red.name, blue: opts.blue.name },
      practice: { total: 0, best: 0 }, leaveArmed: false
    };

    ui.root.hidden = false;
    document.body.classList.add('in-fight');
    ui.pause.hidden = true;
    ui.banner.hidden = true;
    showCount(0);
    ui.controls.hidden = !playerSide;
    ui.practice.hidden = opts.mode !== 'practice';
    setText(ui.practiceLast, 'none yet');
    setText(ui.practiceBest, '×0');
    setText(ui.practiceTotal, '0.0');

    ['red', 'blue'].forEach(function (side) {
      const h = ui.side[side];
      h.name.textContent = opts[side].name;
      h.tag.textContent = side === playerSide ? 'YOU' : (opts[side].tag || '');
      h.tag.hidden = !h.tag.textContent;
      h.combo.hidden = true;
      h.kd.forEach(function (mark) { mark.classList.remove('is-on'); });
      h.box.classList.toggle('is-dummy', !!opts[side].dummy);
    });

    run.layers = buildRing();
    run.nodes = {
      red: makeRobot(run.layers.robots, 'red', opts.red),
      blue: makeRobot(run.layers.robots, 'blue', opts.blue)
    };
    measure();
    handleEvents(engine.step({}), engine.state());
    run.raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (!run) return;
    cancelAnimationFrame(run.raf);
    releaseAll();
    run = null;
    if (ui.root) {
      ui.root.hidden = true;
      ui.pause.hidden = true;
      clear(ui.ring);
    }
    document.body.classList.remove('in-fight');
  }

  arena.fightUI = {
    start: start,
    stop: stop,
    isActive: function () { return !!run; }
  };
})();
