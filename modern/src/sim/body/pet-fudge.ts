// The fudgers of one body, and what steers them: where it looks, what it turns to and hangs from, its eyelids.
import { draws } from '../context';
import { BREEDS, type Breed } from '../looks/breeds';
import { atanAngle, normAngle } from '../math/petmath';
import { middle, moveRect } from './align';
import { CURSOR, type Target } from './env';
import type { BallzBody } from './ballz-body';
import type { Point, Rect } from './frames';
import type { Fudger } from './fudger';
import { Channel, newFudgers, stepAddedBalls, stepFudgers } from './fudgers';
import { Need } from '../mind/words';
import { wholeShare, wholeSoFar } from './rounding';
import type { ScriptPlayer } from './script-player';

/** Who has the body: the faithful version's PetSprite, ToyBallz or Mouse. */
export interface Owner {
  vm: ScriptPlayer;
  xb: BallzBody;
  s: { rect: Rect };
  run: { cursorRect?: Rect | null; mouseHist?: Point[] } | null;
  brain?: { setPetBiorhythm3(which: number, value: number): void } | null;
}

export const EYELIDS = {
  /** How far closed, and how slanted (null: as they are). */
  normal: [20, 10], closed: [100, null], wide_open: [0, null], sad: [30, 40], mean: [30, -40], pleased: [65, 20], tired: [70, 10],
} as const;
export type Eyelids = keyof typeof EYELIDS;

/** The brain and the breeds still name a fudger by the place it had in the original's memory. */
export const channelAt = (place: number): number => Math.floor((place - 0x1e0) / 0xb8);

/** How much the head turns: at most this, 6 for every `headTrackAcuteness` pixels. The eyes: a tenth of the distance. */
const MOST_TURN = 64, TURN = 6, EYES = 10;
/** A swing sideways shows fully, one to the front and back a sixth of it. */
const SWING_DEPTH = 6;
const PET_HEFT = 8;

/** `pet` and `vm` are left out when goalexec.js copies this; everything else in here is copied. */
export class PetFudge {
  readonly vm: ScriptPlayer;
  fudgers: Fudger[] = newFudgers();
  readonly breedEyelids: Breed['eyelids'];
  private readonly isThinBreed: boolean;
  /** The balls its gaze and its turning start from. */
  neck: number;
  belly: number;

  constructor(readonly pet: Owner, breed: string | null = null) {
    const vm = this.vm = pet.vm, { L } = pet.xb, f = this.fudgers;
    for (const i of [Channel.Roll, Channel.Tilt]) f[i]!.setDefaultAimRate(2000, 2, 90, 4);
    for (const i of [Channel.HeadRotation, Channel.HeadTilt]) f[i]!.setDefaultAimRate(2000, 2, 90, 0);
    [f[Channel.HeadRotation]!.low, f[Channel.HeadRotation]!.high] = L.headRotationLimits;
    [f[Channel.HeadTilt]!.low, f[Channel.HeadTilt]!.high] = L.headTiltLimits;
    for (const i of [Channel.PetScale, Channel.BallScale, Channel.FirstAddedBalls]) f[i]!.setFudgerNow(0);
    for (const fudger of f) fudger.reset();
    vm.swingAutoLen = 1;
    vm.heft = PET_HEFT;
    this.breedEyelids = BREEDS[breed ?? '']?.eyelids ?? 'random';
    this.isThinBreed = BREEDS[breed ?? '']?.thin ?? false;
    this.neck = L.keyBalls.neck ?? -1;
    this.belly = L.keyBalls.belly ?? -1;
    vm.fudge = this;
  }

  /** Keeps the fudgers; what is returned puts them back. */
  remember(): () => void {
    const kept = this.fudgers.map((f) => f.copy());
    return () => { this.fudgers.forEach((f, i) => Object.assign(f, kept[i])); };
  }

  private aim(target: number, ...channels: number[]): void { for (const i of channels) this.fudgers[i]!.setAimTarget(target); }

  // ------------------------------------------------------------------ each step

  update(): void {
    const { xb } = this.pet;
    stepFudgers('pet', xb.L.defaultScales, this.fudgers, this.vm.nbs);
    stepAddedBalls(this.fudgers, xb.morph, (group, percent) => xb.morphAddedBallz(group, percent, false));
  }

