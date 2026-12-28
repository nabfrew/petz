// The sound of a thing that a pet handles. Pets and mice make none.
import { asKeeping, ownerRun } from '../keeping/homes';
import { playFoleySound } from '../toys/sounds';
import type { ToyRun, ToySprite } from '../toys/types';
import type { Brain } from './brain';
import { PointSprite } from './places';
import { CURSOR, attributeOf, isMouse, isPet, isSprite, type Thing } from './sprites';

type OfItsOwn = { foley?(run: unknown, thing: unknown, kind: number, stuff: number): void } | null | undefined;
/** The properties that a sound may go by. */
const PROPERTIES = [0, 1, 2, 3, 4, 5, 6, 7];

/** `kind`: Sound (toys/sounds.ts). `stuff`: -1 for what the thing is made of. */
export function soundOf(b: Brain, thing: Thing, kind: number, stuff: number): void {
  const run = b.pet.run as unknown as ToyRun;
  if (isPet(thing) || isMouse(thing)) return;
  const play = (id: string, rect: readonly number[], adj: number[]): void => playFoleySound(run, { id, rect: [...rect], vars: { adj } } as unknown as ToySprite, kind, stuff);
  const place = thing as unknown, unknown = PROPERTIES.map(() => -1);
  if (place instanceof PointSprite) { play(`pt:${place.name}`, place.rect, unknown); return; }
  if (isSprite(thing)) {
    const beh = (run.beh[thing.id] ?? (run.session ? ownerRun(asKeeping(run.session), thing)?.beh[thing.id] : null)) as OfItsOwn;
    if (beh?.foley) beh.foley(run, thing, kind, stuff); else play(thing.id, thing.rect ?? [0, 0, 0, 0], PROPERTIES.map((i) => attributeOf(thing, i)));
    return;
  }
  // the hand, or nobody
  const [x, y] = thing === CURSOR ? (run as unknown as { cursor?: [number, number] }).cursor ?? [0, 0] : [0, 0];
  play(thing === CURSOR ? 'cursor' : 'empty', [x, y, x, y], unknown);
}
