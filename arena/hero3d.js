/*
 * FightTgthr lobby: the player's Steel Fighter in 3D (the same fighter that walks into the ring), in place of the
 * drawn picture. Reuses the garage's showroom viewer. Pauses while a fight is on. Without WebGL the drawing stays.
 */
import { mountViewer, FIGHTER_MODELS } from '../robots/viewer3d.js';

const SF = window.SF = window.SF || {};
const svg = document.getElementById('lobby-robot');

function currentDesign() {
  const link = SF.arena && SF.arena.link;
  if (!link || typeof link.loadFighter !== 'function') return null;
  const f = link.loadFighter();
  return f && f.design ? f.design : null;
}

if (svg) {
  mountViewer({
    svg: svg,
    getDesign: currentDesign,
    models: FIGHTER_MODELS,
    poll: 1500,                                           // the garage may have changed the robot in another tab
    pauseWhen: function () { return document.body.classList.contains('in-fight'); },
    distance: 3.45,
    fitHeight: 2,                                         // framed for a 2 m robot; taller ones still fit
    label: 'Your Steel Fighter in 3D. Drag to turn it.'
  });
}
