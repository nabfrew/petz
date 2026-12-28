// Makes the looks of a mixed pet: every part of its body is taken from the ancestor its genes name for it, then made to
// fit the others in size and place, and gets its coat, markings and spots.
import { AREAS_OF_KIND, Area, HEAD_AREAS, CLOTHING_SLOTS, Kind } from '../looks/body-parts';
import { Description } from '../looks/description';
import { spreadAddedBalls } from '../looks/read-looks';
import { Looks, type AddedBall, type Fur, type LineSpec, type Move, type PaintSpot, type TextureUse } from '../looks/looks';
import { BLACK, WHITE, alike, isShade, rampOf, sameRamp, shade, shadeOf } from '../looks/ramps';
import { WHOLE_PART, WITH_FEET, WITH_PATTERN, coatOf, coloursOf, countBalls, shown, type Coat, type Marking } from './coat';
import { BLACK_RAMP, COAT_COLOURS, COAT_RAMPS, EYE_COLOURS, LID_COLOURS, Look, N_LOOKS, ODD_COLOUR, coatGene, rangeOf } from './looks-genes';

/** One pet of a breed that others have come from. */
export interface Ancestor {
  readonly file: string;
  /** The number that decided its variants. */
  readonly number: number;
  readonly looks: Looks;
}

/** What a pet's looks are made from. */
export interface Recipe {
  /** By gene (Look): for one that names an ancestor its place in `ancestors`. */
  readonly genes: readonly number[];
  readonly ancestors: readonly Ancestor[];
  /** The markings and spots it has, in the order in which they are laid on: later ones cover earlier ones. */
  readonly marks: readonly Mark[];
}

/** Something on an ancestor that a child can have or not: a ball of another colour than its coat, a marking of the breed, a spot. */
export type Mark = { readonly from: number } & ({ readonly kind: 'ball'; readonly which: number } | { readonly kind: 'marking'; readonly which: number }
  | { readonly kind: 'spot'; readonly which: readonly [ball: number, spot: number] });
/** All that an ancestor has of these. */
export interface Markable { readonly from: number; readonly balls: readonly number[]; readonly markings: readonly number[]; readonly spots: readonly (readonly [ball: number, spot: number])[] }

/** The body the balls belong to, as it stands. */
export interface Skeleton { readonly sizes: readonly number[]; readonly standing: readonly (readonly [x: number, y: number, z: number])[] }

const EARS: ReadonlySet<number> = new Set([Area.RightEar, Area.LeftEar]);
const FEET: ReadonlySet<number> = new Set([Area.RightHand, Area.LeftHand, Area.RightFoot, Area.LeftFoot]);
const LEGS: ReadonlySet<number> = new Set([Area.RightLeg, Area.LeftLeg, Area.RightArm, Area.LeftArm]);
/** What an ancestor gives with none of the genes. */
const NO_PART = N_LOOKS;
function partOfArea(area: number): number {
  if (EARS.has(area)) return Look.ears;
  if (area === Area.Whisker) return Look.whiskers;
  if (HEAD_AREAS.has(area)) return Look.head;
  if (FEET.has(area)) return Look.feet;
  if (LEGS.has(area)) return Look.legs;
  return area === Area.Tail ? Look.tail : area === Area.Body ? Look.body : NO_PART;
}

/** The parts whose garments fit as on the ancestor. */
const DRESSED: Readonly<Record<string, number>> = {
  Shirt: Look.body, Pant: Look.body, Sock_FrontL: Look.feet, Sock_FrontR: Look.feet, Sock_BackL: Look.feet, Sock_BackR: Look.feet, Tail: Look.tail,
  Hat: Look.head, Hat2: Look.head, NoseThing: Look.head, NoseThing2: Look.head, Glasses: Look.head,
  EarringL: Look.ears, EarringR: Look.ears, EarringL2: Look.ears, EarringR2: Look.ears,
};

/** The skeletons have no size for the balls of the tongue. */
const TONGUE_SIZES: Readonly<Record<number, readonly number[]>> = { [Kind.Cat]: [13, 16], [Kind.Dog]: [20, 23] };
/** Every body has this many added balls before those of its parts; they are the breed's it counts as. */
const COMMON_BALLS = 10;
const NO_OUTLINE = [-1, -3, -4];
/** Eyes are drawn at least and at most this big, in percent of a pixel. */
const BALL_LIMITS = [2700, 7000] as const, IRIS_LIMITS = [2100, 4000] as const;
/** So much of the genes for the length of legs and body counts on top of what the ancestor's are. */
const LENGTH_SHARE = 0.4;

