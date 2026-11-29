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
  const HIT_HEIGHT = { jab: 225, hook: 235, uppercut: 255 };
  const HOLDS = ['left', 'right', 'up', 'down', 'block'];
  // Keyboard: WASD or arrows move (relative to the screen), J/K/L punch, Shift (or I) blocks, Space dodges.
  const KEYS = {
    a: 'left', d: 'right', w: 'up', s: 'down',
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
    Shift: 'block', i: 'block', j: 'jab', k: 'hook', l: 'uppercut', ' ': 'dodge'
  };
  const SKILL_KEYS = { q: 0, e: 1 };
  const SKILL_ICONS = {
    rocket_fist: 'sk-rocket-fist', charge_rush: 'sk-charge-rush', spinning_backfist: 'sk-spinning-backfist',
    ground_pound: 'sk-ground-pound', emp_shock: 'sk-emp-stun', counter_parry: 'sk-counter-parry',
    overdrive: 'sk-overdrive', field_repair: 'sk-pit-stop'
  };
  const SKILL_NAMES = {
    rocket_fist: 'Rocket Fist', charge_rush: 'Charge Rush', spinning_backfist: 'Spinning Backfist',
    ground_pound: 'Ground Pound', emp_shock: 'EMP Stun', counter_parry: 'Counter Parry',
    overdrive: 'Overdrive', field_repair: 'Pit Stop'
  };
  const SKILL_SOUND = {
    rocket_fist: 'charge', charge_rush: 'rush', spinning_backfist: 'whoosh', ground_pound: 'servo', emp_shock: 'emp',
    counter_parry: 'servo', overdrive: 'overdrive', field_repair: 'repair'
  };
  const HIT_SOUND = { rush: 'hook', rocket: 'rocket', backfist: 'hook', pound: 'pound' };
  const COMBO_WINDOW_MS = 600;
  // Gamepad (standard layout): left stick moves; A jab, X hook, Y uppercut, B dodge, bumpers/triggers block.
  const PAD_PRESS = { 0: 'jab', 2: 'hook', 3: 'uppercut', 1: 'dodge' };
  const PAD_BLOCK = [6, 7];
  const PAD_SKILL = { 4: 0, 5: 1 };
  const END_DELAY_MS = 2600;
  const TUTORIAL_KEY = 'fighttgthr-tutorial-v1';
  const MAX_PARTICLES = 90;

  /* ---------- sound ---------- */

  const sound = (function () {
    let enabled = false;
    let ctx = null;
    let bus = null;
    let noiseBuffer = null;
    let shaper = null;
    // Recorded sound files can drop in later (self-hosted in assets/sfx/, same names). Until a name is listed
    // here, the sound is made in code.
    const SAMPLE_FILES = {};
    const samples = {};

    function context() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        // one master bus: a compressor keeps big hits punchy without clipping
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 12;
        comp.ratio.value = 5;
        comp.attack.value = 0.002;
        comp.release.value = 0.18;
        bus = ctx.createGain();
        bus.gain.value = 0.9;
        bus.connect(comp);
        comp.connect(ctx.destination);
        loadSamples();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }

    function loadSamples() {
      Object.keys(SAMPLE_FILES).forEach(function (name) {
        fetch(SAMPLE_FILES[name]).then(function (r) { return r.ok ? r.arrayBuffer() : null; })
          .then(function (buf) { return buf ? ctx.decodeAudioData(buf) : null; })
          .then(function (b) { if (b) samples[name] = b; })
          .catch(function () { /* the made-in-code sound stays */ });
      });
    }

    function noiseData(c) {
      if (!noiseBuffer) {
        noiseBuffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      return noiseBuffer;
    }

    function drive(c) {
      if (!shaper) {
        shaper = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) {
          const x = i / 512 - 1;
          shaper[i] = Math.tanh(x * 3.5);
        }
      }
      const w = c.createWaveShaper();
      w.curve = shaper;
      return w;
    }

    function env(c, vol, at, attack, dur) {
      const g = c.createGain();
      const t = c.currentTime + (at || 0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(bus);
      return g;
    }

    function tone(c, from, to, dur, type, vol, at) {
      const t = c.currentTime + (at || 0);
      const osc = c.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(from, t);
      if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      osc.connect(env(c, vol, at, 0.004, dur));
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    function noise(c, dur, freq, vol, attack, at, type, q, dist) {
      const t = c.currentTime + (at || 0);
      const src = c.createBufferSource();
      src.buffer = noiseData(c);
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = c.createBiquadFilter();
      f.type = type || 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q || 0.9;
      src.connect(f);
      let out = f;
      if (dist) { const d = drive(c); f.connect(d); out = d; }
      out.connect(env(c, vol, at, attack || 0.003, dur));
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur + 0.05);
    }

    // a struck steel plate: inharmonic partials, each fading at its own speed
    function metal(c, base, dur, vol, at) {
      [[1, 1], [2.76, 0.6], [5.4, 0.35], [8.93, 0.2], [13.3, 0.1]].forEach(function (p, k) {
        tone(c, base * p[0] * (1 + (Math.random() - 0.5) * 0.02), base * p[0] * 0.985, dur / (1 + k * 0.5), 'sine', vol * p[1], at);
      });
    }

    function sub(c, from, to, dur, vol, at) { tone(c, from, to, dur, 'sine', vol, at); }

    const SOUNDS = {
      bell: function (c) { metal(c, 620, 2.2, 0.16); metal(c, 620, 1.6, 0.1, 0.45); },
      bell3: function (c) { [0, 0.32, 0.64].forEach(function (a) { metal(c, 620, 1.4, 0.14, a); }); },
      // impacts: jab = light clang, hook = heavier crunch, uppercut = big boom + ring
      jab: function (c) {
        metal(c, 980 + Math.random() * 120, 0.22, 0.12);
        noise(c, 0.06, 2400, 0.3, 0.002, 0, 'bandpass', 1.2, true);
        sub(c, 160, 70, 0.12, 0.35);
      },
      hook: function (c) {
        metal(c, 520 + Math.random() * 80, 0.42, 0.14);
        noise(c, 0.14, 900, 0.45, 0.002, 0, 'bandpass', 0.8, true);
        noise(c, 0.08, 3800, 0.18, 0.002, 0.01, 'highpass', 0.7);
        sub(c, 130, 45, 0.22, 0.55);
      },
      uppercut: function (c) {
        metal(c, 330 + Math.random() * 50, 0.8, 0.16);
        noise(c, 0.22, 600, 0.6, 0.002, 0, 'lowpass', 0.7, true);
        noise(c, 0.12, 4200, 0.2, 0.002, 0.015, 'highpass', 0.7);
        sub(c, 110, 32, 0.4, 0.8);
      },
      block: function (c) {
        metal(c, 1500 + Math.random() * 200, 0.16, 0.1);
        noise(c, 0.05, 3200, 0.22, 0.002, 0, 'bandpass', 2);
        sub(c, 220, 120, 0.08, 0.2);
      },
      whoosh: function (c) { noise(c, 0.2, 1200, 0.1, 0.06, 0, 'bandpass', 0.6); },
      // a hydraulic servo winding up the punch
      servo: function (c) {
        tone(c, 180 + Math.random() * 40, 420, 0.16, 'sawtooth', 0.025);
        noise(c, 0.12, 5200, 0.05, 0.02, 0, 'highpass', 0.6);
      },
      step: function (c) { sub(c, 90, 55, 0.08, 0.12); noise(c, 0.04, 400, 0.05, 0.002, 0, 'lowpass', 0.7); },
      clatter: function (c) {
        [0, 0.09, 0.17, 0.3].forEach(function (a, k) { metal(c, 700 + Math.random() * 900, 0.18, 0.06 / (k + 1), a); });
      },
      crowd: function (c) { noise(c, 1.6, 650, 0.16, 0.45); noise(c, 1.4, 1300, 0.08, 0.4); },
      roar: function (c) {
        noise(c, 2.4, 520, 0.26, 0.25, 0, 'bandpass', 0.5);
        noise(c, 2.0, 1100, 0.14, 0.3, 0.05, 'bandpass', 0.6);
        noise(c, 1.6, 2600, 0.05, 0.35, 0.1, 'bandpass', 0.8);
      },
      knockdown: function (c) {
        sub(c, 90, 28, 0.7, 0.9);
        noise(c, 0.45, 500, 0.6, 0.003, 0, 'lowpass', 0.6, true);
        SOUNDS.clatter(c);
      },
      ko: function (c) {
        sub(c, 80, 22, 1.2, 1);
        noise(c, 0.8, 380, 0.7, 0.003, 0, 'lowpass', 0.5, true);
        [0.12, 0.26, 0.45, 0.7].forEach(function (a) { metal(c, 400 + Math.random() * 1200, 0.3, 0.07, a); });
      },
      superReady: function (c) { [0, 0.08, 0.16].forEach(function (a, k) { tone(c, 660 * (1 + k * 0.25), 660 * (1 + k * 0.25), 0.35, 'triangle', 0.06, a); }); },
      // skills
      charge: function (c) { tone(c, 120, 620, 0.7, 'sawtooth', 0.04); noise(c, 0.7, 2200, 0.06, 0.5, 0, 'bandpass', 0.8); },
      rocket: function (c) {
        noise(c, 0.35, 900, 0.5, 0.004, 0, 'lowpass', 0.6, true);
        sub(c, 140, 30, 0.6, 0.9);
        metal(c, 280, 0.9, 0.16);
        noise(c, 0.2, 5200, 0.2, 0.003, 0.02, 'highpass', 0.7);
      },
      rush: function (c) { noise(c, 0.42, 700, 0.16, 0.2, 0, 'bandpass', 0.5); tone(c, 90, 180, 0.4, 'sawtooth', 0.03); },
      pound: function (c) {
        sub(c, 95, 24, 0.9, 1);
        noise(c, 0.5, 420, 0.7, 0.003, 0, 'lowpass', 0.5, true);
        noise(c, 0.9, 1400, 0.12, 0.05, 0.05, 'bandpass', 0.5);
      },
      emp: function (c) {
        tone(c, 1800, 120, 0.35, 'square', 0.05);
        noise(c, 0.3, 4200, 0.16, 0.003, 0, 'bandpass', 3);
        [0.05, 0.13, 0.22].forEach(function (a) { noise(c, 0.04, 6000, 0.12, 0.002, a, 'highpass', 0.7); });
      },
      overdrive: function (c) { tone(c, 160, 900, 0.5, 'sawtooth', 0.045); noise(c, 0.5, 3000, 0.07, 0.3, 0, 'bandpass', 0.7); },
      repair: function (c) {
        [0, 0.18, 0.36, 0.54, 0.72, 0.9].forEach(function (a, k) { tone(c, 900 + (k % 2) * 300, 700, 0.07, 'square', 0.035, a); });
        noise(c, 1.1, 5200, 0.04, 0.2, 0, 'highpass', 0.6);
      },
      parry: function (c) { metal(c, 1900, 0.5, 0.14); metal(c, 2850, 0.35, 0.08, 0.02); },
      finisher: function (c) {
        SOUNDS.uppercut(c);
        sub(c, 60, 20, 1.4, 0.9, 0.02);
        noise(c, 1.2, 300, 0.4, 0.01, 0.05, 'lowpass', 0.5, true);
      }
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
          if (!c) return;
          if (samples[name]) {
            const src = c.createBufferSource();
            src.buffer = samples[name];
            src.playbackRate.value = 0.94 + Math.random() * 0.12;
            src.connect(bus);
            src.start();
          } else {
            SOUNDS[name](c);
          }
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
    buildJoystick();
    buildFeel();
  }

  /* ---------- game feel: announcer, super meter, first-fight tutorial (looks styled by the Designer) ---------- */

  function pressSkill(slot) {
    if (!run || !run.playerSide) return;
    run.skillPress = slot;
    const b = ui.skillBtns && ui.skillBtns[slot];
    if (b) {
      b.classList.add('is-down');
      setTimeout(function () { b.classList.remove('is-down'); }, 130);
    }
  }

  function grabSkillUi() {
    ui.skillPad = $('skill-pad');
    ui.skillBtns = Array.prototype.slice.call(document.querySelectorAll('#skill-pad [data-skill-slot]'));
    ui.skillBtns.forEach(function (btn) {
      const slot = Number(btn.getAttribute('data-skill-slot'));
      btn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (!run || run.paused) return;
        pressSkill(slot);
      });
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      btn.addEventListener('click', function (e) { if (e.detail === 0 && run && !run.paused) pressSkill(slot); });
    });
    ui.comboMeter = $('combo-meter');
    ui.comboNum = $('combo-num');
    ui.comboBonus = $('combo-bonus');
  }

  // set up the two skill buttons for this fight (icons, names), or hide the pad when the robot has no skills
  function setupSkills(st) {
    if (!ui.skillPad) return;
    const list = run.playerSide ? (st[run.playerSide].skills || []) : [];
    ui.skillPad.hidden = !list.length;
    ui.skillBtns.forEach(function (btn, i) {
      const sk = list[i];
      btn.hidden = !sk;
      if (!sk) return;
      btn.setAttribute('aria-label', (SKILL_NAMES[sk.id] || 'Skill') + ', key ' + (i === 0 ? 'Q' : 'E'));
      const use = btn.querySelector('use');
      if (use) use.setAttribute('href', '#' + (SKILL_ICONS[sk.id] || 'sk-overdrive'));
      btn.classList.remove('is-cooling', 'is-flash');
      btn.classList.add('is-ready');
      btn.style.setProperty('--ready', '1');
    });
  }

  function updateSkills(st) {
    if (!ui.skillPad || ui.skillPad.hidden || !run.playerSide) return;
    const me = st[run.playerSide];
    (me.skills || []).forEach(function (sk, i) {
      const btn = ui.skillBtns[i];
      if (!btn) return;
      const ready = sk.cdMs <= 0;
      const share = ready ? 1 : 1 - sk.cdMs / sk.cdMaxMs;
      const key = (ready ? 'r' : Math.ceil(sk.cdMs / 1000) + ':' + share.toFixed(2)) + (me.energy < sk.energy ? 'L' : '');
      if (run.cache['sk' + i] === key) return;
      const was = run.cache['skReady' + i];
      run.cache['sk' + i] = key;
      run.cache['skReady' + i] = ready;
      btn.style.setProperty('--ready', share.toFixed(3));
      btn.classList.toggle('is-cooling', !ready);
      btn.classList.toggle('is-ready', ready);
      btn.classList.toggle('is-low', ready && me.energy < sk.energy);
      const time = btn.querySelector('.skill-time');
      if (time) time.textContent = ready ? '' : String(Math.ceil(sk.cdMs / 1000));
      if (ready && was === false) {
        btn.classList.add('is-flash');
        setTimeout(function () { btn.classList.remove('is-flash'); }, 500);
      }
    });
  }

  // the broadcast-style combo counter: counts the watched robot's hits in a row
  function comboHit(e, now) {
    const side = run.playerSide || 'red';
    if (e.side !== side) { if (e.target === side && !e.blocked) run.comboHits = 0; return; }
    run.comboHits = e.combo > 0 ? Math.max(1, run.comboHits) + 1 : 1;
    run.comboEnds = now + COMBO_WINDOW_MS;
    run.comboSpan = COMBO_WINDOW_MS;
    run.comboBonus = (e.chain ? e.chain + '  ' : '') + (e.combo > 0 ? '+' + (e.combo * 10) + '% damage' : '');
    if (!ui.comboMeter || run.comboHits < 2) return;
    const m = ui.comboMeter;
    m.hidden = false;
    setText(ui.comboNum, String(run.comboHits));
    setText(ui.comboBonus, run.comboBonus);
    m.classList.remove('tier-1', 'tier-2', 'tier-3', 'is-bump');
    m.classList.add(run.comboHits >= 7 ? 'tier-3' : run.comboHits >= 4 ? 'tier-2' : 'tier-1');
    void m.offsetWidth;
    m.classList.add('is-bump');
  }

  function updateCombo(now) {
    const m = ui.comboMeter;
    if (!m || m.hidden) return;
    const left = (run.comboEnds - now) / (run.comboSpan || 1);
    if (left <= 0) { m.hidden = true; run.comboHits = 0; return; }
    m.style.setProperty('--t', Math.max(0, Math.min(1, left)).toFixed(3));
  }

  function buildFeel() {
    if (ui.announce) return;
    grabSkillUi();
    const a = document.createElement('p');
    a.className = 'announce';
    a.setAttribute('aria-live', 'polite');
    a.hidden = true;
    a.style.cssText = 'position:absolute;left:0;right:0;top:20%;margin:0;text-align:center;pointer-events:none;' +
      'transition:transform 0.18s ease-out, opacity 0.25s ease-out;';
    ui.ringWrap.appendChild(a);
    ui.announce = a;
    ['red', 'blue'].forEach(function (side) {
      const box = ui.side[side].box;
      const bar = document.createElement('div');
      bar.className = 'bar bar-super';
      bar.setAttribute('aria-label', 'Super meter');
      const fill = document.createElement('span');
      fill.className = 'bar-fill';
      fill.style.width = '0%';
      bar.appendChild(fill);
      const en = box.querySelector('.bar-en');
      if (en && en.parentNode) en.parentNode.insertBefore(bar, en.nextSibling);
      else box.appendChild(bar);
      ui.side[side].superBar = bar;
      ui.side[side].superFill = fill;
    });
  }

  function announce(text, kind, ms) {
    if (!run || !ui.announce) return;
    const a = ui.announce;
    a.textContent = text;
    a.className = 'announce' + (kind ? ' announce-' + kind : '');
    a.hidden = false;
    a.style.opacity = '1';
    a.style.transform = 'scale(1.25)';
    void a.offsetWidth;
    a.style.transform = 'scale(1)';
    run.announceUntil = performance.now() + (ms || 1100);
  }

  function tutorialSeen() {
    try { return localStorage.getItem(TUTORIAL_KEY) === 'done'; } catch (e) { return true; }
  }

  function showTutorial() {
    const box = document.createElement('div');
    box.className = 'tutorial';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'tutorial-title');
    box.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:20;' +
      'background:rgba(5,6,10,0.72);padding:16px;';
    const card = document.createElement('div');
    card.className = 'tutorial-card';
    card.style.cssText = 'max-width:340px;width:100%;';
    const h = document.createElement('p');
    h.id = 'tutorial-title';
    h.className = 'tutorial-title';
    h.textContent = 'How to fight';
    card.appendChild(h);
    const list = document.createElement('ul');
    list.className = 'tutorial-list';
    [
      'Move: drag the stick (or W A S D). Your robot always turns to face the other one.',
      'Jab is fast, Hook hits harder, Uppercut stuns. Punches only land in reach and in front of you.',
      'Hold Block to take less damage. Dodge steps back so punches miss.',
      'Chain hits: Jab, Jab, Hook or Jab, Hook, Uppercut for bonus damage.',
      'Land hits to fill the super meter. When it glows, your next Uppercut is the finisher.'
    ].forEach(function (t) {
      const li = document.createElement('li');
      li.textContent = t;
      list.appendChild(li);
    });
    card.appendChild(list);
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn btn-big';
    go.textContent = 'Got it, fight!';
    card.appendChild(go);
    box.appendChild(card);
    ui.root.appendChild(box);
    run.tutorial = true;
    go.addEventListener('click', function () {
      try { localStorage.setItem(TUTORIAL_KEY, 'done'); } catch (e) { /* storage blocked: show again next time */ }
      box.remove();
      if (run) { run.tutorial = false; run.last = performance.now(); }
    });
    go.focus();
    run.tutorialEl = box;
  }

  /* ---------- virtual joystick (left thumb, 8-way and analogue) ---------- */

  function buildJoystick() {
    const pad = ui.controls.querySelector('.pad-move');
    if (!pad || ui.joy) return;
    const joy = document.createElement('div');
    joy.className = 'joy';
    joy.setAttribute('role', 'application');
    joy.setAttribute('aria-label', 'Move: drag the stick, or use W A S D');
    joy.hidden = true;
    const knob = document.createElement('div');
    knob.className = 'joy-knob';
    joy.appendChild(knob);
    // the look lives in arena.css (.joy / .joy-knob); only what the stick needs to work is set here
    joy.style.cssText = 'position:relative;touch-action:none;';
    knob.style.cssText = 'position:absolute;pointer-events:none;';
    pad.appendChild(joy);
    ui.joy = joy;
    ui.joyKnob = knob;
    let id = null;
    function setFrom(e) {
      const r = joy.getBoundingClientRect();
      const R = r.width / 2;
      let dx = (e.clientX - (r.left + R)) / R;
      let dy = (e.clientY - (r.top + R)) / R;
      const len = Math.hypot(dx, dy) || 0.0001;
      if (len > 1) { dx /= len; dy /= len; }
      const dead = 0.18;
      const mag = Math.max(0, (Math.min(1, len) - dead) / (1 - dead));
      const ux = dx / Math.min(1, len);
      const uy = dy / Math.min(1, len);
      if (run) run.joy = { x: ux * mag, y: -uy * mag };
      knob.style.transform = 'translate(' + (dx * R * 0.6).toFixed(1) + 'px,' + (dy * R * 0.6).toFixed(1) + 'px)';
    }
    function end() {
      id = null;
      if (run) run.joy = { x: 0, y: 0 };
      knob.style.transform = '';
    }
    joy.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (!run || run.paused || !run.playerSide) return;
      id = e.pointerId;
      try { joy.setPointerCapture(id); } catch (err) { /* not supported */ }
      setFrom(e);
    });
    joy.addEventListener('pointermove', function (e) { if (e.pointerId === id) setFrom(e); });
    joy.addEventListener('pointerup', end);
    joy.addEventListener('pointercancel', end);
    joy.addEventListener('lostpointercapture', end);
  }

  function showJoystick(on) {
    if (!ui.joy) return;
    ui.joy.hidden = !on;
    ['left', 'right'].forEach(function (ctl) {
      const b = ui.buttons[ctl];
      if (b) b.hidden = on;
    });
  }

  function readGamepad() {
    const out = { x: 0, y: 0, block: false, press: null };
    if (!navigator.getGamepads) return out;
    let pads;
    try { pads = navigator.getGamepads(); } catch (e) { return out; }
    const gp = pads && Array.prototype.find.call(pads, function (g) { return g && g.connected; });
    if (!gp) return out;
    const ax = gp.axes[0] || 0;
    const ay = gp.axes[1] || 0;
    if (Math.hypot(ax, ay) > 0.2) { out.x = ax; out.y = -ay; }
    out.block = PAD_BLOCK.some(function (i) { return gp.buttons[i] && gp.buttons[i].pressed; });
    const prev = run.padPrev || {};
    Object.keys(PAD_PRESS).forEach(function (i) {
      const down = !!(gp.buttons[i] && gp.buttons[i].pressed);
      if (down && !prev[i] && !out.press) out.press = PAD_PRESS[i];
      prev[i] = down;
    });
    Object.keys(PAD_SKILL).forEach(function (i) {
      const down = !!(gp.buttons[i] && gp.buttons[i].pressed);
      if (down && !prev['s' + i] && run.skillPress === null) run.skillPress = PAD_SKILL[i];
      prev['s' + i] = down;
    });
    run.padPrev = prev;
    return out;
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
      const lower = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (SKILL_KEYS[lower] !== undefined) {
        e.preventDefault();
        if (!run.paused && run.playerSide && !e.repeat) pressSkill(SKILL_KEYS[lower]);
        return;
      }
      const ctl = KEYS[lower];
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

  // Screen-relative movement: up on the stick / W = away from the camera, right = screen right. The 3D stage
  // gives the camera's floor directions; without 3D, right = +x (the drawn ring) and up = +z.
  function playerInputs() {
    if (!run.playerSide) return {};
    const pad = readGamepad();
    let sx = (held('right') ? 1 : 0) - (held('left') ? 1 : 0) + (run.joy ? run.joy.x : 0) + pad.x;
    let sy = (held('up') ? 1 : 0) - (held('down') ? 1 : 0) + (run.joy ? run.joy.y : 0) + pad.y;
    const len = Math.hypot(sx, sy);
    if (len > 1) { sx /= len; sy /= len; }
    let basis = null;
    if (run.s3 && arena.stage3d.floorBasis) basis = arena.stage3d.floorBasis();
    const move = basis
      ? { x: basis.rx * sx + basis.fx * sy, z: basis.rz * sx + basis.fz * sy }
      : towardOpponent(run.playerSide === 'red' ? sx : -sx);
    const press = run.queue.shift() || pad.press || null;
    const skill = run.skillPress;
    run.skillPress = null;
    const input = { move: move, block: held('block') || pad.block, press: press, skill: skill };
    const out = {};
    out[run.playerSide] = input;
    return out;
  }

  // 2D fallback: a step toward (+) or away from (-) the other robot
  function towardOpponent(amount) {
    const st = run.engine.state();
    const me = st[run.playerSide];
    const op = st[run.playerSide === 'red' ? 'blue' : 'red'];
    const dx = op.x - me.x;
    const dz = (op.z || 0) - (me.z || 0);
    const d = Math.hypot(dx, dz) || 1;
    return { x: dx / d * amount, z: dz / d * amount };
  }

  // 2D fallback: the same fight seen from the side: red on the left, blue on the right, the true gap between them
  function flat2d(st) {
    const d = Math.hypot(st.blue.x - st.red.x, (st.blue.z || 0) - (st.red.z || 0));
    const mid = Math.max(110 + d / 2, Math.min(890 - d / 2, (st.red.x + st.blue.x) / 2));
    const out = Object.assign({}, st);
    out.red = Object.assign({}, st.red, { x: mid - d / 2 });
    out.blue = Object.assign({}, st.blue, { x: mid + d / 2 });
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

  /* ---------- the robot's skeleton ---------- */
  // SF.drawRobot draws each part as one flat piece. Here the arms are cut at the elbow and the legs are split in
  // two, so every joint (shoulder, elbow, waist, neck, hips) can turn on its own. Drawing only: the fight logic
  // never reads any of this.

  // Shoulder (s) and elbow (e) of each arm picture, as fractions (x, y) of the picture box.
  const ARM_JOINTS = {
    spring_arms: { s: [0.70, 0.10], e: [0.39, 0.49] },
    piston_arms: { s: [0.55, 0.08], e: [0.41, 0.43] },
    long_reach_arms: { s: [0.78, 0.06], e: [0.58, 0.50] },
    heavy_arms: { s: [0.45, 0.08], e: [0.35, 0.42] }
  };
  const ARM_BOX = [20, 77, 39, 110];                    // the box of a left arm picture in the 200x260 drawing
  const WAIST = [100, 162];
  const NECK = [100, 70];
  const HIPS = { left: [78, 162], right: [122, 162] };
  const HIP_PIVOT_Y = -99;                              // the hips in ring units, above the feet line
  let rigCount = 0;

  function ownKey(table, key) { return Object.prototype.hasOwnProperty.call(table, key); }

  function childPart(parent, name) {
    const list = parent.children;
    for (let i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-part') === name) return list[i];
    }
    return null;
  }

  function clipBox(defs, id, x, y, w, h) {
    const cp = svgEl(defs, 'clipPath', { id: id });
    svgEl(cp, 'rect', { x: x, y: y, width: w, height: h });
    return 'url(#' + id + ')';
  }

  // Cut an arm in two: the upper arm turns at the shoulder, the forearm (and hand) turns at the elbow.
  function rigArm(defs, el, armId, mirrored, uid) {
    const img = el.querySelector('image');
    const box = img ? [parseFloat(img.getAttribute('x')), parseFloat(img.getAttribute('y')),
      parseFloat(img.getAttribute('width')), parseFloat(img.getAttribute('height'))] : ARM_BOX;
    const j = ownKey(ARM_JOINTS, armId) ? ARM_JOINTS[armId] : ARM_JOINTS.spring_arms;
    let sx = box[0] + box[2] * j.s[0];
    const sy = box[1] + box[3] * j.s[1];
    let ex = box[0] + box[2] * j.e[0];
    const ey = box[1] + box[3] * j.e[1];
    if (mirrored) { sx = 200 - sx; ex = 200 - ex; }
    const kids = Array.prototype.slice.call(el.childNodes);
    const upper = svgEl(el, 'g');
    const upperClip = svgEl(upper, 'g', { 'clip-path': clipBox(defs, uid + '-u', -60, -60, 320, ey + 2.5 + 60) });
    kids.forEach(function (k) { upperClip.appendChild(k); });
    const lower = svgEl(upper, 'g');
    const lowerClip = svgEl(lower, 'g', { 'clip-path': clipBox(defs, uid + '-l', -60, ey - 2.5, 320, 400) });
    kids.forEach(function (k) { lowerClip.appendChild(k.cloneNode(true)); });
    // A little metal joint hides the seam while the elbow is bent.
    const cap = svgEl(upper, 'g', { opacity: 0 });
    svgEl(cap, 'circle', { cx: ex, cy: ey, r: 5.4, fill: '#9aa2b1', stroke: INK, 'stroke-width': 1.4 });
    svgEl(cap, 'circle', { cx: ex, cy: ey, r: 2.2, fill: '#3d4453', stroke: 'none' });
    return { upper: upper, lower: lower, cap: cap, s: [sx, sy], e: [ex, ey], cache: {} };
  }

  function rigRobot(art, side, design) {
    const robot = art.querySelector('[data-part="robot"]');
    if (!robot) return null;
    const defs = art.querySelector('defs') || svgEl(art, 'defs');
    const uid = 'rig' + (++rigCount);
    const parts = design.parts || {};
    const rig = { torso: null, head: childPart(robot, 'head'), near: null, far: null, legL: null, legR: null, cache: {} };

    // Legs: two halves, each turning at its own hip (the track base stays one piece).
    const legsEl = childPart(robot, 'legs');
    if (legsEl && parts.legs !== 'track_base') {
      const kids = Array.prototype.slice.call(legsEl.childNodes);
      rig.legL = svgEl(legsEl, 'g');
      const leftClip = svgEl(rig.legL, 'g', { 'clip-path': clipBox(defs, uid + '-ll', -60, -60, 160, 460) });
      kids.forEach(function (k) { leftClip.appendChild(k); });
      rig.legR = svgEl(legsEl, 'g');
      const rightClip = svgEl(rig.legR, 'g', { 'clip-path': clipBox(defs, uid + '-lr', 100, -60, 160, 460) });
      kids.forEach(function (k) { rightClip.appendChild(k.cloneNode(true)); });
    }

    // Arms: the one nearest the opponent is the near arm (the back arm picture is the mirrored one).
    const nearName = side === 'red' ? 'arm-back' : 'arm-front';
    const farName = side === 'red' ? 'arm-front' : 'arm-back';
    const nearEl = childPart(robot, nearName);
    const farEl = childPart(robot, farName);
    if (nearEl) rig.near = rigArm(defs, nearEl, parts.arms, nearName === 'arm-back', uid + 'n');
    if (farEl) rig.far = rigArm(defs, farEl, parts.arms, farName === 'arm-back', uid + 'f');

    // Everything above the hips turns together at the waist.
    const torso = svgEl(robot, 'g');
    ['arm-back', 'body', 'hip-skirt', 'head', 'arm-front'].forEach(function (name) {
      const el = childPart(robot, name);
      if (el) torso.appendChild(el);
    });
    rig.torso = torso;
    return rig;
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
    const node = { side: side, g: g, pose: pose, shadow: shadow, rig: null, bag: null, fall: 0, recoil: 0,
      swing: 0, swingV: 0, cache: {}, sp: {}, lastX: 0, walkPhase: 0, walkAmt: 0 };
    if (entry.dummy) {
      node.bag = drawBag(pose);
    } else {
      const art = svgEl(pose, 'svg', {
        x: -ROBOT.w / 2, y: -ROBOT.feet, width: ROBOT.w, height: ROBOT.h, viewBox: '0 0 200 260', overflow: 'visible'
      });
      SF.drawRobot(art, entry.design);
      stripStage(art);
      try {
        node.rig = rigRobot(art, side, entry.design);
      } catch (err) {
        node.rig = null;                                  // fall back to a stiff robot rather than no robot
      }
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
    if (!run.s3) sparks(x, y, dir, e.blocked, e.move === 'uppercut');
    if (!run.s3) popText((e.blocked ? 'Block ' : '') + f1(e.damage), st[e.target].x, GROUND_Y - 330, e.blocked ? '#9fdcff' : '#ffd75e', e.blocked ? 28 : 36);
    node.recoil = e.blocked ? 0.35 : 1;
    if (node.bag) node.swingV += dir * (e.move === 'uppercut' ? 0.026 : e.move === 'hook' ? 0.02 : 0.014);
    sound.play(e.blocked ? 'block' : (e.finisher ? 'finisher' : (HIT_SOUND[e.move] || e.move)));
    if (!e.blocked && (e.finisher || (e.move === 'uppercut' && e.damage >= 11))) sound.play('roar');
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
      if (run.s3) arena.stage3d.onEvent(e, st);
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
          comboHit(e, performance.now());
          if (e.finisher && !e.blocked) announce('STEEL BREAKER!', 'super', 1500);
          // a big clean shot: the crowd gasps (no text)
          else if (!e.blocked && e.damage >= 10) sound.play('crowd');
          break;
        case 'chain':
          sound.play('crowd');
          break;
        case 'superReady':
          if (e.side === run.playerSide) sound.play('superReady');
          break;
        case 'windup':
          sound.play('servo');
          break;
        case 'skill':
          sound.play(SKILL_SOUND[e.id] || 'servo');
          break;
        case 'stun':
          sound.play('emp');
          break;
        case 'parry':
          sound.play('parry');
          sound.play('crowd');
          break;
        case 'repaired':
          sound.play('superReady');
          break;
        case 'breaker':
          sound.play('block');
          sound.play('whoosh');
          break;
        case 'miss':
          if (!run.s3) popText(e.dodged ? 'Dodged!' : 'Miss', st[e.side === 'red' ? 'blue' : 'red'].x, GROUND_Y - 330, '#f2f2f5', 26);
          sound.play('whoosh');
          break;
        case 'knockdown':
          banner('Knockdown!', 1400, 'hot');
          announce('KNOCKDOWN!', 'hot announce-down side-' + e.side, 1400);
          sound.play('knockdown');
          sound.play('roar');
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
          announce('K.O.!', 'hot announce-ko', END_DELAY_MS);
          sound.play('ko');
          sound.play('roar');
          setTimeout(function () { sound.play('bell3'); }, 700);
          break;
        case 'roundEnd':
          sound.play('bell');
          if (e.round < st.rounds) banner('End of round ' + e.round, 2000);
          break;
        case 'decision':
          banner('The judges decide…', END_DELAY_MS);
          break;
        case 'noEnergy':
          if (e.side === run.playerSide) {
            if (/^skill[01]$/.test(e.move)) {
              const sb = ui.skillBtns && ui.skillBtns[Number(e.move.slice(5))];
              if (sb) { sb.classList.remove('is-empty'); void sb.offsetWidth; sb.classList.add('is-empty'); setTimeout(function () { sb.classList.remove('is-empty'); }, 450); }
            } else flashButton(e.move);
          }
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

  // Joint angles are in degrees and "forward" means toward the opponent. They are turned into SVG rotations
  // (which depend on the side the robot faces) only where they are applied.
  const GUARD = { nS: 14, nE: 95, fS: 14, fE: 78, lean: 0, lead: 0 };
  const BLOCK = { nS: 34, nE: 142, fS: 28, fE: 150 };
  // Each punch has a chamber (C: the arm loads up) and an extended pose (X: the moment it lands).
  const PUNCHES = {
    jab: { C: { nS: -6, nE: 150, lean: -4, lead: -6 }, X: { nS: 84, nE: 4, lean: 8, lead: 16 }, lunge: 26, rise: 0, crouch: 0 },
    hook: { C: { nS: 66, nE: 82, lean: -8, lead: -4 }, X: { nS: 98, nE: 28, lean: 12, lead: 14 }, lunge: 20, rise: 0, crouch: 0 },
    uppercut: { C: { nS: -40, nE: 55, lean: -6, lead: -10 }, X: { nS: 100, nE: 25, lean: 14, lead: 18 }, lunge: 14, rise: -10, crouch: 12 }
  };
  const FALL_MS = 800;
  const RISE_MS = 700;

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(t) { return Math.max(0, Math.min(1, t)); }
  function smooth(t) { t = clamp01(t); return t * t * (3 - 2 * t); }
  function bell(t) { return Math.sin(Math.PI * clamp01(t)); }

  // Falling: slow at first, faster as it drops, then one small bounce on the canvas.
  function fallCurve(t) {
    if (t >= 1) return 1;
    const k = 0.8;
    if (t < k) return Math.pow(t / k, 2.2);
    return 1 - 0.07 * Math.sin(Math.PI * (t - k) / (1 - k));
  }

  // A joint with some give in it: it chases its target and overshoots a little, like a real hinge.
  function spring(node, key, target, dt, k, c) {
    const st = node.sp[key] || (node.sp[key] = [0, 0]);
    let left = Math.min(dt, 120);
    while (left > 0) {
      const h = Math.min(left, 8);
      st[1] += ((target - st[0]) * k - st[1] * c) * h;
      st[0] += st[1] * h;
      left -= h;
    }
    return st[0];
  }

  function poseRobot(node, f, now, dt) {
    const dir = node.side === 'red' ? 1 : -1;
    const P = { lean: 0, head: 0, nS: GUARD.nS, nE: GUARD.nE, fS: GUARD.fS, fE: GUARD.fE, lead: 0, back: 0,
      rot: 0, sink: 0, shift: 0, squash: 1 };
    const down = f.action === 'down';
    let F = 0;
    let falling = false;
    node.recoil = Math.max(0, node.recoil - dt / 220);

    if (!node.bag) {
      const r = node.recoil;
      // How far down it is: 0 standing, 1 lying. Down is quick, getting up is slower.
      node.fall = down ? Math.min(1, node.fall + dt / FALL_MS) : Math.max(0, node.fall - dt / RISE_MS);
      falling = down && node.fall < 1;
      F = down ? fallCurve(node.fall) : smooth(node.fall);

      // Walking: the legs swing as far as the robot actually moves.
      const dx = f.x - node.lastX;
      node.lastX = f.x;
      const speed = dt > 0 ? Math.abs(dx) / dt : 0;
      node.walkAmt += ((f.action === 'idle' && speed > 0.02 ? 1 : 0) - node.walkAmt) * Math.min(1, dt / 90);
      node.walkPhase += Math.abs(dx) * 0.05;
      const w = Math.sin(node.walkPhase) * node.walkAmt;
      P.lead += 13 * w;
      P.back -= 13 * w;
      P.nS -= 5 * w;
      P.fS += 5 * w;
      P.sink -= Math.abs(Math.cos(node.walkPhase)) * 3 * node.walkAmt;

      // Breathing: the guard rises and falls a touch.
      const breath = Math.sin(now / 340 + (dir > 0 ? 0 : 1.7));
      P.nE += 3 * breath;
      P.fE -= 3 * breath;
      if (!down) P.sink += breath * 1.6;

      if ((f.action === 'windup' || (f.action === 'recover' && f.move !== 'dodge')) && PUNCHES[f.move]) {
        const pn = PUNCHES[f.move];
        let ext;
        let load = 0;
        let strike = 0;
        if (f.action === 'windup') {
          const p = f.progress;
          load = smooth(p / 0.6);                           // the arm loads up...
          strike = p < 0.6 ? 0 : Math.pow((p - 0.6) / 0.4, 1.6);   // ...then snaps out to land exactly at the end
          ext = strike;
        } else {
          const q = f.progress;
          ext = q < 0.22 ? 1 : 1 - smooth((q - 0.22) / 0.78);       // hold a moment, then pull back
        }
        const pick = function (key, rest) {
          if (f.action === 'windup') return lerp(lerp(rest, pn.C[key], load), pn.X[key], strike);
          return lerp(rest, pn.X[key], ext);
        };
        P.nS = pick('nS', GUARD.nS);
        P.nE = pick('nE', GUARD.nE);
        P.lean = pick('lean', 0);
        P.lead = pick('lead', 0) + P.lead * (1 - ext);
        P.back -= 6 * ext;
        P.fS = GUARD.fS - 6 * ext;
        P.fE = GUARD.fE + 12 * ext;                        // the other fist stays tucked by the chin
        P.shift += pn.lunge * ext;
        P.sink += pn.rise * ext + pn.crouch * load * (1 - strike);   // an uppercut dips, then drives up
        P.squash = 1 - 0.05 * ext;
      } else if (f.action === 'dodge' || (f.action === 'recover' && f.move === 'dodge')) {
        const k = f.action === 'dodge' ? 1 : 1 - f.progress;
        P.lean -= 16 * k;
        P.head -= 12 * k;
        P.rot -= 5 * k;
        P.lead -= 14 * k;
        P.back += 8 * k;
        P.nS += 10 * k;
        P.fS += 10 * k;
      } else if (f.action === 'stagger') {
        const p = f.progress;
        const k = 1 - p;
        P.lean -= 16 * k + 6 * Math.sin(p * 16) * k;       // reeling back, then wobbling
        P.head -= 30 * k * k;
        P.sink += 14 * bell(p);                            // the knees dip
        P.lead -= 12 * k;
        P.back += 8 * k;
        P.nS -= 35 * k;
        P.nE += 20 * k;
        P.fS -= 25 * k;
        P.shift -= 10 * k;
      }

      if (f.blocking) {
        P.nS = BLOCK.nS;
        P.nE = BLOCK.nE;
        P.fS = BLOCK.fS;
        P.fE = BLOCK.fE;
        P.lean -= 3;
        P.sink += 5;
      }

      // A hit pushes the robot back, snaps the head and makes the arms flinch.
      P.rot -= 7 * r;
      P.shift -= 16 * r;
      P.head -= 30 * r;
      P.lean -= 9 * r;
      P.nS -= 10 * r;
      P.fS -= 14 * r;

      // Knockdown: knees buckle, the arms fly out, then the whole robot folds at the hips and lands with a bounce.
      if (F > 0) {
        const t = node.fall;
        const flail = (falling ? 1 : 0.35) * bell(t);
        P.rot -= 80 * F;
        P.sink += 40 * F + 16 * bell(t * 2);
        P.head -= 12 * F;
        P.lean -= 4 * F;
        P.nS = lerp(P.nS, 14 - 100 * flail, 0.15 + 0.85 * Math.max(F, flail));
        P.nE = lerp(P.nE, 30 + 30 * flail, F);
        P.fS = lerp(P.fS, 22 - 85 * flail, 0.15 + 0.85 * Math.max(F, flail));
        P.fE = lerp(P.fE, 45 - 20 * flail, F);
        P.lead = lerp(P.lead, 12 + 38 * flail, F);
        P.back = lerp(P.back, -10 + 25 * flail, F);
        if (F >= 1 && down) {                              // lying there: slow breathing and the odd twitch
          P.nS += 3 * Math.sin(now / 520);
          P.fS += 3 * Math.sin(now / 610 + 1);
          P.head += 2 * Math.sin(now / 700);
        }
      }
    } else {
      // The practice bag swings on a spring.
      node.swingV += (-0.00012 * node.swing - 0.006 * node.swingV) * dt;
      node.swing = Math.max(-0.45, Math.min(0.45, node.swing + node.swingV * dt * 0.06));
      setAttr(node.bag, 'transform', 'rotate(' + (node.swing * 57.3).toFixed(2) + ' 0 -326)', node.cache, 'bag');
    }

    setAttr(node.g, 'transform', 'translate(' + (f.x + dir * P.shift).toFixed(1) + ' ' + GROUND_Y + ')', node.cache, 'g');
    setAttr(node.pose, 'transform', 'translate(0 ' + P.sink.toFixed(1) + ') rotate(' + (dir * P.rot).toFixed(2) + ' 0 ' + HIP_PIVOT_Y + ')', node.cache, 'pose');
    setAttr(node.guard, 'opacity', f.blocking ? '0.6' : '0', node.cache, 'guard');
    setAttr(node.shadow, 'rx', (86 + 90 * F).toFixed(1), node.cache, 'shadow');
    setAttr(node.shadow, 'cx', (-dir * 55 * F).toFixed(1), node.cache, 'shadowx');

    const J = node.rig;
    if (!J) return;
    const lean = spring(node, 'lean', P.lean, dt, 0.0006, 0.028);
    const head = spring(node, 'head', P.head, dt, 0.0009, 0.027);
    setAttr(J.torso, 'transform', 'translate(' + WAIST[0] + ' ' + WAIST[1] + ') rotate(' + (dir * lean).toFixed(2) +
      ') scale(' + P.squash.toFixed(3) + ' 1) translate(' + (-WAIST[0]) + ' ' + (-WAIST[1]) + ')', J.cache, 'torso');
    if (J.head) {
      setAttr(J.head, 'transform', 'rotate(' + (dir * head).toFixed(2) + ' ' + NECK[0] + ' ' + NECK[1] + ')', J.cache, 'head');
    }
    [[J.near, P.nS, P.nE], [J.far, P.fS, P.fE]].forEach(function (a) {
      const arm = a[0];
      if (!arm) return;
      setAttr(arm.upper, 'transform', 'rotate(' + (-dir * a[1]).toFixed(2) + ' ' + arm.s[0].toFixed(1) + ' ' + arm.s[1].toFixed(1) + ')', arm.cache, 'u');
      setAttr(arm.lower, 'transform', 'rotate(' + (-dir * a[2]).toFixed(2) + ' ' + arm.e[0].toFixed(1) + ' ' + arm.e[1].toFixed(1) + ')', arm.cache, 'l');
      setAttr(arm.cap, 'opacity', clamp01(Math.abs(a[2]) / 14).toFixed(2), arm.cache, 'c');
    });
    // The lead leg is the one nearest the opponent; a forward step turns it forward at the hip.
    const leadLeg = dir > 0 ? J.legR : J.legL;
    const backLeg = dir > 0 ? J.legL : J.legR;
    const leadHip = dir > 0 ? HIPS.right : HIPS.left;
    const backHip = dir > 0 ? HIPS.left : HIPS.right;
    if (leadLeg) setAttr(leadLeg, 'transform', 'rotate(' + (-dir * P.lead).toFixed(2) + ' ' + leadHip[0] + ' ' + leadHip[1] + ')', J.cache, 'll');
    if (backLeg) setAttr(backLeg, 'transform', 'rotate(' + (-dir * P.back).toFixed(2) + ' ' + backHip[0] + ' ' + backHip[1] + ')', J.cache, 'bl');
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
      if (h.superFill) {
        const sp = Math.max(0, Math.min(100, f.superM || 0)).toFixed(0);
        if (run.cache[side + 'sp'] !== sp) {
          run.cache[side + 'sp'] = sp;
          h.superFill.style.width = sp + '%';
          h.superBar.classList.toggle('is-full', Number(sp) >= 100);
        }
      }
      h.kd.forEach(function (mark, i) { mark.classList.toggle('is-on', i < f.knockdowns); });
      if (!h.combo.hidden) h.combo.hidden = true;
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
    if (ui.announce && !ui.announce.hidden && now > (run.announceUntil || 0)) {
      ui.announce.style.opacity = '0';
      if (now > (run.announceUntil || 0) + 300) ui.announce.hidden = true;
    }
    updateSkills(st);
    updateCombo(now);
    if (run.playerSide && ui.buttons.uppercut) {
      ui.buttons.uppercut.classList.toggle('is-super', (st[run.playerSide].superM || 0) >= 100);
    }
  }

  function frame(now) {
    if (!run) return;
    const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - run.last));
    run.last = now;
    if (!run.paused && !run.tutorial) {
      const ts = run.s3 && arena.stage3d.timeScale ? arena.stage3d.timeScale() : 1;
      run.acc += dt * ts;
      while (run.acc >= STEP_MS) {
        run.acc -= STEP_MS;
        const events = run.engine.step(playerInputs());
        if (events.length) handleEvents(events, run.s3 ? run.engine.state() : flat2d(run.engine.state()));
      }
    }
    const st = run.s3 ? run.engine.state() : flat2d(run.engine.state());
    if (run.s3) {
      arena.stage3d.render(st, dt, run.paused || run.tutorial);
    } else {
      updateCamera(st, dt);
      poseRobot(run.nodes.red, st.red, now, run.paused ? 0 : dt);
      poseRobot(run.nodes.blue, st.blue, now, run.paused ? 0 : dt);
      updateEffects(run.paused ? 0 : dt);
    }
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

  // the robot's own two skills; a computer robot without any gets a pair picked from its name (always the same)
  function skillsFor(entry) {
    if (entry.dummy) return [];
    const own = entry.skills || (entry.design && entry.design.skills);
    if (Array.isArray(own) && own.length) return own.slice(0, 2);
    if (entry.control === 'player') return [];
    const pairs = [['charge_rush', 'counter_parry'], ['overdrive', 'emp_shock'], ['rocket_fist', 'field_repair'],
      ['spinning_backfist', 'ground_pound'], ['rocket_fist', 'emp_shock'], ['ground_pound', 'overdrive'],
      ['spinning_backfist', 'counter_parry'], ['charge_rush', 'field_repair']];
    const name = String(entry.name || '');
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return pairs[h % pairs.length];
  }

  function start(opts) {
    grabUi();
    stop();
    const engine = arena.createFight({
      red: { design: opts.red.design, stats: opts.red.stats, control: opts.red.control, skills: skillsFor(opts.red) },
      blue: { design: opts.blue.design, stats: opts.blue.stats, control: opts.blue.control, skills: skillsFor(opts.blue) },
      seed: opts.seed, mode: opts.mode
    });
    const playerSide = opts.red.control === 'player' ? 'red' : (opts.blue.control === 'player' ? 'blue' : null);
    run = {
      opts: opts, engine: engine, playerSide: playerSide,
      paused: false, endAt: 0, acc: 0, last: performance.now(), raf: 0,
      holds: { left: {}, right: {}, up: {}, down: {}, block: {} }, queue: [], particles: [], popups: [], joy: { x: 0, y: 0 },
      skillPress: null, comboHits: 0, comboEnds: 0, comboSpan: 1, comboBonus: '',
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
    // 3D ring when it's ready (three.js + the robot model); otherwise the drawn SVG ring.
    run.s3 = false;
    try { run.s3 = !!(arena.stage3d && arena.stage3d.start(ui.ringWrap, Object.assign({ playerSide: playerSide }, opts))); } catch (err) { run.s3 = false; }
    showJoystick(run.s3 && !!playerSide);
    if (ui.announce) ui.announce.hidden = true;
    if (ui.comboMeter) ui.comboMeter.hidden = true;
    setupSkills(engine.state());
    ['red', 'blue'].forEach(function (side) {
      const h = ui.side[side];
      if (h.superFill) { h.superFill.style.width = '0%'; h.superBar.classList.remove('is-full'); }
    });
    if (playerSide && opts.mode !== 'practice' && !tutorialSeen()) showTutorial();
    handleEvents(engine.step({}), engine.state());
    run.raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (!run) return;
    cancelAnimationFrame(run.raf);
    releaseAll();
    if (run.s3 && arena.stage3d) arena.stage3d.stop();
    if (run.tutorialEl) run.tutorialEl.remove();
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
