// The carrying case: it goes with the player from scene to scene. On it are two buttons for pets, one each for the camera,
// the map and for folding it up; it has a shelf for toys and the pet door. It can be carried and thrown like a toy.
import { describe } from '../scene/making';
import { pickArea } from '../session/go-to-menu';
import { postPhoto } from '../scene/notices';
import { isOn } from '@/core/fixes';
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import { atan2 } from '../math/x87';
import { tdiv } from '../math/petmath';
import { BREEDS } from '../looks/breeds';
import { buttonText, petName } from '../draw/text';
import { CURSOR, type Point, type Rect, type Sprite } from '../mind/sprites';
import { Event } from '../mind/words';
import { do2DPhysics, doDefaultPhysics, isFlat } from '../toys/flight';
import { middle, shifted } from '../toys/geometry';
import { buttonDown, clickMeant, cursorIn, inHand, runClicks as clickLikeAToy } from '../toys/hand';
import { endFrame } from '../toys/moving';
import { clipToPlaypen } from '../toys/place';
import { playFoleySound } from '../toys/sounds';
import { readyToMove, stateOf } from '../toys/state';
import { initCaseHost, loadToyzCase, type Case } from './case';
import { Door, diceOf, newPanel, redraw, rulesOf, soundBank, type Panel, type Where } from './door';
import { askew, drawOps as shelfPictures, fixShelf, runAlways as shelfEnds, runClicks as clickShelf } from './shelf';

const REZ = 'Petz_4_Rez';

// ---------------------------------------------------------------- its pictures

type Io = { fetchBuf(path: string): Promise<ArrayBuffer>; manifest?: Record<string, readonly string[]> };
export interface Icons { readonly icons: readonly Filmstrip[]; readonly breedIcons?: Record<string, readonly Filmstrip[]> }
export interface CaseStrips extends Icons { readonly strip: Filmstrip; readonly doorStrip: Filmstrip }

export async function loadCaseStrips(io: Io): Promise<CaseStrips> {
  const [strip, doorStrip, ...icons] = await Promise.all(['CASE', 'CASEDOOR', 'CASEICON_CATF', 'CASEICON_CATM', 'CASEICON_DOGF', 'CASEICON_DOGM'].map((name) => loadFilmstrip(io, REZ, name)));
  return { strip: strip!, doorStrip: doorStrip!, icons, breedIcons: await loadBreedIcons(io, 'case') };
}

/** The Bunny's and the Pig's own, for the case or the board in the Adoption Center: [she, he]. */
export async function loadBreedIcons(io: Io, kind: 'case' | 'adpt', manifest = io.manifest): Promise<Record<string, Filmstrip[]>> {
  const own: Record<string, Filmstrip[]> = {};
  for (const [module, { icons }] of Object.entries(BREEDS)) {
    if (icons && manifest?.[`${module}/FLH`]?.includes(`${icons[kind][0]}.flh`)) own[module] = await Promise.all(icons[kind].map((name) => loadFilmstrip(io, module, name)));
  }
  return own;
}

/** A pet on one of the buttons. */
export interface Resident {
  readonly pet: { readonly isCatz: boolean; readonly drawer?: { readonly breed?: string | null } };
  readonly petzinfo?: { readonly female: unknown } | null;
  readonly loadinfo?: { readonly name: ArrayLike<number> } | null;
  readonly entry?: { readonly name: string } | null;
}
export function petIconStrip({ icons, breedIcons }: Icons, { pet, petzinfo }: Resident): Filmstrip {
  const sex = petzinfo?.female ? 0 : 1;
  return (breedIcons?.[pet.drawer?.breed ?? '']?.[sex] ?? icons[sex + (pet.isCatz ? 0 : 2)])!;
}

// ---------------------------------------------------------------- the case

