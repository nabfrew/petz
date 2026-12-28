// A scene as it runs: a room with all that is in it, and what happens there from frame to frame.
//
// Everything that is somewhere is a sprite, either directly in the scene (`area`, in the order it is drawn), or in
// something else: on a shelf, in a basket, in a pet's mouth. What is nowhere waits in the crib, one list for the whole
// session. What a sprite does is in its code, `beh`, by its name.
//
// A session makes all its scenes when it starts (loading.ts) and then goes from one to the other. The names of the
// fields and methods here are the faithful version's: its modules, and the pets, toys and rooms that are ours, use them.
import { isOn } from '@/core/fixes';
import { draws, fixesOf } from '../context';
import type { Filmstrip } from '../body/filmstrip';
import type { CarryingCase, Point, Rect, Run, Sprite } from '../mind/sprites';
import { F_ALL, Match, areaHost, getHostList } from '../mind/sprites';
import { SCENE_EVENTS, deliverSceneEvent } from '../mind/events';
import { cursorOf, endOfWaiting, lookOfCursor } from './cursor';
import type { AdoptionBoard } from '../rooms/adoption-board';
import { Room, type RoomKind } from '../rooms/room';
import { byDepth } from '../stage/depth';
import type { Stage } from '../stage/stage';
import { comeOutFromCase } from '../toys/behind-case';
import { setGrabbing } from '../toys/hand';
import { runInMouth, takeAway } from '../toys/holding';
import { endFrame, moveTo, rememberPlace } from '../toys/moving';
import { setDrawRect } from '../toys/place';
import { SceneSurroundings } from '../toys/surroundings';
import { Motion, stateOf } from '../toys/state';
import type { SurfaceMap } from '../toys/ground';
import type { BodyKits } from '../toys/toy-body';
import type { Ledge } from '../toys/flight';
import type { ToyCode, ToyRun, ToySprite } from '../toys/types';
import { ownerRun } from '../keeping/homes';
import { Film } from './film';
import { deleteAtOnce, deleteFlagged, forget } from './deleting';
import { loadToy } from './loading';
import { initToy, makeCode, makeSprite, makeThings, newToy } from './making';
import { HAND, Pointer, type Button, type Hand } from './pointer';
import { H, W } from '../stage/size';
import type { Io, SceneEvent, SceneFile, SceneSession, SceneSprite, SceneState, SpriteCode, ToyKit } from './types';

/** What a scene that is none of the rooms answers for itself (rooms/playpen.ts, and rooms/own-scene.ts for those that players made). */
export type OwnScene = NonNullable<ToyRun['user']> & { readonly banner: boolean; /** Its sounds end when it is left. */ readonly stopsSound?: boolean; /** The wallpaper is behind it. */ usesBackground(run: unknown): boolean; loadBackground(run: unknown): void; /** What the player does, before the game does anything about it. True: that was all. */ hears?(run: unknown, what: 'key' | 'button' | 'move' | 'activate', x: number, y: number): boolean };

export interface Scene extends Hand {}
export class Scene {
  readonly rng: SceneSession['rng'];
  tick: number;
  readonly events: SceneEvent[];
  readonly keysDown: Set<number>;
  readonly shl: SceneSession['shl'];
  /** What belongs to no toy in particular, but to all of a kind. */
  readonly statics: Record<string, unknown>;
  readonly pointer: Pointer;

  /** What makes it this room; null in the crib. `anew`: the scenery that is made for every visit. */
  room: Room | null = null;
  kind: RoomKind = Room;
  anew: string[] = [];
  /** The scene is none of the rooms. */
  user: OwnScene | null = null;
  /** The carrying case, while it is here. */
  case: CarryingCase | null = null;
  /** The counter of the Adoption Center. */
  adpt: AdoptionBoard | null = null;

  area: SceneSprite[] = [];
  readonly crib: SceneSprite[];
  /** By name: everything that belongs here, wherever in it; and its code. */
  readonly props: Record<string, SceneSprite> = {};
  readonly beh: Record<string, SpriteCode | null> = {};
  /** The toys that belong here, those on a shelf or in a mouth too. */
  toys: ToySprite[] = [];
  readonly toyKit = new Map<string, ToyKit>();
  readonly toyStrips = new Map<string, Filmstrip>();
  toyBallz: BodyKits | undefined;
  readonly vars: ToyRun['vars'] = {};

