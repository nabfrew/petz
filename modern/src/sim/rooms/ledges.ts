// The ledges of a scene: edges that pets sit on and toys come to lie on. A scene has its own; a stool brings two.
import type { Rect, Sprite } from '@/sim/mind/sprites';

/** Ledges that come while the game runs are numbered from here. */
const FIRST_NEW = 1000;
/** What a pet's brain has to do with ledges: the one it goes to, and the one it is on. */
const OF_PETS = ['ledge', 'jumpedTo'] as const;

export class Ledge {
  // (only declared: the faithful version's ledge of the case, made from this class, looks at where the case is)
  declare readonly rect: Rect;
  /** Pets may sit on it. */
  readonly forPets: number;
  /** How many sit on it. */
  petsOn = 0;
  /** Who is on the way to it. */
  readonly interested: Sprite[] = [];

  constructor(rect: Rect, _: unknown, forPets: unknown, readonly idx: number | null = null) {
    this.rect = [...rect];
    this.forPets = forPets ? 1 : 0;
  }

  /** Who is on it stays where it is. (The rectangle itself is the scene's too: only its numbers change.) */
  setBounds(rect: Rect): void { rect.forEach((v, i) => { this.rect[i] = v; }); }
  addInterested(s: Sprite): void { if (!this.interested.includes(s)) this.interested.push(s); }
}

/** What is needed of a scene. `ledges` are the numbers and rectangles of all: toys that fly look at those. */
export interface LedgeScene {
  readonly sc: object;
  readonly ledges: (readonly [id: number | string, rect: Rect])[];
  readonly area: readonly (Sprite | null)[];
  readonly crib: readonly (Sprite | null)[];
  readonly vars: { ledgeObjs?: Ledge[]; ledgeNextId?: number; deadLedges?: Record<string, Rect> };
}

/** The ledges of a scene. (Made when they are first asked for.) */
export function ledgesOf(run: LedgeScene): Ledge[] {
  const { ledges: args } = run.sc as { ledges?: { args?: unknown[] | null }[] };
  return run.vars.ledgeObjs ??= run.ledges.map(([id, rect]) => {
    const ledge = new Ledge(rect, 0, args?.[id as number]?.args?.[1], id as number);
    return Object.assign(ledge, { rect });                      // the same rectangle: see setBounds
  });
}
export const ledgeWithId = (run: LedgeScene, id: number | string | null | undefined): Ledge | null =>
  (id === null || id === undefined ? null : ledgesOf(run).find((l) => l.idx === id) ?? null);

/** A new one that is nowhere yet. */
export function newLedge(run: LedgeScene, rect: Rect, forPets: boolean): Ledge {
  const id = run.vars.ledgeNextId ?? FIRST_NEW;
  run.vars.ledgeNextId = id + 1;
  return new Ledge(rect, 0, forPets, id);
}
export function addLedge(run: LedgeScene, ledge: Ledge): void {
  ledgesOf(run).push(ledge);
  run.ledges.push([ledge.idx!, ledge.rect]);
}
/** Takes it out of the scene, and away from the pets. A toy that is still on it falls from where it was. */
export function deleteLedge(run: LedgeScene, ledge: Ledge): void {
  const all = ledgesOf(run), at = all.indexOf(ledge), rect = run.ledges.findIndex((l) => l[1] === ledge.rect);
  if (at >= 0) all.splice(at, 1);
  if (rect >= 0) run.ledges.splice(rect, 1);
  (run.vars.deadLedges ??= {})[ledge.idx!] = [...ledge.rect];
  for (const s of [...run.area, ...run.crib]) {
    const b = (s?.pet?.brain ?? null) as unknown as Record<string, unknown> | null;
    if (b) for (const field of OF_PETS) if (b[field] === ledge) b[field] = null;
  }
}
