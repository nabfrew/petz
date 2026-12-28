// What a pet does next. It keeps a stack of up to ten goals, the most pressing first: the first is
// being carried out, the others were put off for it and come back when it is over. New goals are
// wished for by the goals' filters, on an event or from time to time when the pet has nothing to do;
// chance picks one of the wishes by their weight.
import { petDraws, pick, type Brain } from './brain';
import { FLAG, extendRegistry, type GoalEntry, type Registry, type Wish } from './goal-registry';
import { GoalToken, NEXT_STEP, Status, nullIfNone, type MaybeNobody, type PlanToken } from './goal-tokens';
import { findByAttributes, getDistanceToSprite, getWhatThisSpriteIsHolding, isSpriteInContainer, T_EQ, type Thing } from './sprites';
import { ANY_WAY, Attr, Goal, NO_THROW, Need, Occasion, Priority, Type } from './words';

export * from './goal-tokens';
export * from './goal-registry';

// Whole-number arithmetic, for the faithful version's modules.
export const cDiv = (a: number, b: number): number => Math.trunc(a / b);
export const cRem = (a: number, b: number): number => a % b;
// Chance as the faithful version's modules ask for it, from the faithful version's one stream. Ours use petDraws.
type PortDice = { readonly rng: { rand(): number } };
export const percentChance = (b: PortDice, n: number): boolean => (b.rng.rand() >> 2) % 100 < n;
export const rand2 = (b: PortDice, lo: number, hi: number): number => (hi <= lo ? lo : lo + (b.rng.rand() >> 2) % (hi - lo + 1));

const SLOTS = 10;
const DAY = 86400;
/** For detachSprites: from every ball, whatever is held. */
/** The same, but only from what holds things at the mouth. */
const GENTLY = 5;

const phaseOf = (step: number): number => step % 4;
const partOf = (step: number): number => Math.trunc(step / 4);
/** The phases of a plan's step. */
const Phase = { begin: 0, goOn: 1, worked: 2, didNot: 3 } as const;

export class GoalManager {
  /**
   * The stack. The ten places are always there, empty ones with goal -1, and never move: goals are
   * copied from one to the other. A token that somebody holds is a place on the stack, not a goal.
   */
  readonly goals = Array.from({ length: SLOTS }, () => new GoalToken());
  /** The goal broken off last, and when (in seconds). */
  readonly saved = new GoalToken();
  savedTime: number;
  /** Off while something else moves the pet: it is held, falls or goes through a door. */
  processing = false;
  pet!: Brain;
  /** When each goal was last begun. */
  private readonly begun = new Map<number, number>();

  /** clock: the time in seconds. */
  constructor(readonly registry: Registry, readonly clock: () => number) { this.savedTime = clock(); }

  initGoalManager(pet: Brain): void { this.pet = pet; }

  /** The faithful version's modules say with it that they changed the stack. */
  printOutGoals(): void { /* the original listed the goals for its makers */ }

  // -------------------------------------------------------------- the stack

  /** The place of the goal being carried out, an empty one when there is none. */
  activeGoalToken(): GoalToken { return this.goals[0]!; }

  /** The first goal like this; -1 and null stand for any. */
  getCurrentGoalOf(goal: number, sp1: Thing, sp2: Thing, minPriority: number): GoalToken | null {
    if (goal === -1 && minPriority === 0 && sp1 === null && sp2 === null) return null;
    return this.goals.find((g) => (sp1 === null || g.sp1 === sp1) && (sp2 === null || g.sp2 === sp2)
      && (goal === -1 || g.goal === goal) && g.priority >= minPriority) ?? null;
  }

