// What two that love each other do nose to nose: the one shows off, they sniff at each other, one washes the other.
import type { Brain } from '../brain';
import type { GoalToken } from '../goal-tokens';
import { Goal } from '../words';
import { AT_ITS_SIDE, meetAndSing, type Halves } from './face-to-face';

const SHOWS_OFF: Halves = [333, 334], WASHES: Halves = [341, 342], SNIFFS: Halves = [331, 332];

export function showOff(b: Brain, goal: GoalToken): void { meetAndSing(b, goal, SHOWS_OFF, 20); }
export function groomOther(b: Brain, goal: GoalToken): void { goal.listens = 1; meetAndSing(b, goal, WASHES, AT_ITS_SIDE); }
export function sniffPet(b: Brain, goal: GoalToken): void { goal.listens = 1; meetAndSing(b, goal, SNIFFS, 0); }

export const STATES = {};
export const PLANS = {};
export const GOALS = { [Goal.ShowOff]: showOff, [Goal.GroomOther]: groomOther, [Goal.SniffPet]: sniffPet };
