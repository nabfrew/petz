// How pets like a music box: they come and dance to it for as long as it plays. (Its side of it: music-box.ts.)
import type { Brain } from '@/sim/mind/brain';
import { drawnTo, traitOf } from '@/sim/mind/feelings';
import { rand2 } from '@/sim/mind/goal-manager';
import { registerGoal, registerPlan, registerState, type Filter } from '@/sim/mind/goal-registry';
import { Status, type GoalToken, type PlanToken } from '@/sim/mind/goal-tokens';
import { attributeOf, isToy, type Run, type Thing } from '@/sim/mind/sprites';
import { Attr, Emotion, Event, Need, Priority, Trait } from '@/sim/mind/words';
import { endStep, succeed } from '../mind/plans';
import { normAngle } from '../math/petmath';
import { setHeading, setSpeed } from './holding';
import { NEARLY_ALWAYS, PORT, TOY_GOAL, beginState, codeOfToy, endState, isDog, isOver, playWith, playing, sinceLast, toyDice, wouldPlayWith, type PlayingPet } from './pet-goals';
import { doSomethingElse, wakesFor } from './play-moods';
import { STIRRING } from './plush-goals';
import type { ToyRun } from './types';

export const MUSIC_BOX = 17;
const GOAL = 'MusicBox_behavior';
/** In sixtieths of a second. */
const HALF_A_SECOND = 30;
const WEIGHT = 1000;

const hears: Filter = (b, occasion, event, box, who) => {
  if (!wouldPlayWith(b, occasion, box, MUSIC_BOX, (t) => !b.isSpriteInStrongContainer1(t))) return null;
  const likes = drawnTo(b, box), byHand = who === b.cursorSprite;
  if (who !== null && who !== undefined && !byHand) return null;
  if (!byHand || event === Event.noticed) {
    const since = sinceLast(b, GOAL);
    if (since !== null && since < HALF_A_SECOND && toyDice(b, 'wish').percent(95)) return null;
  }
  return [Math.trunc(likes / 3) + WEIGHT, STIRRING.includes(event) ? Priority.urgent : Priority.whim, box, who ?? null, -1, -1, -1];
};

function begin(b: Brain, g: GoalToken): void {
  if (isOver(g)) return;
  if (toyDice(b, 'moods').percent(30) && wakesFor(b) && g.priority === Priority.urgent) {
    g.givesWay = 1;
    doSomethingElse(b, g.sp1, true);
    g.status = Status.over;
  } else playWith(b, g, MUSIC_BOX);
}

/** Its dances, in the scripts that come with the box: for the wild ones, for the lively, two for others, and a tired one. */
interface Dances { readonly wild: number; readonly lively: number; readonly calm: number; readonly slow: number; readonly tired: number }
const CAT: Dances = { wild: 100006, lively: 100008, calm: 100003, slow: 100009, tired: 100012 };
const DOG: Dances = { wild: 100009, lively: 100011, calm: 100006, slow: 100012, tired: 100015 };

function dance(b: PlayingPet): number {
  const dances = isDog(b) ? DOG : CAT, dice = toyDice(b, 'dances'), likely = (percent: number): boolean => dice.percent(percent);
  const independent = traitOf(b, Trait.independence) >= 50 && likely(NEARLY_ALWAYS), strength = b.getPetBiorhythm2(Need.energy), energetic = traitOf(b, Trait.energy);
  if (strength >= 95 && likely(50)) b.setPetBiorhythm3(Need.energy, 89);
  if (strength < 30 || (strength < 50 && energetic < 25 && likely(20)) || b.getOverallEmotionValue(Emotion.angry) > 50 || b.getOverallEmotionValue(Emotion.afraid) > 50 || likely(5)) {
    if (strength >= 30 && likely(25)) b.setPetBiorhythm3(Need.energy, 29);
    return dances.tired;
  }
  if (independent && (strength < 95 || likely(50)) && likely(85)) return dances.wild;
  if (likely(2)) return dances.wild;
  if (strength > 60 || (strength > 30 && energetic > 75) || likely(5)) return dances.lively;
  return likely(60) ? dances.calm : dances.slow;
}

