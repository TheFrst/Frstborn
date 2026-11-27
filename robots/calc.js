/*
 * Frstborn robot garage: totals, stats and build check.
 * SF.calc(design) -> { totals, stats, check: { ok, message, warning } }
 * Pure: reads SF.PARTS, never touches the page. Totals are always worked out fresh.
 */
(function () {
  'use strict';

  const SF = window.SF = window.SF || {};

  const STAT_KEYS = ['power', 'armour', 'speed', 'energy'];
  // [min, max, default] for each tune slider
  const TUNE_RANGES = {
    motor: [-2, 2, 0],
    gearRatio: [-2, 2, 0],
    plating_mm: [3, 20, 6],
    stance: [-2, 2, 0]
  };
  const MAX_MASS_KG = 110;
  const MIN_HEIGHT_CM = 130;
  const MAX_HEIGHT_CM = 180;

  // Unknown ids fall back to the first part in the list so a bad design can never crash the maths.
  function byId(list, id) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return list[0];
  }

  function tuneValue(tune, key) {
    const range = TUNE_RANGES[key];
    const value = tune ? tune[key] : undefined;
    return Number.isInteger(value) && value >= range[0] && value <= range[1] ? value : range[2];
  }

  function fitted(gearIds, catalogue) {
    const list = [];
    (Array.isArray(gearIds) ? gearIds : []).forEach(function (id) {
      const item = catalogue.find(function (g) { return g.id === id; });
      if (item && list.indexOf(item) === -1 && list.length < 2) list.push(item);
    });
    return list;
  }

  function sum(list, key) {
    return list.reduce(function (total, item) { return total + (item[key] || 0); }, 0);
  }

  function kgText(kg) {
    return Number.isInteger(kg) ? String(kg) : kg.toFixed(1);
  }

  function kwText(watts) {
    return (Math.round(watts / 100) / 10).toFixed(1);
  }

  function weightClass(mass) {
    if (mass <= 45) return 'lightweight';
    if (mass <= 70) return 'middleweight';
    if (mass <= MAX_MASS_KG) return 'heavyweight';
    return 'over_limit';
  }

  SF.calc = function (design) {
    const P = SF.PARTS;
    const d = design || {};
    const parts = d.parts || {};

    const head = byId(P.heads, parts.head);
    const body = byId(P.bodies, parts.body);
    const arms = byId(P.arms, parts.arms);
    const legs = byId(P.legs, parts.legs);
    const gear = fitted(d.gear, P.gear);

    const motor = tuneValue(d.tune, 'motor');
    const gearRatio = tuneValue(d.tune, 'gearRatio');
    const plating = tuneValue(d.tune, 'plating_mm');
    const stance = tuneValue(d.tune, 'stance');

    /* ---- totals ---- */
    const mass = Math.round((head.mass_kg + body.mass_kg + arms.mass_kg + legs.mass_kg +
      sum(gear, 'mass_kg') + (plating - 6) * 1.5) * 10) / 10;

    // (1 + 0.15 × motor) is written as (20 + 3 × motor) / 20 so the maths is exact before rounding.
    const draw = Math.round(head.power_w + (arms.power_w + legs.power_w) * (20 + 3 * motor) / 20 +
      sum(gear, 'power_w'));

    const budget = body.budget_w;
    const battery = body.battery_wh + sum(gear, 'battery_wh');
    const height = head.size_cm[1] + body.size_cm[1] + legs.height_cm;
    const runtime = draw > 0 ? Math.round(battery / draw * 60) : 0;
    const cls = weightClass(mass);

    /* ---- stats (1-5) ---- */
    const stats = { power: 1, armour: 1, speed: 1, energy: 1 };
    [head, body, arms, legs].concat(gear).forEach(function (part) {
      STAT_KEYS.forEach(function (key) {
        const bonus = part.bonus && part.bonus[key];
        if (typeof bonus === 'number') stats[key] += bonus;
      });
    });

    stats.power += motor;
    if (gearRatio <= -1) stats.power += 1;

    if (gearRatio >= 1) stats.speed += 1;
    if (stance >= 1) stats.speed -= 1;
    if (stance <= -1) stats.speed += 1;
    if (mass > 90) stats.speed -= 2;
    else if (mass > 70) stats.speed -= 1;

    stats.armour += Math.round((plating - 6) / 3);
    if (stance >= 1) stats.armour += 1;

    if (draw * 5 > budget * 4) stats.energy -= 1; // draw above 80 % of budget

    STAT_KEYS.forEach(function (key) {
      stats[key] = Math.max(1, Math.min(5, stats[key])) || 1;
    });

    /* ---- build check (first match wins) ---- */
    let check;
    if (mass > MAX_MASS_KG) {
      check = { ok: false, warning: false, message: 'Over limit: ' + kgText(mass) + ' kg (max ' + MAX_MASS_KG + ' kg)' };
    } else if (draw > budget) {
      check = { ok: false, warning: false, message: 'Overdrawn: ' + kwText(draw) + ' kW of ' + kwText(budget) + ' kW' };
    } else if (height < MIN_HEIGHT_CM) {
      check = { ok: true, warning: true, message: 'Short: ' + height + ' cm (target ' + MIN_HEIGHT_CM + '–' + MAX_HEIGHT_CM + ' cm)' };
    } else if (height > MAX_HEIGHT_CM) {
      check = { ok: true, warning: true, message: 'Tall: ' + height + ' cm (target ' + MIN_HEIGHT_CM + '–' + MAX_HEIGHT_CM + ' cm)' };
    } else {
      check = { ok: true, warning: false, message: 'Ready to submit' };
    }

    return {
      totals: {
        mass_kg: mass,
        height_cm: height,
        power_draw_w: draw,
        power_budget_w: budget,
        battery_wh: battery,
        runtime_min: runtime,
        class: cls
      },
      stats: stats,
      check: check
    };
  };
})();