const SIZES = ['SizeAA', 'SizeBA'], SIZES_IN_FAR_PLACES = ['SizeAB', 'SizeBB'];
const Button = { pet: 0, otherPet: 1, camera: 2, map: 3, fold: 4 } as const;
const BUTTONS = ['ButtA', 'ButtB', 'ButtC', 'ButtD', 'ButtE'], ICONS = ['IconA', 'IconB'];
/** The other two pictures of the last button, while the case is open. */
const UNFOLDED = 2;
const Press = { up: 0, held: 1, done: 2 } as const;
/** From the middle of its picture to where it stands the first time. */
const FIRST_SPOT = [20, 400] as const;
const LOOKS = [[6, 4], [7, 8], [8, 100], [9, 100], [10, 70], [22, 20]] as const;
const KIND = 4, COLUMNS = 3, ROWS = 3, DOOR_SLOT = 9, OPEN = 2;
/** The upper edge is its handle, but for the ends; and where pets can stand on it. */
const HANDLE = 25, ENDS = 40, LEDGE = [25, 50] as const;
const Sound = { click: 0, unfolds: 1, folds: 3 } as const;
/** Thrown, not put down, from this speed on. */
const THROWN = 30;

export class CarryingCase {
  /** 1: open, 0: folded up, with nothing but its buttons. */
  size: number;
  /** As others see the shelf: 2 it is open. */
  hostState: number;
  s!: Panel;
  door!: Door;
  /** False: its scene is played by itself, without a session (the faithful version's tests do). */
  readonly shelf: boolean;
  sid?: number;
  readonly buttons: Rect[] = BUTTONS.map(() => [0, 0, 0, 0]);
  /** One more than usual: it is drawn pressed. */
  private readonly press = BUTTONS.map(() => 0);
  private readonly held: number[] = BUTTONS.map(() => Press.up);
  /** Held, but the hand has left it. */
  private readonly left = BUTTONS.map(() => false);
  private icons: Rect[] = ICONS.map(() => [0, 0, 0, 0]);
  /** Whose button it is; and which one the next pet gets, -1: none. */
  pickSlots: (Resident | null)[] = [null, null];
  pick = -1;
  toyz: Rect = [0, 0, 0, 0];
  readonly cols = COLUMNS;
  readonly rows = ROWS;
  readonly nslots = COLUMNS * ROWS;
  readonly slotRects: Rect[] = Array.from({ length: COLUMNS * ROWS }, () => [0, 0, 0, 0]);
  readonly slotPoints: Point[];
  ledge: Rect | null = null;
  private readonly strip: Filmstrip;

  /** `run`: the session, later the scene it is in. `spot`: where its middle was the last time. `travel`: it is in a far place. */
  constructor(public run: Where, private readonly strips: CaseStrips, size = 1, spot: readonly number[] | null = null, public travel = false) {
    this.strip = strips.strip;
    this.shelf = !!run.cribRun;
    this.size = size;
    this.hostState = size ? OPEN : 0;
    this.slotPoints = Array.from({ length: this.nslots }, () => [askew(run), -6]);
    this.settle(spot);
  }

  private bounds(frame: number): Rect { return [...this.strip.bounds(frame)] as Rect; }
  private group(name: string): Rect { return this.bounds(this.strip.commentIndex(name)); }
  sizeGroup(travel: boolean): string { return (travel ? SIZES_IN_FAR_PLACES : SIZES)[this.size]!; }

