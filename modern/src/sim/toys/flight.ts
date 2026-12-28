// How toys fly, bounce, slide and come to rest; the carrying case and the mice move by the same rules.
//
// A scene is a stage seen from the front. What is thrown first flies towards the viewer, then back. For that a
// thing has two places: `ground`, its place at the back of its flight, which falls and bounces like in a side
// view; and the one where it is drawn, lower and further from the middle of the screen the nearer it is.
//
// Every scene but the few flat ones (the screen saver, the playpen) has gravity and a floor.
import type { Draws } from '@/sim/context';
import { tdiv } from '@/sim/math/petmath';
import { Attr, Type } from '@/sim/mind/words';
import type { Point, Rect, Sprite } from '@/sim/mind/sprites';
import { around, half, isEmpty, middle, overlap, same, shifted, whole } from './geometry';
import { QUARTER, across, down, headingOf, isDown, isUp, lengthOf, wrapped } from './heading';
import { Motion, readyToMove, type ThingState } from './state';

/** A sprite that moves. */
export type Mover = Pick<Sprite, 'rect' | 'vars'>;
export type Ledge = readonly [id: number | string, rect: Rect];

/** What flying takes from the scene. */
export interface Surroundings {
  /** The random numbers of a thing's flight. */
  random(thing: Mover): Draws;
  /** The part of the screen that things stay in; the lowest rows are taken when the tips bar is there. */
  readonly playpen: Rect;
  readonly tipsBar: boolean;
  /** Everything in the scene, the thing itself too, what the hand holds, and the carrying case. */
  readonly others: readonly (Sprite | null)[];
  readonly userGrab: unknown;
  case: Mover | null;
  readonly ledges: readonly Ledge[];
  /** Where a ledge was that is no more. */
  goneLedge(id: number | string): Rect;
  /** How far the hand moved in this frame and in the one two frames ago. */
  readonly handNow: Point;
  readonly handBefore: Point;
  horizon(left: number, right: number): number;
  bouncey(x: number, y: number, amount: number): number;
  speed(other: Sprite): number;
  /** The hand or a pet let go of it just now. */
  dropped(thing: Mover): boolean;
  /** Makes one of the thing's own sounds. */
  foley(thing: Mover, kind: number, stuff: number): void;
  setDrawRect(thing: Mover, rect: Rect): void;
}

/** The sound a thing makes when it hits something. */
const HITS = 4, ITS_OWN = -1;
/** Below this speed things come to rest. */
const STANDSTILL = 1;
/** Things hit hard from this speed down on: they bounce. Slower they start to roll. */
const HARD = 15;
/** Things go this far beyond the edge of the screen before they turn back. */
const BEYOND = 100;
/** Pixels down on the screen for one step of depth. */
const PER_DEPTH = 2.7;

const attr = (thing: Mover, a: number): number => thing.vars!.adj![a]!;
const width = (r: Rect): number => r[2] - r[0];
/** As far up or down as before, but to the other side. */
const mirrored = (heading: number): number => -(QUARTER + heading) - QUARTER;

/** One frame of a thing's movement. */
export function doDefaultPhysics(thing: Mover, scene: Surroundings, letGo = false): void {
  // Some changes of motion start the frame again from the same place, some of them as if the thing had just been let go.
  for (let next: Outcome = letGo ? 'let go' : 'again'; next !== 'done';) next = new Frame(thing, scene).run(next === 'let go');
}

type Outcome = 'done' | 'again' | 'let go';

const isHiddenBy = (thing: Mover, kase: Mover | null): boolean => {
  const { zfix = null } = thing as { zfix?: string | null };
  return zfix !== null && zfix === (kase as { id?: string } | null)?.id;
};

class Frame {
  private readonly s: ThingState;
  private readonly start: Rect;
  /** Where it goes. */
  private to: Rect;
  private readonly screen: Rect;
  private readonly floor: number;
  /** The part of its speed it keeps in a frame on the ground. */
  private readonly keep: number;
  private readonly isCase: boolean;
  /** What it must not bounce on: around everything still that it is in front of. */
  private readonly behind: Rect;

  constructor(private readonly thing: Mover, private readonly scene: Surroundings) {
    this.s = readyToMove(thing);
    this.start = [...thing.rect];
    this.to = [...thing.rect];
    this.isCase = thing === scene.case;
    this.screen = [...scene.playpen];
    this.keep = (100 - attr(thing, Attr.roughness)) * 0.01;
    this.floor = Math.min(whole(scene.horizon(this.start[0], this.start[2]) + attr(thing, Attr.sink)), this.screen[3] - 4);
    this.behind = this.thingsBehind();
  }

