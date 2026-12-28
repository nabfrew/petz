// Where a pet is: out in the scene, in the crib (nowhere to be seen), behind the pet door, in a basket or in another
// pet's mouth; and how it gets from the one to the other.
import { Reset } from '../body/script-player';
import { Door } from '../keeping/door';
import { setDirty, setDirtyRect } from '../stage/dirty';
import { isEmpty, middle, shifted } from '../toys/geometry';
import { carrierOf, giveTo, setShownDirty, takeAway } from '../toys/holding';
import { clipToPlaypen } from '../toys/place';
import { stateOf } from '../toys/state';
import type { ToyRun, ToySprite } from '../toys/types';
import { petDraws, type HandledPet } from './brain';
import { areaHost, collect, PetzMatch, type Rect, type Sprite, type Thing } from './sprites';

export const NO_BABY = -1;

/** A pet that comes and goes: what there is about that. */
export interface ComingPet extends Omit<HandledPet, 'eventsQ' | 'pickDoor' | 'partner' | 'findPetById'> {
  readonly petId: number;
  /** 0: it was out when the game ended, and comes right back. */
  comesByItself: number;
  /** It is out; it has taken its place behind the door; and, 0, it waits there until its baby has a name. */
  isOut: number;
  tookPlace: number;
  isShown: number;
  /** What of it is not drawn: what is outside of the rectangle, of balls behind the pet's own depth, with some room at either side. */
  clipOn: number;
  clipTop: number;
  clipBottom: number;
  clipRect: Rect;
  host: 'area' | 'crib' | Door | Sprite | null;
  /** It is gone, and will be forgotten at the end of the frame. */
  deleted: boolean;
  noSave?: boolean;
  /** Its social life, and what it has heard of, as they are started over. */
  partner: unknown;
  mindsCase: number;
  cameToCase: number;
  eventsQ: unknown[];
  stopAnySocialDiversion(): void;
  pickDoor(): Door | null;
  leaveHost(): void;
  moveAlpoToHere(): void;
  moveAlpoToCrib(): void;
  resetPet(): void;
  _hold(thing: Thing, ball: number, shift: number, stack: number, theirBall: number): unknown;
  findPetById(id: number): ComingPet | null;
}
type Scene = ToyRun & { readonly adpt?: { readonly s: Sprite; readonly door: Door } | null; beh: Record<string, { hostRemove?(run: unknown, from: Sprite, who: Sprite): void }> };
const sceneOf = (b: ComingPet): Scene => b.pet.run as unknown as Scene;
/** Lets go of everything, wherever it holds it. */
const EVERYWHERE = -1, FIRMLY = 0x29a;

/** The baby that a mother has with her. */
export const babyOf = (b: ComingPet): ComingPet | null => (b.babyId === NO_BABY ? null : b.findPetById(b.babyId));

