// What a digging dog makes: a hole, in which things can be buried, and the earth that flies. Both are toys to the scene,
// but nobody can take them, and both lie behind everything else.
import { surfaceAt, clipToPlaypen, setDrawRect } from './place';
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import { Channel } from '../body/fudgers';
import type { Sprite, Rect } from '../mind/sprites';
import { Attr, Kind, Type } from '../mind/words';
import { BodyToy } from './body-toy';
import { contains, middle } from './geometry';
import { cursorIn } from './hand';
import { putInScene, takeAway } from './holding';
import { ToyHost, endFrame } from './host';
import { moveTo } from './moving';
import { stateOf } from './state';
import type { ToyBody } from './toy-body';
import { newToyVars } from './toy';
import type { Io, ToyCode, ToyRun, ToySprite } from './types';

const FOLDER = 'Petz_4_Rez', NUMBER = 2000, BEHIND_ALL = -40000;
/** The holes, by the ground (toys/ground.ts, Spot): there are none in other ground. And the earth, which is brown elsewhere. */
const HOLES: Readonly<Record<number, string>> = { 1: 'HOLE_D1', 2: 'HOLE_G1', 11: 'HOLE_S1' };
const EARTH: Readonly<Record<number, string>> = { 2: 'Grass', 11: 'Sand' };

export type HoleStrips = Readonly<Record<string, Filmstrip | null>>;
export async function loadHoleStrips(io: Io): Promise<HoleStrips> {
  return Object.fromEntries(await Promise.all(Object.values(HOLES).map(async (name) => [name, await loadFilmstrip(io, FOLDER, name).catch(() => null)] as const)));
}

type Diggable = ToyRun & { digMade?: Record<string, number>; readonly holeStrips?: unknown; prep(made: object): ToySprite };
const NOTHING: Rect = [0, 0, 0, 0];

function makeDug(run: Diggable, toy: 'Hole' | 'Dirt', strip: Filmstrip | null, codeFor: (t: ToySprite) => ToyCode & { drawItems(t: ToySprite): unknown[] }): ToySprite {
  const made = run.digMade ??= {}, n = made[toy] ?? 0;                     // (a name is never given twice)
  made[toy] = n + 1;
  const t = run.prep({ id: `${toy.toLowerCase()}:${n}`, toy, strip, away: null, frame: 0, rect: [...NOTHING], z: BEHIND_ALL, flag: true, draw: null, zfix: null, zmode: null, stacked: false });
  if (t.player) t.player.cur = 0;
  t.vars = newToyVars();
  t.vars.name = toy;
  Object.assign(stateOf(t), { grabbable: false, baskable: false, caseable: false, holeable: false });
  t.sid = NUMBER;
  Object.assign(t, { generic: false, clip: () => clipToPlaypen(run, t) });
  const code = run.beh[t.id] = codeFor(t);
  return Object.assign(t, { toyDraw: () => code.drawItems(t) });
}

// ---------------------------------------------------------------- the hole

/** From this depth on (Attr.size, up to 100) what is in it can be seen and taken, and more goes in. Shallower than `SEEN` it is not drawn. */
const WIDE_OPEN = 80, DEEPEST = 100, SEEN = 3;
/** A stroke of the paws. */
const DEEPER = 3, FLATTER = 6;
/** The last pictures of its strip are not of its depth. */
const OTHER_PICTURES = 6;

export class Hole extends ToyHost {
  constructor(run: ToyRun, t: ToySprite, at: readonly [number, number]) {
    super(run, t);
    const strip = t.strip!;
    t.vars.adj[Attr.type] = Type.prop;
    stateOf(t).physical = false;
    this.showDepth(t);
    setDrawRect(run, t, strip.bounds(strip.commentIndex('HoleA')));
    moveTo(t, [...at]);
    for (const [attr, value] of [[Attr.kind, Kind.hole], [Attr.color, 1], [Attr.stuff, -1], [Attr.weight, 0], [Attr.throwable, 60]] as const) this.setAdj(t, attr, value);
    Object.assign(t.vars, { hosted: [], eopen: 1, slotted: false });
    t.dropTest = (where, thing) => this.wants(where, t, thing);
    t.moveInside = (where, thing) => { this.moveAlpoInside(where, t, thing); };
  }

  private showDepth(t: ToySprite): void {
    const strip = t.strip!, pictures = strip.commentCount(strip.commentIndex('HoleA')) - OTHER_PICTURES;
    t.player!.pushFrame(Math.trunc(this.getAdj(t, Attr.size) * pictures / DEEPEST));
  }
  /** It was dug before, that deep. */
  setDepth(t: ToySprite, depth: number): void {
    this.setAdj(t, Attr.size, depth);
    this.showDepth(t);
    t.vars.eopen = depth >= WIDE_OPEN ? 1 : 0;
  }
  dig(_run: ToyRun, t: ToySprite, deeper: boolean): void {
    const depth = this.getAdj(t, Attr.size);
    this.setAdj(t, Attr.size, deeper ? Math.min(depth + DEEPER, DEEPEST) : Math.max(depth - FLATTER, 0));
    this.showDepth(t);
  }

