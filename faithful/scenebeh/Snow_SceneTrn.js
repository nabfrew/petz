// Snow_SceneTrn.env: TransitionArea to Snow_Scene.
import { make } from './_transition.js';

export { realExitArea } from './_transition.js';

export const { init, update } = make('Snow_Scene', 242, 18);
export const realGoToArea = init;     // TransitionArea::RealGoToArea 0x0052A2A0, every visit
export const PROPS = {};
