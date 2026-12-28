// What a pet remembers: whom and what it has met, and what came of doing what with them. Every praise
// or scolding while it does something counts for the thing it does and for the things it does it with.

/** Stands for doing nothing in particular: a thing only met. */
export const JUST_MET = 20000;
/** What a goal goes by in a memory (the numbers have a gap). `own`: those of goals that scenes and toys bring. */
export const goalKey = (goal: number, own: readonly { cls: number }[], gameGoals: number): number =>
  (goal === -1 ? JUST_MET : goal < gameGoals ? JUST_MET + 1 + goal + (goal >= 78 ? 1 : 0) : own[goal - gameGoals]?.cls ?? 0);

/** The key of what is no longer there. */
export const NOBODY = '0|-1';

/** What a pet is to it: a Bond and how far their courtship has come, as a rule and (`flag`) while they court. */
export interface Bonds { guid: Uint8Array; a: [number, number]; b: [number, number]; flag: number }

type Key<T> = [key: T, places: number[]];
const LIMIT = 100;
const bounded = (n: number): number => Math.max(-LIMIT, Math.min(LIMIT, n));

export class AssociationMatrix {
  /** For everyone it knows, and for every goal, the places in `values` that are about them. A place belongs to one of each. */
  spriteKeys: Key<string>[] = [];
  goalKeys: Key<number>[] = [];
  /** How good the pet found it, -100..100, and when that was last touched. */
  values: number[] = [];
  stamps: number[] = [];
  /** What there is between it and other pets (friends.ts). */
  affinities?: Bonds[];

  private about(who: string): number[] | null { return this.spriteKeys.find(([k]) => k === who)?.[1] ?? null; }
  private doing(goal: number): number[] | null { return this.goalKeys.find(([k]) => k === goal)?.[1] ?? null; }
  private readonly mean = (places: number[] | null): number =>
    (places?.length ? Math.trunc(places.reduce((sum, i) => sum + this.values[i]!, 0) / places.length) + 0 : 0);

  knows(who: string): boolean { return this.about(who) !== null; }

  reinforce(who: string, goal: number, amount: number, now: number): void {
    let them = this.about(who), it = this.doing(goal);
    if (!them) this.spriteKeys.push([who, them = []]);
    if (!it) this.goalKeys.push([goal, it = []]);
    let place = them.find((i) => it.includes(i));
    if (place === undefined) {
      place = this.values.push(0) - 1;
      them.push(place);
      it.push(place);
    }
    this.values[place] = bounded(this.values[place]! + amount);
    this.stamps[place] = now;
  }

  /** What it thinks of somebody, for all they did together. */
  spriteAssociation(who: string): number { return this.mean(this.about(who)); }
  /** What it thinks of doing something, with somebody or (null) at all. */
  goalAssociation(who: string | null, goal: number): number {
    const it = this.doing(goal);
    if (who === null) return this.mean(it);
    const place = this.about(who)?.find((i) => it?.includes(i));
    return place === undefined ? 0 : this.values[place]!;
  }

  /**
   * Somebody is gone for good: what the pet learned with them goes on as learned with nobody. Where it has
   * such a memory for the same goal already the two were to be added up; instead (not `mended`, OB-223) the
   * sum of the two places becomes the place of some other memory, so that the pet's feelings get mixed up.
   */
  deleteSpriteKey(who: string, mended: boolean): void {
    const theirs = this.about(who);
    if (theirs === null) return;
    let nobodys = this.about(NOBODY);
    if (!nobodys) this.spriteKeys.push([NOBODY, nobodys = []]);
    const goalOf = (place: number): number => this.goalKeys.findIndex(([, places]) => places.includes(place));
    for (const place of [...theirs]) {
      const goal = goalOf(place), same = nobodys.find((i) => goalOf(i) === goal);
      if (same === undefined) nobodys.push(place);
      else if (mended) {
        if (same === place) continue;
        this.values[same] = bounded(this.values[same]! + this.values[place]!);
        const it = this.goalKeys[goal]![1];
        it.splice(it.indexOf(place), 1);
      } else if (goal >= 0 && goal < nobodys.length) nobodys[goal] = same + place;
    }
    this.spriteKeys = this.spriteKeys.filter(([k]) => k !== who);
  }

  /** Time heals: a little of what was bad is forgotten. */
  relax(): void { this.values = this.values.map((v) => (v < 0 ? v + 1 : v)); }
}
