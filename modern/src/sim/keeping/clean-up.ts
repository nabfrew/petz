// "Cleanup Area": every pet that is not on the ground is put there, and the toys lying about go into the carrying case.
import { ToyzMatch, F_ALL, F_AREAS, PetzMatch, areaHost, collect, getAdj, type Sprite } from '../mind/sprites';
import { Attr, Kind } from '../mind/words';
import { postPhoto } from '../scene/notices';
import type { Pet } from '../session/pets';
import type { ToySprite } from '../toys/types';
import type { CarryingCase } from './carrying-case';
import { deleteToy, type Home, type KeepingSession } from './homes';
import { moveAlpoInside, type Shelved } from './shelf';

/** A toy is put away in one of four rounds (OB-254). */
const ROUNDS = [0, 1, 2, 3], USUAL = 1;
type Vars = { caseable?: boolean; cleanup_order?: number; saveable?: boolean };

/** `all`: what cannot be kept is thrown away. */
export function cleanUp(session: KeepingSession & { readonly case: CarryingCase; allPets(): Pet[]; resetPet(b: Pet): void }, all: boolean): void {
  const { run, case: theCase } = session, search = run as never, here = areaHost(search), backwards = (found: Sprite[]): Sprite[] => found.reverse();
  for (const s of backwards(collect(here, new PetzMatch(), F_ALL, search))) {
    const b: Pet | undefined = session.allPets().find((p) => p.pet.s === s);
    // (in something, or held by somebody; and not on its way out)
    if (b && (!run.area.includes(s as never) || b.hangsFrom) && !b.behindDoor) session.resetPet(b);
  }
  const toys = backwards(collect(here, new ToyzMatch(), F_AREAS, search)) as ToySprite[], isAway = (t: ToySprite): boolean => !!(theCase.s.vars.hosted as (Sprite | null)[] | undefined)?.includes(t), vars = (t: ToySprite): Vars => (t.vars ?? {}) as Vars;
  for (const round of ROUNDS) for (const t of toys) {
    const { caseable = true, cleanup_order: its = USUAL } = vars(t);
    if (caseable && its === round && !isAway(t)) moveAlpoInside(theCase as unknown as Shelved, run as Home, t, null);
    if (getAdj(t, Attr.kind) === Kind.hole) deleteToy(session, run, t);
  }
  if (all) for (const t of toys) if (!(vars(t).saveable ?? true)) deleteToy(session, run, t);
  if (theCase.showSize()) postPhoto(run as never);
}