  run(letGo: boolean): Outcome {
    const { s, thing, scene } = this;
    if (this.followLedge()) letGo = true;
    const bounce = scene.bouncey(half(this.to[0], this.to[2]), half(this.to[1], this.to[3]), 100) || 1;
    if (scene.tipsBar) this.screen[3] -= 35;
    s.wasInAir = s.motion === Motion.air || s.motion === Motion.over;
    if (s.fresh) { s.fresh = false; s.ground = [...thing.rect]; }
    s.heading = wrapped(s.heading);
    if (s.thud) { s.thud = false; scene.foley(thing, HITS, ITS_OWN); }
    if (scene.dropped(thing) || letGo) this.launch();

    let next: Outcome = 'done';
    if (s.motion === Motion.ledge) this.slideOnLedge();
    else if (s.motion === Motion.floor) next = this.slideOnFloor();
    else next = this.flyOn(bounce);
    if (next !== 'done') return next;
    this.bringBack();
    if (!same(this.to, this.start)) scene.setDrawRect(thing, this.to);
    return 'done';
  }

  private thingsBehind(): Rect {
    const { thing, scene } = this;
    let all: Rect = [0, 0, 0, 0];
    const fixed = (t: Mover): boolean => { const type = t.vars?.adj?.[Attr.type]; return (type === Type.prop || type === Type.marker) && t !== scene.case; };
    if (fixed(thing)) return all;
    // (CH-16: put down behind the case it is in front of nothing, though it is numbered as the nearest of all in that frame)
    if (isHiddenBy(thing, scene.case)) return all;
    for (const other of scene.others) {
      if (other === null || other === thing || (this.s.order <= orderOf(other)) || !(scene.speed(other) < 1)) continue;
      if (fixed(other) || other === scene.userGrab || !overlap(thing.rect, other.rect) || isEmpty(other.rect)) continue;
      all = around(all, other.rect);
    }
    return all;
  }

  /** It is in front of something that reaches further down than itself. */
  private isInFront(): boolean { return !this.isCase && overlap(this.behind, this.thing.rect) && this.behind[3] > this.thing.rect[3] + 10; }

  // ---------------------------------------------------------------- ledges

  private leaveLedge(): void { this.s.ledge = null; this.s.ledgeRect = [0, 0, 0, 0]; }
  private standOn(ledge: Ledge): void { this.s.ledge = ledge[0]; this.s.ledgeRect = [...ledge[1]]; this.s.motion = Motion.ledge; }

  /** The ledge it is on may have moved: a stool in the hand. True when it falls off. */
  private followLedge(): boolean {
    const { s, scene } = this;
    if (s.ledge === null) return false;
    const now: Rect = [...(scene.ledges.find(([id]) => id === s.ledge)?.[1] ?? scene.goneLedge(s.ledge))], before = s.ledgeRect;
    if (same(now, before)) return false;
    if (width(now) !== width(before) || now[3] - now[1] !== before[3] - before[1]) {
      const x = half(this.to[0], this.to[2]);
      if (x < now[0] || x > now[2]) {
        // it is not under the thing any more
        this.leaveLedge();
        s.speed = 0; s.heading = QUARTER; s.motion = Motion.air;
        return true;
      }
      this.to = shifted(this.to, 0, now[3] - before[3]);
      s.ledgeRect = now;
      return false;
    }
    // Moved by a hand that keeps its speed it takes the thing along; one that jerks shakes it off, the way it went before.
    const old = scene.handBefore, oldSpeed = lengthOf(...old), oldHeading = headingOf(...old);
    const hand = scene.handNow, speed = lengthOf(...hand), heading = headingOf(...hand);
    const jerk = lengthOf(across(heading, speed) - across(oldHeading, oldSpeed), down(heading, speed) - down(oldHeading, oldSpeed));
    if (jerk < 20) {
      this.to = shifted(this.to, now[0] - before[0], now[1] - before[1]);
      s.ledgeRect = now;
      return false;
    }
    this.leaveLedge();
    s.motion = Motion.air;
    s.speed = scene.random(this.thing).int(2000) * 0.001 + oldSpeed * 0.6;
    s.heading = wrapped(scene.random(this.thing).int(600) * 0.001 + (oldHeading - 0.3));
    return true;
  }

