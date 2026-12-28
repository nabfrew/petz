// The pet door of the carrying case and of the board in the Adoption Center: pets that are not out wait behind it, and
// come out and go in through it. The player can open it, and lock it with the bolt beside it.
import { lookOfCursor } from '@/sim/scene/cursor';
import { isOn } from '@/core/fixes';
import { describe } from '../scene/making';
import { Film } from '../scene/film';
import type { Filmstrip } from '../body/filmstrip';
import { draws, fixesOf, type Draws, type HasSession } from '../context';
import type { Rect, Sprite } from '../mind/sprites';
import { Options } from '../session/options';
import { middle, shifted } from '../toys/geometry';
import { buttonDown, clickMeant, clickTaken, cursorIn, inHand, pressFrame } from '../toys/hand';
import { setDirtyRect } from '../toys/holding';
import { endFrame } from '../toys/moving';
import type { FilmPlayer as Player, ToyRun } from '../toys/types';

const REZ = 'Petz_4_Rez';
/** A list of sounds of the game's own. */
export const soundBank = (name: string): string => `${REZ}/${name}`;

/** A sprite of the game's own, which belongs to no scene. */
export interface Panel extends Omit<Sprite, 'vars'> {
  strip: Filmstrip; frame: number; player: Player & { update(rect: Rect, rng: unknown): boolean }; sounds?: string; armed: boolean; xsDirty?: boolean; xsWhole?: boolean;
  vars: Record<string, any>;
}
export function newPanel(id: string, strip: Filmstrip, frame: number): Panel {
  const player = new Film(strip);
  player.cur = frame;
  return { id, strip, frame, rect: [...strip.bounds(frame)], z: 0, flag: true, draw: null, zfix: null, zmode: null, stacked: false, vars: {}, armed: true, player } as unknown as Panel;
}

/** The scene that something is in; the session itself before there is one. */
export type Where = ToyRun & { readonly cribRun?: unknown; readonly session?: HasSession['session'] };
export const diceOf = (where: Where, use: string): Draws => draws((where.cribRun ? { session: where } : where) as HasSession, use);
export const rulesOf = (where: Where): ReturnType<typeof fixesOf> => fixesOf((where.cribRun ? { session: where } : where) as HasSession);
/** What the game's window knows. */
export function shellOf(run: any): any { return run.shl ??= new Options(); }

/** The case or the board looks different: there, or everywhere. */
export function redraw(where: Where, sprite: Panel | null | undefined, rect: Rect | null = null): void {
  if (!sprite) return;
  if (rect === null) sprite.xsDirty = sprite.xsWhole = true;
  else setDirtyRect(where, sprite as unknown as Sprite, rect, true);
}

/** What has the door. */
interface Owner { run: Where; readonly s?: Panel; fixRects(all: boolean): void }
/** A pet's mind, as far as the door goes. */
interface Inside {
  readonly pet: { readonly s: Sprite; update(run: Where, s: Sprite): void; click?(run: Where, s: Sprite): void };
  host: unknown; clipRect: Rect | null;
  leaveHost(): void;
  setDrawPoint(x: number, y: number): void;
}

/** How it stands, or is moving to: a pet comes out to the front; one that goes in, and the hand, push it to the back. */
const Open = { shut: 0, front: 1, back: 2 } as const;
const MOVES = {
  [Open.front]: { opens: 'OpenForwA', open: 'ForwA', shuts: 'ShutForwA' },
  [Open.back]: { opens: 'OpenBackA', open: 'BackA', shuts: 'ShutBackA' },
} as const;
/** The first of its sounds, and how many there are. */
const CREAKS = [8, 8] as const, BOLT_SHOT = [20, 3] as const, BOLT_DRAWN = [23, 3] as const;
const DOOR_KIND = 2;

