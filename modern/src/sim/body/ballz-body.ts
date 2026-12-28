// A body made of balls: from a frame of its movements and what is added to it at the moment (body-state.ts) to
// where every ball is on the screen, how big, and in which order they are drawn.
//
// A ball's number says whose it is: first the balls of the skeleton, which are in the frames, then those the
// breed adds, each of which goes along with one of the skeleton's. The names are the faithful version's as long as its modules use
// them (mice.js, pethand.js).
import { HEAD_AREAS, Area } from '../looks/body-parts';
import { MOST_BALLS, type Looks } from '../looks/looks';
import { atanAngle, cosT, normAngle, sinT, tdiv, xround } from '../math/petmath';
import { BallzHeader, LEAN, STRIDE, TIP, TURN, Y, Z, ballSizes, type Frame } from './ballz-files';
import type { BodyState } from './body-state';
import { move, placeOf, setPlace, spread, stretchLegs, turnWith } from './build';
import { Movements } from './movements';
import { fineRadius, whole256ths, wholeRadius, wholeShare, wholeTurned } from './rounding';
import { finely, turnAboutX, turnAboutY, turnAboutZ, turnHead, type Place } from './turning';

/** A body as it is to be drawn. */
export interface Posed {
  /** For each ball its place and its angles (tipped, turned, leant). A ball that does not show is far off. */
  balls: number[][];
  radii: number[];
  /** How many balls there are, those that do not show included. */
  total: number;
  /** What the balls fill, and 5 more on each side: left, top, nearest, right, bottom, farthest. */
  bbox: number[];
  depth: number;
  /** What it was worked out from, for places finer than whole pixels. */
  readonly model: Model;
}
/** The balls before the body is scaled and turned, as x, y, z; their diameters; whether they show; and by how much the body is tipped at last. */
interface Model { places: Int16Array; sizes: Int16Array; shown: boolean[]; tipped: number }

/** Places and radii in fractions of a pixel. */
export interface FinePose { balls: Place[]; radii: number[] }

const LAYERS = 5;
/** Where a ball is that does not show. */
const FAR_OFF = 0x5000;
const MARGIN = 5;
const BIGGEST_RADIUS = 64;
const GROUPS = 16;
/** No such group on this body; one that does not show; one that does. */
const NO_GROUP = -1, HIDDEN = 0, SHOWN = 100;
const NORMAL_FATNESS = 50;
/** The body is tipped towards the viewer by this much and up to 6 more, so that it is seen a little from above. */
const SEEN_FROM_ABOVE = -7;
const FEET: readonly number[] = [Area.RightHand, Area.LeftHand, Area.RightFoot, Area.LeftFoot];
const KEPT_POSES = 4;

const upTo = <T>(n: number, value: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => value(i));

export class BallzBody {
  readonly movements: Movements;
  /** How many balls the skeleton has, and how many are added. */
  readonly nb: number;
  nadd: number;
  readonly species: number;

  /** Each ball's size: the breed's, and by how much more for how fat the pet is. */
  base = new Array<number>(MOST_BALLS).fill(0);
  fat = new Array<number>(MOST_BALLS).fill(0);
  private readonly skeletonSizes: number[];
  private fatness: number | null = null;

  /** Of each group of added balls how much of it shows, in percent. Group 0 always does. */
  morph: number[] = [];
  /** Of each added ball how much of it shows. */
  addActive: number[] = [];
  private offsets: Place[] = [];
  /** The added balls up to this one count; none after it shows. */
  private counted = 0;
  private groupsShown = -1;

  /** The balls, the farthest first. */
  order = upTo(MOST_BALLS, (i) => i);
  /** Its order has to be exact at the next drawing. */
  rezorder = true;
  /** How much darker each ball is for being behind. */
  shade = new Array<number>(MOST_BALLS).fill(0);
  private readonly shadedAt = new Array<number>(MOST_BALLS).fill(9999);

  /** Paint: the faithful version's paint.js. */
  recolored?: number[];
  groupColor?: number[];

