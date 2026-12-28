// A mouse or a cockroach: its body, what the hand and the pets can do with it, and what it carries. What it is up to
// is in mouse-mind.ts, the holes it lives in are in holes.ts.
//
// The faithful version's modules know it as `mouseObj` of its sprite. The names that are theirs are at the end.
import { eyesOf } from '../draw/drawer';
import { takeSteps } from '../body/footsteps';
import { clickInMouth, endHolding, giveTo, putInScene, setDirtyRect, setDirtyRegion, setShownDirty, updateInMouth } from '../toys/holding';
import { onBodyOf } from '../stage/on-body';
import { getBallPoint, moveFrameRect, moveFrameRectBall } from '../body/frame-rect';
import { stagePicture } from '../stage/size';
import { ToyFudgers, ToyScripts } from '../toys/toy-body';
import { draws, type Draws, type SessionContext } from '@/sim/context';
import type { BodyState } from '@/sim/body/body-state';
import type { BallzBody } from '@/sim/body/ballz-body';
import { Env } from '@/sim/body/env';
import { Frames } from '@/sim/body/frames';
import { Channel, stepFudgers } from '@/sim/body/fudgers';
import { Reset, type ScriptPlayer } from '@/sim/body/script-player';
import { sessionEdges } from '@/sim/draw/scene';
import { HEAD_AREAS } from '@/sim/looks/body-parts';
import { xround } from '@/sim/math/petmath';
import { CASE, CURSOR, PetzMatch, areaHost, collect, getAdj, isPet, isShelfHere, isSpriteInContainer, isToy, lairList, type CarryingCase, type Match, type Point,
  type Rect, type Run, type Sprite, type Thing } from '@/sim/mind/sprites';
import { XBrain } from '@/sim/mind/needs';
import { Attr, Kind } from '@/sim/mind/words';
import { contains, half, middle, shifted } from '@/sim/toys/geometry';
import { clickTaken, inHand, setGrabbing, takeClick } from '@/sim/toys/hand';
import { setHoldPoint } from '@/sim/toys/handled';
import { do2DPhysics, doDefaultPhysics, isFlat, type Surroundings } from '@/sim/toys/flight';
import { clipToPlaypen, horizonAt } from '@/sim/toys/place';
import { noAttributes, readyToMove, stateOf } from '@/sim/toys/state';
import type { ToyRun, ToySprite, ToyVars } from '@/sim/toys/types';
import type { MiceFiles, MouseDrawer, MouseLooks } from './files';
import { leaveHole } from './holes';
import { Doing, MouseMind, Outing } from './mouse-mind';

/** The scene as mice see it: with the hand, the ground and the code of what is in it. */
export type MouseRun = Omit<ToyRun, 'xstage'> & {
  readonly session: MouseSession;
  readonly xstage?: { fixStage(s: Sprite): void } | null;
  readonly lhist: readonly number[];
  readonly cursorRect: Rect;
  readonly user?: { hasMice(): boolean; moveMice(ses: MouseSession, run: MouseRun): void } | null;
  numberSprites(): void;
  toyServices(code: object): Surroundings;
};

/** What of the session they need (the faithful version's Oberon). */
export interface MouseSession extends SessionContext {
  readonly run: MouseRun;
  readonly areas: readonly { readonly run: MouseRun | null }[];
  readonly current: { readonly name: string };
  readonly case: CarryingCase;
  readonly rng: { rand(): number; srand(seed: number): void };
  readonly statics: Record<string, unknown> & { readonly circles?: unknown };
  readonly playpen: Rect;
  readonly tick: number;
  readonly uptime?: number;
  mice: Mouse[];
  /** screenSaver: a screen saver runs. frame counts frames. place: no pets out. product: the game that is played, 1 for Dogz. coversHoles: Cover Mouse Hole. installedAt: when the game was installed. */
  readonly shl: { readonly screenSaver: number; readonly fullGame: number; readonly frame: number; readonly place: number; readonly product: number; readonly coversHoles: unknown; readonly installedAt: number };
  timeNow(): number;
  newSessionId?(from: number): number;
  event(s: Sprite, what: string, ...more: unknown[]): void;
}

