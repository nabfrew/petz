// What a body wears. A garment that is put on changes the body's looks: it puts others in the place of what is there,
// or adds balls and lines behind the body's own; taken off again, all is as it was before.
//
// Garments come off one by one in any order. What one leaves free between others is not closed up, since the balls
// after it have their numbers: it stays there, unseen, for the next that fits in.
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '../context';
import type { BallzBody } from '../body/ballz-body';
import { Area, HEAD_AREAS, Kind } from '../looks/body-parts';
import { MOST_BALLS, type AddedBall, type LineSpec, type Looks, type PaintSpot, type TextureUse } from '../looks/looks';
import { spreadAddedBalls } from '../looks/read-looks';
import { tdiv, xround } from '../math/petmath';
import type { Texture } from '../draw/textures';
import type { AddGarment, BallLook, FlatGarment, Garment, GarmentTexture } from './garment';

/** Whoever wears something: what a body is drawn with (draw/drawer.ts). */
export interface Wearer { readonly L: Looks; readonly xb: BallzBody; readonly textures: (Texture | null)[]; readonly rng?: object | null; rebuildScene(): void }

/** How a garment is written down: its place, and the names of its module and its file. */
export interface Label { type: number; dll: string; clz: string }

/** Its body has other balls now. */
export function ballsChanged(wearer: Wearer): void {
  const { L, xb } = wearer;
  L.numAddBallz = xb.nadd = L.addBalls.length;
  xb.initAddedBalls();
  xb.invalidateCache();
  wearer.rebuildScene();
}

/** In the body's list where a file is missing, or where a garment that is off again had one. */
const NO_TEXTURE: TextureUse = { file: '', flag: 0, solid: false, level: -1, p1: 256, p2: 256 };

/** How much of a body is its own: so many of the balls added to its skeleton, and of its lines. */
interface Own { readonly balls: number; readonly lines: number }

abstract class Item<G extends Garment> {
  /** null: it is not put on. (The faithful version's name.) */
  xb: Wearer | null = null;
  /** Its textures are in the body's list from here on. */
  protected firstTexture = -1;
  constructor(readonly garment: G, readonly label: Label, readonly textures: readonly GarmentTexture[]) {}

  protected abstract change(wearer: Wearer, own: Own): void;
  protected abstract changeBack(wearer: Wearer, own: Own): void;
  /** Whether it is on that ball, one of its own or of the body's. */
  abstract isOn(ball: number): boolean;

  putOn(wearer: Wearer, own: Own): void {
    this.firstTexture = wearer.L.textureList.length;
    wearer.L.textureList.push(...this.textures.map((t) => (t.art ? t.use : NO_TEXTURE)));
    wearer.textures.push(...this.textures.map((t) => t.art));
    this.xb = wearer;
    this.change(wearer, own);
  }

  takeOff(own: Own): void {
    const wearer = this.xb!, from = this.firstTexture, to = from + this.textures.length;
    const { L: { textureList }, textures } = wearer;
    if (to < textureList.length) { textureList.fill(NO_TEXTURE, from, to); textures.fill(null, from, to); } else textureList.length = textures.length = from;
    this.changeBack(wearer, own);
    this.xb = null;
  }

  /** What it changes, again: another garment has gone, or come back, under it. */
  under(others: () => void, own: Own): void {
    const wearer = this.xb!;
    this.changeBack(wearer, own);
    others();
    this.change(wearer, own);
  }

  /** The number of one of its textures in the body's list. */
  protected texture(n: number): number { return this.textures[n]?.art ? this.firstTexture + n : -1; }
  /** Its colours take the place of fur colours that the pet does not have. */
  protected group({ unusedColorAreas: free }: Looks, n: number): number { return n < 0 ? -1 : free.length ? free[n % free.length]! : 0; }
}

const copyOf = (spot: PaintSpot): PaintSpot => structuredClone(spot);
const lookOf = (L: Looks, b: number): BallLook => ({ color: L.color[b]!, baseColor: L.baseColor[b]!, outlineColor: L.outlineColor[b]!, fuzz: L.fuzz[b]!, outlineType: L.outlineType[b]!,
  sizeDiff: L.sizeDiff[b]!, group: L.group[b]!, ballTexture: L.ballTexture[b]!, paintBallz: L.paintBallz[b]!.map(copyOf) });