  private settle(spot: readonly number[] | null): void {
    const { strip, run } = this, name = this.sizeGroup(false), frame = strip.commentIndex(name), its = this.bounds(frame), [x, y] = middle(its), toys = this.group('ToyzA');
    this.s = newPanel('case', strip, frame);
    this.s.player.jumpCut(frame);
    const [toX, toY] = spot ?? [x + FIRST_SPOT[0], y + FIRST_SPOT[1]];
    this.setDrawRect(shifted(its, toX! - x, toY! - y), false);
    this.s.sounds = soundBank('SOUNDS_CASE');
    run.crib.push(this.s as unknown as Sprite);
    this.fixRects(true);
    if (this.shelf) initCaseHost(this as unknown as Case);
    else Object.assign(this.s.vars, { hosted: new Array(DOOR_SLOT + 1).fill(null), eopen: OPEN, slotted: true });
    this.door = new Door(run, this, this.strips.doorStrip);
    this.door.initDoor();
    this.s.vars.hosted[DOOR_SLOT] = this.door.s;
    describe(this.s, { name: 'Case', etype: KIND, adj: LOOKS as never });
    readyToMove(this.s as never);
    Object.assign(this.s.vars, { grabbable: true, physical: true, caseable: false, saveable: false, landsOnLedges: false });
    this.ledge = toys;                                                                     // (not where it stands: OB-37)
    this.s.player.pushGroup(name);
    this.updateFilmstripAndRect();
    if (this.shelf) loadToyzCase(this as unknown as Case);
  }

  // ---------------------------------------------------------------- where it is

  inArea(): boolean { return this.run.area.includes(this.s as unknown as Sprite); }
  getDrawPoint(): Point { return middle(this.s.rect); }
  setDrawPoint(x: number, y: number): void {
    const [now, below] = this.getDrawPoint();
    this.setDrawRect(shifted(this.s.rect, x - now, y - below), this.inArea());
  }
  setDrawRect(rect: Rect, clip = true): void {
    this.s.rect = [...rect];
    Object.assign(this.s.vars, { moved: true, grabRect: [0, 0, 0, 0] });
    redraw(this.run, this.s);
    if (clip) this.clipToPlaypen();
  }
  clipToPlaypen(): void { clipToPlaypen(this.run, this.s as never, (this.run as { playpen?: Rect }).playpen!); }
  setVelocity(x: number, y: number): Point {
    Object.assign(this.s.vars, { speed: Math.sqrt(x * x + y * y), heading: x === 0 && y === 0 ? 0 : atan2(y, x), restX: 0, restY: 0 });
    return [x, y];
  }

  /** All that is on it follows it. */
  fixRects(all: boolean): void {
    const { s, door } = this, [left, top, right] = s.rect;
    if (s.vars.moved || all) {
      s.vars.moved = false;
      const now = this.bounds(s.player.cur), at = (rect: Rect): Rect => shifted(rect, left - now[0], top - now[1]);
      this.buttons.forEach((_, i) => { this.buttons[i] = at(this.bounds(this.pictureOf(i))); });
      this.icons = ICONS.map((name) => at(this.group(name)));
      if (door) {
        door.setDrawRect(at([...door.strip.bounds(door.s.player.cur)] as Rect));
        door.fixRects(false);
      }
      this.toyz = at(this.group('ToyzA'));
      const width = tdiv(this.toyz[2] - this.toyz[0], this.cols), height = tdiv(this.toyz[3] - this.toyz[1], this.rows);
      this.slotRects.forEach((_, i) => {
        const x = this.toyz[0] + (i % this.cols) * width, y = this.toyz[1] + Math.trunc(i / this.cols) * height;
        this.slotRects[i] = [x, y, x + width, y + height];
      });
      if (s.vars.hosted) fixShelf(this as never);
      if (this.ledge) this.ledge = [left, top + LEDGE[0], right, top + LEDGE[1]];
    }
    const end = tdiv(right - left - 2 * ENDS, 2);
    s.vars.grabRect = [left + end, top, right - end, top + HANDLE];
  }

  updateFilmstripAndRect(): void {
    const { s, run } = this;
    if (!s.armed) return;
    s.armed = false;
    const rect: Rect = [...s.rect];
    if (s.player.update(rect, (run as any).rng)) this.setDrawRect(rect, this.inArea() || run.crib.includes(s as unknown as Sprite));
    s.frame = s.player.cur;
    this.fixRects(false);
  }

  /** It comes into another scene. */
  areaMoveCode(travel = false): void {
    this.door.setDone();
    this.travel = travel;
    const frame = this.strip.commentIndex(this.sizeGroup(travel)), its = this.bounds(frame), [x, y] = middle(this.s.rect), [atX, atY] = middle(its);
    this.s.player.jumpCut(frame);
    this.setDrawRect(shifted(its, x - atX, y - atY));
    this.s.frame = frame;
    this.fixRects(true);
  }