export interface MouseSprite extends Sprite {
  rect: Rect;
  mouse: true;
  roach: boolean;
  mouseObj: Mouse;
  z: number;
  xsDirty?: boolean;
  xsWhole?: boolean;
  vars: ToyVars & { holdingBall?: number; hanging?: Sprite | null; carrier?: Sprite | null; ballzStacked?: (Sprite | null)[]; ballzStacked1?: Sprite | null; mouse_state?: number };
}

/** What moves a mouse, 0..100 each. */
export const Urge = {
  /** Out of the hole it goes; and when this runs out, home. */
  outing: 0,
  fear: 1,
  /** It has nibbled. */
  full: 2,
  /** Always at its best by now. */
  curiosity: 3,
} as const;

/** What the skeleton's balls are. */
export const Ball = { snout: 9, nose: 10, tail: 15 } as const;
/** Feet: the mark of a frame in which each is off the ground. */
const PAW_LIFTED = [0x08, 0x10, 0x20, 0x40];

const LOOKS: readonly MouseLooks[] = ['MOUSE1', 'MOUSE2', 'COCKROACH', 'COCKROACH', 'COCKROACH'];
export const HOW_MANY = LOOKS.length;
/** Mice are looked for by these numbers; the fifth, 1000, is taken by the case. */
const FIRST_ID = 960, ID_STEP = 10;

const HEFT = 3, SWING = 0x2f;

/** The numbers of its body are moved like a pet's, but only those a mouse has. */
class MouseFudge extends ToyFudgers {
  constructor(private readonly mouse: Mouse) {
    super(mouse);
    this.vm.swingAutoLen = 1;
    this.vm.swingLen = SWING;
  }
  override update(): void { stepFudgers('mouse', this.mouse.drawer.L.defaultScales, this.fudgers, this.vm.nbs); }
}

export class Mouse {
  readonly roach: boolean;
  readonly s: MouseSprite;
  readonly bio: XBrain[];
  readonly mind: MouseMind;
  readonly dice: Draws;
  /** The scene it is in. */
  run: MouseRun;
  /** Who has it: the hand or a pet. */
  grabber: Thing = null;
  readonly drawer: MouseDrawer;
  readonly xb: BallzBody;
  readonly vm: ScriptPlayer & { nbs: BodyState };

  constructor(readonly ses: MouseSession, index: number, files: MiceFiles, reseed: number | null) {
    this.roach = index >= 2;
    const dice = this.dice = draws({ session: ses }, `mouse/${index}`), wanted = FIRST_ID + index * ID_STEP, sid = ses.newSessionId?.(wanted) ?? wanted;
    this.s = { id: `mouse:${index}`, mouse: true, roach: this.roach, strip: null, frame: -1, rect: [0, 0, 0, 0], z: 0, flag: false, draw: null, zfix: null, zmode: null,
      stacked: false, armed: true, player: null, xsAlways: true, sid, state: 0, rot: 0, vars: { mouseState: 0, mouse_state: 0, adj: noAttributes() }, mouseObj: this } as MouseSprite;
    readyToMove(this.s);
    Object.assign(this.s.vars, { holdingBall: -1, carrier: null, hanging: null, held: null });
    const clock = (): number => Math.floor(((ses.uptime ?? 0) + ses.tick * ses.frameMs) / 17) >>> 0;
    this.bio = [0, 1, 2, 3].map(() => new XBrain(clock));
    this.mind = new MouseMind(this);

    Object.assign(this.s.vars.adj, { [Attr.type]: 0, [Attr.species]: 2, 36: 100, [Attr.size]: 40 + dice.int(11), [Attr.weight]: 40 + dice.int(11), [Attr.roughness]: 45 + dice.int(11) });
    const number = Math.max(dice.int(0x8000), 1);
    if (reseed !== null) ses.rng.srand(reseed);
    if (this.roach) (this.s as { name?: string }).name = 'Cockroach';
    this.drawer = files.drawer(LOOKS[index]!, number);
    this.drawer.rng = ses.rng;
    this.drawer.dstate.lines = sessionEdges(ses.statics);
    this.drawer.tables = ses.statics.circles;
    this.xb = this.drawer.xb;
    const env = new Env(ses.rng);
    env.screen = () => ses.playpen;
    this.vm = new ToyScripts(new Frames(this.xb, files.frames), env);
    this.vm.initScriptSprite();
    new MouseFudge(this);
    this.vm.loadScripts(files.scripts);
    this.vm.heft = HEFT;
    this.wakeUp();
    this.limitTurns();
    this.mind.newHere = !dice.percent(this.roach ? 90 : 50);
    this.vm.sprite = this;
    Object.assign(this.s, { petDraw: (picture: { img: Uint8Array }) => this.draw(picture), sounds: [] });
    this.run = ses.run;
    this.run.area.push(this.s);
    this.run.beh[this.s.id] = this as never;
    this.run.numberSprites();
  }