  /** Puts a goal on the stack, at its place by priority, unless it is there already. The first is begun at once. */
  addGoal(wish: GoalToken): void {
    const same = (g: GoalToken): boolean => g.goal === wish.goal && g.p1 === wish.p1;
    if (wish.priority === 0 || (areWeAsleep(this.pet) && wish.priority !== Priority.now)) return;
    if (this.goals.some((g) => same(g) && g.priority >= wish.priority)) return;
    const priority = this.makeRoomFor(wish);
    for (let i = 0; i < SLOTS; i++) {
      const g = this.goals[i]!;
      if (!same(g) || g.goal === Goal.CarryPet) continue;
      if (g.priority >= priority) return;
      this.deleteGoal(i);
    }
    const at = this.goals.findIndex((g) => priority > g.priority || (priority >= Priority.urgent && priority === g.priority));
    if (at < 0) return;                                    // no room: all others are more pressing
    const place = this.goals[at]!;
    if (place.status === Status.running) {
      place.status = Status.resumed;
      if (this.registry.goal(place.goal)?.remembered) { this.saved.assign(place); this.savedTime = this.clock(); }
    }
    const replaces = at === 0 && !!place.givesWay;
    if (!replaces) for (let j = SLOTS - 1; j > at; j--) this.goals[j]!.assign(this.goals[j - 1]!);
    place.initialize();
    place.goal = wish.goal;
    place.priority = priority;
    // (whether nobody was found is lost here: a baby that is not there becomes no baby in particular)
    place.sp1 = wish.sp1;
    place.sp2 = wish.sp2;
    place.order = wish.order;
    place.order2 = wish.order2;
    place.order3 = wish.order3;
    this.trimGoals(Priority.shelvedTwice, 2);
    this.trimGoals(Priority.whim, 2);
    if (at !== 0) return;
    cleanUpAfterPreviousGoal(this.pet);
    if (replaces && maybeAddPauseGoal(this.pet, place.goal)) return;
    this.updateGoals();
  }

  /**
   * Puts off the goals of normal priority for a new one of the same, and what was put off already
   * once more. Eating and investigating are the exception: they wait themselves, unless what they
   * are about is in the player's hand. Answers the new goal's priority.
   */
  private makeRoomFor(wish: GoalToken): number {
    if (wish.priority !== Priority.normal) return wish.priority;
    const { p1, p2 } = wish, canWait = wish.goal === Goal.Eat || wish.goal === Goal.InvestigateSprite;
    const again = this.goals.find((g) => g.goal === wish.goal && g.p1 === p1 && g.p2 === p2 && g.priority < Priority.normal);
    if (again) again.wishedAgain++;
    const inHand = nullIfNone(getWhatThisSpriteIsHolding(this.pet, this.pet.cursorSprite));
    let priority: number = Priority.normal;
    this.goals.forEach((g, i) => {
      if (g.priority !== Priority.normal) return;
      const toCursor = p1 === null && p2 === this.pet.cursorSprite && g.p1 !== inHand;
      if (canWait && inHand !== p1 && !toCursor) { priority = Priority.shelvedTwice; return; }
      g.priority = Priority.shelved;
      for (const later of this.goals.slice(i + 1)) if (later.priority === Priority.shelved) later.priority = Priority.shelvedTwice;
    });
    return priority;
  }

  /** Takes the goal at that place off the stack. */
  deleteGoal(at: number, _print?: boolean): void {
    for (let i = at; i < SLOTS - 1; i++) this.goals[i]!.assign(this.goals[i + 1]!);
    this.goals[SLOTS - 1]!.initialize();
  }

  /** Forgets what it wanted to do with a sprite. Not while it sits in something, unless told to. */
  deleteAllGoalsWithSprite(sprite: Thing, evenInside: boolean): void {
    if (sprite === null || (isSpriteInContainer(this.pet, this.pet.sprite) && !evenInside)) return;
    const about = (g: GoalToken): boolean => [g.sp1, g.sp2, g.pt.sp1, g.pt.sp2].includes(sprite);
    for (let i; (i = this.goals.findIndex((g) => g.goal !== -1 && about(g))) >= 0;) this.deleteGoal(i);
  }

  /** Forgets all goals after that place; -1: all. */
  deleteAllGoalsBeyondIndex(at: number, evenInside: boolean): void {
    if (isSpriteInContainer(this.pet, this.pet.sprite) && !evenInside) return;
    for (const g of this.goals.slice(at + 1)) g.initialize();
  }

