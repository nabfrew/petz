// Toy Closet.env (Area_ToyCloset, vtable 0x10003578): RealInitArea 0x100012C0 makes the closet sprite
// (Sprite_TClo, closet.js); GetShlMode 0x100011E0 returns 1 (oberon.js SHL_MODE).
import { Closet, preloadCloset } from '../closet.js';

export const PROPS = {};

export function makeCloset(run, scene) {
  const s = run.area.find((q) => q.id === 'closet');
  if (s) run.beh.closet = new Closet(run, s, scene);
}

// every item's kit (its _Away strip and its class: the closet's code makes them synchronously)
export const preload = (io, run) => preloadCloset(io, run, 'Toy_Closet');

// RealInitArea 0x100012C0's tail (in a session)
export function initArea(run) { makeCloset(run, 'Toy_Closet'); }

// without a session (the workbench): the same
export function init(run) { makeCloset(run, 'Toy_Closet'); }