  private wakeUp(): void {
    const urges: [start: number, level: number, pace: number][] = [[100, 0, this.roach ? 2 : 8], [0, 0, 10], [0, 0, 10], [100, 100, 10]];
    for (const [i, [start, level, pace]] of urges.entries()) {
      const urge = this.bio[i]!;
      urge.initBrain(2);
      urge.setCenterVal(level);
      urge.setCenteringRate(pace);
      urge.setVal(start);
    }
    this.fear = 30 + this.dice.int(70);
  }

  private limitTurns(): void {
    const f = this.vm.fudgers, [size, balls] = this.drawer.L.defaultScales;
    for (const [channel, most] of [[Channel.Roll, 40], [Channel.Tilt, 50]] as const) {
      f[channel]!.setDefaultAimRate(channel === Channel.Roll ? 3000 : 5000, 3, 90, 0);
      f[channel]!.setLowerLim(-most);
      f[channel]!.setUpperLim(most);
    }
    f[Channel.PetScale]!.setFudgerNow(size);
    f[Channel.BallScale]!.setFudgerNow(balls);
    f[Channel.Rotation]!.setAimRate(5000);
  }

  // ---------------------------------------------------------------- how it is

  get outing(): number { return this.bio[Urge.outing]!.val; }
  set outing(to: number) { this.bio[Urge.outing]!.setVal(to); }
  get fear(): number { return this.bio[Urge.fear]!.val; }
  set fear(to: number) { this.bio[Urge.fear]!.setVal(to); }
  get full(): number { return this.bio[Urge.full]!.val; }
  set full(to: number) { this.bio[Urge.full]!.setVal(to); }
  get curiosity(): number { return this.bio[Urge.curiosity]!.val; }

  get place(): Point { return middle(this.s.rect); }
  /** In what it is: a hole, a pet's mouth; null in the open. */
  private get host(): Sprite | null { return this.s.vars.hostPet ?? this.s.vars.host_toy ?? null; }
  get held(): Sprite | null { return this.s.vars.held ?? null; }
  get isHeldByPet(): boolean { return isPet(this.grabber); }
  /** As the searches for sprites want to know somebody who looks about. */
  get eyes(): never { return this as never; }

  get lairs(): Sprite[] { return lairList(this.ses.run as unknown as Run); }
  isAt(p: Point): boolean { return contains(this.s.rect, p); }

  /** Where a thing is; itself for none. */
  placeOf(thing: Thing): Point {
    if (thing === null) return this.place;
    if (thing === CURSOR) return this.run.cursorPoint();
    return middle(thing === CASE ? this.ses.case.s.rect : thing.rect);
  }
  rectOf(thing: Thing): Rect {
    return thing === null || thing === CURSOR ? [...this.run.cursorRect] : [...(thing === CASE ? this.ses.case.s : thing).rect];
  }
  distanceTo(p: Point): number { const [x, y] = this.place; return xround(Math.sqrt((p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y))); }

