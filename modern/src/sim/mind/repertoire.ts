// All that pets can do, by number: every module of goals puts its own in here (pet/petbrain.ts), before the first pet
// is made.
import type { BodyState } from './body-states';
import { GOAL_BYTES, GoalEntry, PlanEntry, Registry, type Filter, type GoalRunner, type PlanRunner } from './goal-registry';
import { Status } from './goal-tokens';
import { Goal, Plan } from './words';

export const STATES: Record<number, BodyState> = {};
export const PLANS: Record<number, PlanRunner> = {};
export const GOALS: Record<number, GoalRunner> = {};
export const FILTERS: Record<number, Filter> = {};

export interface Registries { readonly STATES?: object; readonly PLANS?: object; readonly GOAL_EXECUTES?: object; readonly GOAL_FILTERS?: object }
/** What a module of goals has. */
export interface Repertoire { readonly STATES?: object; readonly PLANS?: object; readonly GOALS?: object }
export function putInRepertoire(to: Registries, ...modules: Repertoire[]): void {
  for (const m of modules) {
    Object.assign(to.STATES ?? {}, m.STATES);
    Object.assign(to.PLANS ?? {}, m.PLANS);
    Object.assign(to.GOAL_EXECUTES ?? {}, m.GOALS);
  }
}

/** (The original never wishes for the few goals that have none.) */
const nothing: GoalRunner = (b, goal) => {
  b.ev?.('goal.unported', goal.goal);
  goal.status = Status.over;
};

/** A pet's own copy: scenes and toys add to it. */
export const makeRegistry = (): Registry => new Registry(
  Object.keys(Goal).map((name, i) => new GoalEntry(i, name, GOAL_BYTES[i], FILTERS[i] ?? null, GOALS[i] ?? nothing)),
  Object.keys(Plan).map((name, i) => new PlanEntry(i, name, PLANS[i] ?? null)),
);
