// For petbrain.ts, which puts the mind together: pets at odds (goalrival.js).
import * as fight from '../mind/goals/cat-fight';
import * as hello from '../mind/goals/greet-new-species';
import * as greet from '../mind/goals/greet-user';
import * as scare from '../mind/goals/scare-pet';
import * as steal from '../mind/goals/steal-toy';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalRival(_brain: unknown, to: Registries): void { putInRepertoire(to, scare, fight, steal, greet, hello); }