  /**
   * Too many goals of one priority, more than `keep`: takes some off. The places move up as it
   * does, so it takes every other one from the first on, whatever its priority (OB-13, kept).
   */
  private trimGoals(priority: number, keep: number): void {
    const places = this.goals.flatMap((g, i) => (i > 0 && g.priority === priority ? [i] : []));
    for (let i = places[0] ?? 0, end = i + places.length - keep; i < end; i++) this.deleteGoal(i);
  }

  // -------------------------------------------------------------- when it did what

  /** When a goal was last begun, in seconds; null: never. */
  getGoalFromHistory(goal: number): number | null { return this.begun.get(goal) ?? null; }
  setGoalHistory(goal: number, time: number): void { this.begun.set(goal, time); }
  didGoalRecently(goal: number, seconds: number): boolean {
    const t = this.getGoalFromHistory(goal);
    return t !== null && Math.trunc(this.clock() - t) < seconds;
  }

  // -------------------------------------------------------------- carrying them out

  setGoalProcessing(on: boolean | number): void {
    if (!!on === this.processing) return;
    this.processing = !!on;
    if (!on) return;
    if (this.goals[0]!.givesWay) { this.deleteGoal(0); this.updateGoals(); } else if (this.goals[0]!.goal !== -1) this.setPlanStepStatus(Status.resumed);
  }

  /** Goes on with the first goal, for one frame, or looks for one. */
  updateGoals(): void {
    if (!this.processing) return;
    const pet = this.pet, g = this.goals[0]!;
    if (g.goal === -1) generateNewGoal(pet);
    else if (g.priority === Priority.shelved || g.priority === Priority.shelvedTwice) g.priority = Priority.normal;
    // a script that a toy gave the pet ends with the goal it came with
    if (g.goal !== -1 && pet.scripts > 0 && g.goal !== pet.scriptGoal && !pet.scriptEnds) { pet.scriptMayEnd = 0; pet.scriptEnds = 1; pet.scriptGoal = -1; }
    if (g.status === Status.fresh) {
      g.pt.initialize();
      g.pt.copySprites(g);
      this.setGoalHistory(g.goal, this.clock());
    } else if (g.status === Status.resumed) {
      g.status = Status.running;
      if (g.pt.goto !== -1) g.pt.step = g.pt.goto;
      g.pt.status = Status.resumed;
    }
    // a goal is asked what to do when it begins and when its plan has ended, not in between
    if (g.status !== Status.running) dispatchGoal(pet, g);
    if (g.status === Status.fresh) g.status = Status.running;
    if (g.status === Status.over) {
      const old = g.goal;
      this.deleteGoal(0);
      maybeAddPauseGoal(pet, old);
      this.updateGoals();
    } else if (g.status === Status.running) this.updatePlan(g.pt);
  }

  setActiveGoalStatus(status: number): void { this.goals[0]!.status = status; }
  planSuccess(): void { this.endPlan(Status.succeeded); }
  planFailure(): void { this.endPlan(Status.failed); }
  private endPlan(status: number): void {
    cleanUpAfterPreviousGoal(this.pet);
    this.setActiveGoalStatus(status);
    this.updateGoals();
  }

  /** Says how the present step of the plan went, and goes on. */
  setPlanStepStatus(status: number): void { this.goals[0]!.pt.status = status; this.updateGoals(); }

  updatePlan(p: PlanToken): void {
    p.ticks14 = cDiv(++p.ticks, 14);
    p.stepTicks14 = cDiv(++p.stepTicks, 14);
    const enter = (step: number): void => { p.step = step; p.stepTicks = p.stepTicks14 = 0; };
    const phase = (n: number): void => { p.step += n - phaseOf(p.step); };
    switch (p.status) {
      case Status.fresh: p.step = 0; break;
      case Status.resumed:
        p.status = Status.running;
        if (p.goto !== -1) enter(p.goto); else phase(Phase.begin);
        break;
      case Status.succeeded: phase(Phase.worked); break;
      case Status.failed: phase(Phase.didNot); break;
      case NEXT_STEP:
        enter(p.step - phaseOf(p.step) + 4);
        p.status = Status.running;
        p.goto = -1;
    }
    dispatchPlan(this.pet, p);
    if (phaseOf(p.step) === Phase.begin) phase(Phase.goOn);
  }