const divide = (a: number, b: number): number => Math.trunc(a / b);
const percentOf = (n: number, percent: number): number => divide(n * percent, 100);
const clamp = (v: number, [low, high]: readonly [number, number]): number => Math.max(low, Math.min(high, v));
/** To the nearest whole number, halves away from 0. */
const round = (n: number): number => Math.sign(n) * Math.round(Math.abs(n)) || 0;
const ballOutline = (color: number, type: number): number => (color < 0 || NO_OUTLINE.includes(type) ? -1 : BLACK);
const sameTexture = (a: TextureUse, b: TextureUse): boolean =>
  a.file.toLowerCase() === b.file.toLowerCase() && a.p1 === b.p1 && a.p2 === b.p2 && a.solid === b.solid && a.level === b.level;
const noBall = (): AddedBall => ({ base: 0, x: 0, y: 0, z: 0, color: 0, outlineColor: 0, fuzz: 0, group: -1, outline: 0, ballSize: 0, bodyArea: 0, addGroup: 0, texture: -1,
  sizeBaseBall: 0, declaredBase: 0, index: 0 });

/** An ancestor with what the mixing has to know of it. */
class Parent {
  readonly coat: Coat | null;
  readonly count: number;
  /** Its added balls that the child has: number here -> number there. */
  readonly given = new Map<number, number>();

  constructor(readonly looks: Looks) {
    this.coat = coatOf(looks);
    this.count = countBalls(looks);
  }

  /** Which gene gives this ball to a child. */
  partOf(ball: number): number {
    return ball >= this.looks.numBallz && this.coat?.pattern.has(ball) ? Look.pattern : partOfArea(this.looks.bodyArea[ball] ?? Area.None);
  }
  ballsOf(part: number): number[] { return Array.from({ length: this.count }, (_, ball) => ball).filter((ball) => this.partOf(ball) === part); }
  /** The ball of the child that is this one of its own; -1: it has not got it. */
  inChild(ball: number): number { return ball < this.looks.numBallz ? ball : this.given.get(ball) ?? -1; }
  /** Which of the coat's colours a ball has. */
  colourOf(ball: number): number { return this.coat ? this.coat.colourOf[ball]! : this.looks.group[ball]! >= 0 ? 0 : -1; }
  /** How the ball is moved by itself. */
  moveOf(ball: number): Move | undefined { return moveOf(this.looks, ball); }
}

const moveOf = (looks: Looks, ball: number, asSeenFrom = ball): Move | undefined => looks.moves.find((m) => m.ball === ball && m.key2 === asSeenFrom);
type Place = [x: number, y: number, z: number];
const placeOf = (m: Move | undefined): Place => (m ? [m.x, m.y, m.z] : [0, 0, 0]);
const minus = (a: Place, b: Place): Place => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const isNowhere = (p: Place): boolean => p.every((n) => n === 0);

const newFur = (): Fur => ({
  traits: Array.from({ length: COAT_COLOURS }, () => ({ baseBall: null, rampBase: null })), colorAreaTrait: new Array(15).fill(-1), excluded: [], patternAddBalls: [], markings: [],
  markingFactor: null, spotFactor: null,
});

class Mixer {
  readonly made: Looks;
  private readonly fur = newFur();
  private readonly parents: Parent[];
  /** Where each of its added balls and lines comes from. */
  private readonly ballFrom: ({ parent: Parent; ball: number } | null)[] = new Array(COMMON_BALLS).fill(null);
  private readonly lineFrom: { parent: Parent; line: LineSpec }[] = [];
  /** Which of the coat's colours its balls had before it got markings. */
  private colourOf: number[] = [];

  constructor(private readonly recipe: Recipe, private readonly skeleton: Skeleton) {
    this.parents = recipe.ancestors.map((a) => new Parent(a.looks));
    this.made = this.start(this.parentFor(Look.whole).looks);
  }

  private parentFor(gene: number): Parent { return this.parents[this.recipe.genes[gene]!]!; }
  private gene(gene: number): number { return this.recipe.genes[gene]!; }
  /** The ramp the genes say for one of the coat's colours. */
  private rampFor(colour: number): number { return COAT_RAMPS[this.gene(Look.coat + colour)]!; }
  private added(ball: number): AddedBall | undefined { return this.made.addBalls[ball - this.made.numBallz]; }
  private get count(): number { return countBalls(this.made); }

