// Scenery with toys in it, in slots like those of the carrying case: the cupboards of the Kitchen, the shelves of
// the circus wagon. The names are the ones of the case.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Point, Rect, Thing } from '@/sim/mind/sprites';
import { shifted } from '@/sim/toys/geometry';
import { endFrame } from '@/sim/toys/moving';
import { stateOf } from '@/sim/toys/state';
import type { Registry, ToySprite } from '@/sim/toys/types';
import { askew, drawOps, getDropTest, moveAlpoInside, moveAlpoToHost, moveAwayFrameTo, putAway, type Shelved } from '../keeping/shelf';
import { destroyToys, initFillOnce, loadOne, saveToyz, saved } from '../keeping/records';
import { asHome, asKeeping, grabbable } from '../keeping/homes';
import type { Fixture, RoomRun, RoomSession, SceneryCode } from './room';

/** What the faithful version's case wants to see of a shelf besides, in its sprite. */
interface ShelfVars { hosted: (ToySprite | null)[]; eopen: number; slotted: boolean; moved: boolean }
interface ShelfFixture extends Fixture {
  caseDraw?(): unknown[];
  dropTest?(run: RoomRun, t: ToySprite): number;
  moveInside?(run: RoomRun, t: ToySprite, by: unknown): unknown;
}

const OPEN = 2;

export abstract class Shelf implements SceneryCode {
  readonly nslots: number;
  readonly size = 1;
  name: string | null = null;
  dropSound = false;
  readonly toyz: Rect;
  /** Where in its slot a toy lies: not all of them quite in the middle. */
  readonly slotPoints: Point[];
  readonly slotRects: Rect[];

  constructor(readonly run: RoomRun, readonly s: Fixture, readonly cols: number, readonly rows: number, inside: Rect, openness: number) {
    this.nslots = cols * rows;
    this.toyz = [...inside];
    const [left, top, right, bottom] = inside, width = Math.trunc((right - left) / cols), height = Math.trunc((bottom - top) / rows);
    const slots = Array.from({ length: this.nslots }, (_, i) => i);
    this.slotPoints = slots.map(() => [askew(run.session), -5]);
    this.slotRects = slots.map((i) => shifted([left, top, left + width, top + height], width * (i % cols), height * Math.trunc(i / cols)));
    Object.assign(s.vars, { hosted: slots.map(() => null), eopen: openness, slotted: true, moved: true });
    Object.assign(stateOf(s), { grabbable: false, saveable: false, physical: false, clipable: false });
    const fixture = s as ShelfFixture;
    fixture.caseDraw = () => this.drawOps();
    fixture.dropTest = (to, t) => getDropTest(this.asShelf, asHome(to), t, this.openness === OPEN);
    fixture.moveInside = (to, t, by) => moveAlpoInside(this.asShelf, asHome(to), t, by as Thing);
  }

  /** As the case's part of the game knows shelves. */
  private get asShelf(): Shelved { return this as unknown as Shelved; }
  private get vars(): ShelfVars { return this.s.vars as unknown as ShelfVars; }
  protected get openness(): number { return this.vars.eopen; }
  protected set openness(to: number) { this.vars.eopen = to; }

  /** Puts in what the game comes with: `product` the one that is played (0 Catz, 1 Dogz, 2 both), `again` when that has changed. */
  protected abstract fill(product: number, again: boolean): void;

  /** What was in it the last time, or what is in it at first. */
  protected load(name: string): void {
    const { run } = this, { reg, shl } = run.session;
    this.name = name;
    initFillOnce(reg, shl as never, name, (product, again) => this.fill(product, again));
    for (const record of saved(reg, name)) {
      const toy = loadOne(asHome(run), record);
      grabbable(asHome(run), toy);
      moveAlpoInside(this.asShelf, asHome(run), toy, null);
    }
  }

  protected put(name: string, slot: number): void {
    const { run } = this;
    if (this.vars.hosted[slot] !== null) return;
    const toy = run.dllNew(name);
    run.initToy(toy, true);
    grabbable(asHome(run), toy);
    moveAlpoToHost(this.asShelf, asHome(run), toy, slot);
  }

