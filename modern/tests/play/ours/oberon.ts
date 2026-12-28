// The faithful version's names for a session (oberon.js): the headless runs start one by them, whichever engine it is.
import { startGame } from '@/sim/session/starting';

export { preloadStoredClothes } from '@/sim/session/starting';
export const Oberon = { create: startGame };
