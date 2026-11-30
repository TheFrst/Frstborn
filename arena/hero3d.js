/*
 * FightTgthr lobby: the player's Steel Fighter in 3D (the same fighter that walks into the ring), in place of the
 * drawn picture. Reuses the garage's showroom viewer. Pauses while a fight is on. Without WebGL the drawing stays.
 */
import { mountViewer, FIGHTER_MODELS } from '../robots/viewer3d.js';
import { fighterStyle, fighterUrl } from '../lib/sf3d.js';

const SF = window.SF = window.SF || {};
const svg = document.getElementById('lobby-robot');

function currentDesign() {
  const link = SF.arena && SF.arena.link;
  if (!link || typeof link.loadFighter !== 'function') return null;
  const f = link.loadFighter();
  return f && f.design ? f.design : null;
}

// this build's own v5 robot first (mixed builds and the starter get the hero), then the usual fallbacks
function modelsFor(design) {
  const P = SF.PARTS || {};
  const d = design && design.parts ? design.parts : {};
  const find = function (list, id) { return (list || []).find(function (p) { return p.id === id; }) || null; };
  const style = fighterStyle({ head: find(P.heads, d.head), body: find(P.bodies, d.body), arms: find(P.arms, d.arms), legs: find(P.legs, d.legs) });
  const own = fighterUrl(style);
  return FIGHTER_MODELS.indexOf(own) === -1 ? [own].concat(FIGHTER_MODELS) : FIGHTER_MODELS;
}

if (svg) {
  mountViewer({
    svg: svg,
    getDesign: currentDesign,
    models: modelsFor(currentDesign()),
    poll: 1500,                                           // the garage may have changed the robot in another tab
    pauseWhen: function () { return document.body.classList.contains('in-fight'); },
    distance: 3.45,
    fitHeight: 2,                                         // framed for a 2 m robot; taller ones still fit
    label: 'Your Steel Fighter in 3D. Drag to turn it.'
  });
}