  /** What is remembered of it. */
  save(registry: { set(key: string, value: unknown): void }): void {
    registry.set('Case Size', this.size);
    registry.set('Case Spot', middle(this.s.rect));
  }

  // ---------------------------------------------------------------- the hand

  click(run: Where): void {
    this.door.runClicks(run);
    if (this.hostState !== 0) clickShelf(this as never, run as never);
    clickLikeAToy(run, this.asToy, this.s as never);
    const taker = run.vars.sUserStop === run.tick ? run.vars.sUserStopSprite ?? null : null, isDown = buttonDown(run), wasDown = !!run.buttonPrev;
    if (inHand(run) || (taker !== null && taker !== (this.s as unknown))) { this.held.forEach((how, i) => { if (how === Press.held) this.letGo(i, Press.up); }); return; }
    const isOver = (i: number): boolean => cursorIn(run, this.buttons[i]!);
    // OB-642: let go of where there was no case to see it (on the way to a far place): it is up again, no more
    if (!wasDown && isOn(rulesOf(run), 'OB-642')) this.held.forEach((how, i) => { if (how === Press.held) this.letGo(i, Press.up); });
    this.held.forEach((how, i) => {
      if (isDown && !wasDown) {
        if (isOver(i)) {
          clickMeant(run);
          this.held[i]!++;
          this.show(i, 1);
        } else if (how === Press.held) this.letGo(i, Press.up);
      } else if (!isDown && wasDown && how === Press.held) this.letGo(i, isOver(i) ? Press.done : Press.up);
    });
    this.held.forEach((how, i) => {
      if (how !== Press.held || isOver(i) !== this.left[i]) return;
      this.left[i] = !this.left[i];
      this.show(i, this.left[i] ? -1 : 1);
    });
    this.held.forEach((how, i) => { if (how === Press.done) { this.held[i] = Press.up; this.act(run, i); } });
  }
  private letGo(i: number, how: number): void {
    this.held[i] = how;
    if (this.left[i]) this.left[i] = false; else this.show(i, -1);
  }
  private show(i: number, deeper: number): void {
    this.press[i]! += deeper;
    redraw(this.run, this.s, this.buttons[i]);
  }

  private act(run: any, i: number): void {
    const { session } = run, { pet, otherPet, camera, map } = Button;
    if (i === pet || i === otherPet) {
      if (!session.adopted.length) run.event(null, 'goToArea', 'Adoption Center');
      else if (this.pickSlots[i] !== null) session.warningWithShutoff(0x13, 0x1586, 0x1589, 'warnsUsedNametag');      // somebody is out already
      else session.casePickPetz(this, i);
      this.playCaseSound(run, Sound.click);
    } else if (i === camera) session.pushRequest(5);
    else if (i === map) {
      pickArea(session, [this.buttons[map]![2], this.buttons[map]![1]]);
      this.playCaseSound(run, Sound.click);
    } else this.toggleSize(run);
  }

  toggleSize(run: any): void {
    this.size = this.size === 0 ? 1 : 0;
    postPhoto(run);
    this.showSize();
    this.playCaseSound(run, (this.size === 1 ? Sound.unfolds : Sound.folds) + diceOf(run, 'case/size').int(2));
  }

  /** As it is, open or folded up. True: others saw it the other way. */
  showSize(): boolean {
    const state = this.size ? OPEN : 0, isNews = this.hostState !== state;
    this.hostState = this.s.vars.eopen = state;
    this.s.player.pushGroup(this.sizeGroup(this.travel));
    this.updateFilmstripAndRect();
    return isNews;
  }

  playCaseSound(run: any, sound: number): void { run.sound(this.s, sound, 0, 100, 0, 0); }

  // ---------------------------------------------------------------- every frame

