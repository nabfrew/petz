// All goals, plans and body states there are: the game's own, and after them those that scenes, toys
// and breeds bring along.
import type { Brain } from './brain';
import type { GoalToken, MaybeNobody, PlanToken } from './goal-tokens';
import type { Run, Thing } from './sprites';
import { Goal } from './words';

/** What a filter answers: how much the pet feels like it (0: not at all), how pressing it is, and what about. */
export type Wish = readonly [weight: number, priority: number, sp1: MaybeNobody, sp2: MaybeNobody, order: number, order2: number, order3: number];
/** The short forms: nothing; or about the same sprites that were asked about. */
export type Answer = Wish | readonly [weight: number, priority: number] | null | undefined;

/** Whether, and how much, a pet wants to do something now. event: one of Event, -1 for none. */
export type Filter = (b: Brain, occasion: number, event: number, sp1: Thing, sp2: Thing) => Answer;
export type GoalRunner = (b: Brain, token: GoalToken) => void;
export type PlanRunner = (b: Brain, plan: PlanToken) => void;

type Name = keyof typeof Goal;
/** Two sprites get into position with each other, so another pet must not come between. */
const ALIGNING: Name[] = ['AdultAndChildTogether', 'BattEyes', 'BondWithBuddy', 'BringSpriteToSprite', 'CarryPet', 'CatFight', 'ChaseFlirt', 'ChaseSprite',
  'CircleTogether', 'ComfortPet', 'DealWithEnemy', 'DefendToy', 'GivingGiftsTogether', 'GreetPet', 'GroomOther', 'IdleWithPet', 'LickNoses', 'LoveEyes',
  'Mate', 'Mothering', 'MotheringGroom', 'MountSprite', 'NewbornWriggle', 'NipAtPet', 'Nurse', 'PlayFetch', 'PostMating', 'PutToBed', 'RunAwayFlirt',
  'ScarePet', 'ShowOff', 'SniffPet', 'SpraySprite', 'StealToy', 'TossSpriteWithPet', 'TugOnSprite', 'WrestlePet'];
/** The next goal may follow without a pause. */
const NO_PAUSE: Name[] = ['AdultAndChildTogether', 'BattEyes', 'BondWithBuddy', 'DealWithEnemy', 'GivingGiftsTogether', 'GreetPet', 'GroomOther', 'IdleWithPet',
  'LickNoses', 'LoveEyes', 'Mate', 'NipAtPet', 'PostMating', 'ShowOff', 'SniffPet'];
/** Not remembered when something else breaks it off. */
const PASSING: Name[] = ['AdoptionKitFaceoff', 'BringToyInShame', 'Clothed', 'Emotional', 'GoToOpenFullscreenArea', 'Hairball', 'Idle', 'InvestigateSprite',
  'LookAroundAtToys', 'Nudged', 'Nurse', 'Painted', 'Pause', 'Sprayed', 'SSBringProp', 'SSIdle'];
/** The pet looks for nothing else to do meanwhile. */
const ENGROSSING: Name[] = ['BeOnLedge', 'CarryPet', 'EnterPetDoor', 'GreetPet', 'GreetNewSpecies', 'GreetUser', 'LureMouse', 'Mate', 'PostMating', 'SinkDrink',
  'SleepWalk'];
/** What is open to a mother with a baby to look after, to a newborn and to an infant. */
const FOR_MOTHERS: Name[] = ['AffectionToCursor', 'BattEyes', 'BondWithBuddy', 'CarryPet', 'ComfortPet', 'DealWithEnemy', 'Eat', 'GiveGiftSolo', 'GreetPet',
  'GreetNewSpecies', 'Groom', 'GroomCapturedSprite', 'GroomOther', 'Idle', 'IdleWithPet', 'LickNoses', 'LookAtLover', 'LoveEyes', 'Mothering',
  'MotheringGroom', 'Nesting', 'Nurse', 'PropUsed', 'PutToBed', 'Sleep', 'SniffPet', 'SSBringProp', 'SSIdle', 'SuckleSprite'];
const FOR_NEWBORNS: Name[] = ['DefendMe', 'NewbornWriggle', 'SuckleSprite'];
const FOR_INFANTS: Name[] = ['ComfortPet', 'Eat', 'FierceInfant', 'FollowSprite', 'GreetPet', 'GreetNewSpecies', 'Idle', 'IdleWithPet', 'PlayWithSprite',
  'PushWithNose', 'Sleep', 'SniffPet', 'SniffSprite', 'SSIdle', 'SuckleSprite', 'VoiceBringSprite', 'WatchClouds', 'WatchObject'];

