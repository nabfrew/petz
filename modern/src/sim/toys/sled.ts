// The sled: pets jump on it and ride over the snow, out of the picture on one side and in again on the other.
import type { Brain } from '@/sim/mind/brain';
import { drawnTo, suits, traitOf } from '@/sim/mind/feelings';
import { registerGoal, registerPlan, registerState, type Filter } from '@/sim/mind/goal-registry';
import { Status, type GoalToken, type PlanToken } from '@/sim/mind/goal-tokens';
import { AdjMatch, M_ALL, T_EQ, areaHost, attributeOf, collect, getSpriteHoldingSprite, isToy, type Point, type Run, type Sprite } from '@/sim/mind/sprites';
import { Attr, Priority, Trait, Type } from '@/sim/mind/words';
import { tdiv } from '@/sim/math/petmath';
import { endStep, succeed } from '../mind/plans';
import { toy, type ToyModule } from './describe';
import { contains, middle, shifted } from './geometry';
import { toyRunClicksGrabbed } from './hand';
import { glide, moveTo } from './moving';
import { Color } from './nature';
import { PORT, TOY_GOAL, codeOfToy, goesOn, playing, toyDice, wouldPlayWith, type PlayingPet } from './pet-goals';
import { horizonAt } from './place';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

const SLED = 48;

// ---------------------------------------------------------------- the toy

/** Pixels a frame that it loses with each picture; slower than this it stops. */
const SLOWS_BY = 2, STOPS_AT = 10;
/** Down and to the side: nearly straight across, as a part of half a turn. */
const WAY = { left: 0.95, right: 0.05 };
/** How it sounds: slowly 0 to 2, faster 3 and 4. */
const FAST = 33, SLOW_SOUNDS = [0, 2] as const, FAST_SOUNDS = [3, 4] as const;