  /** Its ground, and the ledges a pet can sit on. */
  playpen: Rect;
  surface: SurfaceMap | null = null;
  ledges: Ledge[] = [];
  /** The pictures of holes and footprints. */
  holeStrips: unknown = {};
  footStrips: unknown = {};
  /** Its background; null: it has none of its own. */
  bg: Uint8Array | null = null;
  readonly xstage: Stage | null;
  screen: Uint8Array | null;
  /** How often somebody has been here. */
  visits = 0;
  /** What was before the hand when the scene was last sorted; null: the hand comes last. */
  beforeCursor: SceneSprite[] | null = null;
  /** The filmstrips of its scenery. */
  readonly sceneStrips = new Map<string, Filmstrip>();
  /** What left the scene during the pass that is going on (see `pass`). */
  private gone = new Set<SceneSprite>();

  constructor(readonly name: string, readonly sc: SceneFile, readonly st: SceneState, readonly session: SceneSession, pointer = session.pointer) {
    ({ rng: this.rng, tick: this.tick, events: this.events, statics: this.statics, crib: this.crib, shl: this.shl, keysDown: this.keysDown } = session);
    this.pointer = pointer;
    this.xstage = session.xstage;
    this.screen = session.xstage?.screen ?? null;
    // (not the size of the moment: a scene of the player's own can be brought in from the Desktop, which is larger)
    const [width, height] = session.windowSize ?? [W, H];
    this.playpen = [0, 0, width, height];
  }

  /** The way to one of the far places: no pets, no tips. */
  get isPassage(): boolean { return this.name.endsWith('Trn') && !this.user; }

  // ---------------------------------------------------------------- what others need of it

  /** The faithful version's random numbers, for its modules. */
  rand(): number { return this.rng.rand(); }
  rand2(lo: number, hi: number): number { return draws({ session: this.session }, `scene/${this.name}`).range(lo, hi); }
  percentChance(n: number): boolean { return draws({ session: this.session }, `scene/${this.name}`).percent(n); }

  sound(s: Sprite | null, ...how: unknown[]): void { this.events.push([this.tick, s?.id ?? null, 'sound', how]); }
  /** Writes something down; what is meant for the pets reaches them at once. */
  event(s: Sprite | null, what: string, ...more: unknown[]): void {
    const event: SceneEvent = [this.tick, s?.id ?? null, what, more];
    this.events.push(event);
    if (SCENE_EVENTS.has(what)) deliverSceneEvent(this.forMinds, event as never);
  }

  /** The scene as the modules of the mind, and of the toys, describe it. */
  get forMinds(): Run { return this as unknown as Run; }
  get forToys(): ToyRun { return this as unknown as ToyRun; }

  toyServices(code: Pick<ToyCode, 'foley'>): SceneSurroundings { return new SceneSurroundings(this.forToys, code); }
  cursorPoint(): Point { return this.pointer.point(); }

  // ---------------------------------------------------------------- the mouse and the keyboard, between frames

  /** The button is still down: its release was lost. A frame goes by without it, so that this is a new press. */
  press(x: number, y: number, button: Button = 'left'): void {
    if (this.user?.hears?.(this, 'button', x, y)) return;
    this.at = [x, y];
    if (Pointer.busy(this.shl)) return;
    const which = button === 'right' ? 'rdown' : 'down';
    if (this[which]) {
      this[which] = false;
      this.session.step();
    }
    this.pointer[which] = true;
  }
  release(x: number, y: number, button: Button = 'left'): void {
    this.at = [x, y];
    if (!Pointer.busy(this.shl)) this[button === 'right' ? 'rdown' : 'down'] = false;
  }
  dblclick(x: number, y: number, button: Button = 'left'): void {
    this.at = [x, y];
    if (Pointer.busy(this.shl)) return;
    if (button === 'right') { this.rdbl = true; this.rdown = false; } else { this.ldbl = true; this.down = false; }
  }
  move(x: number, y: number): void { if (!this.user?.hears?.(this, 'move', x, y)) this.at = [x, y]; }
  keydown(key: number): void { if (!this.user?.hears?.(this, 'key', key, 0)) this.keysDown.add(key); }
  keyup(key: number): void { this.keysDown.delete(key); }

