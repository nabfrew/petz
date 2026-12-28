// Gypsy_CircusTrn.env: TransitionArea to Gypsy_Circus.
import { make } from './_transition.js';

export { realExitArea } from './_transition.js';

export const { init, update } = make('Gypsy_Circus', 240, 12);
export const realGoToArea = init;     // TransitionArea::RealGoToArea 0x0052A2A0, every visit
export const PROPS = {};