  /** What it has of the breed it counts as; nothing of the body yet. */
  private start(breed: Looks): Looks {
    const { c: _c, numBallz, lnzVersion: _v, species, keyBalls, hasTongue, hasChin, hasJaw, eyes, drawLinezBeforeBallz, circleRenderMode, lineRenderMode, defaultGlueBall, zShadeSlope, forceToFemale,
      forceToMale, drawSmallBalls, sounds, breedName, additionalFrames } = breed;
    const made = Object.assign(new Looks(new Description({ forFile: () => () => 1 }), numBallz), {
      lnzVersion: 2, species, keyBalls: { ...keyBalls }, hasTongue, hasChin, hasJaw, eyes: { ...eyes }, drawLinezBeforeBallz, circleRenderMode, lineRenderMode, defaultGlueBall, zShadeSlope,
      forceToFemale, forceToMale, drawSmallBalls, sounds, breedName, additionalFrames, fur: this.fur, bodyArea: [...breed.bodyArea],
      omit: breed.omit.map((omitted, ball) => omitted && !(ball < numBallz && breed.bodyArea[ball]! > 0)),
    });
    made.numAddBallz = COMMON_BALLS;
    made.addBalls = Array.from({ length: COMMON_BALLS }, (_, i) => ({ ...(breed.addBalls[i] ?? noBall()), group: -1, texture: -1 }));
    return made;
  }

  mix(): Looks {
    const { made } = this, { genes } = this.recipe, pattern = this.parentFor(Look.pattern);
    this.textureFrom(pattern, -1);
    made.defaultScales = [genes[Look.size]!, genes[Look.size]!];

    const ears = this.parentFor(Look.ears), head = this.parentFor(Look.head).looks, feet = this.parentFor(Look.feet).looks, legs = this.parentFor(Look.legs).looks;
    made.earExtension = ears.looks.earExtension;
    this.takePart(ears, Look.ears);
    // (how big a head is, is made up of two numbers that add to each other; the child's add up to 100)
    const enlargement = ([percent, more]: readonly [number, number]): [number, number] => { const n = divide(percent - more + 100, 2); return [n, 100 - n]; };
    made.headShot = structuredClone(head.headShot);
    made.headEnlargement = enlargement(head.headEnlargement);
    made.faceExtension = head.faceExtension;
    made.headRotationLimits = [...head.headRotationLimits];
    made.headTiltLimits = [...head.headTiltLimits];
    this.takePart(this.parentFor(Look.head), Look.head);
    this.takeWhiskers(this.parentFor(Look.whiskers));
    made.feetEnlargement = enlargement(feet.feetEnlargement);
    this.takePart(this.parentFor(Look.feet), Look.feet);
    made.legExtension = this.lengthened(Look.legLength, legs.legExtension) as [number, number];
    this.takePart(this.parentFor(Look.legs), Look.legs);
    this.takePart(this.parentFor(Look.tail), Look.tail);
    [made.bodyExtension] = this.lengthened(Look.bodyLength, [this.parentFor(Look.body).looks.bodyExtension]) as [number];
    this.takePart(this.parentFor(Look.body), Look.body);
    this.takePart(pattern, Look.pattern);

    this.limitEyes();
    this.settle();
    for (const [root, tip] of made.whiskers) {
      if (root === tip) break;
      made.bodyArea[tip!] = Area.Whisker;
      const added = this.added(tip!);
      if (added) added.bodyArea = Area.Whisker;
    }
    this.takeCoat(pattern);
    this.takeTongueColour(this.parentFor(Look.tongue));
    for (const iris of [made.eyes.rightIris, made.eyes.leftIris]) made.outlineColor[iris] = EYE_COLOURS[genes[Look.eyes]!]!;
    const lids = LID_COLOURS[genes[Look.eyelids]!]!;
    made.eyelidColor = [lids, lids, -1];
    this.takeMarks();
    this.placeEars(ears);
    this.settle();
    return made;
  }

  /** What the added balls say of themselves goes into the lists for all balls. */
  private settle(): void {
    spreadAddedBalls(this.made);
    this.made.baseColor = [...this.made.color];
  }

