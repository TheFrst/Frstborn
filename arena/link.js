/*
 * FightTgthr arena: the link to the Frstborn garage.
 * Reads the player's robot from the garage save (never writes it), checks every field,
 * recomputes all numbers with SF.calc, and makes / reads Fighter Codes.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  const GARAGE_KEY = 'frstborn-robots-v1';
  const CODE_PREFIX = 'SF1-';
  const CODE_MAX = 2000;
  const NAME_RE = /^[A-Za-z0-9 '.\-]{1,16}$/;
  const TUNE_RANGES = { motor: [-2, 2], gearRatio: [-2, 2], plating_mm: [3, 20], stance: [-2, 2] };
  const PART_LISTS = { head: 'heads', body: 'bodies', arms: 'arms', legs: 'legs' };

  const MESSAGES = {
    starter: 'Using the starter robot. Build your own in the Garage.',
    codeEmpty: 'Paste a Fighter Code first.',
    codeLong: 'That code is too long. A Fighter Code is at most 2,000 characters.',
    codePrefix: 'That isn\'t a Fighter Code. Fighter Codes start with SF1-.',
    codeBroken: 'That Fighter Code is broken. Check that you copied all of it.',
    codeParts: 'That Fighter Code has parts or settings the garage doesn\'t allow.'
  };

  function starterDesign() {
    return {
      format: 'frstborn-robot', version: 1, name: 'Sparky', number: 7, team: '',
      parts: { head: 'optic_dome', body: 'barrel_frame', arms: 'spring_arms', legs: 'stride_legs' },
      tune: { motor: 0, gearRatio: 0, plating_mm: 6, stance: 0 },
      gear: [], paint: { main: '#ff7a1a', glow: '#2ee6c5' }, decals: ['number', 'bolt'],
      look: { trim: '#9aa3ad', wear: 1, parts: {} },
      skills: ['overdrive', 'charge_rush'],
      specs: {}, submission: null
    };
  }

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function hasId(list, id) {
    if (typeof id !== 'string') return false;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return true;
    }
    return false;
  }

  // Only the garage's own paints and light colours are allowed, exactly as the garage saves them.
  function hasHex(list, hex) {
    if (typeof hex !== 'string') return false;
    for (let i = 0; i < list.length; i++) {
      if (list[i].hex === hex) return true;
    }
    return false;
  }

  // Returns a clean copy of a design file, or null if any check fails. Saved totals and stats are ignored.
  function checkDesign(raw) {
    const P = SF.PARTS;
    if (!P || !isObj(raw) || raw.format !== 'frstborn-robot' || raw.version !== 1) return null;
    if (typeof raw.name !== 'string' || !NAME_RE.test(raw.name) || !raw.name.trim()) return null;
    if (!Number.isInteger(raw.number) || raw.number < 0 || raw.number > 99) return null;

    if (!isObj(raw.parts)) return null;
    const parts = {};
    const slots = Object.keys(PART_LISTS);
    for (let i = 0; i < slots.length; i++) {
      const id = raw.parts[slots[i]];
      if (!hasId(P[PART_LISTS[slots[i]]], id)) return null;
      parts[slots[i]] = id;
    }

    if (!isObj(raw.tune)) return null;
    const tune = {};
    const keys = Object.keys(TUNE_RANGES);
    for (let i = 0; i < keys.length; i++) {
      const v = raw.tune[keys[i]];
      const range = TUNE_RANGES[keys[i]];
      if (!Number.isInteger(v) || v < range[0] || v > range[1]) return null;
      tune[keys[i]] = v;
    }

    if (!Array.isArray(raw.gear) || raw.gear.length > 2) return null;
    for (let i = 0; i < raw.gear.length; i++) {
      if (!hasId(P.gear, raw.gear[i]) || raw.gear.indexOf(raw.gear[i]) !== i) return null;
    }

    if (!isObj(raw.paint) || !hasHex(P.paints, raw.paint.main) || !hasHex(P.glows, raw.paint.glow)) return null;

    return {
      format: 'frstborn-robot', version: 1, name: raw.name, number: raw.number, team: '',
      parts: parts, tune: tune, gear: raw.gear.slice(),
      paint: { main: raw.paint.main, glow: raw.paint.glow },
      look: checkLook(raw.look),
      skills: checkSkills(raw.skills),
      decals: ['number', 'bolt'], specs: {}, submission: null
    };
  }

  // up to two different, unlocked skills; a file without the field gets the starter pair
  function checkSkills(raw) {
    const all = (SF.PARTS && SF.PARTS.skills) || [];
    if (!Array.isArray(raw)) return ['overdrive', 'charge_rush'];
    const out = [];
    raw.slice(0, 2).forEach(function (id) {
      const sk = all.find(function (k) { return k.id === id; });
      if (sk && !sk.locked && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  }

  // The garage's look block (trim, wear, per-part colours). Optional: anything wrong falls back to the default.
  function checkLook(raw) {
    const out = { trim: '#9aa3ad', wear: 1, parts: {} };
    const P = SF.PARTS || {};
    if (!isObj(raw)) return out;
    const trims = P.trims || [];
    if (hasHex(trims, raw.trim)) out.trim = raw.trim;
    if (Number.isInteger(raw.wear) && raw.wear >= 0 && raw.wear <= 3) out.wear = raw.wear;
    if (isObj(raw.parts)) {
      ['head', 'body', 'arms', 'legs'].forEach(function (slot) {
        const o = raw.parts[slot];
        if (!isObj(o)) return;
        const c = {};
        if (hasHex(P.paints, o.main)) c.main = o.main;
        if (hasHex(trims, o.trim)) c.trim = o.trim;
        if (c.main || c.trim) out.parts[slot] = c;
      });
    }
    return out;
  }

  // Everything the arena needs about a robot, always worked out fresh with SF.calc.
  function fighterFrom(design, source) {
    const calc = SF.calc(design);
    return {
      design: design, stats: calc.stats, totals: calc.totals, check: calc.check,
      legal: calc.check.ok, source: source || 'garage', notice: null, message: ''
    };
  }

  function readGarageDesign() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(GARAGE_KEY);
    } catch (e) {
      raw = null;
    }
    if (typeof raw !== 'string') return null;
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObj(data) || data.version !== 1 || !Array.isArray(data.slots) || data.slots.length !== 3) return null;
    if (!Number.isInteger(data.active) || data.active < 0 || data.active > 2) return null;
    return checkDesign(data.slots[data.active]);
  }

  function loadFighter() {
    const design = readGarageDesign();
    if (!design) {
      const starter = fighterFrom(starterDesign(), 'starter');
      starter.notice = 'starter';
      starter.message = MESSAGES.starter;
      return starter;
    }
    const mine = fighterFrom(design, 'garage');
    if (!mine.legal) {
      const starter = fighterFrom(starterDesign(), 'starter');
      starter.notice = 'weighin';
      starter.message = 'Your robot doesn\'t pass the weigh-in: ' + mine.check.message + '. Fix it in the Garage.';
      starter.garageName = design.name;
      return starter;
    }
    return mine;
  }

  /* ---------- Fighter Codes: SF1- + base64url(JSON) ---------- */

  function toBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(code) {
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('bad characters');
    let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  function makeCode(design) {
    const d = checkDesign(design);
    if (!d) return null;
    const file = {
      format: d.format, version: d.version, name: d.name, number: d.number, team: d.team,
      parts: d.parts, tune: d.tune, gear: d.gear, paint: d.paint, look: d.look, skills: d.skills, decals: d.decals
    };
    return CODE_PREFIX + toBase64Url(JSON.stringify(file));
  }

  // Returns { ok: true, fighter } or { ok: false, message }. Code robots are opponents only.
  function readCode(text) {
    const code = typeof text === 'string' ? text.trim() : '';
    if (!code) return { ok: false, message: MESSAGES.codeEmpty };
    if (code.length > CODE_MAX) return { ok: false, message: MESSAGES.codeLong };
    if (code.indexOf(CODE_PREFIX) !== 0) return { ok: false, message: MESSAGES.codePrefix };
    let data = null;
    try {
      data = JSON.parse(fromBase64Url(code.slice(CODE_PREFIX.length)));
    } catch (e) {
      return { ok: false, message: MESSAGES.codeBroken };
    }
    const design = checkDesign(data);
    if (!design) return { ok: false, message: MESSAGES.codeParts };
    const fighter = fighterFrom(design, 'code');
    if (!fighter.legal) {
      return { ok: false, message: 'That robot doesn\'t pass the weigh-in: ' + fighter.check.message + '.' };
    }
    return { ok: true, fighter: fighter };
  }

  // Calls back when the garage save may have changed (another tab, or coming back from the garage).
  function watch(callback) {
    window.addEventListener('storage', function (e) {
      if (e.key === null || e.key === GARAGE_KEY) callback();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') callback();
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) callback();
    });
  }

  arena.link = {
    GARAGE_KEY: GARAGE_KEY,
    MESSAGES: MESSAGES,
    starterDesign: starterDesign,
    checkDesign: checkDesign,
    fighterFrom: fighterFrom,
    loadFighter: loadFighter,
    makeCode: makeCode,
    readCode: readCode,
    watch: watch
  };
})();