function setLook(L: Looks, b: number, look: BallLook): void { for (const k in look) (L[k as keyof BallLook] as unknown[])[b] = look[k as keyof BallLook]; }

/** The first balls a breed adds are left as they are. */
const LEFT_AS_THEY_ARE = 10;

class Flat extends Item<FlatGarment> {
  private before: [ball: number, look: BallLook][] = [];
  private linesBefore: [place: number, line: LineSpec][] = [];

  protected change({ L, xb: { nb } }: Wearer, own: Own): void {
    if (L.species === Kind.Other) return;
    const { balls, lines } = this.garment, looks = new Map(balls), first = balls[0]?.[0];
    // what the breed added to a ball looks as that does (but for the garment's first ball: the original's way)
    const added = L.addBalls.slice(0, own.balls).flatMap(({ base }, i): [number, BallLook][] => {
      const look = i < LEFT_AS_THEY_ARE || base === first ? undefined : looks.get(base);
      return look ? [[nb + i, look]] : [];
    });
    const all = [...balls, ...added];
    this.before = all.map(([ball]) => [ball, lookOf(L, ball)]);
    for (const [ball, look] of all) {
      setLook(L, ball, { ...look, sizeDiff: L.sizeDiff[ball]! + look.sizeDiff, group: this.group(L, look.group), ballTexture: this.texture(look.ballTexture),
        paintBallz: look.paintBallz.map((spot) => ({ ...copyOf(spot), texture: this.texture(spot.texture), group: this.group(L, spot.group) })) });
      L.clothing!.flags[ball] = 1;
    }
    this.linesBefore = [];
    for (const line of lines) {
      const ends = [line.start, line.end], place = L.lineSpecs.findIndex((l, i) => i < own.lines && ends.includes(l.start) && ends.includes(l.end));
      if (place < 0) continue;
      this.linesBefore.push([place, L.lineSpecs[place]!]);
      L.lineSpecs[place] = { ...line };
    }
  }

  protected changeBack({ L }: Wearer): void {
    for (const [ball, look] of this.before) { setLook(L, ball, look); L.clothing!.flags[ball] = 0; }
    for (const [place, line] of this.linesBefore) L.lineSpecs[place] = line;
  }

  isOn(ball: number): boolean { return this.before.some(([b]) => b === ball); }
}

/** Where so many things can go: the first gap that is wide enough, or that goes on to the end. */
function gapFor<T>(count: number, list: readonly T[], from: number, isFree: (one: T) => boolean): number {
  for (let i = from; i < list.length; i++) {
    let n = 0;
    while (n < count && i + n < list.length && isFree(list[i + n]!)) n++;
    if (n === count || i + n === list.length) return i;
    i += n;
  }
  return list.length;
}
const ballIsFree = (ball: AddedBall): boolean => ball.bodyArea === Area.None;
const lineIsFree = (line: LineSpec): boolean => line.start < 0;
/** Without what is free at the end; the body's own stays, whatever it is like: some breeds end with a ball that belongs to no part. */
function trim<T>(list: T[], own: number, isFree: (one: T) => boolean): void { while (list.length > own && isFree(list.at(-1)!)) list.pop(); }

class Add extends Item<AddGarment> {
  /** Its balls and lines among the body's. */
  private balls = { from: 0, to: 0 };
  private lines = { from: 0, to: 0 };

  protected change({ L, xb }: Wearer, own: Own): void {
    const { garment } = this, { nb } = xb, isPet = L.species !== Kind.Other, most = isPet ? garment.onPet : { balls: Infinity, lines: Infinity };
    const balls = this.fitted(L, xb, this.placed(L, nb).slice(0, most.balls)), from = gapFor(balls.length, L.addBalls, own.balls, ballIsFree), to = from + balls.length;
    this.balls = { from, to };
    balls.forEach((ball, i) => {
      L.addBalls[from + i] = { ...ball, index: nb + from + i, declaredBase: ball.base };
      L.omit[nb + from + i] = false;
      L.baseColor[nb + from + i] = ball.color;
    });
    spreadAddedBalls(L, from, to);
    const lines = garment.lines.slice(0, most.lines), firstLine = gapFor(lines.length, L.lineSpecs, own.lines, lineIsFree);
    this.lines = { from: firstLine, to: firstLine + lines.length };
    lines.forEach((line, i) => { L.lineSpecs[firstLine + i] = { ...line, start: line.start + nb + from, end: line.end + nb + from }; });
  }

