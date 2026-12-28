// Clothes Closet.env (Area_ClothesCloset, vtable 0x10003578): RealInitArea 0x100012B0 makes the closet
// sprite (Sprite_CClo, closet.js).
import { preloadCloset } from '../closet.js';
import { makeCloset } from './Toy_Closet.js';

export const PROPS = {};

export const preload = (io, run) => preloadCloset(io, run, 'Clothes_Closet');

// RealInitArea 0x100012B0's tail (in a session)
export function initArea(run) { makeCloset(run, 'Clothes_Closet'); }

// without a session (the workbench): the same
export function init(run) { makeCloset(run, 'Clothes_Closet'); }
