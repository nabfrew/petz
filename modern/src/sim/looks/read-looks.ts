// Reads the looks of a body from its description. Whatever a description leaves out stays as Looks has it
// from the start.
import { AREAS_OF_KIND, AREA_HEADINGS, Area, CLOTHING_SLOTS, Kind, KEY_BALLS, NO_SLOT } from './body-parts';
import type { Description } from './description';
import { LineReader, wholeNumber } from './line-reader';
import { FUR_COLOURS, MOST_BALLS, type AddedBall, type Fur, type Garment, type LineSpec, type Looks, type PaintSpot, type TextureUse } from './looks';

const isBall = (n: number): boolean => n >= 0 && n < MOST_BALLS;

/** The colours at the ends of the palette belong to the desktop, which can change them: the game takes others that look the same. */
export function fixColor(c: number): number {
  return ({ 0: 244, 255: 245, 8: 248, 9: 7 } as Record<number, number>)[c] ?? c;
}

const NUMBERS = {
  '[Num Ballz]': 'numBallz', '[Lnz Version]': 'lnzVersion', '[Species]': 'species', '[Draw Linez Before Ballz]': 'drawLinezBeforeBallz',
  '[Circle Render Mode]': 'circleRenderMode', '[Line Render Mode]': 'lineRenderMode', '[Default Glue Ball]': 'defaultGlueBall',
  '[Z Shade Slope]': 'zShadeSlope', '[Force To Female]': 'forceToFemale', '[Force To Male]': 'forceToMale', '[Draw Small Balls]': 'drawSmallBalls',
  '[Body Extension]': 'bodyExtension', '[Face Extension]': 'faceExtension', '[Ear Extension]': 'earExtension',
} as const;
const TEXTS = { '[Sounds]': 'sounds', '[Breed Name]': 'breedName', '[Little one]': 'littleOne', '[Additional Frames]': 'additionalFrames' } as const;
/** Two numbers, each on a line of its own. */
const PAIRS = {
  '[Leg Extension]': 'legExtension', '[Head Enlargement]': 'headEnlargement', '[Feet Enlargement]': 'feetEnlargement', '[Default Scales]': 'defaultScales',
} as const;
const LIMITS = { '[Head Rotation Limits]': 'headRotationLimits', '[Head Tilt Limits]': 'headTiltLimits' } as const;

const entries = <T extends object>(o: T): [string, T[keyof T]][] => Object.entries(o);

/** Two numbers on one line. */
function pair<T extends number | null>(line: string | undefined, a: T, b: T): [number | T, number | T] {
  const r = new LineReader(line ?? '');
  return [r.next(a), r.next(b)];
}

/** The order matters: later sections change or use what earlier ones say. */
export function readLooks(d: Description, looks: Looks): void {
  const firstLine = (heading: string): string | null => d.firstLine(heading);
  looks.textureList.push(...texturesIn(d.lines('[Texture List]')));
  for (const [heading, k] of entries(NUMBERS)) looks[k] = wholeNumberOr(firstLine(heading), looks[k]);
  for (const [heading, k] of entries(TEXTS)) looks[k] = firstLine(heading) ?? looks[k];
  if (looks.littleOne === 'X') looks.littleOne = '';
  for (const [heading, k] of entries(PAIRS)) looks[k] = [wholeNumberOr(d.lines(heading)[0], looks[k][0]), wholeNumberOr(d.lines(heading)[1], looks[k][1])];
  for (const [heading, k] of entries(LIMITS)) looks[k] = pair(d.lines(heading)[0], looks[k][0], looks[k][1]);
  readFixedTextures(d, looks);
  readHeadShot(d, looks);
  readKeyBalls(d, looks);
  const [lids, other] = pair(d.lines('[256 Eyelid Color]')[0], looks.eyelidColor[0]!, looks.eyelidColor[2]!);
  looks.eyelidColor = [fixColor(lids), fixColor(lids), other];
  readAddedBalls(d, looks);
  readThinAndFat(d, looks);
  for (const line of d.lines('[Omissions]')) {
    const ball = wholeNumber(line);
    if (isBall(ball)) looks.omit[ball] = true;
  }
  readMoves(d, looks);
  readLines(d, looks);
  readBalls(d, looks);
  readOverrides(d, looks);
  readWhiskers(d, looks);
  setAreas(looks);
  readAreas(d, looks);
  readSpots(d, looks);
  readGarments(d, looks);
  looks.fur = readFur(d, looks.numBallz);
  spreadAddedBalls(looks);
  looks.unusedColorAreas = unusedFurColours(looks);
  looks.baseColor = [...looks.color];
}