  /** Its balls as they go along with balls of the skeleton. */
  private placed(L: Looks, nb: number): AddedBall[] {
    const placed: AddedBall[] = [];
    this.garment.balls.forEach((own, i) => {
      const ball = { ...own };
      let parent: AddedBall | undefined;
      if (i > 0) parent = placed[ball.base]!;
      else if (L.species === Kind.Other) Object.assign(ball, { base: 0, x: 0, y: 0, z: 0 });
      else {
        ball.base = Math.abs(ball.base);
        parent = L.addBalls[ball.base - nb];
      }
      if (parent) { ball.base = parent.base; ball.x += parent.x; ball.y += parent.y; ball.z += parent.z; }
      if (HEAD_AREAS.has(L.bodyArea[ball.base]!)) ball.bodyArea = Area.ExtraHead;
      if (L.species === Kind.Other) for (const k of ['color', 'outlineColor'] as const) if (ball[k] >= 10 && ball[k] < 150) ball[k] = 10 * tdiv(ball[k], 10) + 2;    // (a light shade of it)
      ball.group = this.group(L, ball.group);
      ball.texture = this.texture(ball.texture);
      const like = this.garment.colourFrom[i]!;
      if (L.species !== Kind.Other && like >= 0) { ball.color = L.color[like]!; ball.group = L.group[like]!; }
      placed.push(ball);
    });
    return placed;
  }

  /** It is made as big as the ball it sits on needs, and moved to where the breed wears it. */
  private fitted(L: Looks, xb: BallzBody, balls: AddedBall[]): AddedBall[] {
    const { type, scale, ballScale, fits } = this.garment, [first] = balls;
    if (!first) return [];
    const [bodyScale, ballsScale] = L.defaultScales, forBalls = ballScale / ballsScale;
    const size = L.species === Kind.Other ? fits : tdiv(xb.base[first.base]! + L.sizeDiff[first.base]!, 2);
    let bigger = size / ((fits + first.ballSize) * forBalls - first.ballSize * forBalls);
    const breed = Object.values(L.clothingAdjust).find((fit) => fit.slot === type);
    if (breed) bigger *= breed.scale;
    const places = bigger * (scale / bodyScale), [dx, dy, dz] = breed?.offset ?? [0, 0, 0];
    return balls.map((ball) => ({ ...ball, x: xround(ball.x * places) + dx!, y: xround(ball.y * places) + dy!, z: xround(ball.z * places) + dz!, ballSize: xround(ball.ballSize * bigger * forBalls) }));
  }

  protected changeBack({ L, xb: { nb } }: Wearer, own: Own): void {
    if (this.balls.to === L.addBalls.length) L.addBalls.length = this.balls.from;
    else for (let i = this.balls.from; i < this.balls.to; i++) {
      Object.assign(L.addBalls[i]!, { bodyArea: Area.None, ballSize: 0 });
      L.omit[nb + i] = true;
      L.ballTexture[nb + i] = -1;
      L.textureRotate[nb + i] = true;
      L.paintBallz[nb + i] = [];
    }
    for (let i = this.lines.from; i < this.lines.to; i++) L.lineSpecs[i] = { ...L.lineSpecs[i]!, start: -1, end: -1 };
    trim(L.addBalls, own.balls, ballIsFree);
    trim(L.lineSpecs, own.lines, lineIsFree);
    L.numAddBallz = L.addBalls.length;
  }

  isOn(ball: number): boolean { const i = ball - this.xb!.xb.nb; return this.balls.from <= i && i < this.balls.to; }
}

const sameTexture = (a: GarmentTexture, { use: b }: GarmentTexture): boolean =>
  !!a.art && a.use.file.toLowerCase() === b.file.toLowerCase() && a.use.solid === b.solid && a.use.level === b.level && a.use.p1 === b.p1 && a.use.p2 === b.p2;

const setsRight = ({ rng }: Wearer): boolean => isOn(fixesOf((rng ?? {}) as HasSession), 'CH-01');