  /** It is up on a wall, or in the air: nothing a mouse gets at. */
  isAboveGround(thing: Thing): boolean {
    if (thing === null) return false;
    const [x, y] = this.placeOf(thing);
    return horizonAt(this.run as never, x) > y;
  }
  isHighUp(): boolean { const [x, y] = this.place; return horizonAt(this.run as never, x) > y + 100; }

  sprites(match: Match): Sprite[] { return collect(areaHost(this.run as unknown as Run), match, 0, this.run as unknown as Run); }
  pets(): Sprite[] { return this.sprites(new PetzMatch()); }

  // ---------------------------------------------------------------- moving

  /** In a hole that has to be drawn again: so mice at home keep the stage at work. */
  private setDirty(): void {
    const s = this.s, lair = s.vars.host_toy;
    if (!lair) { s.xsDirty = s.xsWhole = true; return; }
    if (s.xsWhole) setDirtyRect(this.run, lair, s.rect, true);
    setDirtyRegion(this.run, lair, s, true);
  }

  getDrawRect(): Rect { return [...this.s.rect]; }
  setDrawRect(rect: Rect): void {
    this.s.rect = [...rect];
    this.s.vars.moved = true;
    stateOf(this.s).grabRect = [0, 0, 0, 0];
    this.setDirty();
    if (this.host === null) clipToPlaypen(this.run as never, this.s as never);
  }
  private moveBy(dx: number, dy: number): void { this.setDrawRect(shifted(this.s.rect, dx, dy)); }
  moveTo([toX, toY]: Point): void { const [x, y] = this.place; this.moveBy(toX - x, toY - y); }

  ballAt(ball: number): Point { return getBallPoint(this.xb, this.vm.nbs, this.s.rect, ball); }
  private get heldBall(): number { return this.s.vars.holdingBall ?? -1; }
  private get heldAt(): Point { return this.heldBall > -1 ? this.ballAt(this.heldBall) : this.place; }

  // -- as its scripts want it (BodySprite in script-player.ts)
  moveFrameRect(rect: Rect, next: BodyState, now: BodyState): void { moveFrameRect(this.xb, rect, next, now); }
  moveFrameRectBall(rect: Rect, next: BodyState, now: BodyState, ball: number): void { moveFrameRectBall(this.xb, rect, next, now, ball); }
  mapFromUBall(): number { return 0; }
  pawInAir(mask: number): boolean { return (this.vm.fd.flags(this.vm.nbs.frame) & mask) !== 0; }
  footstepCues(cue: number): void { takeSteps(this.run as never, this, cue); }

  /** Keeps it on the ground and, but for its edge, in the picture. */
  locationClipping(rect: Rect): void {
    if (this.host !== null) return;
    const [left, top, right, bottom] = this.run.playpen, move = (dx: number, dy: number): void => { rect.splice(0, 4, ...shifted(rect, dx, dy)); };
    if (this.mind.staysOnGround() && rect[1] < horizonAt(this.run as never, half(rect[0], rect[2]))) {
      const leaves = rect[2] - left < 5 || right - rect[0] < 5;
      const lowest = PAW_LIFTED.some((lifted) => leaves || !this.pawInAir(lifted));
      if (lowest) {
        // (all four paws are the same ball to it: 0)
        const [x, y] = this.ballAt(this.mapFromUBall());
        move(0, Math.max(0, horizonAt(this.run as never, x) - y));
      }
    }
    if (rect[2] < left) move(left - rect[2], 0);
    if (rect[3] < top) move(0, top - rect[3]);
    if (rect[0] > right) move(right - rect[0], 0);
    if (rect[1] > bottom) move(0, bottom - rect[1]);
  }