  /**
   * OB-41. While a pet glides from one pose to the next, do the movements that are laid over it (a wagging tail,
   * ears, the face) go on? In the original they stop for that long.
   */
  layersGlide = false;

  private readonly work = new Int16Array(MOST_BALLS * STRIDE);
  /** The changes to the sizes of the skeleton's balls, in the frame being made. */
  private readonly sizes = new Int16Array(MOST_BALLS);
  private readonly kept = upTo<{ state: Float64Array; posed: Posed } | null>(KEPT_POSES, () => null);
  private newest = 0;
  /** (for layOver) */
  private readonly layerSizes = new Int16Array(MOST_BALLS);
  private readonly ownSizes = new Int16Array(MOST_BALLS);

  constructor(header: ArrayBuffer, readonly L: Looks) {
    const bhd = new BallzHeader(header);
    this.nb = bhd.numBallz;
    this.skeletonSizes = ballSizes(header, this.nb);
    this.species = L.species;
    this.nadd = L.numAddBallz;
    this.movements = new Movements(bhd, L);
    this.sizeSkeleton();
    this.initAddedBalls();
  }

  area(ball: number): number { return this.L.bodyArea[ball] ?? Area.None; }
  private isHead(ball: number): boolean { return HEAD_AREAS.has(this.area(ball)); }
  private shows(ball: number): boolean { return ball < this.nb || this.addActive[ball - this.nb]! > 0; }

  // ------------------------------------------------------------------ its looks

  /** The looks have changed. */
  reloadLinezFile(): void {
    this.movements.forget();
    this.nadd = this.L.numAddBallz;
    this.sizeSkeleton();
    this.initAddedBalls();
    this.invalidateCache();
  }

  private sizeSkeleton(): void {
    const { headEnlargement, feetEnlargement } = this.L, head = headEnlargement[0] + headEnlargement[1], feet = feetEnlargement[0] + feetEnlargement[1];
    this.skeletonSizes.forEach((size, i) => {
      if (this.isHead(i)) size = tdiv(size * head, 100);
      if (FEET.includes(this.area(i))) size = tdiv(size * feet, 100);
      this.base[i] = size;
    });
  }

  initAddedBalls(): void {
    this.morph = [SHOWN, ...new Array<number>(GROUPS - 1).fill(NO_GROUP)];
    this.offsets = upTo(this.nadd, () => [0, 0, 0]);
    this.addActive = new Array<number>(this.nadd).fill(0);
    this.L.addBalls.forEach((ball, k) => {
      if (ball.addGroup) this.morph[ball.addGroup] = HIDDEN;
      this.base[this.nb + k] = ball.addGroup ? 0 : ball.ballSize;
    });
    this.order = upTo(MOST_BALLS, (i) => i);
    this.morphAddedBallz(0, SHOWN, true);
    this.setFatness(NORMAL_FATNESS, true);
  }

  /** Shows so much of a group of added balls: they grow out of the balls they belong to. */
  morphAddedBallz(group: number, percent: number, evenIfSame: boolean): void {
    const { morph, nb } = this, { addBalls, numAddGroups } = this.L;
    if (morph[group] === NO_GROUP || (morph[group] === percent && !evenIfSame)) return;
    morph[group] = percent;
    this.counted = 0;
    addBalls.forEach((ball, k) => {
      if (ball.addGroup === group) {
        if (ball.sizeBaseBall < 0) this.base[nb + k] = xround(ball.ballSize * (percent * 0.01));
        this.offsets[k] = [xround(ball.x * (percent * 0.01)), xround(ball.y * (percent * 0.01)), xround(ball.z * (percent * 0.01))];
      }
      this.addActive[k] = morph[ball.addGroup]!;
      if (this.addActive[k]! > 0 || this.isHead(nb + k)) this.counted = k + 1;
    });
    let shown = 0;
    for (let g = 0; g < numAddGroups; g++) if (morph[g]! > 0) shown |= 1 << g;
    if (shown !== this.groupsShown) this.reorderForCount();
    this.groupsShown = shown;
  }