  /** The genes for a length change the ancestor's the less the nearer it already is to the end of the range. */
  private lengthened(gene: number, lengths: readonly number[]): number[] {
    const range = rangeOf(gene), [low, high] = range;
    const room = Math.max(...lengths.map((length) => 1 - length / (length > 0 ? high : low)));
    const change = round(this.gene(gene) * room * LENGTH_SHARE);
    return lengths.map((length) => clamp(length + change, range));
  }

  // -- the parts of the body

  private takePart(parent: Parent, part: number): void {
    const { made } = this, { looks } = parent, isPart = (ball: number): boolean => parent.partOf(ball) === part;
    for (const ball of parent.ballsOf(part)) this.takeBall(parent, ball, part);
    made.moves.push(...looks.moves.filter((m) => isPart(m.ball)).map((m) => ({ ...m })));
    for (const p of looks.projectBalls) {
      if (!isPart(p.projected)) continue;
      const stationary = parent.inChild(p.stationary), projected = parent.inChild(p.projected);
      if (Math.max(stationary, projected) >= made.numBallz) made.projectUsesAddBalls = true;
      made.projectBalls.push({ stationary, projected, amount: p.amount });
    }
    this.takeLines(parent, part);
    for (const slot of CLOTHING_SLOTS) {
      const fit = looks.clothingAdjust[slot];
      if (fit && DRESSED[slot] === part) made.clothingAdjust[slot] = { ...fit, offset: [...fit.offset] };
    }
  }

  private takeBall(parent: Parent, ball: number, part: number): void {
    const { made } = this, { looks } = parent, colour = parent.colourOf(ball), isEye = Object.values(looks.eyes).includes(ball);
    let there = ball;
    if (ball < looks.numBallz) {
      made.omit[ball] = looks.omit[ball]!;
      made.sizeDiff[ball] = this.sizeDiffOf(looks, ball);
      made.outlineType[ball] = looks.outlineType[ball]!;
      made.outlineColor[ball] = isEye ? looks.outlineColor[ball]! : ballOutline(looks.outlineColor[ball]!, looks.outlineType[ball]!);
      made.fuzz[ball] = looks.fuzz[ball]!;
      made.group[ball] = colour;
      made.color[ball] = looks.baseColor[ball]!;
    } else {
      const its = looks.addBalls[ball - looks.numBallz]!, [size, balls] = looks.defaultScales;
      there = this.count;
      made.omit[there] = looks.omit[ball]!;
      parent.given.set(ball, there);
      this.ballFrom.push({ parent, ball });
      made.addBalls.push({ ...its, index: there, group: colour, ballSize: divide(balls * its.ballSize, size),
        outlineColor: isEye ? its.outlineColor : ballOutline(its.outlineColor, its.outline), texture: colour < 0 || part === Look.pattern ? this.textureFrom(parent, ball) : -1 });
      made.numAddBallz = made.addBalls.length;
      if (its.sizeBaseBall >= 0) made.addBallSizeBaseUsed = true;
      if (part === Look.pattern) this.fur.patternAddBalls.push(there - made.numBallz);
    }
    made.thin[there] = looks.thin[ball]!;
    made.fat[there] = looks.fat[ball]!;
  }

  /** How much bigger than the skeleton's a ball has to be so that it is as big as the ancestor's, whose head, feet and balls are scaled. */
  private sizeDiffOf(looks: Looks, ball: number): number {
    const area = looks.bodyArea[ball]!, [size, balls] = looks.defaultScales;
    const [percent, more] = HEAD_AREAS.has(area) ? looks.headEnlargement : FEET.has(area) ? looks.feetEnlargement : [100, 0];
    const own = this.skeleton.sizes[ball]!, bare = own >= 1 ? own : area === Area.Tongue ? tongueSize(this.made.species, ball) : 0;
    return divide((looks.sizeDiff[ball]! + (own >= 1 ? percentOf(own, percent + more) : bare)) * balls, size) - bare;
  }

  private takeLines(parent: Parent, part: number): void {
    const { made } = this, { looks } = parent;
    for (const line of looks.lineSpecs) {
      const ends = [line.start, line.end], outside = ends.filter((ball) => parent.partOf(ball) !== part);
      if (outside.length === 2 || outside.some((ball) => ball >= looks.numBallz)) continue;
      // two parts can each have a line where they meet: the one that came first has it
      const [other] = outside;
      if (other !== undefined && made.ballLines[other]!.length && parent.partOf(other) < part) continue;
      const mine = { ...line, start: parent.inChild(line.start), end: parent.inChild(line.end) };
      for (const ball of [mine.start, mine.end]) made.ballLines[ball]?.push(made.lineSpecs.length);
      made.lineSpecs.push(mine);
      this.lineFrom.push({ parent, line });
    }
  }

