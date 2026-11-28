/*
 * Steel Fighters home screen: shows the player's current Steel Fighter and the two menu buttons.
 * It only READS the garage's saved data (same key and checks as garage.js) and never writes it.
 * If the garage's design rules change, change readDesign() here too.
 */
(function () {
  'use strict';

  const SF = window.SF;
  const P = SF.PARTS;
  const NS = 'http://www.w3.org/2000/svg';
  const STORE_KEY = 'frstborn-robots-v1';
  const NAME_RE = /^[A-Za-z0-9 '.\-]{1,16}$/;
  const PART_LISTS = { head: P.heads, body: P.bodies, arms: P.arms, legs: P.legs };
  const TUNE_RANGES = { motor: [-2, 2], gearRatio: [-2, 2], plating_mm: [3, 20], stance: [-2, 2] };
  const CLASS_LABELS = { lightweight: 'Lightweight', middleweight: 'Middleweight', heavyweight: 'Heavyweight', over_limit: 'Over limit' };

  function $(id) { return document.getElementById(id); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function has(list, key, value) { return list.some(function (item) { return item[key] === value; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function starterDesign() {
    return {
      format: 'frstborn-robot', version: 1, name: 'Sparky', number: 7,
      parts: { head: 'optic_dome', body: 'barrel_frame', arms: 'spring_arms', legs: 'stride_legs' },
      tune: { motor: 0, gearRatio: 0, plating_mm: 6, stance: 0 },
      gear: [],
      paint: { main: '#ff7a1a', glow: '#2ee6c5' }
    };
  }

  // Every field is checked; anything that fails keeps the starter value. Saved data is never trusted as-is.
  function cleanDesign(raw) {
    if (!isObj(raw) || raw.format !== 'frstborn-robot' || raw.version !== 1) return null;
    const d = starterDesign();
    if (typeof raw.name === 'string' && NAME_RE.test(raw.name.trim())) d.name = raw.name.trim();
    if (Number.isInteger(raw.number) && raw.number >= 0 && raw.number <= 99) d.number = raw.number;
    if (isObj(raw.parts)) {
      Object.keys(PART_LISTS).forEach(function (slot) {
        if (typeof raw.parts[slot] === 'string' && has(PART_LISTS[slot], 'id', raw.parts[slot])) d.parts[slot] = raw.parts[slot];
      });
    }
    if (isObj(raw.tune)) {
      Object.keys(TUNE_RANGES).forEach(function (key) {
        const v = raw.tune[key];
        if (Number.isInteger(v) && v >= TUNE_RANGES[key][0] && v <= TUNE_RANGES[key][1]) d.tune[key] = v;
      });
    }
    const gear = raw.gear;
    if (Array.isArray(gear) && gear.length <= 2 && new Set(gear).size === gear.length &&
        gear.every(function (id) { return typeof id === 'string' && has(P.gear, 'id', id); })) {
      d.gear = gear.slice();
    }
    if (isObj(raw.paint)) {
      if (has(P.paints, 'hex', raw.paint.main)) d.paint.main = raw.paint.main;
      if (has(P.glows, 'hex', raw.paint.glow)) d.paint.glow = raw.paint.glow;
    }
    return d;
  }

  // The Steel Fighter in the active garage slot, or the starter build when nothing valid is saved.
  function readDesign() {
    let data = null;
    try {
      data = JSON.parse(window.localStorage.getItem(STORE_KEY));
    } catch (e) {
      data = null;
    }
    if (isObj(data) && data.version === 1 && Array.isArray(data.slots)) {
      const active = Number.isInteger(data.active) && data.active >= 0 && data.active < 3 ? data.active : 0;
      const order = [active, 0, 1, 2];
      for (let i = 0; i < order.length; i++) {
        const d = cleanDesign(data.slots[order[i]]);
        if (d) return d;
      }
    }
    return starterDesign();
  }

  function drawBadge(svg, design) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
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

  function render() {
    const design = readDesign();
    const totals = SF.calc(design).totals;
    const robot = $('robot-view');
    SF.drawRobot(robot, design);
    robot.setAttribute('aria-label', 'Steel Fighter ' + design.name + ', number ' + pad2(design.number));
    drawBadge($('sf-badge-art'), design);
    $('robot-name').textContent = design.name;
    const kg = Number.isInteger(totals.mass_kg) ? String(totals.mass_kg) : totals.mass_kg.toFixed(1);
    $('robot-meta').textContent = CLASS_LABELS[totals.class] + ' · ' + kg + ' kg · ' + totals.height_cm + ' cm';
  }

  $('play-btn').addEventListener('click', function () {
    $('play-note').textContent = 'The arena isn’t open yet. Head to the garage.';
  });

  // Coming back from the garage (also from the back/forward cache) shows the latest saved build.
  window.addEventListener('pageshow', render);
})();