  toys(): ToySprite[] { return this.vars.hosted.filter((t) => t !== null); }
  drawOps(): unknown[] { return drawOps(this.asShelf); }
  private setDirty(): void { this.s.xsDirty = this.s.xsWhole = true; }

  /** A toy has come in, or goes. */
  added(_run: RoomRun, t: ToySprite): void {
    t.vars.host_toy = this.s as unknown as ToySprite;
    putAway(t);
    this.setDirty();
  }
  hostRemove(run: RoomRun, _s: Fixture, t: ToySprite): void {
    const { hosted, eopen } = this.vars;
    hosted.forEach((q, i) => { if (q === t) hosted[i] = null; });
    delete t.vars.host_toy;
    this.setDirty();
    const code = run.beh[t.id];
    if (!code) return;
    t.vars.rem_eopen = eopen as NonNullable<typeof t.vars.rem_eopen>;
    code.remInHostExtra(run as never, t, null, null);
    delete t.vars.rem_eopen;
  }

  click(run: RoomRun, s: Fixture): void {
    if (this.openness <= 0) return;
    for (const t of this.toys().reverse()) if (t.vars.host_toy === (s as unknown)) run.beh[t.id]?.click?.(run as never, t);
  }
  runAlways(run: RoomRun, s: Fixture): void {
    for (const t of this.toys().reverse()) run.runAlwaysOne(t);
    endFrame(s);
  }
  update(run: RoomRun, s: Fixture): void { this.fixRects(run, s, false); }

  fixRects(_run: RoomRun, _s: Fixture, all: boolean): void {
    const { vars, run } = this;
    if (!vars.moved && !all) return;
    vars.moved = false;
    vars.hosted.forEach((t, i) => {
      if (t) moveAwayFrameTo(t, Math.trunc(i / this.cols) - this.rows + 5, this.slotRects[i]!, this.slotPoints[i]!, asKeeping(run.session), asHome(run));
    });
  }

  /** Everybody leaves the room: what is in it is written down, and goes. */
  kill(run: RoomRun): void {
    const { session } = run, toys = this.toys();
    if (session.shl.ending) { this.saveShelf(session); return; }                   // (they leave because the game ends)
    if (isOn(fixesOf(run), 'OB-179')) saveWithContents(session, run, this.name!, toys);
    else saveToyz(asKeeping(session), this.name!, toys);
    for (const t of toys) run.beh[t.id]!.setShouldIBeDeleted(run as never, t);
  }
  saveShelf(ob: RoomSession): void {
    saveToyz(asKeeping(ob), this.name!, this.toys());
    destroyToys(asKeeping(ob), asHome(this.run), this.toys());
  }
}

/**
 * Writes toys down with all that they are, as at the end of the game: a box with what is in it, a Paint Can with
 * its colour. The original leaves that out when a room is left (OB-179). Toys that go clean up after themselves,
 * so it is written once more when each is gone.
 */
function saveWithContents(ob: RoomSession, run: RoomRun, name: string, toys: readonly ToySprite[]): void {
  const written = new Map<string, unknown>(), GONE = Symbol('gone');
  const reg: Registry = {
    get: <T>(key: string, unset: T): T => { const v = written.has(key) ? written.get(key) : ob.reg.get(key, unset); return v === GONE ? unset : v as T; },
    set: (key, value) => { written.set(key, value); },
    delete: (key) => { written.set(key, GONE); },
  };
  const atTheEnd = Object.create(ob, { reg: { value: reg }, shl: { value: { ...ob.shl, ending: 1 } } }) as RoomSession;
  saveToyz(asKeeping(atTheEnd), name, toys);
  destroyToys(asKeeping(atTheEnd), asHome(run), toys);
  const write = (): void => { for (const [key, value] of written) if (value === GONE) ob.reg.delete(key); else ob.reg.set(key, value); };
  write();
  for (const t of toys) ((t as { dlinks?: (() => void)[] }).dlinks ??= []).push(write);
}
