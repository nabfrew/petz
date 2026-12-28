// ArabiaTrn.env: TransitionArea to Arabia.
import { make } from './_transition.js';

export { realExitArea } from './_transition.js';

export const { init, update } = make('Arabia', 240, 12);
export const realGoToArea = init;     // TransitionArea::RealGoToArea 0x0052A2A0, every visit
export const PROPS = {};
