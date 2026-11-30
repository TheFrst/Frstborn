/*
 * FightTgthr arena: the lobby and every screen around the fight.
 * Player text (robot names) only reaches the page through textContent or attributes.
 */
(function () {
  'use strict';

  const SF = window.SF;
  const arena = SF.arena;
  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#1b1f2a';

  const CLASS_LABELS = { lightweight: 'Lightweight', middleweight: 'Middleweight', heavyweight: 'Heavyweight', over_limit: 'Over limit' };
  const STAT_KEYS = ['power', 'armour', 'speed', 'energy'];
  const STAT_LABELS = { power: 'Power', armour: 'Armour', speed: 'Speed', energy: 'Energy' };
  const TIER_COLOURS = {
    rivet: '#c9824e', bolt: '#a7b0c2', gear: '#f2c230', piston: '#2ee6c5',
    turbine: '#5c8fd6', titan: '#b18cff', legend: '#ff7a1a'
  };
  const TOAST_MS = 2200;

  const state = {
    save: null, fighter: null, codeFighter: null,
    screen: 'lobby', backTo: 'lobby',
    quick: { pick: null, level: 1 },
    lastFight: null
  };

  /* ---------- helpers ---------- */

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgEl(parent, tag, attrs) {
    const node = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(node);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function kg(n) { return (Number.isInteger(n) ? String(n) : n.toFixed(1)) + ' kg'; }
  function f1(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  let toastTimer = 0;
  function toast(text, kind) {
    const t = $('toast');
    t.textContent = text;
    t.className = 'toast' + (kind === 'bad' ? ' is-bad' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, TOAST_MS);
  }

  function newSeed() {
    return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  }

  /* ---------- art: rank badges and stars ---------- */

  function hexPoints(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 90);
      pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }

  function starPoints(cx, cy, outer, inner) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? inner : outer;
      const a = Math.PI / 5 * i - Math.PI / 2;
      pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }

  // Our own tier art: a hex plate with a machine-part icon for each tier.
  function drawBadge(svg, tierId) {
    clear(svg);
    const colour = TIER_COLOURS[tierId] || TIER_COLOURS.rivet;
    const g = svgEl(svg, 'g', { stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    svgEl(g, 'polygon', { points: hexPoints(32, 32, 29), fill: colour });
    svgEl(g, 'polygon', { points: hexPoints(32, 32, 21), fill: '#161a22' });
    const icon = svgEl(g, 'g', { fill: colour });
    switch (tierId) {
      case 'bolt':
        svgEl(icon, 'polygon', { points: hexPoints(32, 32, 11) });
        svgEl(icon, 'circle', { cx: 32, cy: 32, r: 4.5, fill: '#161a22' });
        break;
      case 'gear': {
        const pts = [];
        for (let i = 0; i < 8; i++) {
          const a = Math.PI / 4 * i;
          [[9, -0.3], [13, -0.17], [13, 0.17], [9, 0.3]].forEach(function (p) {
            pts.push((32 + Math.cos(a + p[1]) * p[0]).toFixed(2) + ',' + (32 + Math.sin(a + p[1]) * p[0]).toFixed(2));
          });
        }
        svgEl(icon, 'polygon', { points: pts.join(' ') });
        svgEl(icon, 'circle', { cx: 32, cy: 32, r: 4, fill: '#161a22' });
        break;
      }
      case 'piston':
        svgEl(icon, 'rect', { x: 25, y: 19, width: 14, height: 16, rx: 2 });
        svgEl(icon, 'rect', { x: 29.5, y: 35, width: 5, height: 11, rx: 1.5 });
        break;
      case 'turbine':
        [0, 120, 240].forEach(function (a) {
          svgEl(icon, 'ellipse', { cx: 32, cy: 24, rx: 5, ry: 8.5, transform: 'rotate(' + a + ' 32 32)' });
        });
        svgEl(icon, 'circle', { cx: 32, cy: 32, r: 3.5, fill: '#161a22' });
        break;
      case 'titan':
        svgEl(icon, 'polygon', { points: '20,40 22,24 28,31 32,21 36,31 42,24 44,40' });
        break;
      case 'legend':
        svgEl(icon, 'polygon', { points: starPoints(32, 33, 13, 5.5) });
        break;
      default: // rivet
        svgEl(icon, 'circle', { cx: 32, cy: 32, r: 10 });
        svgEl(icon, 'circle', { cx: 29, cy: 29, r: 3, fill: '#ffffff', stroke: 'none', opacity: 0.55 });
    }
  }

  function drawStars(svg, progress, size) {
    clear(svg);
    const s = size || 16;
    if (progress.legend) {
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      return;
    }
    const w = progress.total * (s + 3);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + s);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(s));
    for (let i = 0; i < progress.total; i++) {
      const on = i < progress.filled;
      svgEl(svg, 'polygon', {
        points: starPoints(i * (s + 3) + s / 2, s / 2 + 0.6, s / 2 - 1, s / 4.6),
        fill: on ? '#f2c230' : 'none', stroke: on ? '#f2c230' : '#5d6578', 'stroke-width': 1.6, 'stroke-linejoin': 'round'
      });
    }
  }

  function rankText(rank) {
    const p = arena.ranked.progress(rank);
    return arena.ranked.label(rank) + (p.legend ? ' · ' + p.points + ' LP' : '');
  }

  /* ---------- screens ---------- */

  function show(name) {
    Array.prototype.slice.call(document.querySelectorAll('.screen')).forEach(function (s) {
      s.hidden = s.getAttribute('data-screen') !== name;
    });
    state.screen = name;
    window.scrollTo(0, 0);
  }

  function go(name) {
    if (name === 'code') state.backTo = state.screen === 'quick' ? 'quick' : 'classic';
    if (name === 'lobby') renderLobby();
    if (name === 'quick') renderQuick();
    if (name === 'ranked') renderRanked();
    if (name === 'record') renderRecord();
    if (name === 'code') renderCode();
    show(name);
  }

  /* ---------- lobby ---------- */

  function renderLobby() {
    const f = state.fighter;
    SF.drawRobot($('lobby-robot'), f.design);
    $('lobby-robot').setAttribute('aria-label', 'Your Steel Fighter ' + f.design.name);
    $('lobby-name').textContent = f.design.name;
    $('lobby-number').textContent = 'No. ' + pad2(f.design.number);
    $('lobby-class').textContent = CLASS_LABELS[f.totals.class] + ' · ' + kg(f.totals.mass_kg);

    const rank = state.save.rank;
    drawBadge($('lobby-rank-badge'), rank.tier);
    $('lobby-rank-label').textContent = rankText(rank);
    drawStars($('lobby-rank-stars'), arena.ranked.progress(rank), 14);
    $('ranked-sub').textContent = rankText(rank);
    drawStars($('ranked-stars'), arena.ranked.progress(rank), 13);

    const notice = $('lobby-notice');
    notice.hidden = !f.notice;
    notice.classList.toggle('notice-bad', f.notice === 'weighin');
    $('lobby-notice-text').textContent = f.message || '';

    const on = state.save.sound;
    const btn = $('btn-sound');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('is-on', on);
    $('sound-label').textContent = on ? 'Sound on' : 'Sound off';
  }

  /* ---------- robot cards (picker and weigh-in) ---------- */

  function statBars(parent, stats) {
    const list = el('div', 'stat-bars');
    STAT_KEYS.forEach(function (key) {
      const row = el('div', 'stat-row');
      row.setAttribute('role', 'img');
      row.setAttribute('aria-label', STAT_LABELS[key] + ' ' + stats[key] + ' of 5');
      row.appendChild(el('span', 'stat-name', STAT_LABELS[key]));
      const pips = el('span', 'pips');
      for (let i = 0; i < 5; i++) pips.appendChild(el('span', i < stats[key] ? 'pip is-on' : 'pip'));
      row.appendChild(pips);
      list.appendChild(row);
    });
    parent.appendChild(list);
  }

  function robotArt(parent, design, className) {
    const svg = svgEl(parent, 'svg', { class: className, viewBox: '0 0 200 260', 'aria-hidden': 'true', focusable: 'false' });
    SF.drawRobot(svg, design);
    return svg;
  }

  /* ---------- Quick Fight ---------- */

  function opponents() {
    const cls = state.fighter.totals.class;
    const list = arena.roster.byClass(cls).map(function (f) { return { key: 'roster:' + f.id, fighter: f }; });
    if (state.codeFighter && state.codeFighter.totals.class === cls) list.push({ key: 'code', fighter: state.codeFighter });
    return list;
  }

  function currentOpponent() {
    const list = opponents();
    return list.find(function (o) { return o.key === state.quick.pick; }) || list[0] || null;
  }

  function renderQuick() {
    const f = state.fighter;
    const cls = CLASS_LABELS[f.totals.class];
    $('quick-intro').textContent = 'You fight as ' + f.design.name + ' (' + cls + '). Quick Fight opponents are always in your class.';

    const list = opponents();
    if (!list.some(function (o) { return o.key === state.quick.pick; })) state.quick.pick = list.length ? list[0].key : null;
    const box = $('quick-opponents');
    clear(box);
    list.forEach(function (o) {
      const d = o.fighter.design;
      const btn = el('button', 'pick');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', o.key === state.quick.pick ? 'true' : 'false');
      robotArt(btn, d, 'pick-art');
      const text = el('span', 'pick-text');
      text.appendChild(el('span', 'pick-name', d.name));
      text.appendChild(el('span', 'pick-meta', (o.key === 'code' ? 'Fighter Code · ' : '') + 'No. ' + pad2(d.number) + ' · ' + kg(o.fighter.totals.mass_kg)));
      statBars(text, o.fighter.stats);
      btn.appendChild(text);
      btn.addEventListener('click', function () {
        state.quick.pick = o.key;
        renderQuick();
      });
      box.appendChild(btn);
    });

    const note = $('quick-code-note');
    if (state.codeFighter && state.codeFighter.totals.class !== f.totals.class) {
      note.textContent = 'Your Fighter Code robot ' + state.codeFighter.design.name + ' is ' +
        CLASS_LABELS[state.codeFighter.totals.class] + ', so it can\'t fight yours in Quick Fight.';
      note.hidden = false;
    } else {
      note.hidden = true;
    }

    const levels = $('quick-levels');
    clear(levels);
    for (let L = 1; L <= 5; L++) {
      const btn = el('button', 'level');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', L === state.quick.level ? 'true' : 'false');
      btn.appendChild(el('span', 'level-num', String(L)));
      btn.appendChild(el('span', 'level-name', arena.ai.LEVELS[L].name));
      btn.addEventListener('click', function () {
        state.quick.level = L;
        renderQuick();
      });
      levels.appendChild(btn);
    }
    $('quick-go').disabled = !list.length;
  }

  /* ---------- weigh-in ---------- */

  function weighCard(box, fighter, corner) {
    clear(box);
    const d = fighter.design;
    box.appendChild(el('p', 'weigh-corner', corner));
    robotArt(box, d, 'weigh-art');
    box.appendChild(el('p', 'weigh-name', d.name));
    box.appendChild(el('p', 'weigh-meta', 'No. ' + pad2(d.number) + ' · ' + CLASS_LABELS[fighter.totals.class]));
    const facts = el('dl', 'weigh-facts');
    [['Weight', kg(fighter.totals.mass_kg)], ['Height', fighter.totals.height_cm + ' cm']].forEach(function (pair) {
      facts.appendChild(el('dt', '', pair[0]));
      facts.appendChild(el('dd', '', pair[1]));
    });
    box.appendChild(facts);
    statBars(box, fighter.stats);
  }

  function renderWeighIn() {
    const opp = currentOpponent();
    if (!opp) return false;
    weighCard($('weighin-red'), state.fighter, 'Red corner · You');
    weighCard($('weighin-blue'), opp.fighter, 'Blue corner');
    // the 3D ring fetches both robots' models now, so they are in before the bell
    if (arena.stage3d && arena.stage3d.preload) arena.stage3d.preload([state.fighter.design, opp.fighter.design]);
    $('weighin-level').textContent = 'Computer level ' + state.quick.level + ': ' + arena.ai.LEVELS[state.quick.level].name + '. 3 rounds of 60 seconds.';
    return true;
  }

  /* ---------- fights ---------- */

  function playerEntry() {
    const f = state.fighter;
    return { design: f.design, stats: f.stats, control: 'player', name: f.design.name };
  }

  function quickConfig() {
    const opp = currentOpponent();
    if (!opp) return null;
    const f = opp.fighter;
    return {
      mode: 'quick',
      level: state.quick.level,
      red: playerEntry(),
      blue: { design: f.design, stats: f.stats, control: 'ai:' + state.quick.level, name: f.design.name, tag: 'CPU ' + state.quick.level }
    };
  }

  function practiceConfig() {
    const bag = arena.roster.DUMMY;
    return {
      mode: 'practice',
      red: playerEntry(),
      blue: { design: null, stats: bag.stats, control: 'dummy', dummy: true, name: bag.name }
    };
  }

  // Auto Battle: your robot on autopilot (computer level 3) against your Quick Fight pick. Not on your record.
  function autoConfig() {
    const opp = currentOpponent();
    if (!opp) return null;
    const f = opp.fighter;
    const me = playerEntry();
    return {
      mode: 'auto',
      red: { design: me.design, stats: me.stats, control: 'ai:3', name: me.name, tag: 'AUTO' },
      blue: { design: f.design, stats: f.stats, control: 'ai:' + state.quick.level, name: f.design.name, tag: 'CPU ' + state.quick.level }
    };
  }

  function launch(cfg) {
    state.lastFight = cfg;
    arena.fightUI.start({
      mode: cfg.mode, seed: newSeed(), red: cfg.red, blue: cfg.blue,
      onEnd: function (result, finalState) { onFightEnd(cfg, result, finalState); },
      onLeave: function () { go(cfg.mode === 'quick' ? 'quick' : 'classic'); }
    });
  }

  function onFightEnd(cfg, result, st) {
    if (!result) {
      go('lobby');
      return;
    }
    const outcome = result.winner === 'red' ? 'win' : (result.winner === 'blue' ? 'loss' : 'draw');
    if (cfg.mode === 'quick') {
      state.save = arena.ranked.addToRecord(state.save, outcome, result.method === 'ko');
      arena.ranked.writeSave(state.save);
    }
    const title = $('results-title');
    title.textContent = outcome === 'win' ? 'You win!' : (outcome === 'loss' ? 'You lose' : 'Draw');
    title.className = 'results-title results-' + outcome;
    let method = '';
    if (result.method === 'ko') {
      method = (outcome === 'win' ? 'By KO in round ' : 'Knocked out in round ') + result.rounds;
    } else if (result.method === 'points') {
      method = 'On points after ' + result.rounds + ' rounds';
    } else {
      method = 'The judges score it level';
    }
    $('results-method').textContent = method;
    $('results-red-name').textContent = cfg.red.name;
    $('results-blue-name').textContent = cfg.blue.name;
    ['red', 'blue'].forEach(function (side) {
      $('results-' + side + '-points').textContent = f1(result.points[side]);
      $('results-' + side + '-damage').textContent = f1(st[side].damageDealt);
      $('results-' + side + '-kd').textContent = String(result.knockdowns[side]);
      $('results-' + side + '-landed').textContent = st[side].landed + ' of ' + st[side].thrown;
    });
    show('results');
  }

  /* ---------- Fighter Codes ---------- */

  function renderCode() {
    $('code-mine').hidden = true;
    $('code-message').textContent = '';
    $('code-message').className = 'message';
  }

  function copyCode() {
    const code = arena.link.makeCode(state.fighter.design);
    const box = $('code-mine');
    if (!code) {
      toast('Could not make a code for this robot', 'bad');
      return;
    }
    box.value = code;
    box.hidden = false;
    box.focus();
    box.select();
    const fallback = function () { toast('Select the code above and copy it'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(function () { toast('Fighter Code copied'); }, fallback);
    } else {
      fallback();
    }
  }

  function loadCode() {
    const msg = $('code-message');
    const res = arena.link.readCode($('code-input').value);
    if (!res.ok) {
      msg.textContent = res.message;
      msg.className = 'message is-bad';
      return;
    }
    state.codeFighter = res.fighter;
    const f = res.fighter;
    const same = f.totals.class === state.fighter.totals.class;
    msg.textContent = 'Loaded ' + f.design.name + ': ' + CLASS_LABELS[f.totals.class] + ', ' + kg(f.totals.mass_kg) + '. ' +
      (same ? 'Pick it in Quick Fight.' : 'It isn\'t in your class, so it can\'t fight yours in Quick Fight.');
    msg.className = 'message is-ok';
    if (same) state.quick.pick = 'code';
  }

  /* ---------- Ranked preview, Record ---------- */

  function renderRanked() {
    const rank = state.save.rank;
    drawBadge($('ranked-badge'), rank.tier);
    $('ranked-label').textContent = rankText(rank);
    drawStars($('ranked-stars-big'), arena.ranked.progress(rank), 20);
    const list = $('tier-list');
    clear(list);
    arena.ranked.TIERS.forEach(function (tier) {
      const li = el('li', 'tier' + (tier.id === rank.tier ? ' is-current' : ''));
      const badge = svgEl(li, 'svg', { class: 'rank-badge', viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' });
      drawBadge(badge, tier.id);
      const text = el('span', 'tier-text');
      text.appendChild(el('span', 'tier-name', tier.name + (tier.id === rank.tier ? ' (you)' : '')));
      text.appendChild(el('span', 'tier-meta', tier.divisions
        ? 'Divisions III, II, I · ' + tier.stars + ' stars each · computer level ' + tier.ai
        : 'Legend Points, no top · computer level ' + tier.ai));
      li.appendChild(text);
      list.appendChild(li);
    });
  }

  function renderRecord() {
    const r = state.save.record;
    const list = $('record-list');
    clear(list);
    [['Wins', r.wins], ['Losses', r.losses], ['Draws', r.draws], ['KO wins', r.kos],
      ['Best tier', arena.ranked.tierById(r.bestTier).name]].forEach(function (pair) {
      list.appendChild(el('dt', '', pair[0]));
      list.appendChild(el('dd', '', String(pair[1])));
    });
    const seasons = $('record-seasons');
    clear(seasons);
    if (!r.seasons.length) {
      seasons.appendChild(el('li', 'season-empty', 'No finished seasons yet.'));
    } else {
      r.seasons.forEach(function (s) {
        seasons.appendChild(el('li', '', 'Season ' + s.season + ': best tier ' + arena.ranked.tierById(s.bestTier).name));
      });
    }
  }

  /* ---------- wiring ---------- */

  function refreshFighter() {
    state.fighter = arena.link.loadFighter();
    if (arena.fightUI.isActive()) return;
    if (state.screen === 'lobby') renderLobby();
    if (state.screen === 'quick') renderQuick();
  }

  function bind() {
    Array.prototype.slice.call(document.querySelectorAll('[data-go]')).forEach(function (btn) {
      btn.addEventListener('click', function () { go(btn.getAttribute('data-go')); });
    });
    Array.prototype.slice.call(document.querySelectorAll('[data-back]')).forEach(function (btn) {
      btn.addEventListener('click', function () { go(state.backTo); });
    });
    $('btn-classic').addEventListener('click', function () { go('classic'); });
    $('btn-ranked').addEventListener('click', function () { go('ranked'); });
    $('btn-record').addEventListener('click', function () { go('record'); });
    $('btn-howto').addEventListener('click', function () { go('howto'); });
    $('btn-sound').addEventListener('click', function () {
      state.save.sound = !state.save.sound;
      arena.ranked.writeSave(state.save);
      arena.sound.setEnabled(state.save.sound);
      if (state.save.sound) arena.sound.play('bell');
      renderLobby();
    });
    $('btn-practice').addEventListener('click', function () { launch(practiceConfig()); });
    $('btn-auto').addEventListener('click', function () {
      const cfg = autoConfig();
      if (cfg) launch(cfg);
    });
    $('quick-go').addEventListener('click', function () {
      if (renderWeighIn()) show('weighin');
    });
    $('weighin-go').addEventListener('click', function () {
      const cfg = quickConfig();
      if (cfg) launch(cfg);
    });
    $('results-rematch').addEventListener('click', function () {
      if (!state.lastFight) return;
      const m = state.lastFight.mode;
      launch(m === 'quick' ? (quickConfig() || state.lastFight) : m === 'auto' ? (autoConfig() || state.lastFight) : practiceConfig());
    });
    $('code-copy').addEventListener('click', copyCode);
    $('code-load').addEventListener('click', loadCode);

    arena.link.watch(refreshFighter);
    window.addEventListener('storage', function (e) {
      if (e.key !== null && e.key !== arena.ranked.SAVE_KEY) return;
      state.save = arena.ranked.loadSave();
      arena.sound.setEnabled(state.save.sound);
      if (!arena.fightUI.isActive() && state.screen === 'lobby') renderLobby();
    });
  }

  function init() {
    state.save = arena.ranked.loadSave();
    state.fighter = arena.link.loadFighter();
    arena.sound.setEnabled(state.save.sound);
    bind();
    go('lobby');
  }

  init();
})();
