// The pets that live in the far places. One comes by now and then: it stays about like the player's own, or walks
// across the scene and leaves again, some with a present in its mouth.
import { postPhoto } from '../scene/notices';
import type { Draws } from '@/sim/context';
import { CURSOR } from '../mind/sprites';
import type { RoomRun } from './room';
import { giveIt, invite, passThrough, whenGone, type VisitorPet } from './visitor-pet';

/** Which breed; its looks and what is said about it, by their files; under what the faithful version keeps it; whether it is always female. */
export type Visitor = readonly [breed: string, looks: string, story: string, key: string, female: 0 | 1];

export interface VisitorSpec {
  readonly dog: Visitor;
  readonly cat: Visitor;
  /** In how many percent of the cases it only walks through... */
  readonly passesThrough: number;
  /** ... and in how many of those with one of these. */
  readonly gift?: { readonly percent: number; readonly toys: readonly string[] };
}

/** Nobody comes before this frame, and later ones seldom follow the first. */
const NOT_BEFORE = 50, NOT_AGAIN = 80;

export class Visitors {
  private guest: VisitorPet | null = null;
  /** There has been one since the player came. */
  private hasBeen = false;
  constructor(private readonly run: RoomRun, private readonly dice: Draws, private readonly spec: VisitorSpec) {}

  /** To be asked every half second. */
  beat(): void {
    const { run, dice, spec } = this;
    if (this.guest || run.tick <= NOT_BEFORE || (this.hasBeen && dice.percent(NOT_AGAIN))) return;
    const guest = this.guest = invite(run, dice, spec.dog, spec.cat);
    if (!guest) return;
    whenGone(guest, () => { if (this.guest === guest) this.guest = null; });
    this.hasBeen = true;
    if (!dice.percent(spec.passesThrough)) return;
    const { gift } = spec, brings = gift && dice.percent(gift.percent) ? giveIt(run, guest, gift.toys[dice.int(gift.toys.length)]!) : null;
    passThrough(guest, brings, gift ? CURSOR : null);
  }

  /** The player leaves, and so does the visitor. */
  leave(remembered = false): void {
    const { guest } = this;
    if (!guest) return;
    if (remembered) guest.areaSetHostCharacterInfo(); else { guest.detachSprites(5, 666); guest.areaSetHostCharacterInfo(); }      // (the original does so in the Snow Scene only: OB-281)
    guest.setShouldIBeDeleted();
    postPhoto(this.run);
    this.guest = null;
    this.hasBeen = false;
  }
}
