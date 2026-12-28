// Stools: pets and toys can stand on them. A stool brings two ledges into the scene, a narrow one for pets inside
// a wide one, which are on top of it while it rests and out of the way in a corner while it does not.
import { F_AREAS, getAdj, type Openness, type Rect, type Sprite } from '@/sim/mind/sprites';
import { Attr, Stuff } from '@/sim/mind/words';
import { addLedge, deleteLedge, ledgeWithId, newLedge, type Ledge } from '@/sim/rooms/ledges';
import { toy, type ToyModule } from './describe';
import { doDefaultPhysics } from './flight';
import { everything } from './hand';
import { Color } from './nature';
import { stateOf } from './state';
import { SceneSurroundings } from './surroundings';
import { GrabToy } from './toy';
import type { FilmPlayer, ToyRun, ToySprite } from './types';

/** What of a pet's brain has to do with ledges. */
interface Standing { standsOn: Ledge | null; drawnWith: Sprite | null; drawnHow: number; toSort: number }
const standing = (s: Sprite): Standing | null => (s.pet?.brain ?? null) as unknown as Standing | null;

/** The number of the ledge that something stands on. */
const ledgeUnder = (s: Sprite): number | string | null => (s.pet ? standing(s)?.standsOn?.idx ?? null : stateOf(s).ledge);
/** What it is drawn right in front of (or behind). */
const drawnWith = (s: Sprite): string | null => (s.pet ? standing(s)?.drawnWith?.id ?? null : s.zfix ?? null);
/** Drawn right in front of that. */
const IN_FRONT = 3;
function drawWith(s: Sprite, next: Sprite | null): void {
  const mode = next ? IN_FRONT : -1;
  if (s.pet) {
    const b = standing(s);
    if (b) { b.drawnWith = next; b.drawnHow = mode; b.toSort = 1; }
  } else { stateOf(s).zNeighbour = next; stateOf(s).zMode = mode; }
  s.zfix = next?.id ?? null;
  s.zmode = next ? mode : null;
  s.flag = true;
}

/** The first step of a fall, for a pet as if it were a toy. */
function petLosesHold(run: ToyRun, s: Sprite): void {
  const b = standing(s);
  if (!b) return;
  getAdj(s, Attr.type);                                      // (makes sure that it has properties)
  stateOf(s).ledge = b.standsOn?.idx ?? null;
  doDefaultPhysics(s as never, new SceneSurroundings(run, { foley() {} }), true);
  b.standsOn = ledgeWithId(run, stateOf(s).ledge);
  delete (s.vars as { ledge?: unknown }).ledge;
}

class Stool extends GrabToy {
  static override GRAB_CURS = 5;
  private ledges: readonly [wide: Ledge, narrow: Ledge] | null = null;
  /** Where it was put: only a scene has ledges, not the case. */
  private inScene = false;
  private owner: ToyRun | null = null;
  private rested = false;

  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    super.addInHostExtra(run, t, openness);
    this.inScene = run.inArea(t);
    if (!this.inScene && !run.crib.includes(t)) return;
    this.owner = run;
    this.ledges = [newLedge(run, corner(run), false), newLedge(run, corner(run), true)];
    if (this.inScene) for (const ledge of this.ledges) addLedge(run, ledge);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    super.remInHostExtra(run, t, grabbed, resting);
    for (const ledge of this.ledges ?? []) deleteLedge(this.owner!, ledge);
    this.ledges = null;
  }

  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    if (!this.ledges) return;
    const [wide, narrow] = this.ledges, rests = (t.player as (FilmPlayer & { comment: string }) | null)?.comment === 'RestingA';
    if (rests) {
      // with somebody on it it cannot be taken
      stateOf(t).grabbable = stateOf(t).caseable = narrow.petsOn === 0;
      this.keepInFront(run, t);
      const [left, top, right] = t.rect, height = 12;
      wide.setBounds([left + 5, top, right - 5, top + height]);
      narrow.setBounds([left + 20, top, right - 20, top + height]);
    } else {
      for (const ledge of this.ledges) ledge.setBounds(corner(run));
      if (this.rested) this.knockOff(run);
    }
    this.rested = rests;
  }

  private carries(s: Sprite): boolean {
    const ledge = ledgeUnder(s);
    return ledge !== null && this.ledges!.some(({ idx }) => idx === ledge);
  }
  /** What stands on it is drawn in front of it. */
  private keepInFront(run: ToyRun, t: ToySprite): void {
    for (const s of everything(run, F_AREAS)) {
      const next = drawnWith(s);
      if (this.carries(s)) { if (next === null || next === t.id) drawWith(s, t); } else if (next === t.id) drawWith(s, null);
    }
  }
  /** It was pulled away from under them. */
  private knockOff(run: ToyRun): void {
    for (const s of everything(run, F_AREAS)) {
      if (!this.carries(s)) continue;
      if (s.pet) petLosesHold(run, s);
      else run.beh[s.id]?.doDefaultPhysics?.(run, s as ToySprite, true);
    }
  }
}
/** A single pixel where nothing can stand. */
const corner = ({ playpen: [, , right, bottom] }: ToyRun): Rect => [right - 1, bottom - 1, right, bottom];

const STOOL = 40;
const stool = (): ToyModule => toy(Stool, { nature: { kind: STOOL, color: Color.yellow, stuff: Stuff.wood, size: 100, weight: [40, 50], roughness: [28, 32] } });
export const STOOLS: Record<string, ToyModule> = { 'Short Stool': stool(), 'Tall Stool': stool() };