/** A goal's nature as eight flags, the form in which scenes and toys give theirs. The fifth means nothing. */
export type GoalFlags = readonly number[];
export const FLAG = { aligning: 0, noPause: 1, remembered: 2, engrossing: 3, forMothers: 5, forNewborns: 6, forInfants: 7 } as const;
/** Those of the game's own goals. */
export const GOAL_BYTES: readonly GoalFlags[] = (Object.keys(Goal) as Name[]).map((g) => {
  const is = (list: Name[]): number => Number(list.includes(g));
  return [is(ALIGNING), is(NO_PAUSE), 1 - is(PASSING), is(ENGROSSING), 0, is(FOR_MOTHERS), is(FOR_NEWBORNS), is(FOR_INFANTS)];
});

export class GoalEntry {
  /** It is taken up again when something has broken it off; the pet lets nothing distract it meanwhile. */
  readonly remembered: number;
  readonly engrossing: number;
  constructor(readonly index: number, readonly name: string, readonly b: GoalFlags = [0, 0, 1, 0, 0, 0, 0, 0],
    private readonly filterFn: Filter | null = null, private readonly executeFn: GoalRunner | null = null) {
    this.remembered = b[FLAG.remembered]!;
    this.engrossing = b[FLAG.engrossing]!;
  }
  /** Goals without a filter are never wished for, only given. */
  filter(b: Brain, occasion: number, event: number, sp1: Thing, sp2: Thing): Answer { return this.filterFn?.(b, occasion, event, sp1, sp2); }
  execute(b: Brain, token: GoalToken): void {
    if (this.executeFn) this.executeFn(b, token);
    else b.ev?.('goal.unported', this.index, this.name);
  }
}

export class PlanEntry {
  constructor(readonly index: number, readonly name: string, private readonly executeFn: PlanRunner | null = null) {}
  execute(b: Brain, plan: PlanToken): void {
    if (this.executeFn) this.executeFn(b, plan);
    else b.ev?.('plan.unported', this.index, this.name);
  }
}

/** The goals and plans one pet knows. */
export class Registry {
  constructor(readonly goals: GoalEntry[], readonly plans: PlanEntry[]) {}
  goalCount(): number { return this.goals.length; }
  goal(index: number): GoalEntry | null { return this.goals[index] ?? null; }
}

// ---------------------------------------------------------------- those that come later

/** How many the game has itself; later ones are numbered on from here, in the order they come. */
export const N_EXE_GOALS = 109;
const OWN_PLANS = 111, OWN_STATES = 86;

interface LateGoal { fourcc: string; cls: number; name: string; bytes: GoalFlags; execute: GoalRunner | null; filter: Filter | null }
interface LatePlan { fourcc: string; name: string; execute: PlanRunner }
interface LateState { cls: number; fourcc: string; name: string; execute: unknown }
interface Late { dllGoals: LateGoal; dllPlans: LatePlan; dllStates: LateState }

/** A list that the whole session shares; a scene without a session has its own. */
export function regList<K extends string>(run: Run | null | undefined, key: K): (K extends keyof Late ? Late[K] : unknown)[] {
  if (!run) return [];
  const home = (run.statics && typeof run.statics === 'object' ? run.statics : run) as Record<string, unknown[]>;
  return (home[key] ??= []) as never;
}

/** The place of `entry` in the list, which it is added to unless it (`same`) is there already. */
function enter<T>(list: T[], entry: T, same: (e: T) => boolean): number {
  const i = list.findIndex(same);
  return i >= 0 ? i : list.push(entry) - 1;
}

export const registerGoal = (run: Run, fourcc: string, cls: number, name: string, bytes: GoalFlags, execute: GoalRunner | null, filter: Filter | null = null): number =>
  N_EXE_GOALS + enter(regList(run, 'dllGoals'), { fourcc, cls, name, bytes, execute, filter }, (e) => e.fourcc === fourcc && e.cls === cls);

export const registerPlan = (run: Run, fourcc: string, name: string, execute: PlanRunner): number =>
  OWN_PLANS + enter(regList(run, 'dllPlans'), { fourcc, name, execute }, (e) => e.fourcc === fourcc && e.name === name);

export const registerState = (run: Run, cls: number, fourcc: string, name: string, execute: unknown): number =>
  OWN_STATES + enter(regList(run, 'dllStates'), { cls, fourcc, name, execute }, (e) => e.cls === cls && e.fourcc === fourcc);

/** The state of that number, if it is one that came later. */
export const dllState = (run: Run, index: number): LateState | null => regList(run, 'dllStates')[index - OWN_STATES] ?? null;

/** Lets a pet know the goals and plans that have come since it last looked. */
export function extendRegistry(known: Registry, run: Run | null | undefined): void {
  if (!run) return;
  for (const g of regList(run, 'dllGoals').slice(known.goals.length - N_EXE_GOALS)) {
    known.goals.push(new GoalEntry(known.goals.length, g.name, g.bytes, g.filter, g.execute));
  }
  for (const p of regList(run, 'dllPlans').slice(known.plans.length - OWN_PLANS)) {
    known.plans.push(new PlanEntry(known.plans.length, p.name, p.execute));
  }
}