  override click(run: ToyRun, t: ToySprite): void { this.hostRunClicks(run, t); }
  override runAlways(run: ToyRun, t: ToySprite): void {
    for (const thing of [...this.hosted(t)].reverse()) if (thing !== null) run.runAlwaysOne(thing);
    endFrame(t);
    t.vars.eopen = this.getAdj(t, Attr.size) >= WIDE_OPEN ? 1 : 0;
  }
  /** What is in it lies in its middle. */
  override fixRects(_run: ToyRun, t: ToySprite, all: boolean): void {
    if (!t.vars.moved && !all) return;
    t.vars.moved = false;
    for (const thing of [...this.hosted(t)]) if (thing !== null) moveTo(thing, middle(t.rect));
  }

  private wants(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (!contains(t.rect, middle(thing.rect)) && !cursorIn(run, t.rect)) return 0;
    if (stateOf(thing).holeable && this.getAdj(t, Attr.size) >= WIDE_OPEN) return 2;
    return run.inArea(t) ? 1 : 0;
  }
  moveAlpoInside(run: ToyRun, t: ToySprite, thing: ToySprite): void {
    moveTo(thing, middle(t.rect));
    stateOf(thing).grabRect = [...t.rect];
    takeAway(run, thing);
    this.hosted(t).push(thing);
    thing.vars.host_toy = t;
    this.addAlpoExtra(run, t, thing);
    if ('toy' in thing) run.beh[thing.id]?.addInHostExtra(run, thing, t.vars.eopen!);
    run.numberSprites();
  }

  drawItems(t: ToySprite): unknown[] { return this.getAdj(t, Attr.size) < SEEN ? [] : [[t.strip, t.frame, t.rect[0], t.rect[1]]]; }
}

/** A new hole there; null: not in this ground. */
export function makeHoleHere(where: object, x: number, y: number): ToySprite | null {
  const run = where as Diggable, kind = run.user ? run.user.holeAt?.(x, y) : HOLES[surfaceAt(run, x, y)];
  if (kind === undefined) return null;
  return intoTheScene(run, makeDug(run, 'Hole', (run.holeStrips as HoleStrips)[kind]!, (t) => new Hole(run, t, [x, y])));
}

function intoTheScene(run: ToyRun, t: ToySprite): ToySprite {
  run.crib.push(t);
  run.beh[t.id]!.addInHostExtra(run, t, 3);
  putInScene(run, t);
  return t;
}

// ---------------------------------------------------------------- the earth

const FLIES = 0, FALLS_BACK = 1;
/** What its scripts are doing (ScriptPlayer.resetStack). */
const WHAT_WAITS = [2, 5] as const;

/** A body of balls, whose scripts throw them about. */
export class Earth extends BodyToy {
  constructor(run: ToyRun, t: ToySprite, at: readonly [number, number], name: string) {
    super(run, t);
    t.vars.adj[Attr.type] = Type.toy;
    Object.assign(stateOf(t), { clipable: false, saveable: false });
    moveTo(t, [...at]);
    this.buildBody(run, t, name);
    for (const [attr, value] of [[Attr.kind, 13], [Attr.color, 9], [Attr.stuff, 15], [Attr.size, 60], [Attr.weight, 60], [Attr.roughness, 100]] as const) this.setAdj(t, attr, value);
  }
  private scripts(t: ToySprite): ToyBody { return t.ballz as ToyBody; }

  override update(_run: ToyRun, t: ToySprite): void {
    const body = this.scripts(t);
    body.clearAimOffs();
    body.popScript();
  }
  private fly(t: ToySprite, x: number, y: number, heading: number, how: number): void {
    const body = this.scripts(t);
    moveTo(t, [x, y]);
    body.setFudgerNow(Channel.Rotation, heading);
    body.pushStoredAction(how);
  }
  doDigsAnimation(_run: ToyRun, t: ToySprite, x: number, y: number, heading: number): void {
    if (this.scripts(t).getNumFramesRemaining() === 0) this.fly(t, x, y, heading, FLIES);
  }
  doFillAnimation(_run: ToyRun, t: ToySprite, x: number, y: number, heading: number): void {
    this.scripts(t).resetStack(...WHAT_WAITS);
    this.fly(t, x, y, heading, FALLS_BACK);
  }
  drawItems(): unknown[] { return []; }
}

export function makeEarthHere(where: object, x: number, y: number): Sprite {
  const run = where as Diggable, name = EARTH[surfaceAt(run, x, y)] ?? 'Dirt';
  return intoTheScene(run, makeDug(run, 'Dirt', null, (t) => new Earth(run, t, [x, y], name)));
}