const wholeNumberOr = (line: string | null | undefined, otherwise: number): number => (line == null ? otherwise : wholeNumber(line));

export function texturesIn(lines: Iterable<string>): TextureUse[] {
  const textures: TextureUse[] = [];
  let flag = 0;
  for (const line of lines) {
    const r = new LineReader(line), file = r.readWord('');
    if (/^end/i.test(file)) break;
    flag = r.readInt(flag);
    let p1 = 256, p2 = 256;
    if (r.more()) { p1 = r.next(p1); p2 = r.readInt(p2); }
    const level = flag > 1 ? (flag >= 10 && flag < 150 ? Math.trunc((flag - 10) / 10) : 0) : -1;
    textures.push({ file, flag, solid: flag > 0, level, p1, p2 });
  }
  return textures;
}

/** Balls whose pattern does not turn with them; -1: none does. */
function readFixedTextures(d: Description, looks: Looks): void {
  const balls = d.lines('[No Texture Rotate]').map(wholeNumber);
  if (balls[0] === -1) looks.textureRotate.fill(false);
  for (const ball of balls) if (isBall(ball)) looks.textureRotate[ball] = false;
}

function readHeadShot(d: Description, looks: Looks): void {
  if (!d.has('[Head Shot]')) return;
  const lines = d.lines('[Head Shot]'), number = (i: number, otherwise: number): number => wholeNumberOr(lines[i], otherwise);
  const frame = number(0, 0), rotation = number(1, frame), roll = number(2, rotation), tilt = number(3, roll);
  const maybe = (i: number): number | null => (lines[i] === undefined ? null : wholeNumber(lines[i]!));
  const eyes = pair(lines[9], 0, 0);
  looks.headShot = {
    scale: looks.defaultScales[0], frame, rotation, roll, tilt, headRotation: maybe(4), headTilt: maybe(5), headCock: maybe(6),
    eyelidHeight: pair(lines[7], null, null), eyelidTilt: pair(lines[8], null, null), eyeTarget: eyes[0] || eyes[1] ? eyes : null,
  };
}

function readKeyBalls(d: Description, looks: Looks): void {
  const { keyBalls: key, eyes } = looks, lines = d.lines('[Key Balls]'), [balls, irises] = d.lines('[Eyes]');
  KEY_BALLS.forEach((k, i) => { key[k] = wholeNumberOr(lines[i], key[k]); });
  looks.hasTongue = key.tongue1 >= 0 && key.tongue2 >= 0;
  looks.hasChin = looks.hasTongue && key.chin >= 0;
  looks.hasJaw = looks.hasTongue && key.jaw >= 0;
  [eyes.rightEye, eyes.leftEye] = pair(balls, eyes.rightEye, eyes.leftEye);
  [eyes.rightIris, eyes.leftIris] = pair(irises, eyes.rightIris, eyes.leftIris);
  if (looks.defaultGlueBall < 0) looks.defaultGlueBall = Math.max(key.chest, 0);
}

function readAddedBalls(d: Description, looks: Looks): void {
  const { addBalls, numBallz } = looks;
  for (const line of d.lines('[Add Ball]')) {
    const r = new LineReader(line), base = r.next(-1), place = { x: r.next(0), y: r.next(0), z: r.next(0) };
    const color = fixColor(r.next(248)), outlineColor = fixColor(r.next(-1));
    r.next(0);                                                // (a colour for speckles, which nothing uses)
    const ball: AddedBall = {
      base, ...place, color, outlineColor, fuzz: r.next(0), group: r.next(-1), outline: r.next(-1), ballSize: r.next(0),
      bodyArea: r.next(0), addGroup: r.next(0), texture: r.next(-1), sizeBaseBall: r.next(-1), declaredBase: base, index: numBallz + addBalls.length,
    };
    if (ball.sizeBaseBall >= 0) looks.addBallSizeBaseUsed = true;
    const parent = addBalls[base - numBallz];
    if (parent) { ball.base = parent.base; ball.x += parent.x; ball.y += parent.y; ball.z += parent.z; }
    addBalls.push(ball);
  }
  looks.numAddBallz = addBalls.length;
}