const Step = { go: 8, dance: 12, dancing: 13, stop: 16, done: 20 } as const;
/** So much of it has to be on the screen, or it comes closer. */
const LEAST_SEEN = 30;
/** What it does when the music is over. */
const LOOKS_UP = 1;

/** takesStep: it has danced off the screen, and has to take a step this time. */
function danceTo(mind: Brain, pt: PlanToken): void {
  const b = playing(mind), { plan, sp1: box } = pt, { gm } = b;
  if (pt.status === 0) { pt.status = 1; pt.takesStep = 0; gm.setupGoToStep(pt, Step.go); return; }
  switch (pt.step) {
    case Step.go:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach * 2; b.facesFrom = -64; b.facesTo = 64; b.looksAround = 0; b.waitsForNothing = 1; b.atLeastAStep = pt.takesStep;
      b.locomoteToSprite1(pt.p1);
      break;
    case Step.dance: beginState(b, codeOfToy(b, box)?.state ?? 1, dance(b), box, pt.sp2); break;
    case Step.dancing: {
      const code = codeOfToy(b, box) as { getPlaying?(run: unknown, t: unknown): boolean } | null;
      if (attributeOf(box, Attr.kind) === MUSIC_BOX && !code?.getPlaying?.(b.pet.run, box)) { b.resetStack(0, 5); gm.setupGoToStep(pt, Step.stop); return; }
      const screen = b.pet.run.playpen, me = b.getDrawRect(), seen = (i: 0 | 1): number => Math.min(screen[i + 2]!, me[i + 2]!) - Math.max(screen[i]!, me[i]!);
      if (Math.min(seen(0), seen(1)) < LEAST_SEEN) { pt.takesStep = 1; gm.setupGoToStep(pt, Step.go); return; }
      break;
    }
    case Step.stop:
      b.move = LOOKS_UP;
      b.about = box;
      b.other = pt.sp2;
      b.variant = 0;
      b.resetStack(0, 5);
      b.newState(codeOfToy(b, box)?.state ?? 1);
      b.lookAtSprite1(box);
      break;
    case Step.done: succeed(b); return;
  }
  endStep(b, pt, plan);
}

/** What the scripts of the dances say. */
const LOOK = 4, LOOK_AT_OTHER = 5, PUSH = 6;
const WORKED = 3;
function dancing(b: PlayingPet, enters: boolean, leaves: boolean): void {
  if (enters) {
    b.happened = 0;
    b.mayLook = b.variant;
    b.noted = 0;
    if (b.move !== 0) b.pushUAction(b.move);
  }
  if (leaves) { endState(b); return; }
  b.ifOffscreenThenAnimateOnscreen();
  const [played, result] = b.popScript();
  if (played) return;
  const box: Thing = b.about;
  if (b.cued(LOOK_AT_OTHER)) b.lookAt(b.other);
  if (b.cued(LOOK) && (b.getHangingSprite() as Thing) !== box) b.lookAt(box);
  if (b.cued(PUSH) && b.notedToo) {
    const speed = rand2(b, 5, 20), heading = normAngle(b.getSpriteRotation1(b.sprite) - 128);
    if (isToy(box)) { setSpeed(box, speed); setHeading(box, heading); }
    b.setUsed(box);
  }
  if (result & 1) b.setPlanStepStatus(WORKED);
}

export function registerDancing(run: ToyRun): { plan: number; state: number } {
  const world = run as unknown as Run, plan = registerPlan(world, PORT, 'MusicBox_plan', danceTo), state = registerState(world, 0x61fd, PORT, 'StateMusicMetascript', dancing);
  registerGoal(world, PORT, 0x4e95, GOAL, TOY_GOAL, begin, hears);
  return { plan, state };
}