  private slideOnLedge(): void {
    const { s } = this;
    this.to = shifted(this.to, whole(across(s.heading, s.speed)), s.ledgeRect[3] - this.to[3]);
    s.speed = this.keep * s.speed * 0.5;
    if (s.speed < STANDSTILL) this.stop();
  }

  private stop(): void { this.s.speed = 0; this.s.restX = 0; this.s.restY = 0; }

  // ---------------------------------------------------------------- let go

  /** Something let go of it, with a speed: how does it go on? */
  private launch(): void {
    const { s, thing } = this, own = thing.rect, fall = attr(thing, Attr.fall);
    this.leaveLedge();
    s.thud = false; s.restX = 0; s.restY = 0;
    s.depth = 0; s.depthStep = 1;
    s.ground = [...own];
    s.bounces = s.bounces.map(() => [...own]);
    if (this.isCase) s.speed = Math.min(s.speed, 15);
    if (fall < 50) s.speed = fall * s.speed * 0.02;          // what falls slowly, like a feather, is slowed by the air
    const slow = s.speed < 15, inFront = this.isInFront();
    if (own[3] < this.floor) {
      s.motion = slow && inFront ? Motion.over : Motion.air;
      if (s.motion === Motion.over || !s.landsOnLedges || !slow) return;
      const spare = tdiv(width(this.to), 4), [left, , right, bottom] = this.to;
      const under = this.scene.ledges.find(([, r]) => left > r[0] - spare && right < r[2] + spare && bottom < r[3] + 15 && bottom > r[1] - 27);
      if (under) this.standOn(under);
    } else if (inFront) {
      s.motion = Motion.over;
      this.comeForward(tdiv(this.behind[3] - own[3], 3) + this.depthBelowFloor());
      this.flatten();
    } else if (isDown(s.heading)) s.motion = Motion.floor;
    else {
      // thrown up from the floor: into the depth of the scene
      s.motion = Motion.air;
      s.depthStep = -1;
      this.comeForward(this.depthBelowFloor());
      this.flatten();
      if (s.speed < 2) { s.motion = Motion.floor; s.ground = [...own]; }
    }
  }

  /** The depth at which a thing on the floor would be drawn as low as this one is. */
  private depthBelowFloor(): number { return whole(whole(this.s.ground[3] - this.floor) * 0.37037037037037035); }

  /** It is drawn where it is because it is this much nearer: its place at the back is higher and nearer to the middle. */
  private comeForward(depth: number): void {
    const { s, screen, to } = this, share = depth * 0.006, g = s.ground;
    s.depth = depth;
    const x = whole((half(screen[2], screen[0]) * share + half(to[0], to[2])) / (share + 1));
    s.ground = shifted(g, x - tdiv(width(g), 2) - g[0], whole(depth * -PER_DEPTH));
  }

  /** Less to the side, for what goes into the depth. */
  private flatten(): void {
    const { s } = this, dx = across(s.heading, s.speed) * 0.4, dy = down(s.heading, s.speed);
    s.speed = lengthOf(dx, dy);
    s.heading = headingOf(dx, dy);
  }

  // ---------------------------------------------------------------- on the floor

  private turnBackAtRight(): void {
    const { s } = this;
    if (this.to[2] > this.screen[2] + BEYOND && s.heading >= -QUARTER && s.heading < QUARTER) s.heading = mirrored(s.heading);
  }
  private turnBackAtLeft(): void {
    const { s } = this;
    if (this.to[0] < this.screen[0] - BEYOND && (s.heading <= -QUARTER || s.heading >= QUARTER)) s.heading = mirrored(s.heading);
  }

  private slideOnFloor(): Outcome {
    const { s, screen, floor, thing, scene, start } = this, [, top, , bottom] = start;
    this.to = [...start];
    if (bottom > screen[3] + BEYOND && isDown(s.heading)) s.heading = -s.heading;
    this.turnBackAtRight();
    if (top < screen[1] - BEYOND && isUp(s.heading)) s.heading = -s.heading;
    this.turnBackAtLeft();
    s.heading = wrapped(s.heading);
    if (top < floor && isUp(s.heading)) s.heading = -s.heading;
    if (top > floor && s.heading < -0.15 && s.heading > 0.15 - Math.PI) {
      // Sliding up the floor, away from the viewer, it bends to the side, the more the nearer it is to the wall.
      const bend = down(-s.heading, 13 / (top - floor + 10) + Math.abs(down(s.heading, s.speed)) * 0.0014285714285714286);
      s.heading += s.heading >= -QUARTER ? bend : -bend;
    }
    s.heading = wrapped(s.heading);
    this.to = shifted(this.to, ...this.step());
    s.ground = [...this.to];
    if (s.speed < STANDSTILL) this.stop();
    s.speed *= this.keep;

    const still = s.speed === 0 && same(this.to, start), own = thing.rect;
    if (still && isEmpty(s.ledgeRect) && own[3] < floor) {
      // it hangs in the air: put there by somebody
      const ledge = this.isCase ? undefined : scene.ledges.find(([, r]) => r[3] === this.to[3]);
      if (ledge) this.standOn(ledge); else s.motion = Motion.air;
    }
    return still && own[3] > floor && this.isInFront() ? 'let go' : 'done';
  }