  /** The balls that count come first in the order. */
  private reorderForCount(): void {
    const { order, nb } = this, total = nb + this.counted, all = nb + this.nadd;
    this.rezorder = true;
    for (let j = 0; j < total; j++) {
      if (order[j]! < total) continue;
      const m = order.findIndex((ball, i) => i >= total && i < all && ball < total);
      if (m >= 0) [order[j], order[m]] = [order[m]!, order[j]!];
    }
  }

  /** 0 thin, 50 as it should be, 100 fat. */
  setFatness(fatness: number, evenIfSame = false): void {
    if (fatness === this.fatness && !evenIfSame) return;
    this.fatness = fatness;
    const { sizeDiff, thin, fat } = this.L;
    for (let i = 0; i < this.nb + this.nadd; i++) {
      const more = fatness < NORMAL_FATNESS ? thin[i]! - tdiv(thin[i]! * fatness, 50) : fat[i]! - tdiv((100 - fatness) * fat[i]!, 50);
      this.fat[i] = sizeDiff[i]! + (fatness === NORMAL_FATNESS ? 0 : more);
    }
  }

  // ------------------------------------------------------------------ from a frame to a pose

  invalidateCache(): void { this.kept.fill(null); }

  /** Where the balls are in that state. Notes the rectangle they fill (`bounds`) and how it is tipped in the state. */
  getCartesian(s: BodyState): Posed {
    const same = this.keptFor(numbersOf(s));
    if (same) {
      // (`after_tilt` stays: it is one of the numbers that were compared)
      s.bounds = boundsOf(same.posed);
      return same.posed;
    }
    this.newest = (this.newest + 1) % KEPT_POSES;
    const now = STATE.slice(), posed = this.pose(s);
    this.kept[this.newest] = { state: now, posed };
    s.bounds = boundsOf(posed);
    return posed;
  }

  private keptFor(state: Float64Array): { posed: Posed } | null {
    next: for (const k of this.kept) {
      if (k === null) continue;
      for (let i = 0; i < state.length; i++) if (state[i] !== k.state[i]) continue next;
      return k;
    }
    return null;
  }

  private pose(s: BodyState): Posed {
    const { L, work, nb } = this, total = nb + this.counted;
    this.combineFrames(s);
    if (!s.after_tilt_fixed) s.after_tilt = seenFromAbove(this.facing(s.rot));
    if (s.leg[0] || s.leg[1]) stretchLegs(work, this.species, s.leg[0]!, s.leg[1]!);
    this.placeAddedBalls();
    if (L.projectUsesAddBalls) {
      for (const p of L.projectBalls) if (p.stationary >= nb || p.projected >= nb) spread(work, p.stationary, p.projected, p.amount);
    }
    if (s.head[0] || s.head[1] || s.head[2]) {
      const neck = placeOf(work, L.keyBalls.neck);
      for (let i = 0; i < total; i++) {
        if (!this.isHead(i) || !this.shows(i)) continue;
        const p = placeOf(work, i);
        turnHead(p, s.head, neck);
        setPlace(work, i, p);
      }
    }
    const model: Model = { places: new Int16Array(3 * total), sizes: this.sizesNow(total), shown: this.shownNow(total), tipped: s.after_tilt };
    const balls: number[][] = [], radii = this.radii(s, model, TO_PIXELS);
    const scaleX = s.scale_xyz[0]! + s.pet_scale, scaleY = s.scale_xyz[1]! + s.pet_scale, scaleZ = s.scale_xyz[2]! + s.pet_scale;
    let depth = 0;                                            // (a ball that does not show is as far away as the one before it)
    for (let i = 0, at = 0; i < total; i++, at += STRIDE) {
      let x = FAR_OFF, y = FAR_OFF;
      if (model.shown[i]) {
        const p: Place = [whole256ths(work[at]! * scaleX), whole256ths(work[at + Y]! * scaleY), whole256ths(work[at + Z]! * scaleZ)];
        turnBody(p, s, s.after_tilt, wholly);
        x = p[0]; y = p[1]; depth = p[2];
      }
      balls.push([x, y, depth, work[at + TIP]!, work[at + TURN]!, work[at + LEAN]!]);
      for (let k = 0; k < 3; k++) model.places[3 * i + k] = work[at + k]!;
    }
    const bbox = this.boxAround(balls, radii, model.shown);
    return { balls, radii, total, bbox, depth: bbox[5]! - bbox[2]!, model };
  }

