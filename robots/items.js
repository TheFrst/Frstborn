/*
 * Frstborn: parts as items (data model only; nothing is bought, sold or traded yet).
 * Owner, 2026-11-29: a marketplace and token may come later. Real money, prices, age and legal rules, app-store rules
 * and cash-out are the owner's decision with an adult advisor; player-to-player trading needs accounts and a backend
 * (owner + Director of Data). This file only fixes the shape of an item so the garage, a future shop and saves agree.
 *
 * item = {
 *   format: 'frstborn-item', version: 1,
 *   id:        string, unique per item (local for now)
 *   partId:    catalogue id from parts.js (e.g. 'piston_arms')
 *   slot:      'head' | 'body' | 'arms' | 'legs' | 'gear'
 *   owner:     'local' for now; a player id once accounts exist
 *   condition: 0..100 (100 = factory new); fights wear it down later
 *   specs:     a copy of the catalogue numbers when the item was made (mass_kg, power_w, size, bonus)
 *   finish:    { main, trim } colours chosen in the garage (optional)
 *   priceBolts: null (not for sale) or a whole number of Bolts (the in-game currency; no real money)
 *   listed:    false (true only once a shop exists)
 *   history:   [{ at: ISO date, event: 'made' | 'fitted' | 'removed' }]
 * }
 */
window.SF = window.SF || {};

window.SF.items = (function () {
  'use strict';

  let counter = 0;

  function catalogue() { return window.SF.PARTS || {}; }

  function findPart(partId) {
    const P = catalogue();
    const lists = [P.heads, P.bodies, P.arms, P.legs, P.gear];
    for (let i = 0; i < lists.length; i++) {
      const hit = (lists[i] || []).find(function (p) { return p.id === partId; });
      if (hit) return hit;
    }
    return null;
  }

  function make(partId, finish) {
    const part = findPart(partId);
    if (!part) return null;
    counter += 1;
    return {
      format: 'frstborn-item', version: 1,
      id: 'local-' + Date.now().toString(36) + '-' + counter,
      partId: part.id,
      slot: part.slot,
      owner: 'local',
      condition: 100,
      specs: {
        mass_kg: part.mass_kg, power_w: part.power_w,
        size_cm: part.size_cm ? part.size_cm.slice() : null,
        length_cm: part.length_cm || null, height_cm: part.height_cm || null,
        bonus: Object.assign({}, part.bonus || {})
      },
      finish: finish && typeof finish === 'object' ? { main: finish.main || null, trim: finish.trim || null } : null,
      priceBolts: null,
      listed: false,
      history: [{ at: new Date().toISOString(), event: 'made' }]
    };
  }

  // Checks an item read back from storage or a file; returns a clean copy or null.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || raw.format !== 'frstborn-item' || raw.version !== 1) return null;
    const part = findPart(raw.partId);
    if (!part) return null;
    const item = make(part.id, null);
    if (typeof raw.id === 'string' && /^[a-z0-9-]{1,40}$/.test(raw.id)) item.id = raw.id;
    if (Number.isInteger(raw.condition) && raw.condition >= 0 && raw.condition <= 100) item.condition = raw.condition;
    if (Number.isInteger(raw.priceBolts) && raw.priceBolts >= 0 && raw.priceBolts <= 1000000) item.priceBolts = raw.priceBolts;
    item.listed = false;                                      // no shop yet: nothing can be listed
    return item;
  }

  return { make: make, clean: clean };
})();
