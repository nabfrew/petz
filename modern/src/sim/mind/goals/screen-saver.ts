// What pets do while the screen saver is on: they come in, look out at the player, go out and bring new toys along.
import { isOn } from '@/core/fixes';
import { fixesOf } from '../../context';
import { tdiv } from '../../math/petmath';
import { petDraws, pick, type Brain, type HandledPet } from '../brain';
import { removeSprite } from '../../stage/remove-sprite';
import { overlap } from '../../toys/geometry';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, overWithPlan, succeed } from '../plans';
import { T_EQ, attributeOf, findByAttributes, type Run, type Sprite } from '../sprites';
import { ANY_WAY, Attr, Ball, Event, Goal, Kind, Move, NO_THROW, Plan, Type } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'screen saver');

// ---------------------------------------------------------------- toys from nowhere

type NewToy = Sprite & { away?: unknown };
interface ToyBehaviour { getAdj(toy: Sprite, attr: number): number; setColor(run: Run, toy: Sprite, colour: number): void; setUsed(run: Run, toy: Sprite, by: Sprite): void; constructor: { DONT_BRING_TO_SCREEN_SAVER?: boolean } }
interface ToyMaker { dllNew(name: string): NewToy; initToy(toy: Sprite, isNew: boolean): void; deleteAlpo(toy: Sprite): void; moveToArea(toy: Sprite): void }
interface Catalogue { toyz: { module: string; name: string; extra?: unknown }[] }
const PAINTS = 14;
/** Of this kind it brings none. */
const STAYS_AWAY = 9;
const behaviourOf = (run: Run, toy: Sprite): ToyBehaviour | null => (run.beh[toy.id] ?? null) as ToyBehaviour | null;

/** The original ends with an error. */
export class EndOfGame extends Error {}
/** Clothes that only hosts wear have no picture for lying about. */
const isForHosts = (module: string, toy: NewToy): boolean => module.startsWith('Clothes/') && toy.away === null;

/** Any toy there is, new, in its mouth; null when it is one that pets do not bring. */
function newToy(b: Brain): Sprite | null {
  const run = b.pet.run as Run & ToyMaker, chance = dice(b), all = (run.session!.downloads as Catalogue).toyz, chosen = pick(chance, all);
  if (chosen === null) return null;
  const toy = run.dllNew(all.find((t) => t.module === chosen.module && !t.extra)!.name) as NewToy;
  if (isForHosts(chosen.module, toy)) {
    if (!isOn(fixesOf(run as never), 'OB-571')) throw new EndOfGame(chosen.name);
    run.deleteAlpo(toy);
    return null;
  }
  run.initToy(toy, true);
  (toy.vars as Record<string, unknown>).onlyVisiting = true;
  const its = behaviourOf(run, toy)!, kind = its.getAdj(toy, Attr.kind);
  if (its.getAdj(toy, Attr.type) !== Type.toy || kind === STAYS_AWAY || its.getAdj(toy, Attr.size) === 100 || its.constructor.DONT_BRING_TO_SCREEN_SAVER) { run.deleteAlpo(toy); return null; }
  if (kind === Kind.paintCan || kind === Kind.paintBrush) its.setColor(run, toy, chance.int(PAINTS));
  run.moveToArea(toy);
  b.attachSprite(toy, b.mapFromUBall(Ball.mouth), 0, -1, null, 1, 0);
  its.setUsed(run, toy, b.sprite);
  return toy;
}

// ---------------------------------------------------------------- the plans

const isOut = (b: Brain): boolean => !overlap(b.getSpriteDrawRect1(b.sprite), b.screen());
/** Far out over one of the four sides. */
function walkOut(b: Brain): void {
  const chance = dice(b), [left, top, right, bottom] = b.screen(), far = 1000;
  b.resetLocomoteVariables0();
  b.setsOff = chance.percent(25) ? 1 : 0;
  if (chance.percent(50)) {
    const y = chance.percent(50) ? top - far : bottom + far;
    b.locomoteToPoint2(chance.range(left, right), y);
  } else {
    const x = chance.percent(50) ? left - far : right + far;
    b.locomoteToPoint2(x, chance.range(top, bottom));
  }
}
/** To somewhere about the middle. */
function walkToMiddle(b: Brain, aside: number, down: number): void {
  const chance = dice(b), [left, top, right, bottom] = b.screen(), middleX = tdiv(right - left, 2) + left, middleY = tdiv(bottom - top, 2) + top;
  const y = chance.range(middleY - down, middleY + down);
  b.locomoteToPoint2(chance.range(middleX - aside, middleX + aside), y);
}