  /** The way the body is turned, that of its chest in the frame included. */
  private facing(rot: number): number {
    const { chest } = this.L.keyBalls, ahead: Place = [0, 0, 100];
    if (chest >= 0) turnWith(ahead, this.work, chest);
    return normAngle(rot + atanAngle(ahead[0], ahead[2]));
  }

  /**
   * The same places and radii before they were rounded to whole pixels, for a drawing sharper than the game's. The
   * movements themselves are in whole numbers, about a pixel each at a pet's usual size; what gets lost after that is
   * here. Whole places are always rounded down, several times over, so these are up to 4 more.
   */
  finePose(s: BodyState): FinePose {
    const { model, total } = this.getCartesian(s), { places } = model;
    const scale = s.scale_xyz.map((n) => (n + s.pet_scale) / 256);
    return {
      balls: upTo(total, (i) => {
        if (!model.shown[i]) return [FAR_OFF, FAR_OFF, 0];
        const p: Place = [places[3 * i]! * scale[0]!, places[3 * i + 1]! * scale[1]!, places[3 * i + 2]! * scale[2]!];
        turnBody(p, s, model.tipped, finely);
        return p;
      }),
      radii: this.radii(s, model, TO_NOTHING),
    };
  }

  // the frame and what is laid over it, into `work` and `sizes`

  private combineFrames(s: BodyState): void {
    const { work, sizes, movements, nb } = this, frame = movements.frame(s.frame);
    work.set(frame.balls);
    sizes.fill(0, 0, nb);
    for (const [ball, change] of frame.sizes) sizes[ball] = change;
    let first = true;
    for (let l = 0; l < LAYERS; l++) {
      const from = s.diff_a[l]!, to = s.diff_b[l]!;
      if (from < 0 || to < 0 || from === to || !movements.has(from) || !movements.has(to)) continue;
      this.layOver(movements.frame(from), movements.frame(to), !s.diff_norot[l], first ? frame.balls : work);
      first = false;
    }
    if (s.blend_pct) this.glide(s, frame);
  }