  /** What the hand and the physics of toys ask of it. */
  private readonly asToy = {
    runClicksClicked: (): void => {},
    getGrabCurs: (): number => 4,
    getAdj: (_: unknown, i: number): number => this.s.vars.adj[i],
    setVelocity: (_: unknown, x: number, y: number): void => { this.setVelocity(x, y); },
    runClicksGrabbed: (run: any): void => { run.event(this.s, 'petEventFrom', Event.pickedUp, this.s.vars.holder ?? null); },
    runClicksDropped: (run: any): void => { run.event(this.s, 'petEventFrom', this.s.vars.speed < THROWN ? Event.letGo : Event.thrown, this.s.vars.lastHolder ?? null); },
  } as never;
  foley(run: ToyRunOf, s: never, kind: number, flavor: number): void { playFoleySound(run, s, kind, flavor); }
  getAdj(s: Panel, i: number): number { return s.vars.adj[i]; }

  runAlways(run: Where): void {
    this.door.runAlways();
    shelfEnds(this as never, run as never);
    endFrame(this.s as never);
  }

  update(run: Where): void {
    const holder = stateOf(this.s as never).holder;
    if (holder === CURSOR) this.follow(run);
    else if (holder === null && this.inArea()) {
      const around = (run as any).toyServices(this);
      around.case = this.s;
      around.setDrawRect = (_: unknown, rect: Rect) => { this.setDrawRect(rect); };
      if (isFlat(run as never)) do2DPhysics(this.s as never, around); else doDefaultPhysics(this.s as never, around, false);
    }
    this.door.runUpdate(run);
    this.fixRects(false);
  }

  /** The hand's way is summed up beyond the edges of the screen, too: it comes back when the hand does. */
  private follow({ chist }: Where): void {
    const v = this.s.vars, [[x, y], [x0, y0]] = chist as [Point, Point];
    if (v.handKnown) v.inHandAt = [v.inHandAt[0] + x - x0, v.inHandAt[1] + y - y0];
    else { v.inHandAt = this.getDrawPoint(); v.handKnown = 1; }
    this.setDrawPoint(v.inHandAt[0], v.inHandAt[1]);
  }

  // ---------------------------------------------------------------- how it looks

  private pictureOf(i: number): number { return this.strip.commentIndex(BUTTONS[i]!) + this.press[i]! + (i === Button.fold && this.size === 1 ? UNFOLDED : 0); }

  /** The original goes by a copy of the name, which a new one does not reach. */
  private nameOf(pet: Resident): string { return pet.entry && isOn(rulesOf(this.run), 'OB-520') ? pet.entry.name : petName(pet as never); }

  drawOps(): unknown[] {
    const { strip, s, press } = this, ops: unknown[] = [['frame', strip, s.frame, s.rect.slice(0, 2)]];
    this.buttons.forEach((button, i) => {
      ops.push(['frame', strip, this.pictureOf(i), button.slice(0, 2)]);
      const pet = this.pickSlots[i], icon = this.icons[i];
      if (pet === undefined || !icon) return;
      if (pet) ops.push(['frame', petIconStrip(this.strips, pet), press[i], icon.slice(0, 2)]);
      ops.push(['text', buttonText(pet && this.nameOf(pet), button, icon, press[i]!)]);
    });
    return [...ops, ...shelfPictures(this as never), ...this.door.drawOps()];
  }
  /** When this changes it is drawn again. */
  hostedIds(): string { return [...this.s.vars.hosted.map((s: Sprite | null) => s?.id ?? ''), ...(isOn(rulesOf(this.run), 'OB-520') ? this.pickSlots.map((pet) => pet && this.nameOf(pet)) : [])].join('|'); }

  /** Picks a button for the next pet. False: both are taken. */
  pickLoadPetz(): boolean {
    const free = this.pickSlots.indexOf(null);
    if (free >= 0) this.pick = free;
    return free >= 0;
  }
}
type ToyRunOf = Parameters<typeof playFoleySound>[0];