  /** A frame's way in whole pixels; what is left over goes into later ones. */
  private step(): Point {
    const { s } = this;
    const pixels = (distance: number, rest: 'restX' | 'restY'): number => {
      s[rest] += distance - whole(distance);
      if (s[rest] >= 1) { s[rest] -= 1; distance += 1; }
      if (s[rest] <= -1) { s[rest] += 1; distance -= 1; }
      return whole(distance);
    };
    const dx = across(s.heading, s.speed), dy = down(s.heading, s.speed);
    return [pixels(dx, 'restX'), pixels(dy, 'restY')];
  }

  // ---------------------------------------------------------------- in the air

  private flyOn(bounce: number): Outcome {
    const { s, thing, screen, floor, start } = this;
    s.depth += s.depthStep;
    if (s.depth < 0) { s.depthStep = -s.depthStep; s.depth = 0; }
    const toGround = (): void => { this.to = shifted(this.to, half(s.ground[2], s.ground[0]) - half(this.to[2], this.to[0]), s.ground[3] - this.to[3]); };
    toGround();
    const ledge = this.ledgeBelow();
    s.heading = wrapped(s.heading);

    let bounced = false;
    if (isDown(s.heading) && this.to[3] >= floor) {
      s.thud = true;
      const inFront = this.isInFront();
      if (Math.abs(down(s.heading, s.speed)) < HARD) {
        if (!inFront || s.motion !== Motion.air) { this.settle(); return 'again'; }
        s.motion = Motion.over;
        s.ground = [...thing.rect];
        this.to = [...thing.rect];
        this.comeForward(tdiv(this.behind[3] - thing.rect[1], 4) + this.depthBelowFloor());
        return 'again';
      }
      if (!inFront) { s.heading = -s.heading; s.bounced = bounced = true; }
    }

    s.heading = wrapped(s.heading);
    this.turnBackAtRight();
    this.turnBackAtLeft();
    const fall = attr(thing, Attr.fall) * 6.5 * 0.02, dx = across(s.heading, s.speed);
    let dy = down(s.heading, s.speed) * 0.97 + fall;
    if (bounced) dy = dy * bounce * (Math.max(attr(thing, Attr.bouncy), 0) * 0.01);
    s.speed = lengthOf(dx, dy);
    s.heading = wrapped(headingOf(dx, dy));
    let ground = shifted(s.ground, whole(across(s.heading, s.speed)), whole(down(s.heading, s.speed)));
    if (s.motion === Motion.air && ground[3] >= floor) ground = shifted(ground, 0, floor - ground[3] + 1);
    s.ground = ground;
    toGround();
    const aside = tdiv((half(ground[2], ground[0]) - half(screen[2], screen[0])) * whole(s.depth), 450);
    this.to = shifted(this.to, whole(aside * PER_DEPTH), whole(s.depth * PER_DEPTH));
    if (bounced) s.bounces = [[...this.to], ...s.bounces.slice(0, 4)];
    if (ledge && !this.isInFront() && start[3] <= ledge[1][1]) this.landOn(ledge);
    return 'done';
  }

  private ledgeBelow(): Ledge | undefined {
    const [left, , right, bottom] = this.to, spare = tdiv(right - left, 3);
    return this.s.landsOnLedges ? this.scene.ledges.find(([, r]) => left > r[0] - spare && right < r[2] + spare && bottom <= r[1]) : undefined;
  }

  private landOn([id, [left, top, right, edge]]: Ledge): void {
    const { s, scene } = this, x = half(this.to[2], this.to[0]);
    if (this.to[3] < top || x <= left || x >= right) return;
    s.heading = -s.heading;
    s.speed *= 0.7;
    s.bounced = s.thud = true;
    // anywhere in the nearer quarter of the board
    const bottom = Math.max(edge, top + 4);
    this.to = shifted(this.to, 0, bottom - scene.random(this.thing).int(tdiv(bottom - top, 4)) - this.to[3]);
    if (s.speed >= 12) return;
    s.motion = Motion.ledge;
    s.ground = [...this.to];
    s.depth = 0; s.depthStep = 0;
    s.ledge = id;
    s.ledgeRect = [left, top, right, bottom];
  }