  /**
   * Adds a movement: what is different in frame `to` from frame `from`, turned the way each ball is turned now if
   * `turned`. `before`: the places that the tongue goes by. For the first layer these are those of the frame alone, even
   * for the jaw; a slip of the original's, which shows only as long as both a layer and the tongue move.
   */
  private layOver(from: Frame, to: Frame, turned: boolean, before: Int16Array): void {
    const { work, sizes, nb, L } = this, { tongue1, tongue2, jaw } = L.keyBalls, tongue = L.hasJaw ? [tongue1, tongue2] : [];
    const inFrame = this.layerSizes, own = this.ownSizes;
    // the sizes: those of the tongue are never less than nothing, nor less than they are
    inFrame.fill(0, 0, nb);
    own.set(sizes.subarray(0, nb));
    for (const [ball, change] of from.sizes) inFrame[ball]! -= change;
    for (const [ball, change] of to.sizes) inFrame[ball]! += change;
    for (const ball of tongue) inFrame[ball] = Math.max(inFrame[ball]!, 0);
    for (let i = 0; i < nb; i++) {
      if (!own[i]) sizes[i] = inFrame[i]!;
      else sizes[i] = this.area(i) === Area.Tongue ? Math.max(inFrame[i]!, own[i]!, 0) : inFrame[i]! + own[i]!;
    }
    const tongueIsOut = tongue.some((ball) => sizes[ball]! > 0);
    for (let i = 0, at = 0; i < nb; i++, at += STRIDE) {
      const by: Place = [to.balls[at]! - from.balls[at]!, to.balls[at + Y]! - from.balls[at + Y]!, to.balls[at + Z]! - from.balls[at + Z]!];
      if (!by[0] && !by[1] && !by[2]) continue;
      if (turned) turnWith(by, work, i);
      move(work, i, by);
    }
    if (!tongueIsOut) return;
    // The tongue keeps to the jaw. When it was out already, it goes to where the layer has it only as far as the layer sticks it out.
    const jawAt = placeOf(before, jaw);
    for (const ball of tongue) {
      const [x, y, z] = placeOf(before, ball), was: Place = [x - jawAt[0], y - jawAt[1], z - jawAt[2]];
      const a = placeOf(from.balls, jaw), b = placeOf(to.balls, ball), by: Place = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      if (turned) turnWith(by, work, jaw);
      const out = inFrame[ball]!, outAlready = Math.max(own[ball]!, 0);
      if (out + outAlready > 0) {
        const share = wholeShare(out * 100, out + outAlready);
        for (let k = 0; k < 3; k++) by[k] = was[k]! + wholeShare((by[k]! - was[k]!) * share, 100);
      }
      work.copyWithin(ball * STRIDE, jaw * STRIDE, (jaw + 1) * STRIDE);
      setPlace(work, ball, jawAt);
      move(work, ball, by);
    }
  }

  /**
   * From one pose to another: the frame shows through more and more (`blend_pct`) of the one the body comes from, which is
   * turned to face the same way and moved so that one ball stays where it is.
   */
  private glide(s: BodyState, frame: Frame): void {
    const { work, sizes, movements, nb } = this, old = movements.frame(s.blend_frame), much = s.blend_pct, [dx, dy, dz] = s.blend_off as Place;
    const turn = normAngle(movements.turnBetween(s.frame, s.blend_frame)), cos = cosT(turn), sin = sinT(turn);
    const mix = (from: number, to: number): number => wholeShare(from * (100 - much) + to * much, 100);
    const { balls } = this.layersGlide ? { balls: work } : frame;
    for (let i = 0, at = 0; i < nb; i++, at += STRIDE) {
      let x = old.balls[at]!, z = old.balls[at + Z]!;
      if (turn) { const across = x; x = wholeTurned(z * sin + cos * x); z = wholeTurned(cos * z - sin * across); }
      work[at] = mix(x + dx, balls[at]!);
      work[at + Y] = mix(old.balls[at + Y]! + dy, balls[at + Y]!);
      work[at + Z] = mix(z + dz, balls[at + Z]!);
    }
    if (!this.layersGlide) { sizes.fill(0, 0, nb); return; }
    for (let i = 0; i < nb; i++) sizes[i] = mix(0, sizes[i]!);
    for (const [ball, change] of old.sizes) sizes[ball]! += mix(change, 0);
  }

  // what is worked out for the balls

  private placeAddedBalls(): void {
    const { work, nb, offsets } = this;
    for (let k = 0; k < this.counted; k++) {
      const at = (nb + k) * STRIDE;
      if (!this.shows(nb + k)) { work.fill(0, at, at + STRIDE); setPlace(work, nb + k, [FAR_OFF, FAR_OFF, FAR_OFF]); continue; }
      const base = this.L.addBalls[k]!.base, o = offsets[k]!, off: Place = [o[0], o[1], o[2]];
      work.copyWithin(at, base * STRIDE, (base + 1) * STRIDE);
      turnWith(off, work, base);
      move(work, nb + k, off);
    }
  }

  /** The diameters as they are in this pose. */
  private sizesNow(total: number): Int16Array {
    const { base, fat, sizes, nb } = this, { addBalls } = this.L, now = new Int16Array(total);
    for (let i = 0; i < total; i++) {
      now[i] = base[i]!;
      if (i < nb) now[i]! += fat[i]! + sizes[i]!;
      else if (addBalls[i - nb]!.sizeBaseBall < 0) now[i]! += fat[i]!;
    }
    return now;
  }
  private shownNow(total: number): boolean[] {
    const shown: boolean[] = [];
    for (let i = 0; i < total; i++) shown.push(this.shows(i));
    return shown;
  }