  /** Goes on with another step of the plan, now. */
  setupGoToStep(p: PlanToken, step: number): void {
    if (partOf(step) !== partOf(p.step)) p.stepTicks = p.stepTicks14 = 0;
    p.step = step;
    p.status = Status.resumed;
    p.goto = -1;
    this.updatePlan(p);
  }

  // -------------------------------------------------------------- finding new ones

  /** Asks all goals whether the pet wants to do them, and takes up one. Only sprites it knows count; a known `sp1` need not be, with `anySprite`. */
  searchAndAddGoal(occasion: number, event: number, sp1: Thing, sp2: Thing, anySprite?: boolean | number): void {
    const pet = this.pet;
    if (getActiveGoal(pet)?.engrossing) return;
    if (sp1 !== null && !anySprite && !pet.doIKnowOfSprite(sp1)) return;
    if (sp2 !== null && !pet.doIKnowOfSprite(sp2)) return;
    const wishes = this.wishes(occasion, event, sp1 === pet.sprite ? null : sp1, sp2 === pet.sprite ? null : sp2);
    const chosen = this.choose(wishes);
    if (chosen) this.addGoal(chosen);
  }

  /** Every goal that the pet could do now, and how much it feels like it: nothing, once or twice the goal's own weight, by what it has learned. */
  private wishes(occasion: number, event: number, sp1: Thing, sp2: Thing): { token: GoalToken; weight: number }[] {
    const pet = this.pet, out: { token: GoalToken; weight: number }[] = [];
    extendRegistry(this.registry, pet.pet.run);
    for (const goal of this.registry.goals) {
      const answer = goal.filter(pet, occasion, event, sp1, sp2);
      if (!answer || answer[0] === 0) continue;
      const [weight, priority, about1, about2, ...rest]: Wish = answer.length === 2 ? [answer[0], answer[1], sp1, sp2, -1, -1, -1] : answer;
      const token = new GoalToken(goal.index, priority, about1, about2, ...rest);
      out.push({ token, weight: weight * Math.trunc((pet.attitudeTowardsGoal(token) - 50) * 0.02 + 1) });
    }
    return out;
  }

  private choose(wishes: { token: GoalToken; weight: number }[]): GoalToken | null {
    const all = wishes.reduce((sum, w) => sum + w.weight, 0);
    if (all <= 0) return null;
    let left = petDraws(this.pet, 'goals').range(0, all);
    for (const { token, weight } of wishes) {
      if (weight !== 0 && left <= weight) return token;
      left -= weight;
    }
    return null;
  }
}

// ---------------------------------------------------------------- when there is nothing to do

/** What a pet starts on of its own accord. */
export function generateNewGoal(b: Brain): void {
  const gm = b.gm, chance = petDraws(b, 'new-goal'), { shl, petzinfo } = b;
  const add = (goal: number, priority: number, sp1: MaybeNobody = null, sp2: MaybeNobody = null, order = -1): void =>
    gm.addGoal(new GoalToken(goal, priority, sp1, sp2, order));
  if (shl.screenSaver) {
    // the screen saver: the pets fetch toys
    const toy = pick(chance, findByAttributes(b, [[Attr.type, T_EQ, Type.toy]]));
    if ((toy === null || chance.percent(30)) && gm.activeGoalToken().goal !== Goal.SSBringProp) add(Goal.SSBringProp, Priority.must, null, null, toy === null ? 1 : 0);
  } else if (shl.place !== 0) {
    // left alone for days, it sulks, and in the end walks out
    const neglect = b.getPetBiorhythm2(Need.neglect);
    if (neglect >= petzinfo.sulksAt && gm.clock() - petzinfo.aloneSince >= DAY) {
      if (!chance.percent(cDiv(neglect, 5))) add(Goal.ActNeglected, Priority.must);
      else if (!b.amIHostChar()) add(Goal.EnterPetDoor, Priority.must);
      else {
        b.place = b.getAnyOffEdgePoint(b.sprite);
        b.setDockSpot(...b.place);
        gm.deleteAllGoalsBeyondIndex(-1, false);
        b.detachSprites(GENTLY, ANY_WAY);
        b.notedToo = 1;
        add(Goal.GoToSprite, Priority.must, b.dockSpot, null, b.reach);
      }
    }
  }
  // in the Adoption Center they come and go
  if (shl.place === 0 && chance.percent(3) && shl.dialogsOpen === 0) add(Goal.EnterPetDoor, Priority.urgent);
  // a mother that came out with her baby sets it down first
  if (b.babyId !== -1 && b.carries && b.framesOut < 70) {
    add(Goal.CarryPet, Priority.must, null, nullIfNone(b.findPetByDependentId(b.babyId)), 1);
    return;
  }
  if (getActiveGoal(b)?.engrossing) return;
  const occasion = chance.percent(50) || gm.goals[0]!.goal === -1 ? Occasion.idle : Occasion.between;
  gm.searchAndAddGoal(occasion, -1, null, null, false);
}