export class Door {
  state: number = Open.shut;
  /** Somebody goes through: it stays open. */
  hold = 0;
  locked: number | boolean = 0;
  /** The opening, and the bolt with the frame it shows, one of these. */
  rect: Rect = [0, 0, 0, 0];
  lockRect: Rect = [0, 0, 0, 0];
  private bolt = 0;
  private boltDrawn = 0;
  private boltShot = 0;
  readonly inside: Inside[] = [];
  s!: Panel;

  constructor(public run: Where, private readonly owner: Owner, readonly strip: Filmstrip) {}
  /** (By this the drawing finds what a pet behind it is in.) */
  get case(): Owner { return this.owner; }

  initDoor(id = 'case:door'): void {
    const { strip } = this, shut = strip.commentIndex('DoorA');
    this.s = newPanel(id, strip, shut);
    this.s.player.jumpCut(shut);
    this.bolt = this.boltDrawn = strip.commentIndex('LockA');
    this.boltShot = this.boltDrawn + strip.commentCount(this.boltDrawn) - 1;
    this.s.sounds = soundBank('SOUNDS_DOOR');
    Object.assign(this.s.vars, { moved: true, hosted: [], eopen: 3 });
    describe(this.s, { name: 'Door', etype: DOOR_KIND });
    this.fixRects(false);
  }

  // ---------------------------------------------------------------- where it is

  setDrawRect(rect: Rect): void {
    this.s.rect = [...rect];
    Object.assign(this.s.vars, { moved: true, grabRect: [0, 0, 0, 0] });
    this.setDirty(this.s.rect);
  }
  setDirty(rect: Rect): void { redraw(this.owner.run, this.owner.s, rect); }

  /** The opening and the bolt follow it, and the pets behind it. */
  fixRects(all: boolean): void {
    const { strip, s } = this;
    if (!s.vars.moved && !all) return;
    s.vars.moved = false;
    const now = strip.bounds(s.player.cur), at = (group: string): Rect => shifted([...strip.bounds(strip.commentIndex(group))] as Rect, s.rect[0] - now[0], s.rect[1] - now[1]);
    const [x0, y0] = middle(this.rect);
    this.rect = at('DoorA');
    this.lockRect = at('LockA');
    if (!(s.vars.trail ?? []).length) return;                                              // (its first frame)
    const [x, y] = middle(this.rect);
    for (const pet of this.inside) {
      const [px, py] = middle(pet.pet.s.rect);
      pet.setDrawPoint(px + x - x0, py + y - y0);
      pet.clipRect = [...this.rect];
    }
  }

  private nextPicture(): void {
    const { s } = this;
    if (!s.armed) return;
    s.armed = false;
    const rect: Rect = [...s.rect], isNew = s.player.update(rect, (this.run as any).rng);
    s.frame = s.player.cur;
    if (isNew) {
      this.setDrawRect(rect);
      this.owner.fixRects(true);
    }
    this.fixRects(false);
  }

  // ---------------------------------------------------------------- opening and shutting

  /** 0: nobody holds it open any more. `hold`: until it is told that. */
  setOpen(state: number, hold: number): void {
    if (state === Open.shut) { this.hold = 0; return; }
    this.state = state;
    this.hold = hold;
    const { player } = this.s, { opens, open } = MOVES[state as 1 | 2];
    player.reset(true);
    player.pushGroup(opens);
    // (the original asks for a group "OpenA", which there is not)
    if (state !== Open.front || isOn(rulesOf(this.run), 'OB-36')) player.pushGroup(open);
    this.playOneOf(CREAKS);
    this.setDirty(this.s.rect);
  }

  /** Shut, at once. */
  setDone(): void {
    this.state = Open.shut;
    this.hold = 0;
    const { player } = this.s, shut = this.strip.commentIndex('DoorA');
    player.reset(false);
    player.jumpCut(shut);
    this.setDrawRect([...this.strip.bounds(shut)] as Rect);
    this.nextPicture();
  }