  private radii(s: BodyState, { sizes, shown }: Model, to: Rounding): number[] {
    const { L, nb } = this, { rightEye, leftEye } = L.eyes, visible = L.drawSmallBalls !== 0;
    const radii: number[] = [];
    for (let i = 0; i < sizes.length; i++) radii.push(shown[i] ? to.radius(s.ball_scale, sizes[i]!, visible) : 0);
    if (rightEye >= 0) radii[rightEye]! += s.eye_size[0]!;
    if (leftEye >= 0) radii[leftEye]! += s.eye_size[1]!;
    if (L.addBallSizeBaseUsed) {
      for (let i = nb; i < radii.length; i++) {
        const like = L.addBalls[i - nb]!.sizeBaseBall;
        if (like >= 0) radii[i] = to.share(sizes[i]! * s.ball_scale) + radii[like]!;
      }
    }
    for (let i = 0; i < radii.length; i++) radii[i] = Math.max(0, Math.min(BIGGEST_RADIUS, radii[i]!));
    return radii;
  }

  private boxAround(balls: number[][], radii: number[], shown: boolean[]): number[] {
    const box = [9999, 9999, 9999, -9999, -9999, -9999];
    for (let i = 0; i < balls.length; i++) {
      if (!shown[i] || this.L.omit[i]) continue;
      const ball = balls[i]!, r = radii[i]!;
      for (let k = 0; k < 3; k++) {
        const at = ball[k]!;
        if (at - r < box[k]!) box[k] = at - r;
        if (at + r > box[3 + k]!) box[3 + k] = at + r;
      }
    }
    const [left, top, near, right, bottom, far] = box as [number, number, number, number, number, number];
    return [left - MARGIN, top - MARGIN, near, right + MARGIN, bottom + MARGIN, far];
  }

  // ------------------------------------------------------------------ the order they are drawn in

  /** Gets a body ready to be drawn: where its balls are, and their order and shade. */
  display(s: BodyState): [Posed] {
    const posed = this.getCartesian(s), { L, order } = this, { total } = posed, depths = posed.balls.map((b) => b[Z]!);
    this.sortByDepth(depths, this.rezorder ? 0 : TOLERANCE);
    this.rezorder = false;
    const { chest, butt, head, jaw, chin, tongue1, tongue2 } = L.keyBalls, { rightEye, leftEye } = L.eyes;
    if (chest >= 0 && butt >= 0 && posed.depth) this.shadeByDepth(depths, wholeShare(depths[butt]! + depths[chest]!, 2), posed.depth);
    if (head < 0 || rightEye < 0 || leftEye < 0 || jaw < 0) return [posed];
    // Eyes are drawn after the head they are in, and the tongue after the jaw, whatever their depths.
    const after = (first: number, then: number): void => {
      const i = order.indexOf(first), j = order.indexOf(then);
      if (i < total && j < total && j < i) [order[i], order[j]] = [then, first];
    };
    for (const eye of [leftEye, rightEye]) if (depths[eye]! < depths[head]!) after(head, eye);
    if (L.hasJaw && L.hasChin) {
      const mouth = [jaw, chin, tongue1, tongue2];
      for (let n = 1; n < mouth.length; n++) for (let q = 0; q < n; q++) after(mouth[q]!, mouth[q + 1]!);
    }
    return [posed];
  }

  /** From the order they were in last. Balls that are nearly at the same depth do not change places: they would flicker. */
  private sortByDepth(depths: number[], tolerance: number): void {
    const { order } = this;
    for (let sorted = false; !sorted;) {
      sorted = true;
      for (let j = 0; j < depths.length - 1; j++) {
        const a = order[j]!, b = order[j + 1]!;
        if (depths[b]! - depths[a]! > tolerance) { order[j] = b; order[j + 1] = a; sorted = false; }
      }
    }
  }

