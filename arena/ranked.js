/*
 * FightTgthr arena: tiers and the arena's own save (key "fighttgthr-v1").
 * Plain functions with no page code, so the rank rules can move to a server later.
 * Step C adds the ranked rules (stars, guard, seasons) on top of this.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  const SAVE_KEY = 'fighttgthr-v1';
  const MAX_SEASONS_KEPT = 200;

  const TIERS = [
    { id: 'rivet', name: 'Rivet', divisions: 3, stars: 3, ai: 1 },
    { id: 'bolt', name: 'Bolt', divisions: 3, stars: 3, ai: 2 },
    { id: 'gear', name: 'Gear', divisions: 3, stars: 4, ai: 2 },
    { id: 'piston', name: 'Piston', divisions: 3, stars: 4, ai: 3 },
    { id: 'turbine', name: 'Turbine', divisions: 3, stars: 5, ai: 4 },
    { id: 'titan', name: 'Titan', divisions: 3, stars: 5, ai: 5 },
    { id: 'legend', name: 'Legend', divisions: 0, stars: 0, ai: 5 }
  ];
  const NUMERALS = { 1: 'I', 2: 'II', 3: 'III' };

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function whole(v, min, max) {
    return Number.isInteger(v) && v >= min && (max === undefined || v <= max);
  }

  function tierById(id) {
    for (let i = 0; i < TIERS.length; i++) {
      if (TIERS[i].id === id) return TIERS[i];
    }
    return null;
  }

  function freshSave() {
    return {
      version: 1,
      sound: false,
      rank: { season: 1, tier: 'rivet', division: 3, stars: 0, legendPoints: 0, guard: 0, streak: 0 },
      record: { wins: 0, losses: 0, draws: 0, kos: 0, bestTier: 'rivet', seasons: [] }
    };
  }

  // Returns a clean copy, or null if any field is broken.
  function checkSave(raw) {
    if (!isObj(raw) || raw.version !== 1 || typeof raw.sound !== 'boolean') return null;
    const r = raw.rank;
    const c = raw.record;
    if (!isObj(r) || !isObj(c)) return null;

    const tier = tierById(r.tier);
    if (!tier || !whole(r.season, 1) || !whole(r.division, 1, 3) || !whole(r.stars, 0, tier.stars)) return null;
    if (!whole(r.legendPoints, 0) || !whole(r.guard, 0, 100) || !whole(r.streak, 0)) return null;

    if (!whole(c.wins, 0) || !whole(c.losses, 0) || !whole(c.draws, 0) || !whole(c.kos, 0)) return null;
    if (!tierById(c.bestTier) || !Array.isArray(c.seasons) || c.seasons.length > MAX_SEASONS_KEPT) return null;
    const seasons = [];
    for (let i = 0; i < c.seasons.length; i++) {
      const s = c.seasons[i];
      if (!isObj(s) || !whole(s.season, 1) || !tierById(s.bestTier)) return null;
      seasons.push({ season: s.season, bestTier: s.bestTier });
    }

    return {
      version: 1,
      sound: raw.sound,
      rank: {
        season: r.season, tier: r.tier, division: r.division, stars: r.stars,
        legendPoints: r.legendPoints, guard: r.guard, streak: r.streak
      },
      record: { wins: c.wins, losses: c.losses, draws: c.draws, kos: c.kos, bestTier: c.bestTier, seasons: seasons }
    };
  }

  function loadSave() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(SAVE_KEY);
    } catch (e) {
      raw = null;
    }
    if (typeof raw === 'string') {
      try {
        const clean = checkSave(JSON.parse(raw));
        if (clean) return clean;
      } catch (e) {
        // broken JSON: start fresh below
      }
    }
    return freshSave();
  }

  function writeSave(save) {
    const clean = checkSave(save);
    if (!clean) return false;
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(clean));
      return true;
    } catch (e) {
      return false;
    }
  }

  // outcome: 'win' | 'loss' | 'draw'. Returns a new save; the old one is not changed.
  function addToRecord(save, outcome, byKo) {
    const next = checkSave(save) || freshSave();
    if (outcome === 'win') {
      next.record.wins += 1;
      if (byKo) next.record.kos += 1;
    } else if (outcome === 'loss') {
      next.record.losses += 1;
    } else {
      next.record.draws += 1;
    }
    return next;
  }

  function label(rank) {
    const tier = tierById(rank.tier) || TIERS[0];
    return tier.divisions ? tier.name + ' ' + NUMERALS[rank.division] : tier.name;
  }

  // For drawing: { filled, total } stars, or legend points for Legend.
  function progress(rank) {
    const tier = tierById(rank.tier) || TIERS[0];
    if (!tier.divisions) return { legend: true, points: rank.legendPoints };
    return { legend: false, filled: Math.min(rank.stars, tier.stars), total: tier.stars };
  }

  arena.ranked = {
    SAVE_KEY: SAVE_KEY,
    TIERS: TIERS,
    NUMERALS: NUMERALS,
    tierById: tierById,
    freshSave: freshSave,
    checkSave: checkSave,
    loadSave: loadSave,
    writeSave: writeSave,
    addToRecord: addToRecord,
    label: label,
    progress: progress
  };
})();