function readThinAndFat(d: Description, looks: Looks): void {
  let ball = 0;
  for (const line of d.lines('[Thin/Fat]')) {
    const r = new LineReader(line);
    ball = r.next(ball);
    if (!isBall(ball)) continue;
    looks.thin[ball] = r.next(looks.thin[ball]!);
    looks.fat[ball] = r.next(looks.fat[ball]!);
  }
}

function readMoves(d: Description, looks: Looks): void {
  for (const line of d.lines('[Move]')) {
    const r = new LineReader(line), ball = r.next(0);
    looks.moves.push({ ball, x: r.next(0), y: r.next(0), z: r.next(0), key2: r.more() ? r.readInt(0) : ball });
  }
  for (const line of d.lines('[Project Ball]')) {
    const r = new LineReader(line), stationary = r.next(0), projected = r.next(0);
    looks.projectBalls.push({ stationary, projected, amount: r.next(0) });
    if (stationary >= looks.numBallz || projected >= looks.numBallz) looks.projectUsesAddBalls = true;
  }
}

/** `thickness`, `last`: how thick it is and whether it is drawn after its balls, if it does not say. */
export function lineIn(line: string, thickness: number, last: boolean): LineSpec {
  const r = new LineReader(line), start = r.next(0), end = r.next(0), fuzz = r.next(0);
  const color = fixColor(r.next(-1)), leftColor = fixColor(r.next(244)), rightColor = fixColor(r.next(244));
  const startThick = r.next(thickness), endThick = r.next(thickness), outline = r.next(-2), after = r.next(-1);
  return {
    start, end, fuzz, color, leftColor, rightColor, startThick, endThick,
    field20: outline !== -2 ? outline : leftColor === -1 && rightColor === -1 ? -1 : 0,
    field24: after === -1 ? last : after !== 0,
  };
}

function readLines(d: Description, looks: Looks): void {
  const thickness = wholeNumberOr(d.firstLine('[Default Linez Thickness]'), 100);
  for (const text of d.lines('[Linez]')) {
    const line = lineIn(text, thickness, looks.drawLinezBeforeBallz === 0);
    if (looks.omit[line.start] || looks.omit[line.end]) continue;
    looks.lineSpecs.push(line);
    for (const ball of [line.start, line.end]) looks.ballLines[ball]?.push(looks.lineSpecs.length - 1);
  }
}

/** The balls of the skeleton, a line for each. */
function readBalls(d: Description, looks: Looks): void {
  d.lines('[Ballz Info]').slice(0, MOST_BALLS).forEach((line, i) => {
    const r = new LineReader(line);
    looks.color[i] = fixColor(r.next(looks.color[i]!));
    looks.outlineColor[i] = fixColor(r.next(looks.outlineColor[i]!));
    r.next(0);                                                // (a colour for speckles, which nothing uses)
    for (const k of ['fuzz', 'outlineType', 'sizeDiff', 'group', 'ballTexture'] as const) looks[k][i] = r.next(looks[k][i]!);
  });
}

const OVERRIDES = [['[Ball Size Override]', 'sizeDiff', 'ballSize'], ['[Fuzz Override]', 'fuzz', 'fuzz'],
  ['[Outline Color Override]', 'outlineColor', 'outlineColor']] as const;

/** A breed that goes on in another's file changes single balls. */
function readOverrides(d: Description, looks: Looks): void {
  const added = (ball: number): AddedBall | undefined => looks.addBalls[ball - looks.numBallz];
  let color = 0;
  for (const line of d.lines('[Color Info Override]')) {
    const r = new LineReader(line), ball = r.next(0), untouched = -2;
    color = fixColor(r.next(color));
    const group = r.next(untouched), texture = r.next(untouched), extra = added(ball);
    if (extra) {
      extra.color = color;
      if (group >= -1) extra.group = group;
      if (texture >= -1) extra.texture = texture;
    } else if (ball >= 0 && ball < looks.numBallz) {
      looks.color[ball] = color;
      if (group >= -1) looks.group[ball] = group;
      if (texture >= -1) looks.ballTexture[ball] = texture;
    }
  }
  for (const [heading, list, field] of OVERRIDES) {
    for (const line of d.lines(heading)) {
      const r = new LineReader(line), ball = r.next(0), value = r.next(0), extra = added(ball);
      if (extra) extra[field] = value;
      else if (ball >= 0 && ball < looks.numBallz) looks[list][ball] = value;
    }
  }
  for (const line of d.lines('[Add Ball Override]')) {
    const r = new LineReader(line), ball = added(r.next(0));
    if (ball) for (const k of ['x', 'y', 'z'] as const) ball[k] = r.next(ball[k]);
  }
}

