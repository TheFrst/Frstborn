/*
 * FightTgthr arena: the fight engine.
 * Pure logic: no page code, no clock, no Math.random. The same seed and the same inputs always give the same fight.
 *
 * SF.arena.createFight({ red, blue, seed, mode })
 *   red / blue = { design, stats, control }   control: 'player', 'ai:1' ... 'ai:5' or 'dummy' (practice bag)
 *   mode       = 'quick' | 'practice' | 'auto' | 'ranked'
 * returns { step(inputs), state(), result() }
 *   step(inputs) moves the fight exactly 1/60 s and returns the events of that step.
 *   inputs = { red: input, blue: input } for 'player' robots, where
 *   input  = { move: { x, z } (world direction, length <= 1), block: bool, press: 'jab' | 'hook' | 'uppercut' | 'dodge' | null,
 *              skill: 0 | 1 | null }   red / blue may also carry skills: [id, id] (see SKILLS)
 *            (the old { left, right } still works: it moves along the world x axis)
 *
 * The ring is a real floor (owner, 2026-11-29: "free movement around the whole ring"): each robot has x and z
 * (px, 0..1000), turns toward the other at a rate set by its Speed, and a punch lands only when the target is in
 * reach AND in front of it (within ARC degrees). Ropes on all four sides stop robots, so they can be pinned.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  const STEP_MS = 1000 / 60;
  const TICKS_PER_S = 60;
  const RING = { left: 40, right: 960, bodyHalf: 70 };      // ropes at 40 and 960 in a 1000 px ring
  const START_X = { red: 330, blue: 670 };
  const START_Z = 500;
  const ARC_COS = Math.cos(40 * Math.PI / 180);           // a punch must be aimed within 40 degrees of the target
  const ROPE_PIN = 24;                                      // px from the ropes counts as "on the ropes"
  const NEUTRAL_GAP = 160;                                  // space made after a knockdown count

  const ROUNDS = 3;
  const ROUND_TICKS = ticks(60000);
  const BREAK_TICKS = ticks(10000);
  const INTRO_TICKS = ticks(1500);
  const COUNT_TICKS = ticks(450);
  const COUNT_TO = 10;                                      // the ref counts 1 to 10; the robot is up at 10
  const KO_KNOCKDOWNS = 3;
  const GETUP_SHARE = { 1: 0.4, 2: 0.25 };
  const RECOVERY_TICKS = ticks(200);
  const COMBO_TICKS = ticks(600);
  const COMBO_MAX = 3;
  const STAGGER_TICKS = ticks(400);
  const DODGE_TICKS = ticks(300);
  const DODGE_SPEED = 240;                                  // px per second while back-stepping
  const BUFFER_TICKS = ticks(180);                          // a press waits this long for the robot to be free
  const CANCEL_TICKS = ticks(110);                          // the end of a punch's recovery can be cut short by the next one
  const SUPER_MAX = 100;
  // Named chains: land these in a row (inside the combo window) for bonus damage on the last hit.
  const CHAINS = [
    { seq: ['jab', 'hook', 'uppercut'], name: '1-2-UPPERCUT', bonus: 0.4 },
    { seq: ['jab', 'jab', 'hook'], name: '1-1-2', bonus: 0.3 },
    { seq: ['hook', 'uppercut'], name: 'HOOK-UPPER', bonus: 0.25 },
    { seq: ['hook', 'hook'], name: 'DOUBLE HOOK', bonus: 0.2 },
    { seq: ['jab', 'jab', 'jab'], name: 'TRIPLE JAB', bonus: 0.15 }
  ];
  const BLOCK_COST_PER_S = 6;
  const DODGE_COST = 15;
  const BREAK_INTEGRITY = 0.1;
  const BREAK_ENERGY = 20;
  const MAX_ENERGY = 100;

  const MOVES = {
    jab: { energy: 10, windupMs: function (s) { return 250 - 20 * s; }, reach: 150, damage: 4, blocked: 0.25 },
    hook: { energy: 18, windupMs: function (s) { return 400 - 25 * s; }, reach: 120, damage: 8, blocked: 0.25 },
    uppercut: { energy: 28, windupMs: function (s) { return 600 - 30 * s; }, reach: 100, damage: 13, blocked: 0.4 },
    // Skill strikes (the skill pays the energy). push = extra shove in px/s; anyAngle = no need to face the target;
    // noDodge = a back-step doesn't save you; stagger = always staggers.
    rush: { energy: 0, windupMs: function () { return 1; }, reach: 140, damage: 7, blocked: 0.5, push: 1700 },
    rocket: { energy: 0, windupMs: function () { return 700; }, reach: 240, damage: 16, blocked: 0.4, push: 500, stagger: true },
    backfist: { energy: 0, windupMs: function () { return 450; }, reach: 130, damage: 12, blocked: 0.35, anyAngle: true, noDodge: true },
    pound: { energy: 0, windupMs: function () { return 450; }, reach: 190, damage: 9, blocked: 0.7, anyAngle: true, push: 900, stagger: true }
  };
  const BASIC = { jab: true, hook: true, uppercut: true };

  // Skills (owner's approved list, 2026-11-29): two slots per robot, chosen in the garage; all 8 open for testing.
  // Display names live in robots/parts.js: Rocket Fist, Charge Rush, Spinning Backfist, Ground Pound, EMP Stun
  // (emp_shock), Counter Parry, Overdrive, Pit Stop (field_repair). Keep energy / cooldown in sync with parts.js.
  const SKILLS = {
    rocket_fist: { energy: 30, cooldownMs: 16000 },
    charge_rush: { energy: 25, cooldownMs: 12000 },
    spinning_backfist: { energy: 22, cooldownMs: 11000 },
    ground_pound: { energy: 30, cooldownMs: 16000 },
    emp_shock: { energy: 25, cooldownMs: 14000 },
    counter_parry: { energy: 15, cooldownMs: 12000 },
    overdrive: { energy: 20, cooldownMs: 16000 },
    field_repair: { energy: 35, cooldownMs: 30000 }
  };
  const SKILL_MOVE = { rocket_fist: 'rocket', spinning_backfist: 'backfist', ground_pound: 'pound' };
  const OVERDRIVE_TICKS = ticks(5000);
  const OVERDRIVE_DEALT = 1.3;                               // stronger punches...
  const OVERDRIVE_TAKEN = 1.15;                              // ...but you take more
  const EMP_TICKS = ticks(1000);
  const COUNTER_TICKS = ticks(1500);                         // after a catch, the next punch does double damage
  const REPAIR_TICKS = ticks(1500);
  const REPAIR_SHARE = 0.13;
  const RUSH_TICKS = ticks(420);
  const RUSH_SPEED = 560;                                    // px per second
  const EMP_RANGE = 200;
  const BREAKER_COST = 25;
  const PRESSES = ['jab', 'hook', 'uppercut', 'dodge'];
  const MODES = ['quick', 'practice', 'auto', 'ranked'];

  function ticks(ms) { return Math.round(ms / STEP_MS); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Small, fast, seeded random numbers (mulberry32).
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cleanStats(stats) {
    const s = stats || {};
    const out = {};
    ['power', 'armour', 'speed', 'energy'].forEach(function (key) {
      out[key] = Number.isInteger(s[key]) ? clamp(s[key], 1, 5) : 1;
    });
    return out;
  }

  function cleanControl(control) {
    if (control === 'player' || control === 'dummy') return control;
    if (typeof control === 'string' && /^ai:[1-5](:(brawler|counter))?$/.test(control)) return control;
    return 'ai:1';
  }

  function makeFighter(side, spec, rng) {
    const s = spec || {};
    const stats = cleanStats(s.stats);
    const control = cleanControl(s.control);
    const max10 = (100 + 15 * stats.armour) * 10;           // integrity is kept in tenths
    const f = {
      side: side, facing: side === 'red' ? 1 : -1, control: control, stats: stats,
      max10: max10, hp10: max10, energy: MAX_ENERGY, x: START_X[side], z: START_Z, yaw: side === 'red' ? 0 : Math.PI,
      mx: 0, mz: 0, onRopes: false, kbx: 0, kbz: 0, superM: 0, chain: [], finisher: false, finishers: 0,
      action: 'idle', move: null, timer: 0, duration: 0, blocking: false, dir: 0,
      buffer: null, bufferLeft: 0, combo: 0, lastHitTick: -1e9,
      knockdowns: 0, kdCaused: 0, damage10: 0, thrown: 0, landed: 0, punchId: 0, brain: null
    };
    f.skills = cleanSkills(s.skills);
    f.cooldown = f.skills.map(function () { return 0; });
    f.overdrive = 0;
    f.parry = 0;
    f.counter = 0;
    if (control.indexOf('ai:') === 0 && arena.ai) {
      const bits = control.split(':');
      f.brain = arena.ai.create(Number(bits[1]), rng, bits[2] || null);
    }
    return f;
  }

  function cleanSkills(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.slice(0, 2).forEach(function (id) {
      if (typeof id === 'string' && SKILLS[id] && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  }

  function windupTicks(move, speed, overdrive) {
    return Math.max(1, Math.round(ticks(MOVES[move].windupMs(speed)) * (overdrive ? 0.75 : 1)));
  }

  arena.createFight = function (opts) {
    const o = opts || {};
    const mode = MODES.indexOf(o.mode) !== -1 ? o.mode : 'quick';
    const practice = mode === 'practice';
    const rng = mulberry32(Number.isFinite(o.seed) ? Math.floor(o.seed) : 1);
    const red = makeFighter('red', o.red, rng);
    const blue = makeFighter('blue', o.blue, rng);
    const both = [red, blue];

    let tick = 0;
    let phase = 'intro';
    let phaseLeft = 0;
    let round = 0;
    let clockLeft = ROUND_TICKS;
    let count = 0;
    let countLeft = 0;
    let finished = null;
    let events = [];

    function other(f) { return f === red ? blue : red; }
    function dist() { return Math.hypot(blue.x - red.x, blue.z - red.z); }
    function gap() { return dist() - 2 * RING.bodyHalf; }
    // how squarely f faces its opponent: 1 = straight at it
    function aim(f) {
      const o = other(f);
      const d = Math.hypot(o.x - f.x, o.z - f.z) || 1;
      return (Math.cos(f.yaw) * (o.x - f.x) + Math.sin(f.yaw) * (o.z - f.z)) / d;
    }
    function emit(e) { events.push(e); }
    function points10(f) { return f.damage10 + f.kdCaused * 100; }

    function setAction(f, action, duration, move) {
      f.action = action;
      f.timer = duration || 0;
      f.duration = duration || 0;
      f.move = move || null;
      if (action !== 'idle') { f.blocking = false; f.dir = 0; }
    }

    function resetForPlay(f) {
      setAction(f, 'idle');
      f.blocking = false;
      f.dir = 0;
      f.mx = 0;
      f.mz = 0;
      f.kbx = 0;
      f.kbz = 0;
      f.overdrive = 0;
      f.parry = 0;
      f.counter = 0;
      f.buffer = null;
      f.bufferLeft = 0;
      f.combo = 0;
      f.lastHitTick = -1e9;
    }

    function startRound(n) {
      round = n;
      clockLeft = ROUND_TICKS;
      phase = 'intro';
      phaseLeft = INTRO_TICKS;
      red.x = START_X.red;
      blue.x = START_X.blue;
      red.z = blue.z = START_Z;
      red.yaw = 0;
      blue.yaw = Math.PI;
      both.forEach(resetForPlay);
      emit({ type: 'roundStart', round: n });
    }

    function finish(winner, method) {
      finished = {
        winner: winner,
        method: method,
        points: { red: points10(red) / 10, blue: points10(blue) / 10 },
        knockdowns: { red: red.knockdowns, blue: blue.knockdowns },
        rounds: round
      };
      phase = 'ended';
      both.forEach(function (f) { if (f.action !== 'down') resetForPlay(f); });
      emit({ type: 'end', winner: winner, method: method });
    }

    /* ---------- inputs ---------- */

    function num(v) { return Number.isFinite(v) ? v : 0; }

    // A player's input: a world move vector (or the old left/right on the x axis).
    function readInput(input) {
      const i = input || {};
      const press = PRESSES.indexOf(i.press) !== -1 ? i.press : null;
      let mx = 0;
      let mz = 0;
      if (i.move && typeof i.move === 'object') { mx = num(i.move.x); mz = num(i.move.z); }
      else mx = (i.right ? 1 : 0) - (i.left ? 1 : 0);
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
      const skill = i.skill === 0 || i.skill === 1 ? i.skill : null;
      return { mx: mx, mz: mz, block: !!i.block, press: press, skill: skill };
    }

    // A computer robot thinks in its own frame: forward = toward the opponent (right/left keep working as
    // forward/back), side = circle to its own right (+) or left (-).
    function readBrain(f, raw) {
      const i = raw || {};
      const fwd = (i.right ? 1 : 0) - (i.left ? 1 : 0);
      const side = Math.max(-1, Math.min(1, num(i.side)));
      const o = other(f);
      const d = Math.hypot(o.x - f.x, o.z - f.z) || 1;
      const ux = (o.x - f.x) / d;
      const uz = (o.z - f.z) / d;
      const out = readInput({ move: { x: ux * fwd - uz * side, z: uz * fwd + ux * side }, block: i.block, press: i.press, skill: i.skill });
      return out;
    }

    function snapshot(f) {
      return {
        side: f.side, facing: 1, x: f.x, z: f.z, onRopes: f.onRopes, energy: f.energy, superM: f.superM,
        skills: f.skills.slice(), cooldown: f.cooldown.map(function (c) { return c * STEP_MS; }), combo: f.combo, integrity: f.hp10 / 10, maxIntegrity: f.max10 / 10,
        action: f.action, move: f.move, timerMs: f.timer * STEP_MS, punchId: f.punchId, blocking: f.blocking,
        stats: { power: f.stats.power, armour: f.stats.armour, speed: f.stats.speed, energy: f.stats.energy }
      };
    }

    // Players send inputs; computer robots decide from what they can see; the practice bag does nothing.
    function intentFor(f, input) {
      if (f.control === 'player') return readInput(input);
      if (f.brain) {
        return readBrain(f, f.brain.decide({ time: tick * STEP_MS, gap: gap(), self: snapshot(f), other: snapshot(other(f)) }));
      }
      return { mx: 0, mz: 0, block: false, press: null };
    }

    /* ---------- actions ---------- */

    function advance(f, strikes) {
      if (f.bufferLeft > 0) {
        f.bufferLeft -= 1;
        if (f.bufferLeft === 0) f.buffer = null;
      }
      if (f.action === 'idle' || f.action === 'down') return;
      f.timer -= 1;
      if (f.timer > 0) return;
      if (f.action === 'windup') strikes.push(f);
      else if (f.action === 'rush') {
        f.punchId += 1;
        f.thrown += 1;
        setAction(f, 'windup', 1, 'rush');
        emit({ type: 'windup', side: f.side, move: 'rush' });
      } else if (f.action === 'dodge') setAction(f, 'recover', RECOVERY_TICKS, 'dodge');
      else if (f.action === 'repair') {
        setAction(f, 'idle');
        emit({ type: 'repaired', side: f.side });
      } else setAction(f, 'idle');
    }

    function findChain(list) {
      for (let i = 0; i < CHAINS.length; i++) {
        const c = CHAINS[i].seq;
        if (list.length < c.length) continue;
        let ok = true;
        for (let j = 0; j < c.length; j++) if (list[list.length - c.length + j] !== c[j]) { ok = false; break; }
        if (ok) return CHAINS[i];
      }
      return null;
    }

    function addSuper(f, amount) {
      if (f.control === 'dummy') return;
      const before = f.superM;
      f.superM = Math.min(SUPER_MAX, f.superM + amount);
      if (before < SUPER_MAX && f.superM >= SUPER_MAX) emit({ type: 'superReady', side: f.side });
    }

    function applyHit(att, def, move, blocked) {
      const mv = MOVES[move];
      const inCombo = tick - att.lastHitTick <= COMBO_TICKS;
      att.combo = inCombo ? Math.min(COMBO_MAX, att.combo + 1) : 0;
      att.lastHitTick = tick;
      // named chains count clean hits only
      if (!inCombo) att.chain = [];
      let chain = null;
      if (!blocked && BASIC[move]) {
        att.chain.push(move);
        if (att.chain.length > 4) att.chain.shift();
        chain = findChain(att.chain);
        if (chain) att.chain = [];
      }
      const finisher = att.finisher;
      att.finisher = false;
      const countered = att.counter > 0;                    // Counter Parry: the hit back does double damage
      att.counter = 0;
      const raw = mv.damage * (0.7 + 0.15 * att.stats.power) * (1 - 0.04 * def.stats.armour) *
        (1 + 0.1 * att.combo) * (chain ? 1 + chain.bonus : 1) * (finisher ? 2.2 : 1) * (countered ? 2 : 1) *
        (att.overdrive > 0 ? OVERDRIVE_DEALT : 1) * (def.overdrive > 0 ? OVERDRIVE_TAKEN : 1) *
        (blocked ? (finisher ? 0.6 : mv.blocked) : 1);
      const dmg10 = Math.round(raw * 10);
      att.damage10 += dmg10;
      att.landed += 1;
      def.hp10 -= dmg10;
      if (def.control === 'dummy' && def.hp10 <= 0) def.hp10 = def.max10;   // the practice bag never falls
      def.combo = 0;
      def.lastHitTick = -1e9;
      // a clean hit shoves the robot back along the line of the punch (px per second, fades fast)
      if (def.control !== 'dummy' && (!blocked || mv.push)) {
        const d = Math.hypot(def.x - att.x, def.z - att.z) || 1;
        const push = (blocked ? 0 : 16 * dmg10 / 10 * (move === 'uppercut' ? 1.3 : move === 'hook' ? 1.1 : 0.7)) +
          (mv.push || 0) * (blocked ? 0.5 : 1);
        def.kbx += (def.x - att.x) / d * push;
        def.kbz += (def.z - att.z) / d * push;
      }
      // a hit stops a Pit Stop
      if (def.action === 'repair') {
        setAction(def, 'idle');
        emit({ type: 'repairStopped', side: def.side });
      }
      const stagger = finisher || (!blocked && (move === 'uppercut' || !!mv.stagger)) || move === 'pound';
      if (stagger) {
        setAction(def, 'stagger', STAGGER_TICKS);
        def.buffer = null;
        def.bufferLeft = 0;
      }
      emit({ type: 'hit', side: att.side, target: def.side, move: move, damage: dmg10 / 10,
        blocked: blocked, combo: att.combo, stagger: stagger, chain: chain ? chain.name : null, finisher: finisher,
        countered: countered, skill: !BASIC[move] });
      if (chain) emit({ type: 'chain', side: att.side, name: chain.name, bonus: chain.bonus });
      // the super meter: landing fills it, a good block fills the defender's a little
      if (!finisher) addSuper(att, blocked ? 1 : dmg10 / 10 * 1.4);
      if (blocked) addSuper(def, 4);
    }

    // Wind-ups that finish in the same step land at the same moment, so neither corner gets an edge.
    function resolveStrikes(strikes) {
      const outcomes = strikes.map(function (att) {
        const def = other(att);
        const move = att.move;
        const mv = MOVES[move];
        if (gap() > mv.reach || (!mv.anyAngle && aim(att) < ARC_COS)) return { att: att, def: def, move: move, hit: false, dodged: false };
        if (def.action === 'dodge' && !mv.noDodge) return { att: att, def: def, move: move, hit: false, dodged: true };
        if (def.parry > 0 && move !== 'pound') return { att: att, def: def, move: move, hit: false, parried: true };
        return { att: att, def: def, move: move, hit: true, blocked: def.blocking };
      });
      outcomes.forEach(function (o) { setAction(o.att, 'recover', RECOVERY_TICKS, o.move); });
      outcomes.forEach(function (o) {
        if (o.hit) applyHit(o.att, o.def, o.move, o.blocked);
        else if (o.parried) {
          // Counter-Parry: no damage, the attacker is thrown off balance
          o.def.parry = 0;
          o.def.counter = COUNTER_TICKS;
          setAction(o.att, 'stagger', ticks(330));
          o.att.buffer = null;
          o.att.combo = 0;
          o.att.chain = [];
          addSuper(o.def, 10);
          emit({ type: 'parry', side: o.def.side, target: o.att.side, move: o.move });
        } else {
          if (o.dodged) addSuper(o.def, 7);
          if (o.att.finisher) o.att.finisher = false;
          emit({ type: 'miss', side: o.att.side, move: o.move, dodged: o.dodged });
        }
      });
    }

    function checkKnockdowns() {
      const down = both.filter(function (f) { return f.hp10 <= 0; });
      if (!down.length) return;
      down.forEach(function (f) {
        f.hp10 = 0;
        f.knockdowns += 1;
        other(f).kdCaused += 1;
        emit({ type: 'knockdown', side: f.side, knockdowns: f.knockdowns });
      });
      const kos = down.filter(function (f) { return f.knockdowns >= KO_KNOCKDOWNS; });
      both.forEach(function (f) {
        resetForPlay(f);
        if (down.indexOf(f) !== -1) setAction(f, 'down');
      });
      if (kos.length === 2) { finish(null, 'draw'); return; }
      if (kos.length === 1) {
        emit({ type: 'ko', side: kos[0].side });
        finish(other(kos[0]).side, 'ko');
        return;
      }
      phase = 'count';
      count = 1;
      countLeft = COUNT_TICKS;
      emit({ type: 'count', count: count });
    }

    function useSkill(f, slot) {
      const id = f.skills[slot];
      if (!id || f.cooldown[slot] > 0 || f.action === 'down' || f.action === 'rush') return;
      if (f.action !== 'idle' && f.action !== 'recover') return;
      const sk = SKILLS[id];
      if (f.energy < sk.energy) { emit({ type: 'noEnergy', side: f.side, move: 'skill' + slot }); return; }
      const o = other(f);
      f.energy -= sk.energy;
      f.cooldown[slot] = ticks(sk.cooldownMs);
      if (id === 'overdrive') {
        f.overdrive = OVERDRIVE_TICKS;
      } else if (id === 'charge_rush') {
        setAction(f, 'rush', RUSH_TICKS, 'rush');
      } else if (id === 'emp_shock') {
        if (gap() <= EMP_RANGE && o.action !== 'down') {
          if (o.action === 'repair') emit({ type: 'repairStopped', side: o.side });
          setAction(o, 'stagger', EMP_TICKS);
          o.buffer = null;
          o.bufferLeft = 0;
          o.blocking = false;
          emit({ type: 'stun', side: f.side, target: o.side });
        }
      } else if (id === 'counter_parry') {
        f.parry = ticks(380 + 40 * f.stats.speed);
      } else if (SKILL_MOVE[id]) {
        // Rocket Fist, Spinning Backfist, Ground Pound: a wind-up, then a strike like any punch
        const move = SKILL_MOVE[id];
        f.punchId += 1;
        f.thrown += 1;
        setAction(f, 'windup', windupTicks(move, f.stats.speed, false), move);
        emit({ type: 'windup', side: f.side, move: move, skill: true });
      } else if (id === 'field_repair') {
        setAction(f, 'repair', REPAIR_TICKS, 'repair');
      }
      emit({ type: 'skill', side: f.side, id: id, slot: slot });
    }

    // Combo Breaker: while being hit in a combo, Dodge shoves the attacker back and ends the combo.
    function tryBreaker(f) {
      const o = other(f);
      if (o.combo < 1 || f.energy < BREAKER_COST || f.action === 'down' || o.action === 'down') return false;
      if (tick - o.lastHitTick > COMBO_TICKS) return false;
      f.energy -= BREAKER_COST;
      const d = Math.hypot(o.x - f.x, o.z - f.z) || 1;
      o.kbx += (o.x - f.x) / d * 320;
      o.kbz += (o.z - f.z) / d * 320;
      setAction(o, 'stagger', ticks(320));
      o.buffer = null;
      o.combo = 0;
      o.chain = [];
      if (f.action === 'stagger') setAction(f, 'idle');
      emit({ type: 'breaker', side: f.side, target: o.side });
      return true;
    }

    function applyIntent(f, intent) {
      if (f.action === 'down') return;
      if (intent.skill === 0 || intent.skill === 1) useSkill(f, intent.skill);
      if (intent.press === 'dodge' && tryBreaker(f)) intent.press = null;
      if (intent.press) {
        f.buffer = intent.press;
        f.bufferLeft = BUFFER_TICKS;
      }
      const canCancel = f.action === 'recover' && f.buffer &&
        (f.buffer === 'dodge' || (f.move !== 'dodge' && f.timer <= CANCEL_TICKS));
      if (f.action !== 'idle' && !canCancel) return;
      if (f.buffer) {
        const press = f.buffer;
        const cost = press === 'dodge' ? DODGE_COST : MOVES[press].energy;
        f.buffer = null;
        f.bufferLeft = 0;
        if (f.energy < cost) {
          emit({ type: 'noEnergy', side: f.side, move: press });
        } else {
          f.energy -= cost;
          if (press === 'dodge') {
            setAction(f, 'dodge', DODGE_TICKS, 'dodge');
          } else {
            f.punchId += 1;
            f.thrown += 1;
            // a full super meter turns the next uppercut into the finisher
            const fin = press === 'uppercut' && f.superM >= SUPER_MAX;
            if (fin) { f.superM = 0; f.finisher = true; f.finishers += 1; }
            setAction(f, 'windup', windupTicks(press, f.stats.speed, f.overdrive > 0) + (fin ? ticks(120) : 0), press);
            emit({ type: 'windup', side: f.side, move: press, finisher: fin });
          }
          return;
        }
      }
      if (f.action !== 'idle') return;                     // a failed cancel doesn't let you guard mid-recovery
      f.blocking = intent.block && f.energy > 0;
      f.mx = f.blocking ? 0 : intent.mx;
      f.mz = f.blocking ? 0 : intent.mz;
      f.dir = f.mx;
    }

    // Turn toward the opponent (robots always square up), then step. Backing off and side-steps are a bit slower.
    function turnFighter(f) {
      if (f.action === 'down') return;
      const o = other(f);
      const want = Math.atan2(o.z - f.z, o.x - f.x);
      let d = want - f.yaw;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const rate = (f.action === 'windup' ? 2.5 : 5 + 0.8 * f.stats.speed) / TICKS_PER_S;
      f.yaw += Math.max(-rate, Math.min(rate, d));
    }

    function moveFighter(f) {
      if (f.kbx || f.kbz) {
        f.x += f.kbx / TICKS_PER_S;
        f.z += f.kbz / TICKS_PER_S;
        f.kbx *= 0.86;
        f.kbz *= 0.86;
        if (Math.abs(f.kbx) + Math.abs(f.kbz) < 2) { f.kbx = 0; f.kbz = 0; }
      }
      const fx = Math.cos(f.yaw);
      const fz = Math.sin(f.yaw);
      if (f.action === 'idle' && !f.blocking && (f.mx || f.mz)) {
        const along = f.mx * fx + f.mz * fz;                // + toward the opponent
        const k = along < 0 ? 0.8 + 0.2 * (1 + along) : 1;  // straight back is 80% speed
        const sp = (120 + 20 * f.stats.speed) * k * (f.overdrive > 0 ? 1.25 : 1) / TICKS_PER_S;
        f.x += f.mx * sp;
        f.z += f.mz * sp;
      } else if (f.action === 'dodge') {
        f.x -= fx * DODGE_SPEED / TICKS_PER_S;
        f.z -= fz * DODGE_SPEED / TICKS_PER_S;
      } else if (f.action === 'rush') {
        f.x += fx * RUSH_SPEED / TICKS_PER_S;
        f.z += fz * RUSH_SPEED / TICKS_PER_S;
        // close enough: the dash turns into the strike (resolved like any punch: reach and aim decide)
        if (gap() <= 30) f.timer = 1;
      }
    }

    // Ropes stop the robots, and they can't pass through each other (they push equally).
    function keepApart(minGap) {
      const lo = RING.left + RING.bodyHalf;
      const hi = RING.right - RING.bodyHalf;
      const need = 2 * RING.bodyHalf + (minGap || 0);
      for (let pass = 0; pass < 2; pass++) {
        let dx = blue.x - red.x;
        let dz = blue.z - red.z;
        let d = Math.hypot(dx, dz);
        if (d < 0.001) { dx = 1; dz = 0; d = 1; }
        const overlap = need - d;
        if (overlap > 0) {
          const ux = dx / d;
          const uz = dz / d;
          red.x -= ux * overlap / 2; red.z -= uz * overlap / 2;
          blue.x += ux * overlap / 2; blue.z += uz * overlap / 2;
        }
        both.forEach(function (f) {
          f.x = clamp(f.x, lo, hi);
          f.z = clamp(f.z, lo, hi);
        });
      }
      both.forEach(function (f) {
        f.onRopes = f.x - lo < ROPE_PIN || hi - f.x < ROPE_PIN || f.z - lo < ROPE_PIN || hi - f.z < ROPE_PIN;
      });
    }

    function energyTick(f) {
      if (f.action === 'down') return;
      if (f.blocking) {
        f.energy -= BLOCK_COST_PER_S / TICKS_PER_S;
        if (f.energy <= 0) {
          f.energy = 0;
          f.blocking = false;
        }
      } else {
        f.energy = Math.min(MAX_ENERGY, f.energy + (8 + 3 * f.stats.energy) / TICKS_PER_S);
      }
    }

    function endRound() {
      emit({ type: 'roundEnd', round: round });
      if (round >= ROUNDS) {
        const r = points10(red);
        const b = points10(blue);
        emit({ type: 'decision' });
        if (r === b) finish(null, 'draw');
        else finish(r > b ? 'red' : 'blue', 'points');
        return;
      }
      phase = 'break';
      phaseLeft = BREAK_TICKS;
      both.forEach(function (f) {
        resetForPlay(f);
        f.hp10 = Math.min(f.max10, f.hp10 + Math.round(f.max10 * BREAK_INTEGRITY));
        f.energy = Math.min(MAX_ENERGY, f.energy + BREAK_ENERGY);
      });
      emit({ type: 'break', round: round });
    }

    /* ---------- one step of each phase ---------- */

    function fightStep(inputs) {
      const intents = { red: intentFor(red, inputs.red), blue: intentFor(blue, inputs.blue) };
      const strikes = [];
      both.forEach(function (f) { advance(f, strikes); });
      if (strikes.length) {
        resolveStrikes(strikes);
        checkKnockdowns();
        if (phase !== 'fight') return;
      }
      both.forEach(function (f) {
        for (let i = 0; i < f.cooldown.length; i++) if (f.cooldown[i] > 0) f.cooldown[i] -= 1;
        if (f.overdrive > 0) f.overdrive -= 1;
        if (f.parry > 0) f.parry -= 1;
        if (f.counter > 0) f.counter -= 1;
        // Pit Stop: Integrity comes back while the robot works on itself
        if (f.action === 'repair') f.hp10 = Math.min(f.max10, f.hp10 + Math.ceil(f.max10 * REPAIR_SHARE / REPAIR_TICKS));
      });
      both.forEach(function (f) { applyIntent(f, intents[f.side]); });
      both.forEach(turnFighter);
      both.forEach(moveFighter);
      keepApart(0);
      both.forEach(energyTick);
      if (!practice) {
        clockLeft -= 1;
        if (clockLeft <= 0) endRound();
      }
    }

    function countStep() {
      countLeft -= 1;
      if (countLeft > 0) return;
      if (count < COUNT_TO) {
        count += 1;
        countLeft = COUNT_TICKS;
        emit({ type: 'count', count: count });
        return;
      }
      both.forEach(function (f) {
        if (f.action !== 'down') return;
        f.hp10 = Math.round(f.max10 * (GETUP_SHARE[f.knockdowns] || 0.25));
        setAction(f, 'idle');
        emit({ type: 'getup', side: f.side });
      });
      keepApart(NEUTRAL_GAP);
      count = 0;
      phase = 'fight';
    }

    function step(inputs) {
      if (tick > 0) events = [];
      if (finished) return events;
      tick += 1;
      if (phase === 'intro') {
        phaseLeft -= 1;
        if (phaseLeft <= 0) {
          phase = 'fight';
          emit({ type: 'fight', round: round });
        }
      } else if (phase === 'fight') {
        fightStep(inputs || {});
      } else if (phase === 'count') {
        countStep();
      } else if (phase === 'break') {
        phaseLeft -= 1;
        if (phaseLeft <= 0) startRound(round + 1);
      }
      return events;
    }

    function view(f) {
      return {
        side: f.side, control: f.control, x: f.x, z: f.z, yaw: f.yaw, onRopes: f.onRopes, aim: aim(f),
        superM: f.superM, finisher: f.finisher, overdrive: f.overdrive > 0, parry: f.parry > 0, counter: f.counter > 0,
        skills: f.skills.map(function (id, i) {
          return { id: id, cdMs: f.cooldown[i] * STEP_MS, cdMaxMs: SKILLS[id].cooldownMs, energy: SKILLS[id].energy };
        }),
        integrity: f.hp10 / 10, maxIntegrity: f.max10 / 10, energy: f.energy,
        action: f.action, move: f.move,
        progress: f.duration ? 1 - f.timer / f.duration : 0, timerMs: f.timer * STEP_MS,
        blocking: f.blocking, combo: f.combo, knockdowns: f.knockdowns,
        points: points10(f) / 10, damageDealt: f.damage10 / 10, thrown: f.thrown, landed: f.landed,
        punchId: f.punchId, stats: { power: f.stats.power, armour: f.stats.armour, speed: f.stats.speed, energy: f.stats.energy }
      };
    }

    function state() {
      return {
        mode: mode, practice: practice, tick: tick, timeMs: tick * STEP_MS, phase: phase,
        round: round, rounds: ROUNDS,
        clockMs: Math.round(Math.max(0, clockLeft) * STEP_MS),
        phaseMs: (phase === 'intro' || phase === 'break') ? phaseLeft * STEP_MS : 0,
        count: phase === 'count' ? count : 0,
        gap: gap(),
        red: view(red), blue: view(blue),
        result: finished
      };
    }

    startRound(1);
    return {
      step: step,
      state: state,
      result: function () { return finished; }
    };
  };

  arena.engine = {
    STEP_MS: STEP_MS,
    RING: RING,
    MOVES: MOVES,
    DODGE_COST: DODGE_COST,
    SUPER_MAX: SUPER_MAX,
    SKILLS: SKILLS,
    CHAINS: CHAINS,
    rng: mulberry32
  };
})();
