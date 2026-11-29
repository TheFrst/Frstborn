/*
 * FightTgthr arena: how computer robots decide what to do.
 * SF.arena.ai.create(level, rng, style) -> { level, style, decide(view) }
 * decide() gets what the robot can see and returns its input in its own frame:
 *   { left, right, side, block, press }   right = step in, left = step back, side = circle (+1 its right, -1 left)
 * Styles (personality): 'brawler' walks you down and throws more; 'counter' circles, waits, and punishes misses.
 * It only uses the fight's own seeded random numbers, so fights stay repeatable.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  // reaction: ms between decisions. block: chance to guard an incoming punch.
  // dodgeUpper: chance to back-step an uppercut. sloppy: px the robot misjudges its reach by.
  const LEVELS = {
    1: { name: 'Rookie', reaction: 700, block: 0.10, dodgeUpper: 0, combo: false, backOff: false, idle: 0.35, sloppy: 45 },
    2: { name: 'Amateur', reaction: 550, block: 0.20, dodgeUpper: 0, combo: false, backOff: false, idle: 0.25, sloppy: 25 },
    3: { name: 'Pro', reaction: 400, block: 0.35, dodgeUpper: 0.3, combo: false, backOff: false, idle: 0.15, sloppy: 10 },
    4: { name: 'Veteran', reaction: 300, block: 0.50, dodgeUpper: 0.4, combo: true, backOff: true, idle: 0.08, sloppy: 0 },
    5: { name: 'Champion', reaction: 220, block: 0.60, dodgeUpper: 0.5, combo: true, backOff: true, idle: 0.04, sloppy: 0 }
  };
  const REACH = { jab: 150, hook: 120, uppercut: 100 };
  const COST = { jab: 10, hook: 18, uppercut: 28, dodge: 15 };
  const WEIGHTS = { jab: 5, hook: 3, uppercut: 2 };
  const COMBO = ['jab', 'hook', 'uppercut'];
  const COMBOS = [['jab', 'hook', 'uppercut'], ['jab', 'jab', 'hook'], ['hook', 'uppercut']];
  const COMBO_ENERGY = 56;
  const LOW_ENERGY = 30;
  const STYLES = {
    brawler: { circle: 0.15, idleK: 0.6, comboK: 1.3, counter: 0.15, keepOut: 0, rushK: 1 },
    counter: { circle: 0.65, idleK: 1.4, comboK: 0.7, counter: 0.7, keepOut: 50, rushK: 0.6 }
  };

  function pickWeighted(options, rng) {
    let total = 0;
    options.forEach(function (m) { total += WEIGHTS[m]; });
    let roll = rng() * total;
    for (let i = 0; i < options.length; i++) {
      roll -= WEIGHTS[options[i]];
      if (roll < 0) return options[i];
    }
    return options[options.length - 1];
  }

  function create(level, rng, style) {
    const L = Math.min(5, Math.max(1, Math.round(Number(level)) || 1));
    const p = LEVELS[L];
    const styleName = STYLES[style] ? style : (rng() < 0.5 ? 'brawler' : 'counter');
    const S = STYLES[styleName];
    const mem = {
      nextThink: 0, dir: 0, side: 0, pending: null, plan: [], countered: 0,
      seen: 0, guardFor: 0, guardUntil: -1, dodgeFor: 0, dodgeAt: -1, retreatUntil: -1
    };

    function withSkill(slot) {
      const out = input(0, false, null);
      out.skill = slot;
      return out;
    }

    function input(dir, block, press) {
      return { left: dir < 0, right: dir > 0, side: block || press ? 0 : mem.side, block: !!block, press: press || null };
    }

    function think(v, fwd) {
      const me = v.self;
      mem.nextThink = v.time + p.reaction * (0.75 + 0.5 * rng());
      mem.pending = null;
      // circle the opponent now and then (always try to slide off the ropes)
      mem.side = me.onRopes ? (rng() < 0.5 ? -1 : 1) : (rng() < S.circle ? (rng() < 0.5 ? -1 : 1) * (0.6 + 0.4 * rng()) : 0);
      if (p.backOff && me.energy < LOW_ENERGY) {
        mem.plan = [];
        mem.retreatUntil = v.time + 500 + 400 * rng();
        mem.dir = -fwd;
        return;
      }
      if (rng() < p.idle * S.idleK) {
        const r = rng();
        mem.dir = r < 0.5 ? 0 : (r < 0.8 ? fwd : -fwd);
        return;
      }
      if (p.combo && me.energy >= COMBO_ENERGY && rng() < 0.45 * S.comboK) {
        mem.plan = COMBOS[Math.floor(rng() * COMBOS.length)].slice();
        mem.dir = fwd;
        return;
      }
      const options = ['jab', 'hook', 'uppercut'].filter(function (m) { return me.energy >= COST[m]; });
      if (!options.length) {
        mem.dir = p.backOff ? -fwd : 0;
        return;
      }
      mem.pending = pickWeighted(options, rng);
      mem.dir = fwd;
    }

    function decide(v) {
      const me = v.self;
      const op = v.other;
      const t = v.time;
      const fwd = me.facing;

      // Defence: notice the opponent's wind-up and maybe guard or back-step.
      if (op.action === 'windup' && op.punchId !== mem.seen) {
        mem.seen = op.punchId;
        const strikeAt = t + op.timerMs;
        if (v.gap <= REACH[op.move] + 30) {
          if (op.move === 'uppercut' && rng() < p.dodgeUpper) {
            mem.dodgeFor = op.punchId;
            mem.dodgeAt = strikeAt - 140;
          } else if (rng() < p.block) {
            mem.guardFor = op.punchId;
            mem.guardUntil = strikeAt + 50;
          }
        }
      }
      if (mem.dodgeFor === op.punchId && op.action === 'windup' && t >= mem.dodgeAt) {
        mem.dodgeFor = 0;
        if (me.energy >= COST.dodge) return input(0, false, 'dodge');
      }
      if (mem.guardFor === op.punchId && t <= mem.guardUntil) return input(0, true, null);

      // Counter-punch: the opponent just threw and missed or is recovering, and is in reach.
      if (op.action === 'recover' && mem.countered !== op.punchId && (me.action === 'idle') && rng() < S.counter * (0.5 + L * 0.1)) {
        mem.countered = op.punchId;
        const pick = v.gap <= REACH.uppercut ? 'uppercut' : v.gap <= REACH.hook ? 'hook' : v.gap <= REACH.jab ? 'jab' : null;
        if (pick && me.energy >= COST[pick]) return input(0, false, pick);
      }

      // Skills (level 3+): overdrive before a combo, rush from range, EMP up close, parry an incoming hook/uppercut,
      // and break a combo when it's on the receiving end.
      if (L >= 3 && me.skills && me.skills.length) {
        for (let i = 0; i < me.skills.length; i++) {
          if (me.cooldown[i] > 0) continue;
          const id = me.skills[i];
          const ok = (me.action === 'idle' || me.action === 'recover');
          if (!ok) continue;
          const hp = me.maxIntegrity ? me.integrity / me.maxIntegrity : 1;
          if (id === 'charge_rush' && v.gap > 160 && v.gap < 420 && me.energy >= 25 && rng() < 0.04) return withSkill(i);
          if (id === 'emp_shock' && v.gap < 150 && me.energy >= 25 + 20 && rng() < 0.03) return withSkill(i);
          if (id === 'overdrive' && v.gap < 200 && me.energy >= 75 && hp > 0.3 && rng() < 0.05) return withSkill(i);   // only with a full tank
          if (id === 'counter_parry' && op.action === 'windup' && op.move !== 'jab' && v.gap < 150 && rng() < 0.25 * p.block * 2) return withSkill(i);
          if (id === 'rocket_fist' && v.gap > 90 && v.gap < 200 && me.energy >= 30 && op.action !== 'windup' && rng() < 0.03) return withSkill(i);
          if (id === 'spinning_backfist' && v.gap < 110 && me.energy >= 22 && rng() < (op.action === 'dodge' ? 0.5 : 0.035)) return withSkill(i);
          if (id === 'ground_pound' && v.gap < 160 && me.energy >= 30 && rng() < (me.onRopes ? 0.12 : 0.03)) return withSkill(i);
          if (id === 'field_repair' && hp < 0.5 && v.gap > 280 && me.energy >= 35 && op.action !== 'rush' && rng() < 0.06) return withSkill(i);
        }
      }
      if (L >= 3 && op.combo >= 1 && me.energy >= 25 && rng() < 0.08 * L / 5) return input(0, false, 'dodge');

      // Full super meter: look for the finisher (an uppercut) when in reach.
      if (me.superM >= 100 && L >= 2 && me.energy >= COST.uppercut && (me.action === 'idle' || me.action === 'recover')) {
        if (v.gap <= REACH.uppercut - 5) return input(0, false, 'uppercut');
        if (rng() < 0.5) return input(fwd, false, null);
      }

      // The opponent is stunned or staggered and close: punish it with a combo (level 2+).
      if (L >= 2 && op.action === 'stagger' && !mem.plan.length && v.gap < 140 && me.energy >= COMBO_ENERGY && me.action === 'idle') {
        mem.plan = COMBOS[Math.floor(rng() * COMBOS.length)].slice();
      }

      // A planned combo (level 4+): throw the next punch as soon as the last one is done.
      if (mem.plan.length) {
        const next = mem.plan[0];
        if (me.energy < COST[next]) {
          mem.plan = [];
        } else if (v.gap <= REACH[next] - 5) {
          if (me.action === 'idle' || (me.action === 'recover' && me.timerMs <= 100)) {
            mem.plan.shift();
            return input(0, false, next);
          }
          return input(0, false, null);
        } else {
          return input(fwd, false, null);
        }
      }

      if (t < mem.retreatUntil) return input(-fwd, false, null);
      if (t >= mem.nextThink && (me.action === 'idle' || me.action === 'recover')) think(v, fwd);

      if (mem.pending) {
        if (v.gap <= REACH[mem.pending] + p.sloppy) {
          const press = mem.pending;
          mem.pending = null;
          mem.dir = 0;
          return input(0, false, press);
        }
        return input(fwd, false, null);
      }
      // Don't lean on the opponent: stop walking in once close (a counter-puncher stays a step further out).
      if (mem.dir === fwd && v.gap <= 40 + S.keepOut) mem.dir = 0;
      return input(mem.dir, false, null);
    }

    return { level: L, style: styleName, decide: decide };
  }

  arena.ai = { LEVELS: LEVELS, STYLES: Object.keys(STYLES), create: create };
})();
