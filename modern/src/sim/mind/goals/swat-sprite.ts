// A pet hits at something for a while: to play with it, or to get it out of what it is in.
import { tdiv } from '../../math/petmath';
import { petDraws, type Brain } from '../brain';
import { Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { isMouse } from '../sprites';
import { Plan } from '../words';

const Step = { goThere: 0, swat: 4, swatting: 5, done: 8 } as const;

/** It must face the thing, more or less. A Labrador is less particular when that is in something. */
const facingFor = (b: Brain, isInside: boolean): number => (isInside && b.pet.drawer?.breed === 'Dogz/Labrador' ? 60 : 30);

export function planSwatSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, thing = plan.sp1, chance = petDraws(b, 'swats');
  let facing = facingFor(b, false);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.stepsCloser = 0;
    const isInside = b.isSpriteInContainer1(thing);
    if (isInside) facing = facingFor(b, true);
    plan.lasts = isInside ? chance.range(20, 30) : chance.range(10, chance.percent(50) ? 15 : 30);
  }
  switch (plan.step) {
    case Step.goThere: {
      b.resetLocomoteVariables0();
      b.offBy = facing;
      const isUpInCase = b.isShelfHere() && b.isSpriteInShelf1(thing) && b.getSpriteLocation1(thing)[1] - b.getSpriteDrawRect1(b.gCasePtr())[1] < 100;
      b.nearEnough = isUpInCase ? b.reach : tdiv(b.reach, 2);
      b.atLeastAStep = plan.stepsCloser;
      plan.stepsCloser = 0;
      b.screenPart = 2;
      b.locomoteToSprite1(plan.p1);
      break;
    }
    case Step.swat:
      plan.goto = Step.goThere;
      b.swatSprite1(thing);
      break;
    case Step.swatting:
      if (b.isSpriteInContainer1(thing) || b.getDistanceToSprite1(thing) <= b.reach) break;
      plan.stepsCloser = 1;
      gm.setupGoToStep(plan, Step.goThere);
      return;
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.SwatSprite) return;
  if (plan.step % 4 === 1) {
    if (plan.ticks14 > plan.lasts) { succeed(b); return; }
    if (isMouse(thing) && b.isSpriteInContainer1(thing)) { gm.planFailure(); return; }
  }
  endStep(b, plan, Plan.SwatSprite);
}

export const PLANS = { [Plan.SwatSprite]: planSwatSprite };