  playSound(sound: number): void { (this.run as any).sound(this.s, sound, 0, 100, 0, 0); }
  private playOneOf([first, count]: readonly [number, number]): void { this.playSound(first + diceOf(this.run, 'door').int(count)); }

  // ---------------------------------------------------------------- who is behind it

  moveAlpoInside(pet: Inside): void {
    pet.leaveHost();
    this.inside.push(pet);
    this.s.vars.hosted.push(pet.pet.s);
    this.hostedChanged();
    pet.host = this;
  }
  /** Somebody goes: out of it, or somewhere else. */
  letGo(pet: Inside): void {
    for (const [list, who] of [[this.inside, pet], [this.s.vars.hosted, pet.pet.s]] as [unknown[], unknown][]) for (let i; (i = list.indexOf(who)) >= 0;) list.splice(i, 1);
    this.hostedChanged();
  }
  private hostedChanged(): void {
    this.owner.fixRects(true);
    this.setDirty(this.s.rect);
  }
  /** From the last to the first; some may go while it asks. */
  private forInside(tell: (pet: Inside['pet']) => void): void {
    for (let i = this.inside.length - 1; i >= 0; i--) { const it = this.inside[i]; if (it) tell(it.pet); }
  }

  // ---------------------------------------------------------------- every frame

  runAlways(): void {
    for (const { pet } of this.inside) endFrame(pet.s as never);
    endFrame(this.s as never);
  }

  runUpdate(run: Where): void {
    this.forInside((pet) => { pet.update(run, pet.s); });
    this.locked = shellOf(run).doorLocked;
    const { player } = this.s;
    if (player.empty()) { if (this.state !== Open.shut) this.fallShut(run); else this.moveBolt(); }
    this.nextPicture();
  }

  private fallShut(run: Where): void {
    if (this.hold || (buttonDown(run) && cursorIn(run, this.s.rect))) return;
    const { player } = this.s;
    player.pushGroup(MOVES[this.state as 1 | 2].shuts);
    player.pushGroup('DoorA');
    this.playOneOf(CREAKS);
    lookOfCursor(run).pushTransitionToNeutral(0);
    this.state = Open.shut;
    this.bolt = this.boltDrawn;
  }

  private moveBolt(): void {
    const was = this.bolt;
    this.bolt = this.locked ? Math.min(was + 1, this.boltShot) : Math.max(was - 1, this.boltDrawn);
    if (this.bolt === was) return;
    if (this.locked && was === this.boltDrawn + 1) this.playOneOf(BOLT_SHOT);
    else if (!this.locked && was === this.boltShot - 1) this.playOneOf(BOLT_DRAWN);
    this.setDirty(this.lockRect);
  }

  /** The hand: on the bolt it locks or unlocks, anywhere else it opens. */
  runClicks(run: Where): void {
    this.forInside((pet) => { pet.click?.(run, pet.s); });
    if (inHand(run) || clickTaken(run) || !cursorIn(run, this.s.rect) || !pressFrame(run)) return;
    const shell = shellOf(run);
    clickMeant(run);
    if (!this.s.player.empty()) return;
    if (cursorIn(run, this.lockRect)) { shell.doorLocked = this.locked = this.locked ? 0 : 1; return; }
    lookOfCursor(run).pushTransitionToNeutral(7);
    this.setOpen(Open.back, 0);
  }

  /** The pets, the door over them, the bolt while it is shut. */
  drawOps(): unknown[] {
    const { strip, s } = this, shown = this.inside.filter(({ pet }) => !(pet.s.vars as { delete?: boolean } | undefined)?.delete);
    const bolt = this.state === Open.shut && s.player.empty() ? [['frame', strip, this.bolt, this.lockRect.slice(0, 2)]] : [];
    return [...shown.map(({ pet }) => ['pet', pet.s]), ['frame', strip, s.frame, s.rect.slice(0, 2)], ...bolt];
  }
}