  /** The game's window comes to the front, or goes. */
  activate(on: boolean): void {
    this.shl.focused = on ? 1 : 0;
    if (this.shl.onlyInFront) this.event(null, 'XSoundMuteAll', on ? 0 : 1);
    this.user?.hears?.(this, 'activate', on ? 1 : 0, 0);
    if (on) lookOfCursor(this).jumpCutToCursor(0);
  }

  prepareDrawFrame(): void { this.pointer.look(this.shl); }

  // ---------------------------------------------------------------- a frame

  /** Everything has its turn three times: for the hand, to get ready, and to move. Then all is drawn, and what is to go goes. */
  runFrame(): void {
    lookOfCursor(this).update();
    this.numberSprites();
    this.pass((s) => this.beh[s.id]?.click?.(this, s));
    this.pass((s) => this.runAlwaysOne(s));
    rememberPlace(cursorOf(this), this.cursorRect);
    // the hand moves too, between the sprites before and behind it
    const hand = this.cursorSlot();
    this.pass((s) => this.beh[s.id]?.update?.(this, s), (i) => { if (i === hand) cursorOf(this).update(this.forToys); });
    this.gone.clear();
    if (!this.isPassage && (!this.user || this.user.banner)) this.session.banner?.areaRunUpdate(this);
    this.room?.frame();
    if (isOn(fixesOf(this), 'CH-16')) comeOutFromCase(this as never);
    this.fixZOrder();
    if (this.xstage) this.xstage.drawSprites(this.area.filter((s) => !s.vars?.delete) as never, this.st, this.tick);
    this.fixShouldIBeDeleted();
    this.letGo();
    endOfWaiting(this);
  }

  /** From the nearest to the farthest, of those that are there now; whoever is gone when its turn comes has none. `above(i)`: nothing from place i on is still to come. */
  private pass(turn: (s: SceneSprite) => void, above?: (i: number) => void): void {
    const all = [...this.area];
    this.gone.clear();
    for (let i = all.length - 1; i >= 0; i--) {
      above?.(i + 1);
      const s = all[i]!;
      if (!this.gone.has(s)) turn(s);
    }
    above?.(0);
  }

  /** What a pet has in its mouth gets ready with it. */
  runAlwaysOne(s: SceneSprite): void {
    if ('pet' in s || s.mouse) runInMouth(this.forToys, s as never);
    const code = this.beh[s.id];
    if (code?.runAlways) code.runAlways(this, s); else endFrame(s);
  }

  /** No button is down, but something still counts as held: it was left in another room. */
  private letGo(): void {
    const held = (this.vars.sUserGrab ?? null) as SceneSprite | null;
    if (held === null || this.lhist[0] || this.rhist[0]) return;
    if ('pet' in held) held.pet!.brain?.setGrabbing(null, 0);
    else if (held.mouseObj) held.mouseObj.setGrabbing(null);
    else setGrabbing(this.forToys, held as unknown as ToySprite, null, null);
    this.vars.sUserGrab = null;
  }

  // ---------------------------------------------------------------- a visit

  /** Somebody comes: first this, then, when the scene is on the screen, `furnish`. */
  enter(): void { this.room?.enter(); }
  furnish(): void {
    this.visits++;
    const now = this.anew.filter((id) => !this.kind.later.includes(id));
    this.makeTemp(now);
    this.room?.furnish();
    this.makeProps(now);
  }

  /** Everybody goes: first this, then `clear`, which takes away what was made for the visit. */
  leave(): void { this.room?.leave(); }
  clear(): void {
    for (const id of this.anew) {
      const s = this.props[id], code = this.beh[id];
      delete this.props[id];
      delete this.beh[id];
      if (!s) continue;
      code?.kill?.(this, s);
      code?.saveProp?.(this.session, s);
      if (this.kind.goesLast.includes(id)) {
        s.vars.delete = true;
        this.moveToCrib(s);
        continue;
      }
      this.area = this.area.filter((q) => q !== s);
      const waiting = this.crib.indexOf(s);
      if (waiting >= 0) this.crib.splice(waiting, 1);
      forget(this, s);
    }
    this.room?.clear();
  }