function readWhiskers(d: Description, looks: Looks): void {
  d.lines('[Whiskers]').slice(0, looks.whiskers.length).forEach((line, i) => {
    const r = new LineReader(line), root = r.next(0), tip = r.next(0);
    looks.whiskers[i] = [root, tip, (tip < looks.numBallz ? looks.color[tip] : looks.addBalls[tip - looks.numBallz]?.color) ?? 0];
  });
}

/** The parts of the body the balls belong to, as far as the description leaves that open. */
function setAreas(looks: Looks): void {
  const { bodyArea, addBalls, numBallz, lineSpecs } = looks;
  AREAS_OF_KIND[looks.species]?.forEach((area, ball) => { bodyArea[ball] = area; });
  addBalls.forEach((added, i) => {
    const ball = numBallz + i;
    added.bodyArea = looks.omit[ball] ? Area.None : added.bodyArea || (bodyArea[added.base] ?? Area.None);
    if (isBall(ball)) bodyArea[ball] = added.bodyArea;
  });
  // A ball added to the head can be an ear's or a whisker's: the lines tell.
  addBalls.forEach((added, i) => {
    const ball = numBallz + i;
    if (bodyArea[ball] !== Area.Head) return;
    for (const line of looks.ballLines[ball]!) {
      const { start, end } = lineSpecs[line]!, area = bodyArea[start === ball ? end : start] ?? Area.None;
      if (area === Area.Head || area === Area.Body) continue;
      added.bodyArea = bodyArea[ball] = area;
      break;
    }
  });
  for (const [root, tip] of looks.whiskers as [number, number][]) {
    if (root === tip) break;
    if (isBall(tip)) bodyArea[tip] = Area.Whisker;
    const added = addBalls[tip - numBallz];
    if (added) added.bodyArea = Area.Whisker;
  }
}

function readAreas(d: Description, looks: Looks): void {
  if (looks.species !== Kind.Other && looks.lnzVersion <= 1) return;
  for (const [area, heading] of AREA_HEADINGS) {
    for (const ball of d.lines(heading).map(wholeNumber)) if (isBall(ball)) looks.bodyArea[ball] = area;
  }
}

/** `otherwise`: its ball, if the line does not say one. */
export function spotIn(line: string, otherwise: number): PaintSpot {
  const r = new LineReader(line), ball = r.next(otherwise);
  const diameter = r.next(0), dir = [0, 0, 0].map((v) => { const n = r.readDouble(v); r.skipComma(); return n; }) as [number, number, number];
  const color = fixColor(r.next(0)), outlineColor = fixColor(r.next(0)), fuzz = r.next(0), outline = r.next(0), group = r.next(-1), texture = r.next(-1);
  const k = 1 / Math.sqrt((dir[0] * dir[0] + dir[1] * dir[1]) + dir[2] * dir[2]);
  return {
    diameter, dir: dir.map((v) => k * v), color, outlineColor: outline === -1 || outline === -3 || outline === -4 ? -1 : outlineColor, fuzz, outline, group,
    texture, flag44: r.next(1) !== 0, baseColor: color, ball,
  };
}

function readSpots(d: Description, looks: Looks): void {
  let ball = 0;
  for (const line of d.lines('[Paint Ballz]')) {
    const spot = spotIn(line, ball), { texture } = spot;
    ball = spot.ball;
    // (in old files it is the number of a ball that has the texture)
    if (texture >= 0 && looks.lnzVersion <= 1) spot.texture = looks.ballTexture[texture] ?? -1;
    looks.paintBallz[ball]?.push(spot);
  }
}

export const slotOf = (name: string): number => CLOTHING_SLOTS.indexOf(name) + 1 || NO_SLOT;

