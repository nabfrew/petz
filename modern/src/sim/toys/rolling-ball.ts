// The ball that rolls about by itself. It never comes to rest for long: it wanders, turns at the edges of the scene, and pushes what lies in its way.
import type { Brain } from '@/sim/mind/brain';
import { brainOf } from '@/sim/mind/events';
import { directionTo } from '@/sim/mind/directions';
import { areWeAsleep } from '@/sim/mind/goal-manager';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { CURSOR, isPet, isToy, type Rect, type Sprite } from '@/sim/mind/sprites';
import { Attr, Event, Goal, Kind, Priority, Stuff } from '@/sim/mind/words';
import { Channel } from '@/sim/body/fudgers';
import { BodyToy, halfTurn, type Grip } from './body-toy';
import { toy, type ToyModule } from './describe';
import { middle, overlap, shifted } from './geometry';
import { everything, getGrabbing, isHeld } from './hand';
import { QUARTER, headingOf, wrapped } from './heading';
import { glide, push } from './moving';
import { Color } from './nature';
import { EVERYTHING } from './pet-goals';
import { setDrawRect, smoothHorizonAt } from './place';
import { UPRIGHT, about, anglesOf, straightened, times, type Rotation } from './rotation';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import type { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** How fast it is, for its sounds and for what pets notice; from BUMPS on it is loud at the edge. */
const SLOW = 2, FAST = 5, STARTLES = 8, BUMPS = 10;
/** How it wanders: from standing it gets faster by this with every frame, to so much; and turns by a little more or less each time. */
const GAINS = 0.1, MOST = 8, SWERVES = 0.025, MOST_SWERVE = 0.2;
/** How far it turns with each pixel. */
const TURNS = 0.05;
/** Frames between two times that it is straightened. */
const STRAIGHTENS = 50;
/** Its picture is wider than the ball. */
const RIM = 5, CORE = 20;
/** Through this much of a turn (of 256) a pet sees it coming. */
const SEES = 75;
const SPRAYED = 0x1fe;
/** What it hits takes some of its speed. */
const LOSES = 0.7;

const smaller = ([left, top, right, bottom]: Rect, by: number): Rect => [left + by, top + by, right - by, bottom - by];

class RollingBall extends BodyToy {
  static override LNZ = 'Ball_A1';
  static override GRAB_CURS = 5;
  static override MOUTH_BALL = 0;
  static override HAND_BALL = 0;

  /** By itself it is this fast, and turns by so much with every frame. */
  private pace = 0;
  private swerve = 0;
  private turned: Rotation = UPRIGHT;
  private untilStraight = 0;
  private untilBump = 0;
  private quiet = 0;
  /** It was thrown, or let go of outside: it falls as other toys do, until it lies on the ground. */
  private falls = false;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    this.anyWay(run, t);
  }
  private anyWay(run: ToyRun, t: ToySprite): void { stateOf(t).heading = this.dice(run, t).int(6) - 3; }
  private dice(run: ToyRun, t: ToySprite): ReturnType<typeof diceOf> { return diceOf(run, t, 'rolling'); }
  private startAnew(): void { this.pace = this.swerve = 0; }

  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    super.runClicksDropped(run, t, dropped, resting);
    if (stateOf(t).speed === 0) this.anyWay(run, t);
    this.startAnew();
    this.quiet = 0;
  }
  override getFreeBallToAttachTo(): Grip { return [0, 0]; }

  /** It stays all inside. */
  clipOverride(run: ToyRun, t: ToySprite): void {
    if (!stateOf(t).clipable) return;
    const [left, top, right, bottom] = run.playpen, [l, u, r, b] = smaller(t.rect, RIM);
    const dx = r > right ? right - r : l < left ? left - l : 0, dy = b > bottom ? bottom - b : u < top ? top - u : 0;
    if (dx || dy) setDrawRect(run, t, shifted(t.rect, dx, dy));
  }

  // ---------------------------------------------------------------- every frame

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { speed } = stateOf(t);
    if (getGrabbing(t) === null) {
      this.turn(t);
      if (this.quiet) this.quiet--;
      else this.rumble(run, t, speed);
    }
    if (this.untilBump) this.untilBump--;
    else {
      const dice = this.dice(run, t);
      this.untilBump = dice.int(10) + 10;
      this.bump(run, t);
      if (stateOf(t).speed > SLOW && dice.percent(10)) run.event(t, 'petEventFrom', Event.offered, CURSOR);
    }
    this.body(t).clearAimOffs();
    this.popScriptOnHoldPoint(run, t);
    this.fixRects(run, t, false);
  }
  private turn(t: ToySprite): void {
    const { speed, heading } = stateOf(t), body = this.body(t);
    this.turned = times(about([-Math.sin(heading), 0, -Math.cos(heading)], speed * TURNS), this.turned);
    const [tilt, turn, roll] = anglesOf(this.turned);
    if (this.untilStraight) this.untilStraight--;
    else { this.untilStraight = STRAIGHTENS; this.turned = straightened(this.turned); }
    body.setFudgerNow(Channel.Tilt, tilt);
    body.setFudgerNow(Channel.Rotation, turn);
    body.setFudgerNow(Channel.Roll, roll);
  }
  /** (The faster, the oftener.) */
  private rumble(run: ToyRun, t: ToySprite, speed: number): void {
    if (speed !== 0) {
      const [frames, sound] = speed > FAST ? [10, 1] as const : speed > SLOW ? [12, 0] as const : [14, 2] as const;
      this.quiet = frames;
      if (stateOf(t).carrier === null) playSoundIndex(run, t, sound);
    }
    this.turned = straightened(this.turned);
  }

  // ---------------------------------------------------------------- where it goes

  override doPhysics(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), { playpen } = run, [left, , right, bottom] = playpen, horizon = smoothHorizonAt(run);
    if (s.lastHolder !== null && s.holder === null) {
      const [x, y] = middle(t.rect);
      this.falls = !(left <= x && x < right && horizon <= y && y < bottom) || s.speed > 0;
    }
    if (this.falls && s.speed === 0 && t.rect[3] > horizon) this.falls = false;
    if (this.falls) { super.doPhysics(run, t); return; }

    const dice = this.dice(run, t);
    this.pace = Math.min(this.pace + GAINS, MOST);
    this.swerve = Math.min(Math.max(this.swerve + (dice.int(2) ? SWERVES : -SWERVES), -MOST_SWERVE), MOST_SWERVE);
    s.speed = (100 - this.getAdj(t, Attr.roughness)) * s.speed * 0.01;
    if (s.speed < this.pace) { s.heading += this.swerve; s.speed = this.pace; }
    s.heading = wrapped(s.heading);
    glide(t, s.speed, s.heading);
    this.turnAtEdges(run, t, [left, horizon, right, bottom]);
    s.heading = wrapped(s.heading);
  }
  private turnAtEdges(run: ToyRun, t: ToySprite, [left, top, right, bottom]: Rect): void {
    const s = stateOf(t), before = s.heading, grab = s.grabRect, [l, u, r, b] = smaller(grab.some((n) => n !== 0) ? grab : t.rect, RIM);
    let dx = 0, dy = 0;
    if (l < left && Math.abs(s.heading) > QUARTER) { s.heading = Math.PI - s.heading; dx = left - l; }
    if (r > right && Math.abs(s.heading) < QUARTER) { s.heading = Math.PI - s.heading; dx += right - r; }
    if (u < top && s.heading > -Math.PI && s.heading < 0) { s.heading = -s.heading; dy = top - u; }
    if (b > bottom && s.heading > 0 && s.heading < Math.PI) { s.heading = -s.heading; dy += bottom - b; }
    setDrawRect(run, t, shifted(t.rect, dx, dy));
    if (s.heading === before) return;
    this.startAnew();
    s.speed = this.getAdj(t, Attr.bouncy) * s.speed * 0.01;
    s.heading = this.dice(run, t).int(100) * 0.01 - 0.5 + s.heading;
    s.bounced = true;
    if (s.speed > BUMPS) run.event(t, 'petEventFrom', Event.shaken, CURSOR);
    this.foley(run, t, Sound.hits, -1);
  }

  // ---------------------------------------------------------------- what is in its way

  private bump(run: ToyRun, t: ToySprite): void {
    if (getGrabbing(t) !== null) return;
    const [l, u, r, b] = smaller(t.rect, CORE), core: Rect = [Math.min(l, r), Math.min(u, b), Math.max(l, r), Math.max(u, b)];
    for (const thing of everything(run)) {
      if (thing === t || !overlap(core, thing.rect)) continue;
      if (isPet(thing)) this.bumpPet(run, t, thing);
      else if (isToy(thing)) this.bumpToy(run, t, thing as ToySprite);
    }
  }
  private bumpPet(run: ToyRun, t: ToySprite, pet: Sprite): void {
    const b = brainOf(pet) as unknown as Brain | null, { speed } = stateOf(t);
    if (!b) return;
    if (areWeAsleep(b)) { this.startle(b, t, false); return; }
    if (!this.dice(run, t).percent(20) || !(speed > 0)) return;
    const from = directionTo(middle(pet.rect), middle(t.rect));
    if (Math.abs(halfTurn(b.getSpriteRotation1(b.sprite) - from)) <= SEES || (b.shl as { screenSaver?: unknown } | undefined)?.screenSaver) return;
    this.startle(b, t, speed > STARTLES);
  }
  /** `hard`: it makes the pet stagger; else the pet draws back from it. */
  private startle(b: Brain, t: ToySprite, hard: boolean): void {
    if (b.behindDoor || !b.gm.processing || b.gm.activeGoalToken().priority > Priority.urgent) return;
    if (hard) { b.gm.addGoal(new GoalToken(Goal.Nudged, Priority.now, t, t, -1, -1, -1)); return; }
    b.gm.addGoal(new GoalToken(Goal.Sprayed, Priority.now, t, null, SPRAYED, 0, -1));
    b.detachSprites(-1, EVERYTHING);
  }
  private bumpToy(run: ToyRun, t: ToySprite, other: ToySprite): void {
    const code = run.beh[other.id] as Toy | null | undefined, dice = this.dice(run, t), s = stateOf(t);
    if (!code || !(code.getAdj(other, Attr.size) < 100) || isHeld(run, other)) return;
    if ((code as { getRooted?(run: ToyRun, t: ToySprite): boolean }).getRooted?.(run, other)) code.setUsed(run, other, t);
    else {
      if (dice.percent(50)) {
        code.setUsed(run, other, t);
        run.event(t, 'petEventFrom', Event.offered, CURSOR);
      }
      push(other, (dice.int(2) ? 1 : 0.5) * s.speed, s.heading);
    }
    const [x, y] = middle(t.rect), [otherX, otherY] = middle(other.rect);
    s.heading = x === otherX && y === otherY ? 0 : headingOf(x - otherX, y - otherY);
    s.speed *= LOSES;
    this.pace *= LOSES;
    this.foley(run, t, Sound.putDown, -1);
  }
}

export const ROLLING_BALLS: Record<string, ToyModule> = {
  'Auto-Rolling Ball': toy(RollingBall, { nature: { kind: Kind.ball, color: Color.green, stuff: Stuff.rubber, size: [40, 50], weight: [40, 50], roughness: [28, 32], chewy: [50, 60], soft: [20, 30],
    throwable: [90, 100], bouncy: [90, 100], rolls: [90, 100], messy: [30, 40], rideable: [90, 100], alive: 100 } }),
};