export class Sled extends Toy {
  plan = -1;
  state = -1;
  private toTheLeft = true;
  /** Frames until it comes in again. */
  private away = -1;
  private comesIn = false;

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    Object.assign(this, registerRiding(run));
  }

  private setRidden(t: ToySprite, on: boolean): void { const s = stateOf(t); s.physical = s.grabbable = s.clipable = !on; }
  private setHeading(t: ToySprite): void { stateOf(t).heading = Math.PI * (this.toTheLeft ? WAY.left : WAY.right); }
  private sound(run: ToyRun, t: ToySprite): void { const [from, to] = stateOf(t).speed > FAST ? FAST_SOUNDS : SLOW_SOUNDS; playSoundIndex(run, t, diceOf(run, t, 'sounds').range(from, to)); }

  /** A pet is on it, and off it goes; faster, if the pet looks the right way (`facing`: its turn). */
  ride(b: Brain, t: ToySprite, facing: number): void {
    const forwards = this.toTheLeft ? facing > 0 && facing < 64 : facing > -64 && facing < 0;
    this.setRidden(t, true);
    stateOf(t).speed = toyDice(b, 'sled').int(10) + (forwards ? 20 : 10);
    this.setHeading(t);
    this.sound(b.pet.run as unknown as ToyRun, t);
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (!this.getPhysical(run, t)) {
      if (this.away >= 0) this.away--;
      else {
        if (this.comesIn) this.sound(run, t);
        this.comesIn = false;
        glide(t, stateOf(t).speed, stateOf(t).heading);
        if (t.player!.empty()) this.goOn(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  private goOn(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t);
    s.speed -= SLOWS_BY;
    if (s.speed < STOPS_AT) { this.setRidden(t, false); return; }
    const [left, , right] = t.rect, [screenLeft, , screenRight] = run.playpen;
    if (right < screenLeft || left > screenRight) {
      const dice = diceOf(run, t, 'rides'), [x, y] = middle(t.rect), horizon = horizonAt(run, x), room = y - horizon - 50, half = tdiv(right - left, 2);
      this.toTheLeft = !this.toTheLeft;
      this.setHeading(t);
      const height = room > 0 ? horizon + dice.int(room) : horizon;
      moveTo(t, [this.toTheLeft ? screenRight + half + 5 : screenLeft - half - 5, height]);
      this.comesIn = true;
      this.away = dice.range(6, 15);
    }
    t.player!.pushGroup(this.toTheLeft ? 'MoveL' : 'MoveR');
  }

  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    toyRunClicksGrabbed(run, this, t, group);
    this.toTheLeft = true;
  }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void { if (kind !== Sound.pickedUp && kind !== Sound.used) super.foley(run, t, kind, stuff); }
}

// ---------------------------------------------------------------- the pets

const speedOf = (t: Sprite): number => stateOf(t).speed;

/** The part of the scene that is called so. */
function isOnSnow(b: Brain, t: Sprite): boolean {
  const { run } = b.pet, snow = collect(areaHost(run), new AdjMatch(M_ALL, [[Attr.type, T_EQ, Type.prop]]), 0, run);
  return snow.some((s) => b.getNameOf(s) === 'Snow' && contains(s.rect!, middle(t.rect!)));
}

const SWAT = 0x61;
const wantsToRide: Filter = (b, occasion, _event, sled, who) => {
  if (!wouldPlayWith(b, occasion, sled, SLED, (t) => isToy(t) && !playing(b).isSpriteInContainer1(t) && isOnSnow(b, t) && !(speedOf(t) > 0))) return null;
  if (who !== null && who !== undefined && who !== b.cursorSprite) return null;
  const feels = tdiv(drawnTo(b, sled), 3) + tdiv(suits(b, Trait.acrobatics, 100, 100) + suits(b, Trait.energy, 100, 100), 2);
  return [Math.trunc(feels * (who === b.cursorSprite ? 0.5 : 1)), Priority.urgent, sled, null, -1, -1, -1];
};

/** When it did not work, it may try once more. */
function begin(b: Brain, g: GoalToken): void {
  if (g.status === Status.fresh) {
    if (attributeOf(g.sp1, Attr.kind) !== SLED) g.status = Status.over;
    else g.pt.plan = g.tries <= 1 ? codeOfToy(b, g.sp1)!.plan : SWAT;
  } else if (g.status === Status.succeeded) g.status = Status.over;
  else if (g.status === Status.failed) {
    if (g.tries === 0 && !getSpriteHoldingSprite(b as never, g.sp1)) {
      if (toyDice(b, 'sled').percent(50)) g.tries += 1;
      b.gm.activeGoalToken().status = Status.fresh;
      b.gm.updateGoals();
    } else g.status = Status.over;
  }
}

const Step = { go: 0, ride: 4, missed: 7, done: 8 } as const;
/** tries: how often it has missed the sled. */
function rideIt(mind: Brain, pt: PlanToken): void {
  const b = playing(mind), { plan, sp1: sled } = pt, { gm } = b;
  if (pt.status === 0) { pt.status = 1; pt.tries = 0; }
  switch (pt.step) {
    case Step.go:
      b.resetLocomoteVariables0();
      b.offBy = 64;
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(pt.p1);
      break;
    case Step.ride:
      pt.goto = Step.go;
      b.target = [...middle((sled as Sprite).rect!)] as Point;
      b.attendsTo = sled;
      b.resetStack(1, 5);
      b.about = sled;
      b.newState(codeOfToy(b, sled)!.state);
      break;
    case Step.missed: {
      const times = pt.tries = pt.tries + 1;
      if (times >= 2 && toyDice(b, 'sled').percent(50)) gm.planFailure(); else gm.setupGoToStep(pt, Step.go);
      return;
    }
    case Step.done: succeed(b); return;
  }
  if (plan !== pt.plan) return;
  if (goesOn(pt) && (b.isSpriteInContainer1(sled) || b.getSpriteHoldingSprite1(sled) != null)) {
    b.resetStack(2, 5);
    gm.planFailure();
    return;
  }
  endStep(b, pt, plan);
}

/** Actions of its scripts. */
const JUMPS_ON = 0x53, SITS = 0x54, DOES_A_TRICK = 0x55;
/** What they say: it sits on it, it has left it. */
const ON_IT = 0, OFF_IT = 3;
/** Script words. */
const ALIGN_BALL_TO_POINT = 0x40000004, END = 0x40000063;
/** The ball that is on the sled, and how high above its middle. */
const SEAT = 20, SITS_ABOVE = 10;
/** It has not reached it. */
const TOO_FAR = 25;
/** So long it sits at least, in actions; and it gets off when the sled is as slow as this. */
const LEAST = 3, SLOW = 5;
const LEANS_AT_MOST = 5, TURN = 0x1e0;

/** happened: it is on it; count: how many actions; number: how it leans; variant: it gets off with a trick. */
function riding(b: PlayingPet, enters: boolean, leaves: boolean): void {
  const lean = (): void => { b.ev!('fudger.setDriftTarget', TURN, b.number); }, dice = toyDice(b, 'sled'), sled = b.about as ToySprite;
  if (enters) {
    b.happened = b.variant = b.count = b.number = 0;
    b.vm.turnsByItself = 0;
    lean();
    b.drawnWith = sled;
    b.drawnHow = sled ? 3 : -1;
    b.vm.pushScriptElements(ALIGN_BALL_TO_POINT, b.mapFromUBall(SEAT), ...b.target, END);
    b.pushUAction(JUMPS_ON);
  }
  if (leaves) {
    b.drawnWith = null;
    b.ev!('fudger.setDriftTarget', TURN, 0);
    b.drawnHow = -1;
    b.vm.turnsByItself = 1;
    return;
  }
  if (dice.percent(10)) b.makeVocalSound(null, true);
  const [played, result] = b.popScript();
  if (played) return;
  const [x, y] = b.getSpriteLocation1(sled);
  if (b.cued(ON_IT)) {
    if (Math.floor(Math.sqrt((b.target[0] - x) ** 2 + (b.target[1] - y) ** 2) + 0.5) > TOO_FAR) { b.setPlanStepStatus(Status.failed); return; }
    (b.pet.run.beh as unknown as Record<string, Sled>)[sled.id]!.ride(b, sled, b.getSpriteRotation1(b.sprite));
    b.happened = 1;
    b.lookAtUser();
  }
  if (b.cued(OFF_IT)) b.happened = 0;
  if (b.happened) {
    const [seatX, seatY] = b.getBallPoint(b.sprite, b.mapFromUBall(SEAT));
    b.setDrawRect(shifted(b.getSpriteDrawRect1(b.sprite), x - seatX, y - seatY - SITS_ABOVE));
  }
  if (!(result & 1)) return;
  if (b.variant) { b.setPlanStepStatus(Status.succeeded); return; }
  if (++b.count > LEAST && speedOf(sled) < SLOW) {
    if (!(traitOf(b, Trait.acrobatics) > 50 && dice.percent(75))) { b.setPlanStepStatus(Status.succeeded); return; }
    b.variant = 1;
    b.pushUAction(DOES_A_TRICK);
  }
  if (dice.percent(10)) b.lookAtRandomPoint();
  else if (dice.percent(10)) b.lookAtUser();
  if (!b.variant) b.pushUAction(SITS);
  if (dice.percent(10)) b.number = Math.min(b.number + 1, LEANS_AT_MOST);
  else if (dice.percent(10)) b.number = Math.max(b.number - 1, -LEANS_AT_MOST);
  lean();
  b.popScript();
}

function registerRiding(run: ToyRun): { plan: number; state: number } {
  const world = run as unknown as Run;
  registerGoal(world, PORT, 0x4e9f, 'sled_rideOnSled', TOY_GOAL, begin, wantsToRide);
  return { plan: registerPlan(world, PORT, 'sled_runAndSlidePlan', rideIt), state: registerState(world, 0x6202, PORT, 'StateJumpOnAndRideSled', riding) };
}

export const SLEDS: Record<string, ToyModule> = {
  Sled: toy(Sled, { nature: { kind: SLED, color: Color.brown, stuff: 12, size: 100, weight: 100, roughness: [20, 24], bouncy: [15, 25], rideable: 100 } }),
};