  private takeWhiskers(parent: Parent): void {
    if (!parent.looks.bodyArea.slice(0, parent.count).includes(Area.Whisker)) return;
    this.takePart(parent, Look.whiskers);
    for (const [i, [root, tip, color]] of parent.looks.whiskers.entries()) {
      if (root === tip) break;
      this.made.whiskers[i] = [parent.inChild(root!), parent.inChild(tip!), color!];
    }
  }

  private limitEyes(): void {
    const { made } = this, { rightEye, leftEye, rightIris, leftIris } = made.eyes, [scale] = made.defaultScales;
    for (const [balls, [least, most]] of [[[rightEye, leftEye], BALL_LIMITS], [[rightIris, leftIris], IRIS_LIMITS]] as const) {
      for (const ball of new Set(balls)) {
        if (ball < 0 || ball >= made.numBallz) continue;
        const size = (this.skeleton.sizes[ball]! + made.sizeDiff[ball]!) * scale;
        if (size < least) made.sizeDiff[ball]! += divide(scale - size + least - 1, scale);
        if (size > most) made.sizeDiff[ball]! -= divide(scale - most + size - 1, scale);
      }
    }
  }

  // -- textures and colours

  /** The child's texture that is a ball's of an ancestor; -1: none. For no ball it is the first the child has. */
  private textureFrom(parent: Parent, ball: number): number {
    if (ball >= 0) return this.texture(parent, parent.looks.ballTexture[ball]!);
    if (!this.made.textureList.length) this.made.textureList.push({ ...parent.looks.textureList[0]! });
    return 0;
  }
  private texture(parent: Parent, i: number): number {
    const its = i < 0 ? undefined : parent.looks.textureList[i], { textureList } = this.made;
    if (!its) return -1;
    const have = textureList.map((t) => sameTexture(t, its)).lastIndexOf(true);
    return have >= 0 ? have : textureList.push({ ...its }) - 1;
  }

  private setColour(ball: number, color: number): void {
    this.made.color[ball] = color;
    const added = this.added(ball);
    if (added) added.color = color;
  }
  private setGroup(ball: number, group: number): void {
    this.made.group[ball] = group;
    const added = this.added(ball);
    if (added) added.group = group;
  }
  private setTexture(ball: number, parent: Parent, like: number): void {
    const { made } = this, texture = this.textureFrom(parent, like), added = this.added(ball);
    made.ballTexture[ball] = texture;
    made.textureRotate[ball] = like < 0 || parent.looks.textureRotate[like]!;
    if (added) added.texture = texture;
  }
  private isPattern(ball: number): boolean { return ball >= this.made.numBallz && this.fur.patternAddBalls.includes(ball - this.made.numBallz); }

  /** The coat's pattern, in the colours that the genes say. */
  private takeCoat(parent: Parent): void {
    const { made } = this, { looks } = parent;
    for (let ball = 0; ball < made.numBallz; ball++) {
      this.colourBall(ball, parent);
      made.fuzz[ball] = looks.fuzz[ball]!;
    }
    made.addBalls.slice(COMMON_BALLS).forEach((added, i) => {
      const ball = made.numBallz + COMMON_BALLS + i;
      this.colourBall(ball, parent);
      if (this.ballFrom[COMMON_BALLS + i]!.parent !== parent && !EARS.has(added.bodyArea)) made.fuzz[ball] = added.fuzz = made.fuzz[added.base]!;
    });
    made.lineSpecs.forEach((line, i) => {
      const ends = [line.start, line.end], from = this.lineFrom[i]!;
      if (!ends.some((ball) => EARS.has(made.bodyArea[ball]!) || made.bodyArea[ball] === Area.Tongue)) line.fuzz = divide(made.fuzz[line.start]! + made.fuzz[line.end]!, 2);
      const color = line.color < 0 ? from.parent.looks.baseColor[from.line.start]! : line.color;
      const outline = (its: number): number => (its < 0 || sameRamp(its, color) ? -1 : BLACK);
      line.leftColor = outline(line.leftColor);
      line.rightColor = outline(line.rightColor);
    });
    this.recolour(parent);
    this.settle();
    this.colourOf = coloursOf(made, this.fur);
    this.takeMarkingsOfKind(parent, WITH_PATTERN);
    this.takeMarkingsOfKind(this.parentFor(Look.feet), WITH_FEET);
  }

