// For petbrain.ts, which puts the mind together: what pets do on the desktop and in the screen saver (goalssv.js).
import * as climb from '../mind/goals/climb-wall';
import * as screenSaver from '../mind/goals/screen-saver';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalSsv(_brain: unknown, to: Registries): void { putInRepertoire(to, climb, screenSaver); }