export const METHODS = {
  caseInitFields() {
    Object.assign(this, { comesByItself: 1, isOut: 0, tookPlace: 0, isShown: 1, happened: 0, noted: 0, notedToo: 0, behindDoor: 0, depth: 0, drawnWith: null, drawnHow: -1,
      clipOn: 0, clipTop: 0, clipBottom: 0, clipRect: [0, 0, 0, 0], host: null, deleted: false });
  },

  // ---- doors
  /** That of the case, that of the Adoption Center. */
  collectDoors() {
    const run = sceneOf(this), owners = [run.case as unknown as Scene['adpt'], run.adpt].filter((owner) => !!owner) as { s: Sprite; door: Door }[];
    return owners.filter(({ s }) => run.area.includes(s)).map(({ door }) => door);
  },
  pickDoor() {
    const doors = this.collectDoors();
    return doors.length ? doors[petDraws(this, 'door').int(doors.length)]! : null;
  },

  // ---- from one place to another
  /** Out of wherever it is: it is nowhere then. */
  leaveHost() {
    const run = sceneOf(this), { s } = this.pet as unknown as { s: ToySprite };
    if (carrierOf(s) !== null) takeAway(run, s);
    if (this.host instanceof Door) this.host.letGo(this as never);
    const basket = s.vars?.host_toy ?? null;
    if (basket !== null) {
      if (!isEmpty(s.rect)) setDirtyRect(basket as Sprite, s.rect);
      run.beh[(basket as Sprite).id]!.hostRemove!(run, basket as Sprite, s);
    }
    for (const list of [run.area, run.crib] as Sprite[][]) for (let i; (i = list.indexOf(s)) >= 0;) list.splice(i, 1);
    this.host = null;
  },
  moveAlpoToHere() { moveTo(this, 'area'); },
  moveAlpoToCrib() { moveTo(this, 'crib'); },
  /** It takes another into its mouth, or puts it on its back. */
  hostCarried(other: ComingPet) {
    other.leaveHost();
    giveTo(sceneOf(this), other.sprite, this.sprite as never);
    other.host = 'area';                                                  // (who has it is in its sprite)
  },
  setControlSprite(thing: Thing, ball: number, theirBall: number) { this._hold(thing, ball, 0, 0, theirBall); },

  /** It goes home, with the baby it has with her. */
  enterBackyard() {
    const { shl } = this;
    if (shl.lastPet !== null && (shl.lastPet === this || shl.lastPet === this.sprite)) shl.lastPet = this.getOtherSuitablePet();
    babyOf(this)?.enterBackyard();
    this.setShouldIBeDeleted();
  },
  setShouldIBeDeleted() {
    this.resetPet();
    this.detachSprites(EVERYWHERE, FIRMLY);
    this.moveAlpoToCrib();
    if ((this.shl as { screenSaver?: number } | undefined)?.screenSaver && !this.noSave) return;                     // the screen saver only sends it away
    (this.pet.s.vars ??= {}).delete = true;
    this.deleted = true;
  },
  /** It forgets what it is doing and what it has heard. */
  resetPet() {
    this.resetStack(Reset.AtOnce, 5);
    this.supressNextAutoTransition();
    for (let layer = 0; layer < 3; layer++) (this.vm as unknown as { resetLayeredAction(layer: number): void }).resetLayeredAction(layer);
    this.gm?.deleteAllGoalsBeyondIndex(-1, true);
    this.partner = null;
    this.stopAnySocialDiversion();
    this.detachSprites(EVERYWHERE, FIRMLY);
    (this.emotions as unknown as { initEmotions(b: unknown): void }).initEmotions(this);
    this.lookForward();
    Object.assign(this, { mindsCase: 1, cameToCase: 0, eventsQ: [], clipOn: 0 });
    this.moveAlpoToHere();
  },

  // ---- where it stands
  setDrawPoint(x: number, y: number) {
    const s = this.pet.s as unknown as ToySprite, [nowX, nowY] = middle(s.rect);
    s.rect = shifted(s.rect, x - nowX, y - nowY);
    s.vars ??= {} as never;
    s.vars.moved = true;
    stateOf(s).grabRect = [0, 0, 0, 0];
    this.setDirty();
    if (this.host === 'area' && !s.vars.hostPet && !s.vars.host_toy) clipToPlaypen(sceneOf(this), s);
  },
  /** It looks different. Behind the door and in a mouth it does not stand in the scene by itself. */
  setDirty() {
    const s = this.pet.s as Sprite & { xsWhole?: boolean };
    if (carrierOf(s) !== null) {
      s.xsWhole ??= true;
      setShownDirty(sceneOf(this), s, true);
    } else if (!(this.host instanceof Door)) setDirty(s);
    else if (s.xsWhole ?? true) this.host.setDirty(s.rect);
  },
  setClip(rect: Rect, top: number, bottom: number) { Object.assign(this, { clipOn: 1, clipTop: top, clipBottom: bottom, clipRect: [...rect] }); },
  petRect() { return [...this.pet.s.rect] as Rect; },

  // ---- small things
  supressNextAutoTransition() { (this.vm as unknown as { suppress: number }).suppress = 1; },
  setFudgerNow(place: number, value: number) { this.ev('fudger.setNow', place, value); },
  /** The pets that stand in the scene themselves, this one too. */
  petsInArea() { return collect(areaHost(this.pet.run), new PetzMatch(), 0, this.pet.run); },
} satisfies Record<string, unknown> & ThisType<ComingPet & { collectDoors(): Door[]; pickDoor(): Door | null; setDirty(): void; ev(...what: unknown[]): void }>;

function moveTo(b: ComingPet, where: 'area' | 'crib'): void {
  const run = sceneOf(b);
  b.leaveHost();
  (run[where] as Sprite[]).push(b.pet.s);
  b.host = where;
  run.renumber();
}