  /** Moves a body that was thrown. */
  moveThrown(rect: Rect | null): void {
    const dy = this.fudgers[Channel.MoveY]!.feed(0), dx = this.fudgers[Channel.MoveX]!.feed(0);
    if (rect) moveRect(rect, dx, dy);
  }

  /** Aims at having its back to front line point at the sprite (which shows only where a script lets the fudger turn the body). */
  turnTo(sprite: Target): void {
    const [x, y] = this.pointOf(sprite), [bx, by] = this.ball(this.belly), dx = bx - x, dy = by - y;
    if (dx || dy) this.aim(normAngle(atanAngle(dy, dx) + 64), Channel.Rotation);
  }

  // ------------------------------------------------------------------ places

  private ball(ball: number): Point { return this.vm.fd.ballPoint(this.vm.nbs, this.pet.s.rect, ball); }
  private rectOf(s: Target): Rect {
    if (s === CURSOR) return this.pet.run?.cursorRect ?? [0, 0, 0, 0];
    return s.rect ?? ('s' in s ? s.s.rect : [0, 0, 0, 0]);
  }
  pointOf(s: Target): Point { return middle(this.rectOf(s)); }

  // ------------------------------------------------------------------ where it looks

  /** Keeps looking at a sprite. The rest of these end that. */
  follow(sprite: Target): void {
    this.relax();
    this.vm.tracked = sprite;
  }

  /** The step of `follow`. */
  track(sprite: Target): void {
    const point = this.pointOf(sprite);
    if (this.vm.trackEyesOnly) { this.eyesTo(point); return; }
    const mine = this.pet.s.rect[3], theirs = this.rectOf(sprite)[3];
    this.headTo(point, Math.sign(theirs - mine));
  }

  lookAt(point: Point): void {
    this.relax();
    this.headTo(point, 0);
    this.vm.tracked = null;
  }

  lookAtUser(): void {
    this.relax();
    this.headToUser();
    this.aim(0, Channel.HeadTilt);
    this.vm.tracked = null;
    this.vm.lookMode = 2;
  }
  /** The head turned against the body, so that it faces out of the screen. */
  headToUser(): void { this.aim(-this.vm.nbs.rot, Channel.HeadRotation); }

  lookForward(): void {
    this.relax();
    this.headForward();
    this.vm.tracked = null;
  }

  /** Only the eyes; null: forward. */
  eyesAt(point: Point | null): void {
    this.eyesTo(point);
    this.vm.tracked = null;
  }

  private relax(): void {
    this.vm.headTrackAcuteness = 0x18;
    this.vm.trackEyesOnly = false;
    this.eyesTo(null);
  }

  private headForward(): void {
    this.aim(0, Channel.HeadRotation, Channel.HeadTilt, Channel.EyeX, Channel.EyeY);
    this.vm.lookMode = 1;
  }

  /** From the neck to the point, or from the point to the neck when it is to look the other way. */
  private fromNeck([x, y]: Point): Point {
    const [nx, ny] = this.ball(this.neck);
    return this.vm.reverseHeadTrack ? [x - nx, y - ny] : [nx - x, ny - y];
  }

  private eyesTo(point: Point | null): void {
    const [dx, dy] = point ? this.fromNeck(point) : [0, 0];
    this.aim(wholeShare(dx, -EYES), Channel.EyeX);
    this.aim(wholeShare(dy, -EYES), Channel.EyeY);
    this.vm.lookMode = 1;
  }

  /** `side`: 1 when the point is nearer to the player than the body, -1 when it is behind it. */
  private headTo(point: Point, side: number): void {
    const { vm, fudgers } = this, [dx, dy] = this.fromNeck(point), { heading } = vm.nbs;
    this.eyesTo(point);
    let rotation = 0, tilt = 0;
    if (dx || dy) {
      const distance = Math.hypot(dx, dy), turn = Math.min(MOST_TURN, wholeShare(wholeSoFar(distance), vm.headTrackAcuteness) * TURN);
      rotation = wholeSoFar(dx * turn / distance);
      tilt = wholeSoFar(dy * turn / distance);
      if (vm.headTrackMode === 1) {
        const behind = side < 0 || (side === 0 && Math.abs(heading) > 64);
        rotation = normAngle(behind ? 128 - heading - rotation : rotation - heading);
      } else rotation -= heading;
    }
    if (vm.headTrackMode === 0) {
      // Past the middle of its back: stay on the side it is on rather than swing round to the other.
      const { low, high } = fudgers[Channel.HeadRotation]!;
      if (rotation > 130 && rotation > high && normAngle(high - heading) < -64) rotation = high;
      else if (rotation < -130 && normAngle(low - heading) > 64) rotation = low;
    }
    this.aim(normAngle(rotation), Channel.HeadRotation);
    this.aim(tilt, Channel.HeadTilt);
  }

