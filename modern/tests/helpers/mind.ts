// A made-up scene and pets for the tests of a pet's mind: just what the code asks of them.
import { BRAIN, asPort } from '@play/port-names';
import type { Brain } from '@/sim/mind/brain';
import type { Run, Sprite } from '@/sim/mind/sprites';
import type { Draws } from '@/sim/context';

/** A small random generator that both sides of a comparison can have one of. */
export class Dice {
  drawn = 0;
  constructor(private s: number) {}
  rand = (): number => { this.drawn++; this.s = (Math.imul(this.s, 1103515245) + 12345) >>> 0; return (this.s >>> 16) & 0x7fff; };
  int = (n: number): number => (this.rand() >> 2) % n;
}

/** Every stream of a session is the same generator, used as the faithful version uses its one. */
export const oneStream = (dice: Dice): { named(): Draws } => ({
  named: () => ({
    int: dice.int, range: (lo, hi) => (hi <= lo ? lo : lo + dice.int(hi - lo + 1)), percent: (p) => dice.int(100) < p,
  }),
});

export const attrs = (of: Record<number, number>): number[] => Array.from({ length: 64 }, (_, i) => of[i] ?? -1);

/** A sprite at a place, 20 pixels wide. What it knows of itself has the faithful version's names and answers to ours: either engine can have it. */
export const sprite = (id: string, x: number, y: number, more: Partial<Sprite> = {}): Sprite =>
  ({ id, sid: id.length, rect: [x - 10, y - 10, x + 10, y + 10], ...more, ...(more.vars && { vars: asPort(['thing', 'teaser', 'crab'], more.vars) }) });

export const toy = (id: string, x: number, y: number, adj: Record<number, number> = {}, vars: Partial<NonNullable<Sprite['vars']>> = {}): Sprite =>
  sprite(id, x, y, { toy: id, vars: { adj: attrs({ 0: 6, ...adj }), ...vars } });

export const scene = (dice: Dice, area: Sprite[] = [], fixes: Record<string, boolean> = {}): Run => ({
  area, props: {}, beh: {}, vars: {}, sc: { sprites: [] }, tick: 0, rng: dice, case: null, crib: [], statics: {},
  session: { streams: oneStream(dice), fixes, frameMs: 30, rng: dice, case: null, cribRun: null, runs: () => [], allPets: () => [] },
}) as unknown as Run;

/** A pet's sprite with a brain that has only what the tests give it. */
export function pet(run: Run, id: string, x: number, y: number, more: object = {}, species = 1): Brain {
  const s = sprite(id, x, y, { vars: {} }), body = { s, run, species, mapFromUBall: (n: number) => n };
  (s as { pet: unknown }).pet = body;
  run.area.push(s);
  // (one of the faithful version's as far as names go, which answers to ours: either engine can have it)
  const b = asPort(BRAIN, { pet: body, sprite: s, rng: run.rng, cursorSprite: 'cursor', userGrabSprite: null, ...more });
  (body as { brain?: unknown }).brain = b;
  return b as unknown as Brain;
}