  /** Gives a ball the colour and texture that the ball in its place has on the ancestor whose pattern the coat has. */
  private colourBall(ball: number, parent: Parent): void {
    const { made, fur } = this, { looks } = parent, theirs = looks.fur, base = this.added(ball)?.base ?? ball, from = this.ballFrom[ball - made.numBallz];
    if (this.added(ball) && made.group[ball]! < 0) return;
    const like = from?.parent === parent ? from.ball : base;
    let shows = base, colour = made.group[ball]!;
    if (colour >= 0) {
      if (!theirs) colour = 0;
      else {
        const there = Math.max(parent.colourOf(like), 0);
        if (colour !== ODD_COLOUR && there !== ODD_COLOUR) colour = there;
        else if ((theirs.traits[colour]!.baseBall ?? -1) < 0) colour = there !== ODD_COLOUR ? there : 0;
        shows = theirs.traits[colour]!.baseBall ?? -1;
      }
      made.group[ball] = colour;
    }
    if (!this.isPattern(ball)) {
      this.setTexture(ball, parent, like);
      this.setGroup(ball, colour);
      this.setColour(ball, shows >= 0 ? looks.baseColor[shows]! : WHITE);
    }
    const trait = fur.traits[colour];
    if (trait && (trait.baseBall ?? -1) < 0) {
      trait.baseBall = shows;
      fur.colorAreaTrait[colour] = colour;
      const ramp = theirs?.traits[colour]!.rampBase ?? -1;
      if (ramp >= 0) trait.rampBase = ramp;
    }
  }

  /** From the ancestor's colours to those of the genes, each ball as dark as it was. */
  private recolour(parent: Parent): void {
    const { made } = this, theirs = parent.looks.fur;
    for (let ball = 0; ball < this.count; ball++) {
      const colour = made.group[ball]!;
      if (colour < 0 || this.isPattern(ball)) continue;
      const now = made.color[ball]!, ramp = this.rampFor(colour);
      if (isShade(now)) this.setColour(ball, shade(ramp, shadeOf(now)));
      else if (now === BLACK && theirs) {
        // black beside another colour of the coat is that colour's darkest shade, unless both are black
        const beside = theirs.traits[colour]!.rampBase ?? -1;
        if (beside >= 0 && !(ramp === BLACK_RAMP && this.rampFor(beside) === BLACK_RAMP)) this.setColour(ball, shade(ramp, 9));
      }
    }
  }

  private takeTongueColour(parent: Parent): void {
    const { made } = this, { looks } = parent;
    const tongue = Array.from({ length: parent.count }, (_, ball) => ball).filter((ball) => looks.bodyArea[ball] === Area.Tongue);
    const last = looks.baseColor[tongue.at(-1) ?? -1] ?? -1, color = last < 0 ? 1 : last, isTongue = (ball: number): boolean => made.bodyArea[ball] === Area.Tongue;
    for (let ball = 0; ball < this.count; ball++) {
      if (!isTongue(ball)) continue;
      this.setTexture(ball, parent, tongue[0] ?? -1);
      this.setGroup(ball, -1);
      this.setColour(ball, color);
    }
    // (only as many lines as the ancestor has: OB-92, kept)
    for (const line of made.lineSpecs.slice(0, looks.lineSpecs.length)) {
      if (!isTongue(line.start) || !isTongue(line.end)) continue;
      line.color = -1;
      if (line.field20 === -1) line.leftColor = line.rightColor = -1;
      else {
        if (line.leftColor !== BLACK) line.leftColor = color;
        if (line.rightColor !== BLACK) line.rightColor = color;
      }
    }
  }

  // -- markings and spots

  /** `ramp`: the colour it is given, as dark as it was; null: its own. */
  private takeSpot(ball: number, spot: PaintSpot, parent: Parent, group: number, ramp: number | null): void {
    const color = ramp === null ? spot.color : shade(ramp, shadeOf(spot.color));
    this.made.paintBallz[ball]!.push({ ...spot, dir: [...spot.dir], ball, texture: this.texture(parent, spot.texture), group, color, baseColor: ramp === null ? spot.baseColor : color });
  }

