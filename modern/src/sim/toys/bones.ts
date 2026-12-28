// The toys that are a body of balls and little else: bones, sticks, the tug toy, the milk bottle.
import { BodyToy, eitherSide, type Aims } from './body-toy';
import type { ToyRun, ToySprite } from './types';

/** Lies flat when it was put down, any way when it was thrown. */
export class Bone extends BodyToy {
  static override MOUTH_BALL = 2;
  static override HAND_BALL = 4;
  static override GRIPS = { end: 4, holdsEnd: [2, 64], holdsOther: [4, -64], otherwise: [3, 0] } as const;
  override getRestingX(run: ToyRun, t: ToySprite, put: boolean): number { return put ? 0 : eitherSide(run, t); }
  override getRestingY(run: ToyRun, t: ToySprite, put: boolean): number { return put ? 0 : eitherSide(run, t); }
}

/** Never lies quite flat. Comes out of the case upright. */
export class Stick extends BodyToy {
  static override MOUTH_BALL = 0;
  static override HAND_BALL = 6;
  static override GRIPS = { end: 6, holdsEnd: [0, 64], holdsOther: [6, -64], otherwise: [3, 0] } as const;
  override getGrabbedZ(): number { return -96; }
  // (lying as it does about its length, a little to one side or the other, is what any toy does)
  override getRestingX(run: ToyRun, t: ToySprite, put: boolean): number { return put ? super.getRestingZ(run, t, put) : eitherSide(run, t); }
  override getRestingY(run: ToyRun, t: ToySprite, put: boolean): number { return put ? super.getRestingZ(run, t, put) : eitherSide(run, t); }
}

/** A pet pulls at the one end, the player or another pet at the other. */
export class TugToy extends BodyToy {
  static override MOUTH_BALL = 13;
  static override HAND_BALL = 16;
  static override STRETCH = true;
  static override MAX_STRETCH = 100;
  static override PRE_TILT: Aims = [-64, 0, 0];
  static override PRE_TURN: Aims = [0, 0, 64];
  static override PRE_ROLL: Aims = [0, 0, 0];
  static override GRIPS = { end: 0, holdsEnd: [4, 128], holdsOther: [0, 0], otherwise: [3, 64] } as const;
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    this.runUpdateTugging(run, t);
  }
}

/** For the young ones, out of the player's hand. */
export class MilkBottle extends BodyToy {
  static override GRAB_CURS = 5;
  static override MOUTH_BALL = 3;
  static override HAND_BALL = 1;
  static override STRETCH = true;
  static override GRIPS = { end: 2, holdsEnd: [1, 64], holdsOther: [2, -64], otherwise: [0, 0] } as const;
  override getGrabbedZ(): number { return 64; }
  override getRestingZ(): number { return this.getGrabbedZ(); }
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    this.runUpdateTugging(run, t);
  }
}
