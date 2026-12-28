// The heart that covers two pets when they mate. It opens, the names of the two and what they hope for appear on it, and
// it stays until its button, or the return key, is pressed. There is one, and it waits in the crib.
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import { lineText } from '../draw/text';
import type { Point, Rect } from '../mind/sprites';
import { Attr, Type } from '../mind/words';
import { shifted } from '../toys/geometry';
import { clickMeant, clickTaken, cursorIn, inHand, pressFrame, takeClick } from '../toys/hand';
import { putInScene, setDirtyRect, takeAway } from '../toys/holding';
import { moveTo } from '../toys/moving';
import { noAttributes } from '../toys/state';
import type { ToyPart } from '../stage/parts';
import type { ToyRun } from '../toys/types';
import { soundOfCursor } from './cursor';
import { Film } from './film';
import type { Io, SceneSprite } from './types';

const ID = 'hart', FOLDER = 'Petz_4_Rez', FILE = 'HART', IN_FRONT = 30000;
/** For so many frames nothing can be done about it; when that many are left there is music. */
const OPENS = 70, MUSIC_AT = 55, MUSIC = 17;
const RETURN_KEY = 13;
/** The names are above its middle. Together they may be so long; what of them is too long is cut. */
const NAMES_UP = 60, BOTH = 24, ONE = 12;

const cut = (name: string): string => `${name.slice(0, ONE)}...`;
/** The longer one is cut first, the other only if it is long too. */
export function namesThatFit(a: string, b: string): [string, string] {
  if (a.length + b.length <= BOTH) return [a, b];
  if (b.length < a.length) return [cut(a), b.length > ONE ? cut(b) : b];
  return [a.length > ONE ? cut(a) : a, cut(b)];
}

interface Owner { readonly crib: SceneSprite[] }
type Room = ToyRun & { readonly props: Record<string, unknown> };

export class Heart {
  readonly s: SceneSprite;
  private run: Room | null = null;
  private left = 0;
  private lines: readonly [names: string, hope: string] = ['', ''];
  /** The button was pressed and is still held; it looks pressed only while the hand is on it. */
  private pressed = false;
  private isDown = false;

  constructor(private readonly owner: Owner, private readonly strip: Filmstrip, sid: number) {
    const adj = noAttributes(), player = new Film(strip);
    for (const [attr, value] of [[Attr.type, Type.prop], [Attr.color, 2], [Attr.stuff, 22], [Attr.size, 100], [Attr.weight, 100], [Attr.roughness, 100]] as const) adj[attr] = value;
    player.cur = 0;
    this.s = { id: ID, strip, away: null, frame: 0, rect: [...strip.bounds(this.first)], z: IN_FRONT, flag: true, draw: null, zfix: null, zmode: null, stacked: false, armed: true,
      vars: { adj, name: 'Heart', sid }, player, toyDraw: () => this.parts() } as unknown as SceneSprite;
    owner.crib.push(this.s);
  }
  static async load(owner: Owner, io: Io, number: () => number): Promise<Heart> {
    const strip = await loadFilmstrip(io, FOLDER, FILE);
    return new Heart(owner, strip, number());
  }

  private get first(): number { return this.strip.commentIndex('HartA'); }
  private get button(): Rect {
    const { s, strip } = this, now = strip.bounds(s.player!.cur);
    return shifted(strip.bounds(strip.commentIndex('ButtA')), s.rect[0] - now[0], s.rect[1] - now[1]);
  }

  inArea(run: object): boolean { return this.run === run && this.run.area.includes(this.s); }

  /** The names are those of the two pets, hers first. */
  start(where: object, at: Point, name: string, other: string, hope: string): void {
    const run = where as Room, { s } = this;
    if (this.run !== run) this.leave();
    putInScene(run, s);
    run.beh[ID] = this as never;
    run.props[ID] = s;
    this.run = run;
    s.player!.jumpCut(this.first);
    s.player!.pushGroup('HartA');
    s.rect = [...this.strip.bounds(this.first)];
    moveTo(s as never, at);
    this.left = OPENS;
    this.lines = [namesThatFit(name, other).join(' and '), hope];
  }
  /** Back into the crib, also when the player goes elsewhere. */
  end(from: object): void {
    const run = this.run ?? from as Room, { s, owner: { crib } } = this;
    if (run.area.includes(s)) takeAway(run, s);
    if (!crib.includes(s)) crib.push(s);
    this.leave();
    run.numberSprites();
  }
  private leave(): void {
    const { run } = this;
    if (run?.beh[ID] as unknown === this) delete run!.beh[ID];
    if (run?.props[ID] === this.s) delete run.props[ID];
    this.run = null;
  }

  // ---------------------------------------------------------------- every frame

  /** No click reaches what is behind it. */
  click(run: ToyRun, s: SceneSprite): void {
    if (inHand(run) || (clickTaken(run) && run.vars.sUserStopSprite !== s as never)) { this.pressed = this.isDown = false; return; }
    if (cursorIn(run, s.rect)) takeClick(run, s as never);
    if (this.left) return;
    const on = cursorIn(run, this.button);
    let done = run.keysDown?.has(RETURN_KEY);
    if (pressFrame(run)) {
      this.pressed = on;
      if (on) clickMeant(run);
    } else if (!run.button && run.buttonPrev) {
      done ||= this.pressed && on;
      this.pressed = false;
    }
    this.isDown = this.pressed && on;
    if (done) { this.pressed = this.isDown = false; this.end(run); }
  }

  update(run: ToyRun, s: SceneSprite): void {
    if (this.left === 0) setDirtyRect(run, s as never, this.button, true);
    else if (--this.left === MUSIC_AT) soundOfCursor(run, MUSIC);
    run.updateFilmstripAndRect(s as never);
  }

  private parts(): ToyPart[] {
    const { s, strip, lines: [names, hope] } = this, { rect } = s, parts: ToyPart[] = [[strip, s.frame!, rect[0], rect[1], false]];
    if (s.player!.empty()) parts.push(['text', lineText(names, rect, NAMES_UP)], ['text', lineText(hope, rect, 0)]);
    if (this.left === 0) parts.push([strip, strip.commentIndex('ButtA') + Number(this.isDown), this.button[0], this.button[1], true]);
    return parts;
  }
}