  /** Flying becomes rolling, on in the direction it has been bouncing. */
  private settle(): void {
    const { s } = this, here = middle(this.thing.rect);
    s.motion = Motion.floor;
    s.ground = [...this.thing.rect];
    const way = (from: Rect): Point => { const [x, y] = middle(from); return [here[0] - x, here[1] - y]; };
    const far = s.bounces.find((b) => Math.round(lengthOf(...way(b))) > 25) ?? s.bounces[4]!;
    s.heading = headingOf(...way(far));
    s.speed = Math.max((Math.abs(across(s.heading, 0.7)) + 0.05) * s.speed, 2);
  }

  // ---------------------------------------------------------------- lost

  /** What has come to rest out of sight rolls back to somewhere on the floor. */
  private bringBack(): void {
    const { s, screen, floor, scene } = this;
    if (s.mayLeave || s.speed !== 0) return;
    const r = isEmpty(s.grabRect) ? this.thing.rect : s.grabRect;
    if (r[2] > screen[0] && r[0] < screen[2] && r[1] < screen[3]) return;
    this.leaveLedge();
    const somewhere = (lo: number, hi: number): number => {
      const missing = hi <= lo ? tdiv(lo - hi + 2, 2) : 0;
      return scene.random(this.thing).int(hi - lo + 2 * missing) + lo - missing;
    };
    const x = somewhere(screen[0] + 150, screen[2] - 150), y = somewhere(floor + 150, screen[3] - 150), [fromX, fromY] = middle(this.thing.rect);
    s.heading = -headingOf(x - fromX, fromY - y);
    s.speed = Math.max((1 - this.keep) * 70 + 2, 0);
    if (this.to[2] < screen[0]) this.to = shifted(this.to, screen[0] - this.to[2], 0);
    if (this.to[0] > screen[2]) this.to = shifted(this.to, screen[2] - this.to[0], 0);
    if (this.to[1] > screen[3]) this.to = shifted(this.to, 0, screen[3] - this.to[1]);
    s.motion = Motion.floor;
  }
}

const orderOf = (sprite: Sprite): number => (sprite.vars as { order?: number } | undefined)?.order ?? -1;

/** Seen from above, without weight: the screen saver and the like. */
export const isFlat = (run: { readonly user?: { readonly physics2d?: boolean } | null }): boolean => !!run.user?.physics2d;

/** A frame in such a scene: no floor; things slide and turn back at the edges. */
export function do2DPhysics(thing: Mover, scene: Surroundings): void {
  const s = readyToMove(thing), [left, top, right, bottom] = thing.rect, screen = scene.playpen;
  if (scene.dropped(thing)) { s.restX = 0; s.restY = 0; }
  const h = s.heading = wrapped(s.heading);
  let dx = across(h, s.speed), dy = down(h, s.speed);
  const hit = (): void => { if (s.speed > 0) scene.foley(thing, HITS, ITS_OWN); };
  if (left < screen[0] && (h <= -QUARTER || h >= QUARTER)) { dx = -dx; hit(); }
  if (right > screen[2] && h >= -QUARTER && h < QUARTER) { dx = -dx; hit(); }
  if (top < screen[1] && isUp(h)) { dy = -dy; hit(); }
  if (bottom > screen[3] && isDown(h)) { dy = -dy; hit(); }
  s.speed = lengthOf(dx, dy) * ((100 - attr(thing, Attr.roughness)) * 0.01);
  if (s.speed < STANDSTILL) s.speed = 0;
  s.heading = wrapped(headingOf(dx, dy));
  dx = across(s.heading, s.speed); dy = down(s.heading, s.speed);
  const pixels = (distance: number, rest: 'restX' | 'restY'): number => {
    let n = whole(distance);
    s[rest] += distance - n;
    if (s[rest] >= 1) { s[rest] -= 1; n++; }
    if (s[rest] <= -1) { s[rest] += 1; n--; }
    return n;
  };
  const to = shifted(thing.rect, pixels(dx, 'restX'), pixels(dy, 'restY'));
  if (!same(to, thing.rect)) scene.setDrawRect(thing, to);
}
