// Toys with a body of balls, drawn like a pet: bones, sticks, the tug toy, the milk bottle, and hats and the
// dirt a dog digs up. They turn in the air, swing in the hand, and lie in a pet's mouth the way it holds its head.
//
// Angles are 256 to a full turn. This module must not import hand.ts, not even through others: the case's modules load it.
import { tellOfToy } from '@/sim/session/tips';
import { setDirtyRect, setDirtyRegion } from './holding';
import { Channel } from '@/sim/body/fudgers';
import { copyBodyState, type BodyState } from '@/sim/body/body-state';
import { COS, atanAngle, tdiv } from '@/sim/math/petmath';
import { Attr, Kind } from '@/sim/mind/words';
import { CURSOR, PetzMatch, areaHost, collect, type Point, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { shifted, whole } from './geometry';
import { announceLetGo, announceTaken, heldAt, setHoldPoint } from './handled';
import { clipToPlaypen } from './place';
import { diceOf } from './sounds';
import { recordOf, stateOf } from './state';
import { THROWN, Toy } from './toy';
import { ToyBody, type BodyRun } from './toy-body';
import type { Balls, BallBody, ToyRun, ToySprite } from './types';

/** How a toy is turned. */
type Turned = [tilt: number, turn: number, roll: number];
/** Which of its balls a pet takes it by, and at what angle. */
export type Grip = readonly [ball: number, angle: number];

interface InMouth {
  /** The pet that pulls at it while the player holds it. */
  puller: Sprite | null;
  /** How a pet has it: along its head (0, 1: by the one end or the other), 2: across two of its balls, 3: held up like a bottle. */
  carriedHow: number;
  /** Whose hand it swings in. */
  swingsIn: Thing;
  /** The pet's ball that holds it (the goals set it). */
  holdingBall: number;
}
const inMouthOf = recordOf<InMouth>({ puller: () => null, carriedHow: () => 1, swingsIn: () => null, holdingBall: () => -1 });

/** In the air it tumbles, and nothing slows it down much; on the ground it lies still. */
const ROUGHNESS = { inTheAir: 3, onTheGround: 40 };
/** Balls of a pet, by their numbers for all breeds: where it takes most things, and a bottle. */
const MOUTH = 3, LIPS = 19;
/** The ends of what lies across a pet. */
const ACROSS = [21, 20] as const;
/** As an angle: leave it as it is. */
const AS_IT_IS = 666;
/** Nothing is this far away. */
const FAR = 0x7fffffff;

const rest = (run: ToyRun, t: ToySprite) => diceOf(run, t, 'rest');
/** A little to one side or the other. */
const aLittle = (run: ToyRun, t: ToySprite): number => rest(run, t).int(17) - 8;
/** Lying on the one side or the other, never quite straight. */
export function eitherSide(run: ToyRun, t: ToySprite): number {
  return rest(run, t).int(2) ? aLittle(run, t) : halfTurn(rest(run, t).int(17) + 120);
}

/** The same angle between -128 and 128. */
export const halfTurn = (angle: number): number =>
  (angle < -128 ? angle + 256 * Math.ceil((-128 - angle) / 256) : angle > 128 ? angle - 256 * Math.ceil((angle - 128) / 256) : angle);

const distance = ([x, y]: Point, [x2, y2]: Point): number => Math.sqrt((x - x2) ** 2 + (y - y2) ** 2);
const nearest = (n: number): number => Math.round(n);
const handAt = (run: ToyRun): Point => run.chist[0]!;

function ballOnScreen(balls: Balls, state: BodyState, [left, top]: readonly number[], ball: number): Point {
  const { balls: at, bbox } = balls.getCartesian(state);
  return [at[ball]![0]! - bbox[0]! + left!, at[ball]![1]! - bbox[1]! + top!];
}
type PetBodyOnScreen = { readonly xb: Balls; readonly vm: { readonly nbs: BodyState }; readonly s: Sprite; mapFromUBall(ball: number): number };
const bodyOf = (pet: Sprite): PetBodyOnScreen => pet.pet as unknown as PetBodyOnScreen;
function petBall(pet: Sprite, ball: number): Point {
  const p = bodyOf(pet);
  return ballOnScreen(p.xb, p.vm.nbs, p.s.rect, p.mapFromUBall(ball));
}

/** Angles for the turns that come before those of the body itself, for each way a pet can have it: pulled at, by the one end, by the other. */
export type Aims = readonly [pulled: number, oneEnd: number, otherEnd: number];

/** How a toy is laid between two points (alignToPoints). */
interface Between {
  /** It may be drawn out, or pressed together, to fit. */
  longer?: boolean;
  shorter?: boolean;
  /** Which end is exactly where it should be; otherwise both are off by the same. */
  exact?: 'first';
}

export class BodyToy extends Toy {
  /** Its body, among those of the game's toys, or in its own files. */
  static LNZ: string | null = null;
  /** The balls that a pet and the hand hold it by. */
  static MOUTH_BALL = -1;
  static HAND_BALL = -1;
  /** It gives when both pull; to this length at most. */
  static STRETCH = false;
  static MAX_STRETCH = 1000;
  static PRE_TILT: Aims = [12, 0, 0];
  static PRE_TURN: Aims = [0, 0, -64];
  static PRE_ROLL: Aims = [64, 0, 0];
  /** What a pet takes it by when it takes it by an end (the one it holds already is `end`, or another), and otherwise. */
  static GRIPS: { readonly end: number; readonly holdsEnd: Grip; readonly holdsOther: Grip; readonly otherwise: Grip } | null = null;
  protected get kind(): typeof BodyToy { return this.constructor as typeof BodyToy; }

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(inMouthOf(t), { puller: null, carriedHow: 1, holdingBall: inMouthOf(t).holdingBall });
    t.strip = null;
    t.player = null;
  }

  body(t: ToySprite): BallBody { return t.ballz!; }

  // ---------------------------------------------------------------- made, and how it is turned

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    this.initLnzAndScp(run, t);
    super.initExtra(run, t, first);
  }
  initLnzAndScp(run: ToyRun, t: ToySprite): void { this.buildBody(run, t, this.kind.LNZ!); }
  buildBody(run: ToyRun, t: ToySprite, name: string): void {
    this.setAdj(t, Attr.body, 100);
    new ToyBody(run as BodyRun, t, name, () => this.resting(run, t, true));
  }

  /** How it is turned when it is taken out of the case, and when it lies on the ground (`put`: it was put there, not thrown). */
  getGrabbedX(_run: ToyRun, _t: ToySprite): number { return 0; }
  getGrabbedY(_run: ToyRun, _t: ToySprite): number { return 0; }
  getGrabbedZ(_run: ToyRun, _t: ToySprite): number { return 0; }
  getRestingX(_run: ToyRun, _t: ToySprite, _put: boolean): number { return 0; }
  getRestingY(_run: ToyRun, _t: ToySprite, _put: boolean): number { return 0; }
  getRestingZ(run: ToyRun, t: ToySprite, _put: boolean): number { return aLittle(run, t); }
  private resting(run: ToyRun, t: ToySprite, put: boolean): Turned {
    const roll = this.getRestingZ(run, t, put), turn = this.getRestingY(run, t, put), tilt = this.getRestingX(run, t, put);
    return [tilt, turn, roll];
  }

  /** The turns before those of the body: they undo what the shape of the toy would do. */
  private preTurn(t: ToySprite, [tilt, turn, roll]: readonly [number | null, number | null, number | null]): void {
    const body = this.body(t);
    if (tilt !== null) body.aim(Channel.PreTilt, tilt);
    if (turn !== null) body.aim(Channel.PreRotation, turn);
    if (roll !== null) body.aim(Channel.PreRoll, roll);
  }
  private preTurnFor(way: 0 | 1 | 2): [number, number, number] { return [this.kind.PRE_TILT[way]!, this.kind.PRE_TURN[way]!, this.kind.PRE_ROLL[way]!]; }

  private tumble(run: ToyRun, t: ToySprite): void {
    this.setAdj(t, Attr.roughness, ROUGHNESS.inTheAir);
    const dice = rest(run, t), side = dice.int(2) ? 1 : -1;
    this.body(t).drift(Channel.Roll, side * (16 + dice.int(16)));
  }
  private lieDown(run: ToyRun, t: ToySprite, put: boolean): void {
    this.setAdj(t, Attr.roughness, ROUGHNESS.onTheGround);
    this.body(t).setXyzRotation(...this.resting(run, t, put), false);
    this.preTurn(t, [0, 0, 0]);
  }

  // ---------------------------------------------------------------- every frame

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { speed, bounced } = stateOf(t);
    if (!(speed > THROWN)) { if (this.getAdj(t, Attr.roughness) === ROUGHNESS.inTheAir) this.lieDown(run, t, false); }
    else if (bounced) this.tumble(run, t);
    this.body(t).clearAimOffs();
    this.popScriptOnHoldPoint(run, t);
    this.fixRects(run, t, false);
  }

  /** It turns about the place it is held by. */
  popScriptOnHoldPoint(run: ToyRun, t: ToySprite): void {
    const [x, y] = heldAt(run, t);
    this.body(t).popScriptLight();
    const [x2, y2] = heldAt(run, t);
    if (x2 !== x || y2 !== y) setHoldPoint(run, t, x, y);
  }

  clip(run: ToyRun, t: ToySprite): void { clipToPlaypen(run, t); }

  // ---------------------------------------------------------------- taken and let go

  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    if (t.vars.rem_host === 'case' || t.vars.rem_host === 'closet') {
      this.body(t).setXyzRotation(this.getGrabbedX(run, t), this.getGrabbedY(run, t), this.getGrabbedZ(run, t), true);
      this.popScriptOnHoldPoint(run, t);
      this.fixRects(run, t, false);
    }
    super.remInHostExtra(run, t, grabbed, resting);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite, _group: string | null): void {
    announceTaken(run, this, t);
    tellOfToy(run, t);
    inMouthOf(t).swingsIn = stateOf(t).holder === CURSOR ? CURSOR : null;
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, _dropped: string | null, _resting: string | null): void {
    announceLetGo(run, this, t);
    this.clip(run, t);
    Object.assign(inMouthOf(t), { swingsIn: null, puller: null });
    if (stateOf(t).speed > THROWN) this.tumble(run, t);
    else this.lieDown(run, t, true);
  }

  // ---------------------------------------------------------------- pets

  getFreeBallToAttachTo(_run: ToyRun, _t: ToySprite, byAnEnd: number, holds: number): Grip | null {
    const grips = this.kind.GRIPS;
    if (!grips) return null;
    return byAnEnd !== 1 ? grips.otherwise : holds === grips.end ? grips.holdsEnd : grips.holdsOther;
  }

  private mouthOf(t: ToySprite, pet: Sprite): Point { return petBall(pet, this.getAdj(t, Attr.kind) === Kind.bottle ? LIPS : MOUTH); }
  toyDistFromPetMouth(_run: ToyRun, t: ToySprite, pet: Sprite): number {
    return whole(distance(this.body(t).ballOffset(this.kind.MOUTH_BALL), this.mouthOf(t, pet)));
  }
  handDistFromPetMouth(run: ToyRun, t: ToySprite, pet: Sprite): number { return whole(distance(handAt(run), this.mouthOf(t, pet))); }

  private closestPet(run: ToyRun, t: ToySprite): Sprite | null {
    let closest: Sprite | null = null, least = FAR;
    for (const pet of collect(areaHost(run as never), new PetzMatch(), 0, run as never)) {
      if (!bodyOf(pet).xb) continue;                      // (a pet of a test, without a body)
      const d = this.toyDistFromPetMouth(run, t, pet);
      if (d < least) { closest = pet; least = d; }
    }
    return closest;
  }

  /** Moves it so that one of its balls is there. */
  private putBall(t: ToySprite, ball: number, [x, y]: Point): void {
    const [ballX, ballY] = this.body(t).ballOffset(ball);
    this.body(t).setDrawRect(shifted(t.rect, x - ballX, y - ballY));
  }

  /** Rolls and tips it so that it points from the hand to the mouth. */
  private pointAlong(t: ToySprite, dx: number, dy: number): void {
    const body = this.body(t), deep = tdiv(COS[body.vm.nbs.rot + 128]!, 5), across = whole(Math.sqrt(deep * deep + dy * dy));
    if ((across === 0 && dx === 0) || (deep === 0 && dy === 0)) return;
    body.aim(Channel.Roll, atanAngle(across, dx) - 64);
    body.aim(Channel.Tilt, atanAngle(deep, dy));
  }

  /** Lays it from one point to another: its mouth end at the first, its hand end at the second. */
  private alignToPoints(t: ToySprite, from: Point, to: Point, { longer, shorter, exact }: Between): void {
    if (from[0] === to[0] && from[1] === to[1]) return;
    const { MOUTH_BALL, HAND_BALL, MAX_STRETCH } = this.kind, body = this.body(t), { vm, xb } = body, state = vm.nbs;
    for (const channel of [Channel.PreRotation, Channel.PreRoll, Channel.PreTilt]) vm.fudgers[channel]!.aimOff = 0;
    this.preTurn(t, this.preTurnFor(0));
    state.scale_xyz[2] = 0;
    const down = to[1] - from[1], right = to[0] - from[0];
    state.roll = atanAngle(right, down);

    const ends = (): { rect: Rect; mouth: Point; hand: Point } => {
      xb.getCartesian(state);
      const rect = state.bounds!.slice(0, 4) as Rect;
      return { rect, mouth: ballOnScreen(xb, state, rect, MOUTH_BALL), hand: ballOnScreen(xb, state, rect, HAND_BALL) };
    };
    // twice, since the balls do not grow with it
    for (let i = 0; i < 2 && (longer || shorter); i++) {
      const { mouth, hand } = ends(), length = nearest(distance(mouth, hand)), wanted = Math.min(nearest(distance(from, to)), MAX_STRETCH);
      if (length === 0) continue;
      const change = tdiv((state.pet_scale + state.scale_xyz[2]!) * wanted, length) - state.pet_scale;
      state.scale_xyz[2] = (change > 0 && !longer) || (change < 0 && !shorter) ? 0 : change;
    }
    const { rect, mouth, hand } = ends();
    const off: Point = exact === 'first' ? [from[0] - mouth[0], from[1] - mouth[1]]
      : [tdiv(to[0] - hand[0] + from[0] - mouth[0], 2), tdiv(from[1] - mouth[1] + to[1] - hand[1], 2)];
    body.setDrawRect(shifted(rect, ...off));
    vm.cbs = copyBodyState(state);
  }

  /** For toys that a pet and the player can both pull at: every frame, after `update`. */
  protected runUpdateTugging(run: ToyRun, t: ToySprite): void {
    const { holder } = stateOf(t), mouth = inMouthOf(t), hand = handAt(run);
    if (holder === null) return;
    if (holder !== CURSOR) {
      if (!mouth.puller) this.lieDown(run, t, true);
    } else if (mouth.puller) {
      this.preTurn(t, this.preTurnFor(0));
      const at = this.mouthOf(t, mouth.puller);
      if (this.kind.STRETCH) this.alignToPoints(t, at, hand, { longer: true, shorter: true, exact: 'first' });
      else {
        this.pointAlong(t, at[0] - hand[0], hand[1] - at[1]);
        this.putBall(t, this.kind.HAND_BALL, hand);
        this.putBall(t, this.kind.MOUTH_BALL, this.mouthOf(t, mouth.puller));
      }
    } else {
      // it turns towards the nearest pet
      const pet = this.closestPet(run, t);
      if (pet) {
        this.alignToPoints(t, this.mouthOf(t, pet), hand, { shorter: true, exact: 'first' });
        this.putBall(t, this.kind.HAND_BALL, hand);
      } else {
        mouth.swingsIn = CURSOR;
        this.preTurn(t, [0, null, null]);
      }
    }
    this.clip(run, t);
  }

  /** A pet has it, and moves. `follows`: it goes with the head too; `keepTurn`: but does not turn with it. */
  alignToPet(run: ToyRun, t: ToySprite, pet: Sprite, atOnce: boolean, follows: boolean, keepTurn: boolean): void {
    const { carriedHow: way } = inMouthOf(t);
    if (way === 2) this.alignToPoints(t, petBall(pet, ACROSS[0]), petBall(pet, ACROSS[1]), {});
    else if (way === 3) {
      this.preTurn(t, [12, null, 64]);
      const from = petBall(pet, ACROSS[1]), to = this.mouthOf(t, pet);
      this.pointAlong(t, to[0] - from[0], from[1] - to[1]);
      this.putBall(t, this.kind.MOUTH_BALL, to);
    } else {
      const state = bodyOf(pet).vm.nbs, [turn, tilt, cock] = follows ? state.head as [number, number, number] : [0, 0, 0];
      this.body(t).setXyzRotation(halfTurn(state.tilt + tilt), keepTurn ? AS_IT_IS : halfTurn(state.rot + turn), halfTurn(state.roll + cock), atOnce);
      this.preTurn(t, this.preTurnFor(way ? 2 : 1));
    }
    setDirtyRect(run, pet, t.rect, false);
    setDirtyRegion(run, pet, t, false);
  }
}