/** The garments of one body. They can be there without being worn: those of the looks a pet was made with. */
export class Outfit {
  readonly flat: Flat[] = [];
  readonly add: Add[] = [];
  /** Garments that the game does not have (CH-36). Nobody sees them or can take them off; each stays until something else is put on in its place. */
  readonly unseen: Label[] = [];
  /** By ball: does a garment colour it? */
  readonly flags = new Array<number>(MOST_BALLS).fill(0);
  private own: Own = { balls: 0, lines: 0 };

  static of(L: Looks): Outfit { return L.clothing ??= new Outfit(); }

  get all(): (Flat | Add)[] { return [...this.flat, ...this.add]; }
  get isWorn(): boolean { return this.all.some((item) => item.xb); }
  has(type: number): boolean { return this.all.some((item) => item.garment.type === type); }
  get labels(): Label[] { return this.all.map((item) => item.label); }

  /** The same garments for another body, which does not wear them yet. */
  copy(): Outfit {
    const copy = new Outfit();
    for (const { garment, label, textures } of this.all) copy.include(garment, label, textures);
    copy.unseen.push(...this.unseen);
    return copy;
  }
  private include(garment: Garment, label: Label, textures: readonly GarmentTexture[]): Flat | Add {
    if (garment.kind === 'flat') return this.flat[this.flat.push(new Flat(garment, label, textures)) - 1]!;
    return this.add[this.add.push(new Add(garment, label, textures)) - 1]!;
  }

  private wear(item: Flat | Add, wearer: Wearer): void {
    if (!this.isWorn) this.own = { balls: wearer.L.addBalls.length, lines: wearer.L.lineSpecs.length };
    item.putOn(wearer, this.own);
  }

  /** In the place of what is there. `wearer`: who puts it on at once (and has to hear of it: ballsChanged). `shared`: a texture is the same as one of that name that is there already. */
  addTo(garment: Garment, label: Label, wearer: Wearer | null, shared = false): void {
    this.clear(garment.type);
    const known = shared ? this.all.flatMap((item) => item.textures).reverse() : [];
    const item = this.include(garment, label, garment.textures.map((t) => known.find((k) => sameTexture(k, t)) ?? t));
    if (wearer) this.wear(item, wearer);
  }

  /** What is worn in that place goes. */
  clear(type: number): void {
    for (const item of this.all) if (item.garment.type === type) this.remove(item);
    const unseen = this.unseen.findIndex((label) => label.type === type);
    if (unseen >= 0) this.unseen.splice(unseen, 1);
  }
  remove(item: Flat | Add): void {
    if (item.xb) this.takeOff(item);
    for (const list of [this.flat, this.add] as (Flat | Add)[][]) { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); }
  }

  /**
   * A flat garment remembers how the balls looked before it came, the garments below it included. In the original each
   * gives that back whichever goes first: a shirt taken off from under pants leaves the pants without what both cover,
   * and when they go too the shirt's colours come back, and stay (CH-01). Here those above it are lifted for a moment.
   */
  private takeOff(item: Flat | Add): void {
    const above = item instanceof Flat && setsRight(item.xb!) ? this.flat.slice(this.flat.indexOf(item) + 1).filter((other) => other.xb) : [];
    above.reduce<() => void>((inner, other) => () => { other.under(inner, this.own); }, () => { item.takeOff(this.own); })();
  }

  putOnAll(wearer: Wearer): void {
    const waiting = this.all.filter((item) => !item.xb);
    for (const item of waiting) this.wear(item, wearer);
    if (waiting.length) ballsChanged(wearer);
  }
  /** False: nothing was worn. */
  takeOffAll(): boolean {
    const wearer = this.all.find((item) => item.xb)?.xb;
    if (!wearer) return false;
    const flat = setsRight(wearer) ? [...this.flat].reverse() : this.flat;
    for (const item of [...flat, ...this.add]) if (item.xb) item.takeOff(this.own);
    ballsChanged(wearer);
    return true;
  }

  /** The garment that is on that ball; of several the one put on last. */
  on(L: Looks, ball: number): Flat | Add | null {
    const area = L.bodyArea[ball], list: (Flat | Add)[] = area === Area.Extra || area === Area.ExtraHead ? this.add : this.flags[ball] ? this.flat : [];
    return [...list].reverse().find((item) => item.xb && item.isOn(ball)) ?? null;
  }
}
