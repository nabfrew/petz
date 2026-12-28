// Wild_WestTrn.env: TransitionArea to Wild_West.
import { make } from './_transition.js';

export { realExitArea } from './_transition.js';

export const { init, update } = make('Wild_West', 240, 25);
export const realGoToArea = init;     // TransitionArea::RealGoToArea 0x0052A2A0, every visit
export const PROPS = {};