function readGarments(d: Description, looks: Looks): void {
  // a place, then the garment's module and its description, in quotes: "none" takes off what was there
  const garments = (heading: string): Garment[] => d.lines(heading).map((line) => {
    const [, kind = '', dll = '', clz = ''] = /^(\S+)\s*(?:"([^"]*)"?\s*(?:"([^"]*))?)?/.exec(line) ?? [];
    return { kind, slot: slotOf(kind), dll, clz, removesSlot: dll === 'none' };
  });
  looks.flatClothing.push(...garments('[Flat Clothing]'));
  looks.addClothing.push(...garments('[Add Clothing]'));
  for (const line of d.lines('[Adjust Clothing]')) {
    const r = new LineReader(line), kind = r.readWord('');
    r.skipComma();
    looks.clothingAdjust[kind] = { slot: slotOf(kind), offset: [r.next(0), r.next(0), r.next(0)], scale: r.readDouble(1) };
  }
}

const TRAITS = 5;
const numbersIn = (text: string): string[] => text.match(/-?\d+/g) ?? [];

/** Null for a breed without fur colours of its own. */
function readFur(d: Description, numBallz: number): Fur | null {
  const areas = d.lines('[Fur Color Areas]'), patterned = d.lines('[Fur Pattern Balls]');
  if (!areas.length && !patterned.length) return null;
  const fur: Fur = {
    traits: Array.from({ length: TRAITS }, () => ({ baseBall: null, rampBase: null })), colorAreaTrait: new Array(FUR_COLOURS).fill(-1), excluded: [],
    patternAddBalls: [], markings: [], markingFactor: null, spotFactor: null,
  };
  // the colour, a ball that shows it, "rampbase: n" maybe, then the groups that take it and, negative, single balls that have it whatever their group
  for (const line of areas) {
    const [, colour, ball, ramp, rest] = /^\s*(\d+)\s+(-?\d+)\s*(?:rampbase:\s*(\d+))?(.*)$/.exec(line) ?? [];
    const trait = fur.traits[Number(colour) - 1];
    if (!trait) continue;
    trait.baseBall = Number(ball);
    if (ramp !== undefined) trait.rampBase = Number(ramp) - 1;
    for (const n of numbersIn(rest!)) {
      if (n.startsWith('-')) fur.excluded.push([Number(colour) - 1, Number(n.slice(1))]);
      else if (Number(n) < FUR_COLOURS) fur.colorAreaTrait[Number(n)] = Number(colour) - 1;
    }
  }
  for (const line of patterned) {
    if (/^addballs:\s/.test(line)) fur.patternAddBalls.push(...numbersIn(line).map((n) => Number(n) - numBallz));
  }
  // a kind of marking, then balls, or ball:spot
  for (const line of d.lines('[Fur Markings]')) {
    const [kind, ...marked] = [...line.matchAll(/(-?\d+)(?::\s*(-?\d+))?/g)];
    const spots = marked.filter((m) => m[2] !== undefined), balls = marked.filter((m) => m[2] === undefined);
    fur.markings.push({ groupType: Number(kind?.[1] ?? 0), balls: balls.map((m) => Number(m[1])), paintBalls: spots.map((m) => [Number(m[1]), Number(m[2])]) });
  }
  const factor = d.firstLine('[Marking Factor]');
  // (the original overwrites its [Spot Factor] with this one: OB-330, kept)
  fur.markingFactor = fur.spotFactor = factor === null ? null : wholeNumber(factor);
  return fur;
}

/** What the added balls say about themselves goes into the lists for all balls. `from`, `to`: only of these. */
export function spreadAddedBalls(looks: Looks, from = 0, to = looks.addBalls.length): void {
  looks.addBalls.forEach((added, i) => {
    const ball = looks.numBallz + i;
    if (i < from || i >= to || !isBall(ball)) return;
    looks.color[ball] = added.color;
    looks.outlineColor[ball] = added.outlineColor;
    looks.fuzz[ball] = added.fuzz;
    looks.group[ball] = added.group;
    looks.outlineType[ball] = added.outline;
    looks.ballTexture[ball] = added.texture;
    looks.bodyArea[ball] = added.bodyArea;
  });
  looks.numAddGroups = Math.max(0, ...looks.addBalls.map((added) => added.addGroup + 1));
}

function unusedFurColours(looks: Looks): number[] {
  const balls = Math.max(0, looks.numBallz) && looks.numBallz + looks.numAddBallz;
  const used = new Set([...looks.group.slice(0, balls), ...looks.paintBallz.slice(0, balls).flat().map((spot) => spot.group)]);
  return Array.from({ length: FUR_COLOURS }, (_, colour) => colour).filter((colour) => !used.has(colour));
}
