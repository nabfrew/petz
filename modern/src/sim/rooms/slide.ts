// Running and sliding on the snow: a pet turns its back, takes a run and slides on over the snow, a few times.
import '../pet/petbrain';                                // (first: see goals.ts)
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '@/sim/mind/brain';
import { isFit, suits } from '@/sim/mind/feelings';
import { registerGoal, registerPlan, registerState, type Filter } from '@/sim/mind/goal-registry';
import type { PlanToken } from '@/sim/mind/goal-tokens';
import type { Run, Thing } from '@/sim/mind/sprites';
import { utilSprite } from '@/sim/mind/events';
import { ANY_WAY, Event, NO_THROW, Occasion, Priority, Species, Trait } from '@/sim/mind/words';
import { overlap } from '@/sim/toys/geometry';
import { across, down } from '@/sim/toys/heading';
import { horizonAt } from '@/sim/toys/place';
import { endStep, succeed } from '@/sim/mind/plans';
import { normAngle } from '../math/petmath';
import { removeDirt } from '../mind/goals/metascript';
import { SNOW_FLAGS, atOnce, isPlayTime, mayAtItsAge } from './goals';
import type { RoomRun } from './room';

/** What this asks of the faithful version's part of a mind. The fields are the faithful version's: a slide's angle, speed and whether it has begun. */
interface Slider extends Omit<Brain, 'pet'> {
  readonly pet: Brain['pet'] & { readonly run: RoomRun };
  variant: number; noted: number; move: number; about: Thing; other: Thing; number3: number; number2: number; mayLook: number; happened: number;
  getSpriteLocation1(thing: Thing): [x: number, y: number];
  getSpriteRotation1(thing: Thing): number;
  getDrawPoint(): [x: number, y: number];
  setDrawPoint(x: number, y: number): void;
  pushUAction(action: number): void;
  pushDogAction(action: number): void;
  pushCatAction(action: number): void;
  newState(state: number): void;
  gimmeSpace0(): void;
  popScript(): [popped: boolean, result: number];
  cued(cue: number): boolean;
  lookAt(thing: Thing): void;
  isShelfHere(): boolean;
  setPlanStepStatus(status: number): void;
  ifOffscreenThenAnimateOnscreen(): void;
  stopAnySocialDiversion(): void;
}
const sliderOf = (b: Brain): Slider => b as unknown as Slider;
const dice = (b: Slider) => petDraws(b as unknown as Brain, 'room/slide');

const PORT = 'DEF ', NAME = 'snowscene_runAndSlide';
const SLIDES = 0x1cc, LEFT_TURN = 0x42, RIGHT_TURN = 0x43;

/** The number of the plan and of the state: with the marker that stands for the snow, where the faithful version has them. */
interface Marker { vars: { plan?: number; state?: number } }
const markerOf = (sprite: unknown): Marker['vars'] => (sprite as Marker).vars;

/** Playful and lively pets like it. */
const wantsToSlide: Filter = (b, occasion, event, sp1) => {
  if (!mayAtItsAge(b, SNOW_FLAGS) || occasion !== Occasion.event || !isFit(b) || !isPlayTime(b)) return null;
  if (sp1 == null || event !== Event.sight || b.getNameOf(sp1) !== 'RunAndSlide') return null;
  return [Math.trunc((suits(b, Trait.playfulness, 100, 50) + suits(b, Trait.energy, 100, 50)) / 2), Priority.urgent, sp1, null, -1, -1, -1];
};

/** How near a pet is to where the ground ends: nearer than its own size, it can slide no farther. */
const isAtHorizon = (b: Slider, [x, y]: readonly [number, number]): boolean => y - horizonAt(b.pet.run as never, x) < (b as unknown as Brain).reach;

/** The steps of the plan: the game counts in fours, with the last ones for how a step went. */
const Step = { turn: 0, slide: 4, again: 8, makeRoom: 12, haveRoom: 14 } as const;