  /** The ramp of one of the child's own coat colours. */
  private ownRamp(colour: number): number { return rampOf(shown(this.made, this.fur, colour)); }

  private takeMarkingsOfKind(parent: Parent, kind: number): void {
    for (const marking of parent.coat?.markings ?? []) {
      if (marking.kind !== kind) continue;
      for (const { ball, spot } of marking.spots) {
        const there = parent.inChild(ball), its = parent.looks.paintBallz[ball]![spot]!;
        if (there < 0) continue;
        if (its.group < 0) { this.takeSpot(there, its, parent, -1, null); continue; }
        const said = parent.looks.fur!.colorAreaTrait[its.group] ?? -1, colour = said >= 0 ? said : this.made.group[there]!;
        this.takeSpot(there, its, parent, colour, colour >= 0 ? this.ownRamp(colour) : null);
      }
    }
  }

  /** The groups after the coat's own are for what is not of the coat's colour: one for each ramp. */
  private groupFor(color: number): number { return coatGene(isShade(color) ? rampOf(color) : BLACK_RAMP) + COAT_COLOURS; }

  /** A ball gets a colour of its own, as dark as it was. */
  private mark(ball: number, color: number): void {
    const now = this.made.color[ball]!, dark = isShade(now) ? shadeOf(now) : 2, colour = this.colourOf[ball]!;
    this.setColour(ball, isShade(color) ? shade(rampOf(color), dark) : color);
    // which of the coat's colours it is a mark upon stays known: its new group says nothing of that
    if (colour >= 0 && !this.fur.excluded.some((e) => e[1] === ball)) this.fur.excluded.push([colour, ball]);
    this.setGroup(ball, this.groupFor(color));
  }

  /** What there is to choose from: that of one ancestor, or of two. */
  markable(): Markable[] {
    return [...new Set([this.gene(Look.markedLike), this.gene(Look.alsoMarkedLike)])].flatMap((from) => {
      const parent = this.parents[from]!, { coat, looks } = parent;
      if (!coat) return [];
      const visible = Array.from({ length: parent.count }, (_, ball) => ball).filter((ball) => !looks.omit[ball]);
      return [{
        from,
        balls: visible.filter((ball) => {
          const colour = coat.colourOf[ball]!;
          return colour >= 0 && !alike(shown(looks, looks.fur!, colour), looks.baseColor[ball]!) && !coat.isMarking(ball) && !coat.pattern.has(ball) && parent.inChild(ball) >= 0;
        }),
        markings: coat.markings.filter((m) => m.kind !== WITH_PATTERN && m.kind !== WITH_FEET).map((m) => m.index),
        spots: visible.flatMap((ball) => looks.paintBallz[ball]!.map((_, i) => [ball, i] as const).filter(([, i]) => !coat.isMarking(ball, i))),
      }];
    });
  }

  /** Those it has; but not what it has at another age only. */
  private takeMarks(): void {
    if (!this.recipe.marks.length) return;
    const there = new Map(this.markable().map((m) => [m.from, { balls: new Set(m.balls), markings: new Set(m.markings), spots: new Set(m.spots.map(String)) }]));
    for (const mark of this.recipe.marks) {
      const parent = this.parents[mark.from], its = there.get(mark.from);
      if (!parent || !its) continue;
      if (mark.kind === 'ball') { if (its.balls.has(mark.which)) this.mark(parent.inChild(mark.which), parent.looks.baseColor[mark.which]!); }
      else if (mark.kind === 'marking') { if (its.markings.has(mark.which)) this.takeMarking(parent, parent.coat!.markings.find((m) => m.index === mark.which)!); }
      else if (its.spots.has(String(mark.which))) {
        const [ball, i] = mark.which, onto = parent.inChild(ball), spot = parent.looks.paintBallz[ball]![i]!;
        if (onto >= 0) this.takeSpot(onto, spot, parent, this.groupFor(spot.color), null);
      }
    }
  }