  // -- the scripts, with their sounds told to the session
  private tell(): void {
    for (const event of this.vm.events) this.ses.event(this.s, 'mouse', ...event);
    this.vm.events = [];
  }
  /** Plays on; true: all that was wanted is played. */
  playOn(): boolean { const result = this.vm.popScript(); this.tell(); return (result & 1) !== 0; }
  play(action: number): void { this.vm.pushStoredAction(action, -1); this.tell(); }
  playAlong(action: number): void { this.vm.pushLayeredAction(action, -1, 1, 0, -1); this.tell(); }
  playWords(...words: number[]): void { (this.vm as unknown as { pushScriptElements(...w: number[]): void }).pushScriptElements(...words); this.tell(); }
  getUp(pose: number): void { this.vm.pushTransitionToNeutralPos(pose); this.tell(); }
  breakOff(how: number = Reset.AtOnce): void { this.vm.resetStack(how, 5); this.tell(); }
  stopAlong(): void { this.vm.resetLayeredAction(0); this.tell(); }
  get playsAlong(): boolean {
    const left = (this.vm as unknown as { layeredFramesRemaining(layer: number): number }).layeredFramesRemaining(0);
    this.tell();
    return left !== 0;
  }

  // ---------------------------------------------------------------- what it carries

  isShelfHere(): boolean { return isShelfHere(this.eyes); }
  /** It stands where the case hides it, or not. */
  private isByShelf({ rect: [left, top, right, bottom] }: Sprite): boolean {
    const c = this.ses.case.s.rect, within = (x: number): boolean => c[0] <= x && x <= c[2];
    return (within(left) || within(right)) && c[1] - half(bottom, -top) < bottom && bottom < c[3];
  }

  /** Takes a thing between its teeth. */
  carry(thing: Sprite): void {
    if (isSpriteInContainer(this.eyes, thing) || getAdj(thing, Attr.size) === 100 || getAdj(thing, Attr.kind) === Kind.hole || (thing.vars?.grabbable ?? true) === false) return;
    if (this.isShelfHere() && this.isByShelf(thing) !== this.isByShelf(this.s)) return;
    const { run, s } = this, toy = thing as ToySprite;
    this.detachSprites();
    endHolding(thing);
    setGrabbing(run as never, toy, s);
    stateOf(toy).speed = 0;
    Object.assign(s.vars, { held: thing, hanging: thing, holdingBall: Ball.nose });
    Object.assign(toy.vars, { carrier: s, holdingBall: -1 });
    setDirtyRect(run, s, thing.rect, false);
    s.vars.ballzStacked = [...new Array<null>(Ball.nose).fill(null), thing];
    giveTo(run, thing, s);
  }

  detachSprites(): void {
    const { run, s, held } = this;
    if (held === null) return;
    s.vars.ballzStacked = [];
    s.vars.ballzStacked1 = null;
    endHolding(s);
    endHolding(held);
    s.vars.held = null;
    if (isToy(held)) {
      setGrabbing(run as never, held as ToySprite, null, s);
      stateOf(held).speed = 0;
    }
    putInScene(run, held);
  }

  private moveHeld(): void {
    const { run, s, held } = this, hanging = s.vars.hanging ?? null;
    if (hanging !== null && this.heldBall > -1) setHoldPoint(run as never, hanging as ToySprite, ...this.heldAt);
    if (held === null) return;
    setDirtyRect(run, s, held.rect, false);
    setDirtyRegion(run, s, held, false);
  }

  // ---------------------------------------------------------------- a frame of it

  setGrabbing(who: Thing): void { setGrabbing(this.run as never, this.s as unknown as ToySprite, who); }
  private get holder(): Thing { return stateOf(this.s).holder; }

  click(run: MouseRun, s: MouseSprite): void {
    clickInMouth(run, s);
    if (this.holder !== null || inHand(run as never) !== null || clickTaken(run as never) || !this.isAt(run.chist[0]!)) return;
    if (this.host === null) takeClick(run as never, s);
    const pressed = (button: readonly number[]): boolean => !!button[0] && !button[1];
    if ((pressed(run.lhist) || pressed(run.rhist)) && this.mind.doing !== Doing.waits && !s.vars.carrier) {
      this.setGrabbing(CURSOR);
      this.grabber = CURSOR;
      this.breakOff();
      this.mind.begin(Doing.dangles);
    }
  }

