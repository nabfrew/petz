// South_Seas_IslandTrn.env: TransitionArea to South_Seas_Island.
import { make } from './_transition.js';

export { realExitArea } from './_transition.js';

export const { init, update } = make('South_Seas_Island', 240, 10);
export const realGoToArea = init;     // TransitionArea::RealGoToArea 0x0052A2A0, every visit
export const PROPS = {};
