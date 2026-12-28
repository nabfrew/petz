// After it has been let go, a pet looks at one toy after the other and may then want one of them.
import { petDraws, pick, type Brain } from '../brain';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { Reset } from '../../body/script-player';
import { CASE, getAllToys, isShelfHere, isShelfMinimized } from '../sprites';
import { Event, Goal, Move, Plan, State } from '../words';

/** Below this it may be tempted. */
const NOT_PRESSING = 76;

const lookAtNext = (b: Brain): void => { b.setHeadTracking(1, b.toys[b.number2] ?? null, 0, 2500, 0); };

/** Either those that lie about or those in the open case. */
export function lookAroundAtToys(b: Brain, begins: boolean, ends: boolean): void {
  const chance = petDraws(b, 'look-at-toys');
  if (begins) {
    b.toys = getAllToys(b, false, isShelfHere(b) && chance.percent(50) && !isShelfMinimized(b) ? CASE : null);
    b.number2 = b.count = b.mayLook = 0;
    if (b.move !== 0) b.pushUAction(b.move);
    if (!b.toys[0]) b.lookAtRandomPoint(); else lookAtNext(b);
  }
  if (ends) { b.stopAnySocialDiversion(); return; }
  b.comeBackOnScreen();
  const [played, result] = b.popScript();
  if (played) return;
  if (++b.count > 8 && chance.percent(10)) {
    do b.number2++; while (b.number2 < b.toys.length && !b.toys[b.number2]);         // (some may have gone meanwhile)
    if (b.number2 < b.toys.length) lookAtNext(b);
    b.count = 0;
  }
  if (!(result & 1)) return;
  if (b.number2 < b.toys.length && !chance.percent(b.number2 * 3 + 5)) {
    b.pushUAction(b.move);
    b.popScript();
    return;
  }
  const wants = pick(chance, b.toys);
  if (wants && b.gm.activeGoalToken().priority < NOT_PRESSING) b.pushEvent(Event.dropIn, wants, null);
  b.setPlanStepStatus(Status.succeeded);
}

const LOOK = 0, DONE = 4;

export function planLookAroundAtToys(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) plan.status = Status.running;
  if (plan.step === LOOK) {
    b.move = Move.stand;
    b.resetStack(Reset.AfterAction, 5);
    b.newState(State.lookAroundAtToys);
  } else if (plan.step === DONE) { succeed(b); return; }
  endStep(b, plan, Plan.LookAroundAtToys);
}

/** Never wished for, only given. */
export function lookAround(_b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.LookAroundAtToys;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.lookAroundAtToys]: lookAroundAtToys };
export const PLANS = { [Plan.LookAroundAtToys]: planLookAroundAtToys };
export const GOALS = { [Goal.LookAroundAtToys]: lookAround };