  update(run: MouseRun, s: MouseSprite): void {
    this.run = run;
    updateInMouth(run, s);
    if (this.holder === CURSOR) this.setHoldPoint(...run.chist[0]!);
    if (this.holder === null && this.host === null) this.fall();
    const c = this.ses.case ?? null, behind = !this.mind.isInAir && !(c !== null && contains(c.s.rect, this.place));
    if (this.roach && behind) s.z = -40000;
    else if (behind && this.isShelfHere()) { s.zfix = c!.s.id; s.zmode = 0; }
    for (const urge of this.bio) urge.update();
    this.mind.update();
    this.moveHeld();
  }

  private fall(): void {
    if (this.mind.doing !== Doing.falls || !this.isHighUp()) return;
    if (isFlat(this.run as never)) do2DPhysics(this.s, this.run.toyServices(this)); else doDefaultPhysics(this.s, this.run.toyServices(this), false);
  }
  /** Things that fall make a sound where they land. Not a mouse. */
  foley(): void {}

  draw(picture: { img: Uint8Array }): void {
    const p = stagePicture(this), [x, y] = this.s.rect, { nbs } = this.vm;
    let headBalls = 0;
    for (let i = 0; i < this.xb.nb + this.xb.nadd; i++) if (HEAD_AREAS.has(this.xb.area(i))) headBalls++;
    p.load(picture.img);
    this.drawer.drawInto(p, nbs, [x, y], eyesOf(nbs), nbs.tick, onBodyOf(this.run, this.s, headBalls));
    p.store(picture.img);
  }

  // ---------------------------------------------------------------- what the faithful version's modules ask of it

  /** The searches (spritesearch.js) take it for a pet's mind. */
  get pet(): this { return this; }
  get rng(): MouseSession['rng'] { return this.ses.rng; }
  get userGrabSprite(): Sprite | null { return this.run ? inHand(this.run as never) : null; }

  get sid(): number { return this.s.sid!; }
  get state(): number { return this.mind.doing; }

  /** The hole it is at, by its number; and another one. */
  get holeAt(): number { return this.mind.hole; }
  set holeAt(n: number) { this.mind.hole = n; }
  getNewMouseholeIndex(): number { return this.mind.anyHole(); }
  /** Sprayed with bug spray: no roach comes out any more. */
  set poisoned(sprayed: number) { this.mind.poisoned = !!sprayed; }

  setHoldPoint(toX: number, toY: number): void {
    const [x, y] = this.heldAt, s = this.s;
    s.rect = shifted(s.rect, toX - x, toY - y);
    s.vars.moved = true;
    stateOf(s).grabRect = [0, 0, 0, 0];
    if (s.vars.hostPet) setShownDirty(this.run, s, true); else this.setDirty();
    if (this.host === null) clipToPlaypen(this.run as never, s as never);
  }

  /** The room is left: home. */
  resetMouse(): void {
    this.breakOff();
    this.vm.suppress = 1;
    this.stopAlong();
    for (const channel of [Channel.HeadRotation, Channel.HeadTilt, Channel.HeadCock]) this.vm.fudgers[channel]!.setAimTarget(0);
    leaveHole(this.ses, this);
    this.mind.go(Outing.home);
  }

  /** A thing goes: it is still there; and now it is not. */
  handleSpriteDestroyed(thing: Thing): void {
    if ((this.s.vars.hanging ?? null) === thing) this.detachSprites();
    if (this.mind.target === thing) this.mind.target = this.mind.somethingOfInterest();
  }
  spriteFreed(thing: Thing): void {
    if (this.mind.target === thing) this.mind.target = null;
    if (this.grabber === thing) this.grabber = null;
  }
}

/** The mice of a session. */
export function startMice(ses: MouseSession, files: MiceFiles, reseed: number | null): void {
  ses.mice = [];
  for (let i = 0; i < HOW_MANY; i++) ses.mice.push(new Mouse(ses, i, files, reseed));
  for (const m of ses.mice) m.mind.go(Outing.home);
}