const Bring = { goOut: 0, goingOut: 1, comeBack: 4, putDown: 8, done: 12, takeOut: 36, takingOut: 37, wasStopped: 38, isGone: 40 } as const;
/** brings: 1 to fetch something new, 0 to take away what it holds (sp1). */
export function planSSBringProp(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step), isAiry = (toy: PlanToken['sp1']): boolean => toy !== null && attributeOf(toy, Attr.airy) === 100;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.brings === 0) { goTo(Bring.takeOut); return; }
  }
  switch (plan.step) {
    case Bring.takeOut: if (!b.amIAttachedToSprite1(plan.sp1) || isAiry(plan.sp1)) { gm.planFailure(); return; } walkOut(b); break;
    case Bring.goOut: walkOut(b); break;
    case Bring.goingOut: {
      if (!isOut(b)) break;
      if (dice(b).percent(30)) {
        // it stays away, and another comes soon
        b.shl.nextPetIn = 20;
        (b as HandledPet).enterBackyard();
        return;
      }
      const toy = newToy(b);
      plan.sp1 = toy;
      if (toy === null) gm.planFailure(); else goTo(Bring.comeBack);
      return;
    }
    case Bring.comeBack:
      b.resetLocomoteVariables0();
      walkToMiddle(b, 100, 100);
      break;
    case Bring.putDown:
      plan.goto = Bring.done;
      b.dropSprite2(Move.putDown, null);
      break;
    case Bring.done:
      b.pushEvent(Event.dropIn, plan.sp1, null);
      succeed(b);
      return;
    case Bring.takingOut: if (isOut(b)) { goTo(Bring.isGone); return; } break;
    case Bring.wasStopped: goTo(Bring.takeOut); return;
    case Bring.isGone: {
      const toy = b.hangsFrom as Sprite | null;
      if (toy !== null && !isAiry(toy)) {
        b.detachSprites(NO_THROW, ANY_WAY);
        removeSprite(b.pet.run, toy);
      }
      succeed(b);
      return;
    }
  }
  endStep(b, plan, Plan.SSBringProp);
}

const Idle = { comeIn: 0, comingIn: 1, greet: 4, done: 8 } as const;
export function planSSIdle(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Idle.comeIn:
      b.resetLocomoteVariables0();
      b.runs = 1;
      walkToMiddle(b, 200, 100);
      break;
    case Idle.comingIn: b.lookAtUser(); break;
    case Idle.greet: b.playUAction4(pick(dice(b), [Move.thanks, Move.straighten])!, 0, plan.sp1, plan.sp2, true); break;
    case Idle.done: succeed(b); return;
  }
  endStep(b, plan, Plan.SSIdle);
}

// ---------------------------------------------------------------- the goals

const TAKE_IT = 0, CARRY = 1;
/** brings: 1 for a new toy, 0 to clear one away. */
export function ssBringProp(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.stage = CARRY;
    if (goal.brings === 0) {
      const toy = pick(dice(b), findByAttributes(b, [[Attr.type, T_EQ, Type.toy]]));
      pt.sp1 = goal.sp1 = toy;
      if (toy === null) { goal.status = Status.over; return; }
      if (b.hangsFrom !== toy) goal.stage = TAKE_IT;
    }
    if (goal.stage === TAKE_IT) Object.assign(pt, { plan: Plan.PickUpSprite, byEnd: 0, keeps: 0 });
    else Object.assign(pt, { plan: Plan.SSBringProp, brings: goal.brings });
  } else if (goal.status === Status.succeeded && goal.stage === TAKE_IT) again(b);
  else overWithPlan(goal);
}
export function ssIdle(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.SSIdle; else overWithPlan(goal);
}

export const STATES = {};
export const PLANS = { [Plan.SSBringProp]: planSSBringProp, [Plan.SSIdle]: planSSIdle };
export const GOALS = { [Goal.SSBringProp]: ssBringProp, [Goal.SSIdle]: ssIdle };