  /** What is behind the middle of the body is darker, what is before it lighter. */
  private shadeByDepth(depths: number[], middle: number, depth: number): void {
    const strength = this.L.zShadeSlope * 0.02 + 2.2;
    depths.forEach((z, i) => {
      const behind = z - middle;
      if (!this.shows(i) || Math.abs(behind - this.shadedAt[i]!) <= SHADE_TOLERANCE) return;
      this.shade[i] = Math.max(-MOST_SHADE, Math.min(MOST_SHADE, xround((behind * MOST_SHADE) * strength / depth)));
      this.shadedAt[i] = behind;
    });
  }

  // ------------------------------------------------------------------ movements that others bring

  loadBreedFrames(header: ArrayBuffer, _fetch: unknown, place: { dir?: string; prefix?: string }): void { this.movements.addBreed(header, place); }
  /** `files`: the groups that the header tells of. Throws when the header is none that the game accepts. */
  borrowFrames(header: ArrayBuffer, files: readonly ArrayBuffer[], name: string): void { this.movements.borrow(header, files, name); }
  /** For whoever loads the movements' files. */
  get libs(): Movements['libraries'] { return this.movements.libraries; }
}

const TOLERANCE = 4, SHADE_TOLERANCE = 10, MOST_SHADE = 6;

/** How places and radii are rounded: for the simulation, or not at all. */
interface Rounding { radius: typeof wholeRadius; share: (x: number) => number }
const TO_PIXELS: Rounding = { radius: wholeRadius, share: whole256ths }, TO_NOTHING: Rounding = { radius: fineRadius, share: (x) => x / 256 };

const wholly: typeof finely = { aboutX: turnAboutX, aboutY: turnAboutY, aboutZ: turnAboutZ };
/** All that a body is turned by as a whole. */
function turnBody(p: Place, { pre, rot, roll, tilt }: BodyState, tipped: number, turn: typeof finely): void {
  if (pre[0] || pre[1] || pre[2] || pre[3]) {
    turn.aboutY(p, pre[0]!);
    turn.aboutZ(p, pre[2]!);
    turn.aboutX(p, pre[1]!);
    turn.aboutX(p, pre[3]!);
  }
  turn.aboutY(p, rot);
  turn.aboutZ(p, roll);
  turn.aboutX(p, tilt);
  turn.aboutX(p, tipped);
}

/** By how much a body that faces that way is tipped: least when it is seen from the side. */
function seenFromAbove(facing: number): number { return SEEN_FROM_ABOVE - wholeShare(Math.abs(64 - Math.abs(facing)), 10); }

const boundsOf = ({ bbox }: Posed): number[] => [bbox[0]!, bbox[1]!, bbox[3]!, bbox[4]!];

const STATE = new Float64Array(51);
/** All numbers in a state that make a difference to how the body is drawn. The next call writes over them. */
function numbersOf(s: BodyState): Float64Array {
  let n = 0;
  const all = (list: readonly (number | boolean)[]): void => { for (const x of list) STATE[n++] = Number(x); };
  STATE[n++] = s.frame; STATE[n++] = s.pet_scale; STATE[n++] = s.ball_scale; STATE[n++] = s.rot; STATE[n++] = s.tilt; STATE[n++] = s.roll;
  STATE[n++] = s.after_tilt; STATE[n++] = s.after_tilt_fixed ? 1 : 0; STATE[n++] = s.eye_grow; STATE[n++] = s.blend_frame; STATE[n++] = s.blend_pct;
  STATE[n++] = s.tick; STATE[n++] = s.look_mode;
  all(s.scale_xyz); all(s.leg); all(s.head); all(s.eye_size); all(s.blend_off); all(s.pre); all(s.diff_a); all(s.diff_b); all(s.diff_norot);
  all(s.lid_tilt); all(s.lids); all(s.eye_target);
  return STATE;
}