  // ---------------------------------------------------------------- the order of things

  /** Every sprite, and what is in it, gets its place in the order, by which it is told what is before what. */
  numberSprites(): void {
    const all: Sprite[] = [];
    getHostList(areaHost(this.forMinds), all, new Match(), F_ALL, this.forMinds);
    all.forEach((s, i) => { ((s.vars ??= {}) as Record<string, unknown>).order = i; });
  }
  /** Something has moved in the middle of a frame: that counts at once, in the scene that is on the screen. */
  renumber(): void { this.session.current?.run?.numberSprites(); }

  /** How many are before the hand, which is among them but in no list. */
  cursorSlot(): number {
    if (this.beforeCursor === null) return this.area.length;
    const i = this.area.findIndex((s) => !this.beforeCursor!.includes(s));
    return i < 0 ? this.area.length : i;
  }

  /** How high above the ground it is, if it flies. */
  private height(s: SceneSprite): number {
    const v = s.vars as Record<string, unknown> | undefined;
    if (!v?.ground) return 0;
    const { motion, ground } = stateOf(s);
    if (motion !== Motion.air && motion !== Motion.over) return 0;
    return Math.max(0, (this.surface?.lowestHorizon(s.rect[0], s.rect[2]) ?? 0) - ground[3]);
  }

  /** Sorts it all from the farthest to the nearest, what lies in things too. `all`: see `byDepth`. */
  fixZOrder(all = false): void {
    const height = (s: SceneSprite): number => this.height(s), at = this.cursorSlot();
    const hand = { id: 'cursor', rect: [...this.cursorRect], z: 0, flag: false, zfix: null, zmode: null } as unknown as SceneSprite;
    const sorted = byDepth([...this.area.slice(0, at), hand, ...this.area.slice(at)] as never, all, height as never) as unknown as SceneSprite[], i = sorted.indexOf(hand);
    this.beforeCursor = sorted.slice(0, i);
    this.area = [...this.beforeCursor, ...sorted.slice(i + 1)];
    const inside = (s: SceneSprite): void => {
      const { hosted, slotted } = s.vars ?? {};
      if (!hosted?.length || slotted) return;
      hosted.splice(0, hosted.length, ...byDepth(hosted.filter((q) => q !== null) as never, false, height as never) as unknown as SceneSprite[]);
      (hosted as SceneSprite[]).forEach(inside);
    };
    this.area.forEach(inside);
  }

  // ---------------------------------------------------------------- coming and going

  inArea(s: Sprite): boolean { return this.area.includes(s as SceneSprite); }

  moveToArea(s: SceneSprite): void {
    const waiting = this.crib.indexOf(s);
    if (waiting >= 0) { this.crib.splice(waiting, 1); this.remInHost(s); }
    if (!this.inArea(s)) { this.area.push(s); this.addInHost(s); }
    this.renumber();
  }
  moveToCrib(s: SceneSprite): void {
    if (this.inArea(s)) {
      this.xstage?.fixStage(s as never);
      this.areaRemove(s);
      this.remInHost(s);
    } else if ((s.vars?.hostPet ?? s.vars?.host_toy ?? null) !== null || s.vars?.in_case) takeAway(this.forToys, s);
    if (!this.crib.includes(s)) { this.crib.push(s); this.addInHost(s); }
    this.renumber();
  }
  areaRemove(s: SceneSprite): void {
    this.area = this.area.filter((q) => q !== s);
    this.gone.add(s);
  }
  /** Toys hear when they are put into something or taken out. */
  addInHost(s: SceneSprite): void { if (s.toy) this.beh[s.id]?.addInHostExtra?.(this, s, 3); }
  remInHost(s: SceneSprite): void { if (s.toy) this.beh[s.id]?.remInHostExtra?.(this, s, null, null); }

