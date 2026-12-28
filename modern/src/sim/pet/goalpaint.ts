// For petbrain.ts, which puts the mind together: what a pet does when it is painted (goalpaint.js).
import * as painted from '../mind/goals/painted';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalPaint(_brain: unknown, to: Registries): void { putInRepertoire(to, painted); }
