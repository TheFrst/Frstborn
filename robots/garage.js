/*
 * Frstborn robot garage: the screen.
 * Tabs, part cards, gear, paint, tune sliders, spec sheet, name/number, 3 save slots in localStorage.
 * Player text only reaches the page through textContent or attributes.
 */
(function () {
  'use strict';

  const SF = window.SF;
  const P = SF.PARTS;
  const NS = 'http://www.w3.org/2000/svg';

  const STORE_KEY = 'frstborn-robots-v1';
  const SLOT_COUNT = 3;
  const MAX_GEAR = 2;
  const SAVE_DELAY_MS = 500;
  const TOAST_MS = 2000;

  const PART_LISTS = { head: P.heads, body: P.bodies, arms: P.arms, legs: P.legs };
  const PART_SLOTS = ['head', 'body', 'arms', 'legs'];
  const SLOT_TITLES = { head: 'Head', body: 'Body', arms: 'Arms (pair)', legs: 'Legs (pair)' };
  const STAT_KEYS = ['power', 'armour', 'speed', 'energy'];
  const STAT_LABELS = { power: 'Power', armour: 'Armour', speed: 'Speed', energy: 'Energy' };
  const CLASS_LABELS = { lightweight: 'Lightweight', middleweight: 'Middleweight', heavyweight: 'Heavyweight', over_limit: 'Over limit' };

  const NAME_RE = /^[A-Za-z0-9 '.\-]{1,16}$/;
  const NAME_BAD_CHARS = /[^A-Za-z0-9 '.\-]/g;

  const TUNE = [
    { key: 'motor', label: 'Motor', min: -2, max: 2, def: 0, hint: 'More force, more draw',
      ends: ['−2', '+2'], show: function (v) { return signed(v); } },
    { key: 'gearRatio', label: 'Gear ratio', min: -2, max: 2, def: 0, hint: '− = stronger, + = faster',
      ends: ['Stronger', 'Faster'], show: function (v) { return signed(v) + (v < 0 ? ' · stronger' : v > 0 ? ' · faster' : ' · even'); } },
    { key: 'plating_mm', label: 'Plating', min: 3, max: 20, def: 6, hint: 'Thicker steel: more armour, more weight',
      ends: ['3 mm', '20 mm'], show: function (v) { return v + ' mm'; } },
    { key: 'stance', label: 'Stance', min: -2, max: 2, def: 0, hint: '− = narrow (nimble), + = wide (steady)',
      ends: ['Narrow', 'Wide'], show: function (v) { return signed(v) + (v < 0 ? ' · narrow' : v > 0 ? ' · wide' : ' · normal'); } }
  ];

  /* ---------- helpers ---------- */

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function findPart(list, id) {
    if (typeof id !== 'string') return null;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function findColour(list, hex) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].hex === hex) return list[i];
    }
    return null;
  }

  function fmtInt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function fmtKg(n) { return Number.isInteger(n) ? fmtInt(n) : n.toFixed(1); }
  function signed(n) { return n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0'; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- design files ---------- */

  function starterDesign() {
    return {
      format: 'frstborn-robot', version: 1,
      name: 'Sparky', number: 7, team: '',
      parts: { head: 'optic_dome', body: 'barrel_frame', arms: 'spring_arms', legs: 'stride_legs' },
      tune: { motor: 0, gearRatio: 0, plating_mm: 6, stance: 0 },
      gear: [],
      paint: { main: '#ff7a1a', glow: '#2ee6c5' },
      // look: trim colour, wear level, and per-part colour overrides for the 3D kit (looks only, no stats)
      look: { trim: '#9aa3ad', wear: 1, parts: {} },
      skills: ['overdrive', 'charge_rush'],
      decals: ['number', 'bolt'],
      specs: {},
      submission: null
    };
  }

  // up to two different, unlocked skills from the catalogue
  function cleanSkills(raw) {
    const out = [];
    if (!Array.isArray(raw)) return null;
    raw.slice(0, 2).forEach(function (id) {
      const sk = (P.skills || []).find(function (k) { return k.id === id; });
      if (sk && !sk.locked && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  }

  const LOOK_SLOTS = ['head', 'body', 'arms', 'legs'];

  function cleanLook(raw, d) {
    if (!isObj(raw)) return;
    if (findColour(P.trims || [], raw.trim)) d.look.trim = raw.trim;
    if (Number.isInteger(raw.wear) && raw.wear >= 0 && raw.wear <= 3) d.look.wear = raw.wear;
    if (isObj(raw.parts)) {
      LOOK_SLOTS.forEach(function (slot) {
        const o = raw.parts[slot];
        if (!isObj(o)) return;
        const out = {};
        if (findColour(P.paints, o.main)) out.main = o.main;
        if (findColour(P.trims || [], o.trim)) out.trim = o.trim;
        if (out.main || out.trim) d.look.parts[slot] = out;
      });
    }
  }

  function copyLook(look) {
    const parts = {};
    LOOK_SLOTS.forEach(function (slot) {
      if (look.parts[slot]) parts[slot] = Object.assign({}, look.parts[slot]);
    });
    return { trim: look.trim, wear: look.wear, parts: parts };
  }

  function cleanName(value) {
    if (typeof value !== 'string') return null;
    const name = value.trim();
    return NAME_RE.test(name) ? name : null;
  }

  // Every field is checked; anything that fails is set back to the starter value. Never trusted as-is.
  function sanitizeDesign(raw) {
    if (!isObj(raw) || raw.format !== 'frstborn-robot' || raw.version !== 1) return null;
    const d = starterDesign();

    const name = cleanName(raw.name);
    if (name) d.name = name;
    if (Number.isInteger(raw.number) && raw.number >= 0 && raw.number <= 99) d.number = raw.number;

    if (isObj(raw.parts)) {
      PART_SLOTS.forEach(function (slot) {
        if (findPart(PART_LISTS[slot], raw.parts[slot])) d.parts[slot] = raw.parts[slot];
      });
    }

    if (isObj(raw.tune)) {
      TUNE.forEach(function (t) {
        const v = raw.tune[t.key];
        if (Number.isInteger(v) && v >= t.min && v <= t.max) d.tune[t.key] = v;
      });
    }

    const gear = raw.gear;
    if (Array.isArray(gear) && gear.length <= MAX_GEAR &&
        gear.every(function (id) { return findPart(P.gear, id); }) &&
        new Set(gear).size === gear.length) {
      d.gear = gear.slice();
    }

    if (isObj(raw.paint)) {
      if (findColour(P.paints, raw.paint.main)) d.paint.main = raw.paint.main;
      if (findColour(P.glows, raw.paint.glow)) d.paint.glow = raw.paint.glow;
    }
    cleanLook(raw.look, d);
    const skills = cleanSkills(raw.skills);
    if (skills) d.skills = skills;
    return d;
  }

  function cloneDesign(d) {
    return sanitizeDesign(d) || starterDesign();
  }

  // The exact file format the arena will read. Totals are always worked out fresh.
  function toFile(d) {
    const t = SF.calc(d).totals;
    return {
      format: 'frstborn-robot', version: 1,
      name: d.name, number: d.number, team: '',
      parts: { head: d.parts.head, body: d.parts.body, arms: d.parts.arms, legs: d.parts.legs },
      tune: { motor: d.tune.motor, gearRatio: d.tune.gearRatio, plating_mm: d.tune.plating_mm, stance: d.tune.stance },
      gear: d.gear.slice(),
      paint: { main: d.paint.main, glow: d.paint.glow },
      look: copyLook(d.look),
      skills: d.skills.slice(),
      decals: ['number', 'bolt'],
      totals: {
        mass_kg: t.mass_kg, height_cm: t.height_cm, power_draw_w: t.power_draw_w,
        power_budget_w: t.power_budget_w, battery_wh: t.battery_wh, class: t.class
      },
      specs: {},
      submission: null
    };
  }

  /* ---------- storage ---------- */

  function freshStore() {
    return { version: 1, active: 0, slots: [starterDesign(), null, null] };
  }

  function readStore() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORE_KEY);
    } catch (e) {
      raw = null;
    }
    let data = null;
    if (typeof raw === 'string') {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        data = null;
      }
    }
    if (isObj(data) && data.version === 1 && Array.isArray(data.slots)) {
      // Keep the valid slots: pad to SLOT_COUNT with empty ones, drop extras, reset only what is broken.
      const slots = [0, 1, 2].map(function (i) { return i < data.slots.length ? sanitizeDesign(data.slots[i]) : null; });
      if (slots.some(Boolean)) {
        const active = Number.isInteger(data.active) && data.active >= 0 && data.active < SLOT_COUNT ? data.active : 0;
        return { store: { version: 1, active: active, slots: slots }, fresh: false };
      }
    }
    return { store: freshStore(), fresh: true };
  }

  function writeStore() {
    const data = {
      version: 1,
      active: store.active,
      slots: store.slots.map(function (d) { return d ? toFile(d) : null; })
    };
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- state ---------- */

  let store = null;
  let design = null;
  let activeTab = 'head';
  let dirty = false;
  let saveTimer = 0;
  let toastTimer = 0;
  let refreshPanel = null;

  const ui = {
    robot: $('robot-view'),
    badgeArt: $('sf-badge-art'),
    name: $('robot-name'),
    classChip: $('class-chip'),
    check: $('build-check'),
    checkIcon: document.querySelector('#build-check .check-icon'),
    checkText: document.querySelector('#build-check .check-text'),
    panel: $('panel'),
    nameInput: $('name-input'),
    numberInput: $('number-input'),
    saveBtn: $('save-btn'),
    toast: $('toast'),
    slots: Array.prototype.slice.call(document.querySelectorAll('.slot')),
    tabs: Array.prototype.slice.call(document.querySelectorAll('.tab')),
    stats: {}
  };

  STAT_KEYS.forEach(function (key) {
    const row = document.querySelector('.stat[data-stat="' + key + '"]');
    ui.stats[key] = {
      row: row,
      pips: Array.prototype.slice.call(row.querySelectorAll('.pip')),
      value: row.querySelector('.stat-value')
    };
  });

  /* ---------- saving ---------- */

  function changed() {
    dirty = true;
    render();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    store.slots[store.active] = cloneDesign(design);
    dirty = false;
    const ok = writeStore();
    renderSlots();
    return ok;
  }

  function flushSave() {
    if (dirty) saveNow();
  }

  /* ---------- rendering ---------- */

  function render() {
    const result = SF.calc(design);
    SF.drawRobot(ui.robot, design);
    renderIdentity(result);
    renderStats(result);
    renderCheck(result);
    if (refreshPanel) refreshPanel(result);
    // Tell the 3D showroom (viewer3d.js) that the design changed.
    try { window.dispatchEvent(new CustomEvent('sf:design')); } catch (err) { /* old browser: no 3D anyway */ }
  }

  // The 3D showroom reads the current design through this (a copy, never the live object).
  SF.garageDesign = function () { return design ? cloneDesign(design) : null; };

  function renderIdentity(result) {
    ui.name.textContent = design.name;
    ui.classChip.textContent = CLASS_LABELS[result.totals.class];
    ui.classChip.className = 'class-chip is-' + result.totals.class;
    ui.robot.setAttribute('aria-label', 'Steel Fighter ' + design.name + ', number ' + pad2(design.number) + ': ' +
      PART_SLOTS.map(function (slot) { return findPart(PART_LISTS[slot], design.parts[slot]).name; }).join(', '));

    const svg = ui.badgeArt;
    clear(svg);
    const hex = document.createElementNS(NS, 'path');
    hex.setAttribute('d', SF.hexPath(28, 28, 25, 6, true));
    hex.setAttribute('fill', '#20242f');
    hex.setAttribute('stroke', design.paint.main);
    hex.setAttribute('stroke-width', '2');
    svg.appendChild(hex);
    const num = document.createElementNS(NS, 'text');
    num.setAttribute('x', '28');
    num.setAttribute('y', '35');
    num.setAttribute('text-anchor', 'middle');
    num.setAttribute('class', 'sf-badge-num');
    num.textContent = pad2(design.number);
    svg.appendChild(num);
  }

  function renderStats(result) {
    STAT_KEYS.forEach(function (key) {
      const v = result.stats[key];
      const refs = ui.stats[key];
      refs.pips.forEach(function (pip, i) { pip.classList.toggle('is-on', i < v); });
      refs.value.textContent = String(v);
      refs.row.setAttribute('aria-label', STAT_LABELS[key] + ' ' + v + ' of 5');
    });
  }

  function renderCheck(result) {
    const check = result.check;
    const state = !check.ok ? 'bad' : check.warning ? 'warn' : 'ok';
    ui.check.className = 'check is-' + state;
    ui.checkIcon.textContent = state === 'ok' ? '✓' : state === 'warn' ? '!' : '✕';
    ui.checkText.textContent = check.message;
  }

  function renderSlots() {
    ui.slots.forEach(function (btn, i) {
      const d = store.slots[i];
      const active = i === store.active;
      btn.textContent = d ? String(i + 1) : '+';
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-empty', !d);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const label = 'Slot ' + (i + 1) + ': ' + (d ? d.name : 'empty');
      btn.setAttribute('aria-label', label);
      btn.title = label;
    });
  }

  function syncInputs() {
    ui.nameInput.value = design.name;
    ui.numberInput.value = pad2(design.number);
  }

  /* ---------- toast ---------- */

  function showToast(text, kind) {
    ui.toast.textContent = text;
    ui.toast.className = 'toast' + (kind === 'bad' ? ' is-bad' : '');
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.hidden = true; }, TOAST_MS);
  }

  /* ---------- slots ---------- */

  function loadSlot(index) {
    const saved = store.slots[index];
    design = saved ? cloneDesign(saved) : starterDesign();
    dirty = false;
    syncInputs();
    renderSlots();
    render();
  }

  function switchSlot(index) {
    if (index === store.active) return;
    flushSave();
    store.active = index;
    writeStore();
    loadSlot(index);
    buildPanel();
  }

  /* ---------- tabs and panels ---------- */

  function selectTab(name) {
    activeTab = name;
    ui.tabs.forEach(function (tab) {
      tab.setAttribute('aria-selected', tab.getAttribute('data-tab') === name ? 'true' : 'false');
    });
    ui.panel.setAttribute('aria-labelledby', 'tab-' + name);
    buildPanel();
  }

  function buildPanel() {
    clear(ui.panel);
    refreshPanel = null;
    if (PART_SLOTS.indexOf(activeTab) !== -1) buildPartsPanel(activeTab);
    else if (activeTab === 'gear') buildGearPanel();
    else if (activeTab === 'paint') buildPaintPanel();
    else if (activeTab === 'skills') buildSkillsPanel();
    else if (activeTab === 'tune') buildTunePanel();
    else buildSpecsPanel();
    if (refreshPanel) refreshPanel(SF.calc(design));
  }

  function panelHead(title, note) {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', title));
    const noteEl = el('span', 'panel-note', note || '');
    head.appendChild(noteEl);
    ui.panel.appendChild(head);
    return noteEl;
  }

  function setPicked(node, picked) {
    node.classList.toggle('is-picked', picked);
    node.setAttribute('aria-pressed', picked ? 'true' : 'false');
  }

  function metaLines(part) {
    const kg = fmtKg(part.mass_kg) + ' kg';
    if (part.slot === 'body') return [kg + ' · ' + fmtInt(part.budget_w) + ' W max', fmtInt(part.battery_wh) + ' Wh battery'];
    const first = kg + ' · ' + fmtInt(part.power_w) + ' W';
    if (part.slot === 'head') return [first, part.size_cm[1] + ' cm tall'];
    if (part.slot === 'arms') return [first, part.length_cm + ' cm reach'];
    if (part.slot === 'legs') return [first, part.height_cm + ' cm tall'];
    return [first];
  }

  function effectChips(part) {
    const chips = [];
    STAT_KEYS.forEach(function (key) {
      const v = part.bonus ? part.bonus[key] : 0;
      if (v) chips.push({ kind: v > 0 ? 'up' : 'down', text: STAT_LABELS[key] + ' ' + signed(v) });
    });
    if (part.battery_wh && part.slot === 'gear') chips.push({ kind: 'up', text: '+' + fmtInt(part.battery_wh) + ' Wh' });
    if (part.special) chips.push({ kind: 'special', text: part.special });
    return chips;
  }

  function makeCard(part, drawArt, onTap) {
    const card = el('button', 'card');
    card.type = 'button';
    card.title = part.blurb;
    card.setAttribute('aria-pressed', 'false');

    const art = document.createElementNS(NS, 'svg');
    art.setAttribute('class', 'card-art');
    art.setAttribute('aria-hidden', 'true');
    art.setAttribute('focusable', 'false');
    drawArt(art);
    card.appendChild(art);

    card.appendChild(el('span', 'card-name', part.name));
    metaLines(part).forEach(function (line, i) {
      card.appendChild(el('span', i ? 'card-meta card-meta-sub' : 'card-meta', line));
    });
    const chips = effectChips(part);
    if (chips.length) {
      const row = el('span', 'chips');
      chips.forEach(function (chip) { row.appendChild(el('span', 'chip chip-' + chip.kind, chip.text)); });
      card.appendChild(row);
    }
    card.addEventListener('click', onTap);
    return card;
  }

  function buildPartsPanel(slot) {
    panelHead(SLOT_TITLES[slot], 'Tap to fit');
    const row = el('div', 'card-row');
    const cards = PART_LISTS[slot].map(function (part) {
      const card = makeCard(part,
        function (svg) { SF.drawPart(svg, slot, part.id, design); },
        function () { fitPart(slot, part.id); });
      row.appendChild(card);
      return { id: part.id, card: card };
    });
    ui.panel.appendChild(row);

    refreshPanel = function () {
      cards.forEach(function (item) { setPicked(item.card, design.parts[slot] === item.id); });
    };

    // Show the fitted part without scrolling the page.
    const fittedCard = cards.find(function (item) { return item.id === design.parts[slot]; });
    if (fittedCard) row.scrollLeft = Math.max(0, fittedCard.card.offsetLeft - 8);
  }

  function fitPart(slot, id) {
    if (!findPart(PART_LISTS[slot], id) || design.parts[slot] === id) return;
    design.parts[slot] = id;
    changed();
  }

  function buildGearPanel() {
    const note = panelHead('Gear', '');
    const grid = el('div', 'card-grid');
    const cards = P.gear.map(function (item) {
      const card = makeCard(item,
        function (svg) { SF.drawGear(svg, item.id, design); },
        function () { toggleGear(item.id); });
      grid.appendChild(card);
      return { id: item.id, card: card };
    });
    ui.panel.appendChild(grid);

    refreshPanel = function () {
      note.textContent = 'Slots used ' + design.gear.length + ' / ' + MAX_GEAR;
      cards.forEach(function (item) { setPicked(item.card, design.gear.indexOf(item.id) !== -1); });
    };
  }

  function toggleGear(id) {
    if (!findPart(P.gear, id)) return;
    const index = design.gear.indexOf(id);
    if (index !== -1) {
      design.gear.splice(index, 1);
    } else if (design.gear.length >= MAX_GEAR) {
      showToast('Both gear slots are full', 'bad');
      return;
    } else {
      design.gear.push(id);
    }
    changed();
  }

  // a row of colour swatches driven by get/set functions
  function swatchRow(title, list, get, set, isGlow) {
    ui.panel.appendChild(el('h3', 'panel-sub', title));
    const wrap = el('div', 'swatches');
    const buttons = list.map(function (colour) {
      const btn = el('button', 'swatch');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', 'false');
      const dot = el('span', 'swatch-dot');
      dot.style.backgroundColor = colour.hex;
      if (isGlow) dot.style.boxShadow = '0 0 14px 2px ' + colour.hex;
      btn.appendChild(dot);
      btn.appendChild(el('span', 'swatch-name', colour.name));
      btn.addEventListener('click', function () {
        if (get() === colour.hex) return;
        set(colour.hex);
        changed();
      });
      wrap.appendChild(btn);
      return { hex: colour.hex, btn: btn };
    });
    ui.panel.appendChild(wrap);
    return function () {
      const now = get();
      buttons.forEach(function (item) { setPicked(item.btn, now === item.hex); });
    };
  }

  /* ---------- Skills tab: a 2-slot loadout (markup contract from the Designer) ---------- */

  let skillSlot = 0;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function skillIcon(iconId) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'skill-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#' + iconId);
    svg.appendChild(use);
    return svg;
  }

  function buildSkillsPanel() {
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', 'Skills'));
    head.appendChild(el('p', 'panel-note', 'Pick 2 for the fight'));
    ui.panel.appendChild(head);
    const all = P.skills || [];
    const find = function (id) { return all.find(function (k) { return k.id === id; }) || null; };

    const loadout = el('div', 'loadout');
    const slots = [0, 1].map(function (i) {
      const b = el('button', 'loadout-slot');
      b.type = 'button';
      b.setAttribute('data-slot', String(i));
      b.addEventListener('click', function () { skillSlot = i; refreshPanel(); });
      const num = el('span', 'loadout-num', String(i + 1));
      const ring = el('span', 'loadout-ring');
      const name = el('span', 'loadout-name');
      const meta = el('span', 'loadout-meta');
      b.appendChild(num); b.appendChild(ring); b.appendChild(name); b.appendChild(meta);
      loadout.appendChild(b);
      return { btn: b, ring: ring, name: name, meta: meta };
    });
    ui.panel.appendChild(loadout);

    ui.panel.appendChild(el('h3', 'panel-sub', 'Skill bay'));
    const list = el('div', 'skill-list');
    const cards = all.map(function (sk) {
      const c = el('button', 'skill-card');
      c.type = 'button';
      const ic = el('span', 'skill-card-icon');
      ic.appendChild(skillIcon(sk.icon));
      const text = el('span', 'skill-card-text');
      text.appendChild(el('span', 'skill-card-name', sk.name));
      text.appendChild(el('span', 'skill-card-blurb', sk.blurb));
      const chips = el('span', 'chips');
      chips.appendChild(el('span', 'chip', 'Cooldown ' + sk.cooldown_s + ' s'));
      chips.appendChild(el('span', 'chip', 'Energy ' + sk.energy));
      if (sk.chip) chips.appendChild(el('span', 'chip chip-up', sk.chip));
      text.appendChild(chips);
      const badge = el('span', 'skill-card-badge');
      c.appendChild(ic); c.appendChild(text); c.appendChild(badge);
      if (sk.locked) {
        c.disabled = true;
        c.classList.add('is-locked');
      } else {
        c.addEventListener('click', function () {
          const cur = design.skills.slice();
          const at = cur.indexOf(sk.id);
          if (at === skillSlot) cur[skillSlot] = undefined;            // tap again: empty the slot
          else {
            if (at !== -1) cur[at] = cur[skillSlot];                    // already in the other slot: swap
            cur[skillSlot] = sk.id;
          }
          design.skills = cur.filter(function (id) { return !!id; });
          if (skillSlot === 0 && design.skills.length === 1 && at !== 0) skillSlot = 1;
          changed();
        });
      }
      list.appendChild(c);
      return { sk: sk, btn: c, badge: badge };
    });
    ui.panel.appendChild(list);

    refreshPanel = function () {
      slots.forEach(function (s2, i) {
        const sk = find(design.skills[i]);
        s2.btn.classList.toggle('is-active', i === skillSlot);
        s2.btn.classList.toggle('is-empty', !sk);
        s2.btn.setAttribute('aria-pressed', i === skillSlot ? 'true' : 'false');
        while (s2.ring.firstChild) s2.ring.removeChild(s2.ring.firstChild);
        if (sk) s2.ring.appendChild(skillIcon(sk.icon));
        s2.name.textContent = sk ? sk.name : 'Empty slot';
        s2.meta.textContent = sk ? 'Cooldown ' + sk.cooldown_s + ' s · Energy ' + sk.energy : 'Pick a skill below';
      });
      cards.forEach(function (c) {
        const at = design.skills.indexOf(c.sk.id);
        c.btn.classList.toggle('is-picked', at !== -1);
        c.btn.setAttribute('aria-pressed', at !== -1 ? 'true' : 'false');
        c.badge.textContent = c.sk.locked ? 'Locked' : (at !== -1 ? 'Slot ' + (at + 1) : '');
      });
    };
  }

  let paintTarget = 'all';

  function buildPaintPanel() {
    panelHead('Paint', 'Paint and finish per part');
    // which part to paint: the whole robot, or one part
    ui.panel.appendChild(el('h3', 'panel-sub', 'Paint which part'));
    const targets = el('div', 'chip-row paint-targets');
    const targetBtns = [['all', 'Whole robot'], ['head', 'Head'], ['body', 'Body'], ['arms', 'Arms'], ['legs', 'Legs']].map(function (t) {
      const b = el('button', 'chip', t[1]);
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { paintTarget = t[0]; refreshPanel(); });
      targets.appendChild(b);
      return { id: t[0], btn: b };
    });
    ui.panel.appendChild(targets);

    function part() { return design.look.parts[paintTarget] || {}; }
    function setPart(key, hex) {
      const cur = Object.assign({}, design.look.parts[paintTarget] || {});
      cur[key] = hex;
      design.look.parts[paintTarget] = cur;
    }
    const refreshMain = swatchRow('Main colour', P.paints,
      function () { return paintTarget === 'all' ? design.paint.main : (part().main || design.paint.main); },
      function (hex) {
        if (paintTarget === 'all') {
          design.paint.main = hex;
          LOOK_SLOTS.forEach(function (s) { if (design.look.parts[s]) delete design.look.parts[s].main; });
        } else setPart('main', hex);
      }, false);
    const refreshTrim = swatchRow('Trim', P.trims || [],
      function () { return paintTarget === 'all' ? design.look.trim : (part().trim || design.look.trim); },
      function (hex) {
        if (paintTarget === 'all') {
          design.look.trim = hex;
          LOOK_SLOTS.forEach(function (s) { if (design.look.parts[s]) delete design.look.parts[s].trim; });
        } else setPart('trim', hex);
      }, false);
    const refreshGlow = swatchRow('LED glow (whole robot)', P.glows,
      function () { return design.paint.glow; }, function (hex) { design.paint.glow = hex; }, true);

    // wear: how used it looks
    ui.panel.appendChild(el('h3', 'panel-sub', 'Wear'));
    const wears = el('div', 'chip-row wear-row');
    const wearBtns = (P.wears || []).map(function (w) {
      const b = el('button', 'chip', w.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () {
        if (design.look.wear === w.id) return;
        design.look.wear = w.id;
        changed();
      });
      wears.appendChild(b);
      return { id: w.id, btn: b };
    });
    ui.panel.appendChild(wears);

    refreshPanel = function () {
      targetBtns.forEach(function (t) { setPicked(t.btn, t.id === paintTarget); });
      refreshMain();
      refreshTrim();
      refreshGlow();
      wearBtns.forEach(function (w) { setPicked(w.btn, w.id === design.look.wear); });
    };
  }

  function buildTunePanel() {
    panelHead('Tune', 'Like a car');
    const readout = el('div', 'readout');
    const massOut = el('span', 'readout-value');
    const drawOut = el('span', 'readout-value');
    [['Mass', massOut], ['Power draw', drawOut]].forEach(function (pair) {
      const cell = el('div', 'readout-cell');
      cell.appendChild(el('span', 'readout-label', pair[0]));
      cell.appendChild(pair[1]);
      readout.appendChild(cell);
    });
    ui.panel.appendChild(readout);

    const rows = TUNE.map(function (t) {
      const row = el('div', 'tune-row');
      const top = el('div', 'tune-top');
      const label = el('label', 'tune-name', t.label);
      label.htmlFor = 'tune-' + t.key;
      const value = el('span', 'tune-value');
      top.appendChild(label);
      top.appendChild(value);
      row.appendChild(top);

      const input = el('input', 'range');
      input.type = 'range';
      input.id = 'tune-' + t.key;
      input.min = String(t.min);
      input.max = String(t.max);
      input.step = '1';
      input.value = String(design.tune[t.key]);
      input.addEventListener('input', function () {
        const v = parseInt(input.value, 10);
        if (!Number.isInteger(v) || v < t.min || v > t.max || v === design.tune[t.key]) return;
        design.tune[t.key] = v;
        changed();
      });
      row.appendChild(input);

      const ends = el('div', 'tune-ends');
      ends.appendChild(el('span', '', t.ends[0]));
      ends.appendChild(el('span', '', t.ends[1]));
      row.appendChild(ends);
      row.appendChild(el('p', 'tune-hint', t.hint));
      ui.panel.appendChild(row);
      return { t: t, input: input, value: value };
    });

    refreshPanel = function (result) {
      const totals = result.totals;
      massOut.textContent = fmtKg(totals.mass_kg) + ' kg';
      drawOut.textContent = fmtInt(totals.power_draw_w) + ' W of ' + fmtInt(totals.power_budget_w) + ' W';
      drawOut.classList.toggle('is-bad', totals.power_draw_w > totals.power_budget_w);
      massOut.classList.toggle('is-bad', totals.class === 'over_limit');
      rows.forEach(function (r) {
        const v = design.tune[r.t.key];
        r.value.textContent = r.t.show(v);
        r.input.setAttribute('aria-valuetext', r.t.show(v));
      });
    };
  }

  function specRow(list, label, value) {
    list.appendChild(el('dt', '', label));
    list.appendChild(el('dd', '', value));
  }

  function partNumbers(part) {
    const kg = fmtKg(part.mass_kg) + ' kg';
    if (part.slot === 'body') {
      return kg + ' · ' + fmtInt(part.battery_wh) + ' Wh · ' + fmtInt(part.budget_w) + ' W budget · ' + part.size_cm[1] + ' cm tall';
    }
    let text = kg + ' · ' + fmtInt(part.power_w) + ' W';
    if (part.slot === 'head') text += ' · ' + part.size_cm[1] + ' cm tall';
    if (part.slot === 'arms') text += ' · ' + part.length_cm + ' cm reach';
    if (part.slot === 'legs') text += ' · ' + part.height_cm + ' cm tall';
    if (part.battery_wh && part.slot === 'gear') text += ' · +' + fmtInt(part.battery_wh) + ' Wh';
    return text;
  }

  function fittedItem(list, label, name, numbers, blurb) {
    const item = el('li', 'fitted-item');
    item.appendChild(el('span', 'fitted-slot', label));
    item.appendChild(el('span', 'fitted-name', name));
    if (numbers) item.appendChild(el('span', 'fitted-numbers', numbers));
    if (blurb) item.appendChild(el('span', 'fitted-blurb', blurb));
    list.appendChild(item);
  }

  function buildSpecsPanel() {
    panelHead('Spec Sheet', 'Worked out live');
    const wrap = el('div', 'specs');
    ui.panel.appendChild(wrap);

    refreshPanel = function (result) {
      const t = result.totals;
      clear(wrap);

      const sheet = el('dl', 'spec-list');
      specRow(sheet, 'Mass', fmtKg(t.mass_kg) + ' kg');
      specRow(sheet, 'Height', t.height_cm + ' cm');
      specRow(sheet, 'Power draw', fmtInt(t.power_draw_w) + ' W of ' + fmtInt(t.power_budget_w) + ' W');
      specRow(sheet, 'Battery', fmtInt(t.battery_wh) + ' Wh');
      specRow(sheet, 'Runtime', t.runtime_min + ' min');
      specRow(sheet, 'Class', CLASS_LABELS[t.class]);
      wrap.appendChild(sheet);

      wrap.appendChild(el('h3', 'panel-sub', 'Fitted parts'));
      const list = el('ul', 'fitted-list');
      PART_SLOTS.forEach(function (slot) {
        const part = findPart(PART_LISTS[slot], design.parts[slot]);
        fittedItem(list, SLOT_TITLES[slot].replace(' (pair)', ''), part.name, partNumbers(part), part.blurb);
      });
      for (let i = 0; i < MAX_GEAR; i++) {
        const item = findPart(P.gear, design.gear[i]);
        if (item) fittedItem(list, 'Gear ' + (i + 1), item.name, partNumbers(item), item.special ? 'Special: ' + item.special : item.blurb);
        else fittedItem(list, 'Gear ' + (i + 1), 'Empty', '', '');
      }
      const extra = (design.tune.plating_mm - 6) * 1.5;
      fittedItem(list, 'Plating', design.tune.plating_mm + ' mm steel',
        (extra > 0 ? '+' : extra < 0 ? '−' : '±') + fmtKg(Math.abs(extra)) + ' kg vs 6 mm', '');
      fittedItem(list, 'Tune', 'Motor ' + signed(design.tune.motor) + ' · Gear ratio ' + signed(design.tune.gearRatio) +
        ' · Stance ' + signed(design.tune.stance), '', '');
      const paint = findColour(P.paints, design.paint.main);
      const glow = findColour(P.glows, design.paint.glow);
      fittedItem(list, 'Paint', paint.name + ' · ' + glow.name + ' glow', '', '');
      wrap.appendChild(list);
    };
  }

  /* ---------- name and number ---------- */

  function onNameInput() {
    const raw = ui.nameInput.value;
    const clean = raw.replace(NAME_BAD_CHARS, '').slice(0, 16);
    if (clean !== raw) {
      ui.nameInput.value = clean;
      showToast('Names use letters, numbers, spaces and - \' . only', 'bad');
    }
    const name = cleanName(clean);
    if (name && name !== design.name) {
      design.name = name;
      changed();
    }
  }

  function onNumberInput() {
    // Whole numbers only: anything after a dot or comma is dropped ("7.9" becomes 7).
    const raw = ui.numberInput.value;
    const clean = raw.split(/[.,]/)[0].replace(/[^0-9]/g, '').slice(0, 2);
    if (clean !== raw) ui.numberInput.value = clean;
    if (clean === '') return;
    const n = parseInt(clean, 10);
    if (Number.isInteger(n) && n >= 0 && n <= 99 && n !== design.number) {
      design.number = n;
      changed();
    }
  }

  /* ---------- wiring ---------- */

  function bind() {
    ui.slots.forEach(function (btn, i) {
      btn.addEventListener('click', function () { switchSlot(i); });
    });
    ui.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { selectTab(tab.getAttribute('data-tab')); });
    });

    ui.nameInput.addEventListener('input', onNameInput);
    ui.numberInput.addEventListener('input', onNumberInput);
    [ui.nameInput, ui.numberInput].forEach(function (input) {
      input.addEventListener('blur', syncInputs);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') input.blur();
      });
    });

    ui.saveBtn.addEventListener('click', function () {
      syncInputs();
      if (saveNow()) showToast('Saved ✓', 'ok');
      else showToast('Could not save: this browser is blocking storage', 'bad');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushSave();
    });
    window.addEventListener('pagehide', flushSave);
  }

  function init() {
    const loaded = readStore();
    store = loaded.store;
    if (loaded.fresh) writeStore();
    bind();
    loadSlot(store.active);
    selectTab('head');
  }

  init();
})();
