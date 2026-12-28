// The numbers of toys, by which things in them are kept.
import type { Sprite } from '../mind/sprites';
import type { ToySprite } from './types';

/** The scene, or a session's: that knows of the numbers in all others. */
interface Numbered {
  readonly toys?: readonly Sprite[]; readonly crib?: readonly Sprite[]; readonly beh: Readonly<Record<string, unknown>>;
  readonly session?: unknown;
}
interface Session { spriteIds(going: boolean, but: Sprite): (number | null | undefined)[]; newSessionId(from: number): number }

/** The smaller ones are nobody's. */
const LEAST = 100;

/** Gives it another number when it has none, or somebody else's. */
export function fixSessionId(run: Numbered, t: ToySprite): number {
  const session = (run.session ?? null) as Session | null, others = [...run.toys ?? [], ...run.crib ?? []].filter((q) => q !== t && run.beh[q.id]);
  const taken = new Set<number | null | undefined>(session ? session.spriteIds(true, t) : others.map((q) => q.sid ?? -1));
  let number = t.sid ?? -1;
  if (number < LEAST || taken.has(number)) {
    number = Math.max(number, LEAST);
    t.sid = null as never;                                 // (it is not in its own way)
    if (session) number = session.newSessionId(number); else while (taken.has(number)) number++;
  }
  return t.sid = number;
}