/** slides: how often it has slid. makesRoom: 1 to make room for itself first. */
function slidePlan(mind: Brain, pt: PlanToken): void {
  const b = sliderOf(mind), before = pt.plan, { gm } = mind, me = mind.sprite;
  if (pt.status === 0) {
    pt.status = 1;
    pt.slides = 0;
    if (pt.makesRoom === 1) { gm.setupGoToStep(pt, Step.makeRoom); return; }
  }
  switch (pt.step) {
    case Step.turn:
      mind.detachSprites(NO_THROW, ANY_WAY);
      // with its back to us and no ground left in front of it, it turns round
      if (Math.abs(b.getSpriteRotation1(me)) <= 96 || !isAtHorizon(b, b.getSpriteLocation1(me))) { gm.setupGoToStep(pt, Step.slide); return; }
      b.playUAction4(dice(b).percent(50) ? LEFT_TURN : RIGHT_TURN, 0, pt.sp1, pt.sp1, true);
      break;
    case Step.slide:
      beginSlide(b, pt.move, pt.sp1, pt.sp2);
      pt.slides = pt.slides + 1;                       // (that may have ended in the same frame, and this begun again)
      break;
    case Step.again: {
      const slides = pt.slides;
      if (dice(b).percent(slides > 6 ? 98 : slides * 15)) succeed(mind);
      else gm.setupGoToStep(pt, Step.turn);
      return;
    }
    case Step.makeRoom: b.gimmeSpace0(); break;
    case Step.haveRoom: gm.setupGoToStep(pt, Step.turn); return;
  }
  endStep(mind, pt, before);
}

function beginSlide(b: Slider, action: number, sp1: Thing, sp2: Thing): void {
  b.variant = 0;
  b.resetStack(0, 5);
  b.move = 0;
  b.about = sp1;
  b.other = sp2;
  if (b.adjSpecies === Species.dog) b.pushDogAction(action); else b.pushCatAction(action);
  b.newState(markerOf(sp1).state!);
}

/** In its actions: look at the other one, look at this one, and now it slides. */
const LOOK_AT_OTHER = 5, LOOK = 4, SLIDE = 27;
const WORKED = 3;
/** Angles of the game: 256 to a turn. */
const TURN = 256;

/** One frame of a slide. */
export function slideOn(b: Slider): void {
  if (b.number2 <= 0) b.noted = 0;
  const [x, y] = b.getSpriteLocation1(b.sprite), speed = b.number2;
  // It slides the way it looks: 0 towards us, a quarter turn less to the right. The original takes the opposite angle, and
  // for radians, so that it slides anywhere (OB-492).
  const heading = isOn(fixesOf(b.pet.run), 'OB-492') ? normAngle(b.number3 + 0x80 + 0x40) * 2 * Math.PI / TURN : b.number3;
  b.setDrawPoint(x + Math.trunc(across(heading, speed)), y + Math.trunc(down(heading, speed)));
  b.number2--;
}

function slideState(b: Slider, enters: boolean, leaves: boolean): void {
  if (enters) {
    b.mayLook = b.variant;
    b.happened = 0;
    b.noted = 0;
    b.number3 = normAngle(b.getSpriteRotation1(b.sprite) - 0x80);
    b.number2 = 0;
    if (b.move !== 0) b.pushUAction(b.move);
  }
  if (leaves) {
    if (b.earth !== null) { removeDirt(b); b.earth = null; }
    b.stopAnySocialDiversion();
    b.ev!('fudger.setDriftTarget', 0x1e0, 0);
    return;
  }
  b.ifOffscreenThenAnimateOnscreen();
  const [popped, result] = b.popScript();
  if (popped) return;
  const { run } = b.pet;
  if (b.cued(LOOK_AT_OTHER)) b.lookAt(b.other);
  if (b.cued(LOOK) && (b.getHangingSprite() as Thing) !== b.about) b.lookAt(b.about);
  if (b.cued(SLIDE) && !b.noted) {
    b.noted = 1;
    b.number2 = b.mapTraitToRange(Trait.energy, 25, 15);
  }
  if (b.isShelfHere() && overlap(run.case!.s.rect!, b.sprite.rect!)) b.setPlanStepStatus(WORKED);
  if (isAtHorizon(b, b.getDrawPoint())) b.setPlanStepStatus(WORKED);
  if (b.noted) slideOn(b);
  if (result & 1 && !b.noted) b.setPlanStepStatus(WORKED);
}

export function registerSlide(run: RoomRun): void {
  const world = run as unknown as Run, marker = markerOf(utilSprite(world, 'runAndSlide'));
  registerGoal(world, PORT, 0x4e9e, NAME, SNOW_FLAGS, atOnce((_b, g) => { g.pt.plan = markerOf(g.sp1).plan!; g.pt.move = SLIDES; g.pt.sp1 = g.sp1; }), wantsToSlide);
  marker.plan = registerPlan(world, PORT, NAME, slidePlan);
  marker.state = registerState(world, 0x6201, PORT, 'StateRunAndSlide', slideState);
}