/** Goals after which, or before which, a pet does not stop to think. */
const NEVER_PAUSES_BEFORE: number[] = [Goal.GreetUser, Goal.RunAwayFromSprite, Goal.SuckleSprite, Goal.TugOnSprite, Goal.StalkAttackSprite];

/** Between two goals: lets go of what it holds, and mostly stops for a moment. Says whether it does. */
export function maybeAddPauseGoal(b: Brain, oldGoal: number): boolean {
  const gm = b.gm, next = gm.activeGoalToken(), chance = petDraws(b, 'pause');
  if (oldGoal === Goal.Pause || oldGoal === Goal.LookAroundAtToys || b.newborn || getActiveGoal(b)?.engrossing) return false;
  if (b.holdsBy !== b.mapFromUBall(3)) b.detachSprites(NO_THROW, ANY_WAY);
  if (next.priority >= Priority.urgent || getActiveGoal(b)?.b[FLAG.noPause] || NEVER_PAUSES_BEFORE.includes(next.goal)) return false;
  // with the player's hand in the game it hardly ever does
  const inHand = b.userGrabSprite;
  const withPlayer = next.sp1 === b.cursorSprite || next.sp2 === b.cursorSprite || (inHand !== null && getDistanceToSprite(b, inHand) < b.reach * 2);
  if (withPlayer && chance.percent(90)) return false;
  gm.addGoal(chance.percent(20) ? new GoalToken(Goal.LookAroundAtToys, Priority.normal) : new GoalToken(Goal.Pause, Priority.must));
  return true;
}

/** Undoes what the last plan may have left. */
function cleanUpAfterPreviousGoal(b: Brain): void {
  b.drawnWith = null;
  b.drawnHow = -1;
  b.headsForCase = null;
  // out of the door with another pet that is not its baby: put it down
  if (b.carries && b.babyId === -1 && b.framesOut < 140) b.detachSprites(NO_THROW, ANY_WAY);
}

function dispatchGoal(b: Brain, token: GoalToken): void {
  const known = b.gm.registry;
  if (token.goal >= known.goals.length) extendRegistry(known, b.pet.run);
  known.goal(token.goal)?.execute(b, token);
}

function dispatchPlan(b: Brain, plan: PlanToken): void {
  const known = b.gm.registry;
  if (plan.plan >= known.plans.length) extendRegistry(known, b.pet.run);
  known.plans[plan.plan]?.execute(b, plan);
}

/** The goal being carried out, as an entry of the registry. */
export const getActiveGoal = (b: Brain): GoalEntry | null => b.gm.registry.goal(b.gm.activeGoalToken().goal);

/** Asleep, or walking in its sleep; not yet while it looks for a place to sleep. */
export function areWeAsleep(b: Brain): boolean {
  const { goal, order } = b.gm.activeGoalToken();
  return goal === Goal.SleepWalk || ((goal === Goal.Sleep || goal === Goal.SleepTogether) && order === 1);
}