  /** The brain's way: follow a sprite with that speed, or not at all. */
  setHeadTracking(on: boolean, sprite: Target | null, mode: number, rate: number, eyesOnly: boolean): void {
    const { vm, fudgers } = this, head = [fudgers[Channel.HeadRotation]!, fudgers[Channel.HeadTilt]!];
    this.relax();
    vm.trackEyesOnly = eyesOnly;
    vm.reverseHeadTrack = 0;
    this.aim(0, Channel.HeadCock);
    if (on && sprite !== null) {
      for (const f of head) f.setAimRate(rate);
      vm.headTrackMode = mode;
      vm.tracked = sprite;
    } else {
      this.headForward();
      for (const f of head) f.reset();
      vm.tracked = null;
    }
  }

  /** The same for a point, once. */
  setHeadTarget(point: Point, side: number): void { this.headTo(point, side); }

  // ------------------------------------------------------------------ hanging, turning

  startSwing(): void { if (this.vm.swingAutoLen) this.vm.swingLen = this.halfHeight(); }

  updateSwing(from: Target): void {
    const { vm, fudgers } = this, [x, y] = this.pointOf(from);
    if (vm.swingAutoLen) vm.swingLen = Math.max(vm.swingLen, this.halfHeight());
    fudgers[Channel.Roll]!.setSwingTarget(-x, vm.swingLen);
    fudgers[Channel.Tilt]!.setSwingTarget(-wholeShare(y, SWING_DEPTH), vm.swingLen);
  }
  private halfHeight(): number { const [, top, , bottom] = this.pet.s.rect; return wholeShare(bottom - top, 2); }

  /** Tilt, turn and roll; one that is no angle stays as it is. `now`: at once. */
  setXyzRotation(tilt: number, rotation: number, roll: number, now: boolean): void {
    for (const [i, v] of [[Channel.Tilt, tilt], [Channel.Rotation, rotation], [Channel.Roll, roll]] as const) {
      if (!(v >= -128 && v <= 128)) continue;
      const f = this.fudgers[i]!;
      if (now) f.setFudgerNow(v); else { f.aimOff = 0; f.setAimTarget(v); }
    }
  }

  // ------------------------------------------------------------------ eyelids

  resetEyelids(): void {
    const { LeftLid, RightLid, LeftLidTilt, RightLidTilt } = Channel;
    for (const i of [LeftLid, RightLid, LeftLidTilt, RightLidTilt]) this.fudgers[i]!.reset();
    this.aim(20, LeftLid, RightLid);
    this.aim(0, LeftLidTilt, RightLidTilt);
  }

  eyelids(how: Eyelids): void {
    if (how === 'normal' && this.breedEyelids !== 'plain') { this.eyelidsOfBreed(this.breedEyelids); return; }
    const [closed, slant] = EYELIDS[how];
    this.aim(closed, Channel.LeftLid, Channel.RightLid);
    if (slant !== null) this.aim(slant, Channel.LeftLidTilt, Channel.RightLidTilt);
  }

  private eyelidsOfBreed(eyelids: Exclude<Breed['eyelids'], 'plain'>): void {
    if (eyelids === 'random') {
      const d = draws(this.vm.rng, 'body/eyes');
      this.aim(d.range(20, 50), Channel.LeftLid);
      this.aim(d.range(20, 50), Channel.RightLid);
      this.aim(d.range(5, 25), Channel.LeftLidTilt);
      this.aim(d.range(5, 25), Channel.RightLidTilt);
      return;
    }
    this.aim(eyelids[0], Channel.LeftLid, Channel.RightLid);
    this.aim(eyelids[1], Channel.LeftLidTilt, Channel.RightLidTilt);
    if (this.isThinBreed) this.pet.brain?.setPetBiorhythm3(Need.fatness, 0);
  }
}