  private takeMarking(parent: Parent, { kind, color, balls, spots }: Marking): void {
    const { made } = this, area = kind === WHOLE_PART ? parent.looks.bodyArea[balls[0]!]! : Area.None;
    if (area !== Area.None) for (let ball = this.count - 1; ball >= 0; ball--) if (made.bodyArea[ball] === area) this.mark(ball, color);
    for (const ball of balls.map((b) => parent.inChild(b))) if (ball >= 0 && made.bodyArea[ball] !== area) this.mark(ball, color);
    for (const { ball, spot, plain } of spots) {
      const there = parent.inChild(ball);
      if (there < 0) continue;
      const its = parent.looks.paintBallz[ball]![spot]!;
      // a spot of the marking that is of the coat's colour is so on the child
      if (!plain) this.takeSpot(there, its, parent, this.groupFor(color), null);
      else this.takeSpot(there, its, parent, its.group, this.colourOf[there]! >= 0 ? this.ownRamp(this.colourOf[there]!) : null);
    }
  }

  // -- the ears, which have to sit on another head

  private placeEars(parent: Parent): void { if (!this.placeByBase(parent)) this.placeByHead(parent); }

  private moveBy(ball: number, asSeenFrom: number, [x, y, z]: Place): void {
    let move = moveOf(this.made, ball, asSeenFrom);
    if (!move) this.made.moves.push(move = { ball, x: 0, y: 0, z: 0, key2: asSeenFrom });
    move.x += x; move.y += y; move.z += z;
  }

  /** Where the ears are added to a ball that the ancestor has elsewhere. */
  private placeByBase(parent: Parent): boolean {
    const { made, skeleton } = this, { looks } = parent, isEar = (ball: number): boolean => parent.partOf(ball) === Look.ears;
    let base = -1, right = -1, left = -1, away: Place = [0, 0, 0];
    looks.addBalls.forEach((added, i) => {
      if (!isEar(looks.numBallz + i)) return;
      if (isEar(added.base)) { if (added.bodyArea === Area.RightEar) right = added.base; else left = added.base; }
      else {
        const move = parent.moveOf(added.base);
        if (move) { away = placeOf(move); base = added.base; }
      }
    });
    if (base < 0) return false;
    away = minus(away, placeOf(moveOf(made, base)));
    // a bigger head has its ears further out
    let atRight: Place = [0, 0, 0], atLeft: Place = [0, 0, 0];
    const bigger = (l: Looks): number => l.headEnlargement[1] - l.headEnlargement[0], growth = bigger(looks) - bigger(made);
    if (growth !== 0 && right >= 0 && left >= 0 && parent.partOf(base) === Look.head) {
      const from = (ear: number): Place => minus([...skeleton.standing[ear]!], [...skeleton.standing[base]!]).map((n) => percentOf(n, growth)) as Place;
      atRight = from(right);
      atLeft = from(left);
    }
    if ([away, atRight, atLeft].every(isNowhere)) return false;
    for (const ball of parent.ballsOf(Look.ears)) {
      const there = parent.inChild(ball), added = this.added(there);
      if (!added) this.moveBy(there, base, minus([0, 0, 0], away));
      else if (parent.partOf(added.base) !== Look.ears) {
        const [x, y, z] = added.bodyArea === Area.LeftEar ? atLeft : added.bodyArea === Area.RightEar ? atRight : [0, 0, 0];
        added.x += x; added.y += y; added.z += z;
      }
    }
    return true;
  }

  /** Where they are balls of the skeleton: as far as the two heads are apart. */
  private placeByHead(parent: Parent): void {
    const { head } = this.made.keyBalls, apart = minus(placeOf(this.parentFor(Look.head).moveOf(head)), placeOf(parent.moveOf(head)));
    if (!isNowhere(apart)) for (const ball of parent.ballsOf(Look.ears)) if (ball < parent.looks.numBallz) this.moveBy(ball, head, apart);
  }
}

function tongueSize(kind: number, ball: number): number {
  const size = TONGUE_SIZES[kind]?.[ball - AREAS_OF_KIND[kind]!.indexOf(Area.Tongue)];
  if (size === undefined) throw new Error(`ball ${ball} is no tongue`);
  return size;
}

export const mixLooks = (recipe: Recipe, skeleton: Skeleton): Looks => new Mixer(recipe, skeleton).mix();
/** The markings and spots that a pet made like this could have. */
export function markable(recipe: Omit<Recipe, 'marks'>, skeleton: Skeleton): Markable[] {
  const mixer = new Mixer({ ...recipe, marks: [] }, skeleton);
  mixer.mix();
  return mixer.markable();
}
