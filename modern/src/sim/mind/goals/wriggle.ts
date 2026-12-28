// What a newborn does by itself: it wriggles where it lies, its eyes shut, and as it gets older it crawls about a little.
import { petDraws, type Brain } from '../brain';
import { normAngle } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { Goal, Move, Need, Plan } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'wriggle');

/** Steps, times four, with some of their phases: round to one side, to the other, or straight on. */
const Step = { left: 0, hasTurnedLeft: 2, right: 4, hasTurnedRight: 6, ahead: 8, hasCrawled: 10, done: 16, giveUp: 20 } as const;
/** It turns by so much at a time. */
const TURN = 2;
/** So often it goes on, in percent, and so many times at most. */
const GOES_ON = 75, TURNS = 11, CRAWLS = 5;

/** It is about to crawl off the ground or out of the picture. */
function isAtEdge(b: Brain): boolean {
  const way = b.getSpriteRotation1(b.sprite), [x, y] = b.getSpriteLocation1(b.sprite), room = b.reach * 2, [left, top, right, bottom] = b.screen();
  if (way >= -32 && way < 32) return y >= bottom - room;
  if (way >= 32 && way < 96) return x <= left + room;
  if (way >= -96 && way < -32) return x >= right - room;
  return y >= b.areaHorizonAt(left, top) + room;
}

/** moves: how many it has made. */
function planNewbornCrawl(b: Brain, plan: PlanToken): void {
  const { gm } = b, number = plan.plan, chance = dice(b), rotation = b.vm.fudge.fudgers[Channel.Rotation]!;
  const goTo = (step: number): void => { gm.setupGoToStep(plan, step); };
  if (plan.status === Status.fresh) {
    b.vm.turnsByItself = 0;
    rotation.setAimRate(1);
    plan.status = Status.running;
    plan.moves = 0;
    const mother = b.findPetByDependentId(b.motherId ?? -1);
    b.number = mother !== null ? normAngle(b.getAngleBetweenSprites2(b.sprite, mother)) : 0;
    if (chance.percent(40)) { goTo(Step.ahead); return; }
    if (chance.percent(50)) { goTo(Step.right); return; }
  }
  const crawl = (move: number): void => { plan.moves++; b.playUAction4(move, 0, plan.sp1, plan.sp2, true); };
  switch (plan.step) {
    case Step.left: case Step.right: {
      const isLeft = plan.step === Step.left;
      rotation.setFudgerNow(normAngle(b.getSpriteRotation1(b.sprite) + (isLeft ? TURN : -TURN)));
      crawl(isLeft ? Move.crawlLeft : Move.crawlRight);
      break;
    }
    case Step.hasTurnedLeft: case Step.hasTurnedRight: goTo(chance.percent(GOES_ON) && plan.moves < TURNS ? plan.step - 2 : Step.done); return;
    case Step.ahead:
      if (isAtEdge(b)) { goTo(Step.giveUp); return; }
      crawl(Move.tumbleAway);
      break;
    case Step.hasCrawled: goTo(chance.percent(GOES_ON) && plan.moves < CRAWLS ? Step.ahead : Step.giveUp); return;
    case Step.done: case Step.giveUp:
      rotation.setDriftTarget(0);
      b.vm.turnsByItself = 1;
      if (plan.step === Step.done) succeed(b); else gm.planFailure();
      return;
  }
  endStep(b, plan, number);
}

function newbornWriggle(b: Brain, goal: GoalToken): void {
  const { pt } = goal, chance = dice(b);
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    b.eyes('closed');
    pt.plan = Plan.Metascript;
    const age = b.bio[Need.age]!.getVal();
    if (age > 0 && chance.percent(age * 2)) {
      if (chance.percent(25)) pt.plan = Plan.NewbornCrawl; else pt.move = Move.wriggle;
    } else pt.move = Move.lookUpNewborn;
    pt.busy = pt.makesRoom = 0;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.NewbornCrawl]: planNewbornCrawl };
export const GOALS = { [Goal.NewbornWriggle]: newbornWriggle };