  fixShouldIBeDeleted(): void { deleteFlagged(this); }
  deleteAlpo(s: SceneSprite): void { deleteAtOnce(this, s); }

  // ---------------------------------------------------------------- pictures

  /** Shows the next frame of its filmstrip, at most once in a frame of the game. */
  updateFilmstripAndRect(s: SceneSprite): void {
    if (!s.armed) return;
    if (s.toy && !(s.id in this.beh)) {
      const home = ownerRun(this.session as never, s) as unknown as Scene | null;
      if (home !== null && home !== this && s.id in home.beh) { home.updateFilmstripAndRect(s); return; }
    }
    s.armed = false;
    if (!s.player) return;
    const rect: Rect = [...s.rect], code = this.beh[s.id];
    if (s.player.update(rect)) {
      if (s.toy) this.showToyAt(s as unknown as ToySprite, rect);
      else {
        s.rect = rect;
        s.xsDirty = s.xsWhole = true;
        if (code?.propFixRects) (s.vars as { moved?: boolean }).moved = true;
      }
    }
    s.frame = s.player.cur;
    if (s.toy) code?.fixRects?.(this, s, false); else code?.propFixRects?.(this, s, false);
  }
  private showToyAt(t: ToySprite, rect: Rect): void {
    setDrawRect(this.forToys, t, rect);
    const { host_toy: host = null, in_case } = t.vars, justShelved = (t.vars as { shelf_host?: () => void }).shelf_host;
    const holder = host && this.beh[host.id];
    if (holder) holder.fixRects!(this, host as unknown as SceneSprite, true);
    else if (justShelved) justShelved();
    else if (in_case) this.session.case!.fixRects(true);
  }

  // ---------------------------------------------------------------- making things

  /** A sprite of the scene, with all that every one of them has. */
  prep<S extends object>(made: S): S & SceneSprite { return makeSprite(this, made); }
  /** Gives it its number in the order in which things were made. */
  stamp(s: Sprite): void { s.alpoN = this.session.alpoN = (this.session.alpoN ?? 0) + 1; }
  makeTemp(ids: readonly string[]): void { makeThings(this, ids); }
  makeProps(ids: readonly string[]): void { makeCode(this, this.kind.scenery, ids); }

  dllNew(name: string, index = 0): ToySprite { return newToy(this, name, index); }
  initToy(t: ToySprite, first = true): ToySprite { return initToy(this, t, first); }
  /** A new toy, there; without a place it is in the crib. `first`: it was never in the game before. */
  makeToy(name: string, at: readonly number[] | null = null, first = true, index = 0): ToySprite {
    const t = this.initToy(this.dllNew(name, index), first);
    if (at) this.placeToy(t, at[0]!, at[1]!);
    return t;
  }
  placeToy(t: ToySprite, x: number, y: number): void {
    moveTo(t, [x, y]);
    this.moveToArea(t as unknown as SceneSprite);
  }
  newPlayer(t: Pick<SceneSprite, 'strip' | 'player'>): void { t.player = t.strip ? new Film(t.strip) : null; }
  /** Another filmstrip of a toy, which its code has loaded ahead, here or where it comes from. */
  toyStrip(name: string, file: string): Filmstrip | undefined {
    for (const run of [this, this.session.cribRun, ...this.session.runs()]) {
      const strip = run?.toyStrips.get(`Toyz/${name}/${file}`);
      if (strip) return strip;
    }
    return undefined;
  }
  loadToy(io: unknown, name: string): Promise<void> { return loadToy(this, io as Io, name); }
}

/** Where the toys of the case are made: it is a scene without a place, and no hand reaches into it. */
export const cribScene = (session: SceneSession): Scene =>
  new Scene('Crib', { background: '', sprites: [] }, { product: session.shl.product, flags: {}, choices: {} }, session, new Pointer());

// the hand is one for all scenes; each shows it as its own
for (const what of HAND) {
  Object.defineProperty(Scene.prototype, what, {
    get(this: Scene) { return this.pointer[what]; },
    set(this: Scene, value: never) { (this.pointer as Hand)[what] = value; },
  });
}
