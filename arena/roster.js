/*
 * FightTgthr arena: the computer robots.
 * Nine real garage designs, three per weight class. Every one passes SF.calc(design).check.ok.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};
  const arena = SF.arena = SF.arena || {};

  function build(id, name, number, parts, tune, gear, main, glow) {
    return {
      id: id,
      design: {
        format: 'frstborn-robot', version: 1, name: name, number: number, team: '',
        parts: { head: parts[0], body: parts[1], arms: parts[2], legs: parts[3] },
        tune: {
          motor: tune.motor || 0, gearRatio: tune.gearRatio || 0,
          plating_mm: tune.plating_mm || 6, stance: tune.stance || 0
        },
        gear: gear, paint: { main: main, glow: glow }, decals: ['number', 'bolt'],
        specs: {}, submission: null
      }
    };
  }

  const ROBOTS = [
    // Lightweight (up to 45 kg)
    build('tin_lark', 'Tin Lark', 11, ['optic_dome', 'wasp_frame', 'spring_arms', 'spring_legs'],
      { plating_mm: 5 }, [], '#5c8fd6', '#f4f7ff'),
    build('quickstep', 'Quickstep', 23, ['twin_lens', 'wasp_frame', 'long_reach_arms', 'stride_legs'],
      { plating_mm: 4, gearRatio: 1 }, [], '#2ee6c5', '#ff9a3c'),
    build('spark_mite', 'Spark Mite', 5, ['vent_crown', 'wasp_frame', 'piston_arms', 'spring_legs'],
      { plating_mm: 3, motor: -1 }, [], '#f2c230', '#b18cff'),
    // Middleweight (45 to 70 kg)
    build('copper_fox', 'Copper Fox', 31, ['optic_dome', 'barrel_frame', 'long_reach_arms', 'stride_legs'],
      { stance: -1 }, ['cooling_pack'], '#c2412d', '#ff9a3c'),
    build('hammerhand', 'Hammerhand', 44, ['visor_block', 'forge_frame', 'piston_arms', 'spring_legs'],
      { plating_mm: 8, motor: 1 }, ['steel_knuckle_caps'], '#ff7a1a', '#f4f7ff'),
    build('gridlock', 'Gridlock', 18, ['visor_block', 'barrel_frame', 'spring_arms', 'track_base'],
      { stance: 1 }, ['guard_plate'], '#6aa84f', '#7ee06a'),
    // Heavyweight (70 to 110 kg)
    build('big_anvil', 'Big Anvil', 99, ['visor_block', 'vault_frame', 'heavy_arms', 'stance_legs'],
      { plating_mm: 12, gearRatio: -1 }, ['weighted_gloves'], '#5c8fd6', '#ff9a3c'),
    build('foundry_king', 'Foundry King', 70, ['vent_crown', 'forge_frame', 'heavy_arms', 'stance_legs'],
      { motor: 1 }, ['ram_fist'], '#c2412d', '#f4f7ff'),
    build('mossback', 'Mossback', 62, ['optic_dome', 'vault_frame', 'piston_arms', 'track_base'],
      { plating_mm: 10 }, ['hip_skirt', 'gyro_stabiliser'], '#6aa84f', '#2ee6c5')
  ];

  // The practice bag: no design, fixed middle-of-the-road armour so damage numbers mean something.
  const DUMMY = { name: 'Training Bag', number: 0, stats: { power: 1, armour: 3, speed: 1, energy: 1 } };

  let cache = null;

  function all() {
    if (!cache) {
      cache = ROBOTS.map(function (r) {
        const fighter = arena.link.fighterFrom(r.design, 'roster');
        fighter.id = r.id;
        return fighter;
      }).filter(function (f) { return f.legal; });
    }
    return cache;
  }

  function byClass(cls) {
    return all().filter(function (f) { return f.totals.class === cls; });
  }

  function byId(id) {
    return all().find(function (f) { return f.id === id; }) || null;
  }

  arena.roster = { all: all, byClass: byClass, byId: byId, DUMMY: DUMMY };
})();
