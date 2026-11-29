/*
 * Frstborn robot garage: the parts catalogue (data only).
 * size_cm is [width, height, depth]. Arms and legs are pairs; their numbers are for the pair.
 * bonus keys: power, armour, speed, energy (zeros left out).
 */
window.SF = window.SF || {};

window.SF.PARTS = {
  heads: [
    { id: 'optic_dome', kit: 'speed', slot: 'head', name: 'Optic Dome', blurb: 'polycarbonate dome, stereo cameras, LED ring',
      size_cm: [24, 22, 22], mass_kg: 4, power_w: 40, bonus: { speed: 1, energy: 1 } },
    { id: 'visor_block', kit: 'tank', slot: 'head', name: 'Visor Block', blurb: 'steel box, armoured visor slit, jaw guard',
      size_cm: [28, 26, 26], mass_kg: 8, power_w: 30, bonus: { armour: 2 } },
    { id: 'twin_lens', kit: 'speed', slot: 'head', name: 'Twin Lens', blurb: 'two motorised zoom lenses on a slim neck',
      size_cm: [26, 20, 22], mass_kg: 5, power_w: 55, bonus: { speed: 2 } },
    { id: 'vent_crown', kit: 'brawler', slot: 'head', name: 'Vent Crown', blurb: 'housing with a top cooling fan',
      size_cm: [26, 24, 26], mass_kg: 6, power_w: 45, bonus: { power: 1, armour: 1 } }
  ],

  bodies: [
    { id: 'barrel_frame', kit: 'brawler', slot: 'body', name: 'Barrel Frame', blurb: 'round aluminium torso, all-rounder',
      size_cm: [50, 45, 35], mass_kg: 22, power_w: 0, battery_wh: 1500, budget_w: 2400, bonus: { armour: 2, energy: 2 } },
    { id: 'forge_frame', kit: 'brawler', slot: 'body', name: 'Forge Frame', blurb: 'wide chest, radiator grille',
      size_cm: [60, 50, 38], mass_kg: 28, power_w: 0, battery_wh: 1400, budget_w: 3200, bonus: { power: 3, armour: 1 } },
    { id: 'wasp_frame', kit: 'speed', slot: 'body', name: 'Wasp Frame', blurb: 'narrow carbon waist, quick',
      size_cm: [42, 48, 30], mass_kg: 15, power_w: 0, battery_wh: 1000, budget_w: 2000, bonus: { speed: 3, energy: 1 } },
    { id: 'vault_frame', kit: 'tank', slot: 'body', name: 'Vault Frame', blurb: 'thick steel box, big battery',
      size_cm: [62, 55, 42], mass_kg: 34, power_w: 0, battery_wh: 2000, budget_w: 2800, bonus: { armour: 5, speed: -1 } }
  ],

  arms: [
    { id: 'piston_arms', kit: 'brawler', slot: 'arms', name: 'Piston Arms', blurb: 'linear actuators, straight jab',
      length_cm: 70, mass_kg: 16, power_w: 900, bonus: { power: 3 } },
    { id: 'spring_arms', kit: 'speed', slot: 'arms', name: 'Spring Arms', blurb: 'spring-loaded actuators, fast snaps',
      length_cm: 65, mass_kg: 12, power_w: 650, bonus: { power: 2, speed: 1 } },
    { id: 'long_reach_arms', kit: 'speed', slot: 'arms', name: 'Long Reach Arms', blurb: 'three joints, extra reach',
      length_cm: 85, mass_kg: 13, power_w: 700, bonus: { power: 1, speed: 2 } },
    { id: 'heavy_arms', kit: 'tank', slot: 'arms', name: 'Heavy Arms', blurb: 'big elbow gearmotors, heavy hook',
      length_cm: 60, mass_kg: 20, power_w: 1100, bonus: { power: 4, speed: -1 } }
  ],

  legs: [
    { id: 'stance_legs', kit: 'brawler', slot: 'legs', name: 'Stance Legs', blurb: 'thick, wide rubber feet',
      height_cm: 75, mass_kg: 18, power_w: 600, bonus: { armour: 2 } },
    { id: 'spring_legs', kit: 'speed', slot: 'legs', name: 'Spring Legs', blurb: 'spring-loaded ankles',
      height_cm: 80, mass_kg: 12, power_w: 700, bonus: { speed: 3 } },
    { id: 'track_base', kit: 'tank', slot: 'legs', name: 'Track Base', blurb: 'short rubber tracks, low centre',
      height_cm: 45, mass_kg: 22, power_w: 800, bonus: { armour: 3, speed: -1 } },
    { id: 'stride_legs', kit: 'speed', slot: 'legs', name: 'Stride Legs', blurb: 'tall, slim, efficient',
      height_cm: 90, mass_kg: 14, power_w: 500, bonus: { speed: 2, energy: 1 } }
  ],

  gear: [
    { id: 'steel_knuckle_caps', slot: 'gear', name: 'Steel Knuckle Caps', blurb: 'hardened steel caps bolted over the knuckles',
      mass_kg: 2, power_w: 0, bonus: { power: 2 } },
    { id: 'weighted_gloves', slot: 'gear', name: 'Weighted Gloves', blurb: 'padded gloves with steel weight inserts',
      mass_kg: 5, power_w: 0, bonus: { power: 3, speed: -1 } },
    { id: 'ram_fist', slot: 'gear', name: 'Ram Fist', blurb: 'pneumatic punch: an air cylinder drives a padded steel ram plate',
      mass_kg: 6, power_w: 250, bonus: {}, special: 'Ram Punch' },
    { id: 'guard_plate', slot: 'gear', name: 'Guard Plate', blurb: 'bolt-on steel guard for the forearm',
      mass_kg: 6, power_w: 0, bonus: { armour: 3 } },
    { id: 'hip_skirt', slot: 'gear', name: 'Hip Skirt', blurb: 'hinged steel plates around the hips',
      mass_kg: 4, power_w: 0, bonus: { armour: 2 } },
    { id: 'gyro_stabiliser', slot: 'gear', name: 'Gyro Stabiliser', blurb: 'spinning flywheel that resists tipping over',
      mass_kg: 5, power_w: 120, bonus: {}, special: 'Knockdowns −50%' },
    { id: 'cooling_pack', slot: 'gear', name: 'Cooling Pack', blurb: 'fan and heat sink that keep the motors cool',
      mass_kg: 4, power_w: 60, bonus: { energy: 2, speed: 1 } },
    { id: 'spare_cell', slot: 'gear', name: 'Spare Cell', blurb: 'extra 0.4 kWh battery pack',
      mass_kg: 3, power_w: 0, battery_wh: 400, bonus: {}, special: 'Recover 10% between rounds' }
  ],

  paints: [
    { id: 'forge_orange', slot: 'paint', name: 'Forge Orange', hex: '#ff7a1a' },
    { id: 'volt_teal', slot: 'paint', name: 'Volt Teal', hex: '#2ee6c5' },
    { id: 'rust_red', slot: 'paint', name: 'Rust Red', hex: '#c2412d' },
    { id: 'mustard_yellow', slot: 'paint', name: 'Mustard Yellow', hex: '#f2c230' },
    { id: 'sky_steel', slot: 'paint', name: 'Sky Steel', hex: '#5c8fd6' },
    { id: 'moss_green', slot: 'paint', name: 'Moss Green', hex: '#6aa84f' }
  ],

  // Skills: two slots per robot. The owner's 8 (2026-11-29), in the owner's order, all open.
  // Ids, energy and cooldown must match SKILLS in arena/engine.js (the blurbs describe what the engine does).
  // A skill with locked: true can't be equipped: the garage and the arena both refuse it.
  skills: [
    { id: 'rocket_fist', name: 'Rocket Fist', icon: 'sk-rocket-fist', energy: 30, cooldown_s: 16, locked: false,
      blurb: 'A slow wind-up, then a long-reach straight that hits hardest of all.', chip: 'Long reach' },
    { id: 'charge_rush', name: 'Charge Rush', icon: 'sk-charge-rush', energy: 25, cooldown_s: 12, locked: false,
      blurb: 'Dash in and ram the other robot back. It lands if it reaches.', chip: 'Big shove' },
    { id: 'spinning_backfist', name: 'Spinning Backfist', icon: 'sk-spinning-backfist', energy: 22, cooldown_s: 11, locked: false,
      blurb: 'A full spin into a heavy backhand. It hits all round and cannot be dodged.', chip: 'No dodge' },
    { id: 'ground_pound', name: 'Ground Pound', icon: 'sk-ground-pound', energy: 30, cooldown_s: 16, locked: false,
      blurb: 'A stomp that shoves close robots back, even through a block.', chip: 'Breaks guard' },
    { id: 'emp_shock', name: 'EMP Stun', icon: 'sk-emp-stun', energy: 25, cooldown_s: 14, locked: false,
      blurb: 'A short-range pulse locks the other robot for 1 s. No damage.', chip: 'Stun' },
    { id: 'counter_parry', name: 'Counter Parry', icon: 'sk-counter-parry', energy: 15, cooldown_s: 12, locked: false,
      blurb: 'Catch the next punch: it does nothing, and your hit back does double.', chip: 'Counter' },
    { id: 'overdrive', name: 'Overdrive', icon: 'sk-overdrive', energy: 20, cooldown_s: 16, locked: false,
      blurb: 'Motors run hot for 5 s: faster, stronger punches, but hits hurt you more.', chip: 'Speed and power' },
    { id: 'field_repair', name: 'Pit Stop', icon: 'sk-pit-stop', energy: 35, cooldown_s: 30, locked: false,
      blurb: 'Stand still for 1.5 s to restore some Integrity. A hit stops it.', chip: 'Repair' }
  ],

  // trim colour (accent panels and edges in the 3D kit)
  trims: [
    { id: 'bare_steel', slot: 'trim', name: 'Bare Steel', hex: '#9aa3ad' },
    { id: 'gunmetal', slot: 'trim', name: 'Gunmetal', hex: '#3d434c' },
    { id: 'matte_black', slot: 'trim', name: 'Matte Black', hex: '#16181c' },
    { id: 'brass', slot: 'trim', name: 'Brass', hex: '#b8893a' },
    { id: 'bone_white', slot: 'trim', name: 'Bone White', hex: '#e6e1d6' },
    { id: 'signal_red', slot: 'trim', name: 'Signal Red', hex: '#c42b2b' }
  ],

  // how used the robot looks (looks only; it never changes the stats)
  wears: [
    { id: 0, name: 'Factory new' },
    { id: 1, name: 'Ring-used' },
    { id: 2, name: 'Battle-worn' },
    { id: 3, name: 'Scrapyard' }
  ],

  glows: [
    { id: 'white', slot: 'glow', name: 'White', hex: '#f4f7ff' },
    { id: 'teal', slot: 'glow', name: 'Teal', hex: '#2ee6c5' },
    { id: 'orange', slot: 'glow', name: 'Orange', hex: '#ff9a3c' },
    { id: 'green', slot: 'glow', name: 'Green', hex: '#7ee06a' },
    { id: 'violet', slot: 'glow', name: 'Violet', hex: '#b18cff' }
  ]
};
