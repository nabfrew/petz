// How things leave the game. What is to go is flagged and put into the crib, and goes when the frame is over; everybody
// who still thinks of it, holds it or looks at it is told.
import { cursorForgets } from './cursor';
import { petBrains, pushEventToAllPetz } from '../mind/events';
import { Event } from '../mind/words';
import { moveAlpoToHere } from '../keeping/shelf';
import type { Brain } from '../mind/brain';
import type { Scene } from './scene';
import type { SceneSprite } from './types';

/** A mother and her newborn, who go together: the baby's number, and the mother's. */
type Family = Brain & { readonly petId: number; leaveHost?(): void; ev(kind: string, ...more: unknown[]): void };
const NOBODY = -1;
const petOf = (run: Scene, number: number): Family | null => (run.session.allPets() as Family[]).find((b) => b.petId === number) ?? null;
const spriteOf = (b: Brain): SceneSprite => b.pet.s as SceneSprite;

/** At the end of a frame: all that is flagged, in the order it was made. */
export function deleteFlagged(run: Scene): void {
  // some were taken out of the crib again after they were flagged: a mother whose baby has grown up; what a bottle sprayed as it was put away
  for (const b of petBrains(run.forMinds) as Family[]) {
    const s = spriteOf(b);
    if (s.vars?.delete && !run.crib.includes(s) && b.leaveHost) { b.leaveHost(); run.crib.push(s); }
  }
  for (const s of run.area.filter((q) => q.toy && q.vars.delete)) { run.areaRemove(s); run.crib.push(s); }
  for (const s of run.crib.filter((q) => q.vars?.delete).sort((a, b) => (a.alpoN ?? 0) - (b.alpoN ?? 0))) {
    const b = (s.pet?.brain ?? null) as Family | null, baby = b?.babyId ?? NOBODY;
    if (baby !== NOBODY) {
      const o = petOf(run, baby);
      if (o === null) b!.ev('bug', 'FixShouldIBeDeleted: no pet has the id +0x4904', baby);     // (the original crashes here: OB-61)
      else if (!spriteOf(o).vars?.delete) deletePet(run, o);
    }
    if (run.crib.includes(s)) deleteWaiting(run, s);                                              // (else it went with its baby)
  }
}

/** Now, wherever it is. */
export function deleteAtOnce(run: Scene, s: SceneSprite): void {
  if (s.vars.in_case) moveAlpoToHere(run.session as never, run as never, s as never);
  run.moveToCrib(s);
  deleteWaiting(run, s);
}

function deletePet(run: Scene, b: Family): void {
  const s = spriteOf(b);
  if (!run.crib.includes(s)) { b.leaveHost!(); run.crib.push(s); }
  deleteWaiting(run, s);
}

function deleteWaiting(run: Scene, s: SceneSprite): void {
  const mother = s.pet?.brain?.motherId ?? NOBODY, hers = mother === NOBODY ? null : petOf(run, mother);
  if (hers !== null) deletePet(run, hers);
  const i = run.crib.indexOf(s);
  if (i >= 0) run.crib.splice(i, 1);
  run.beh[s.id]?.freed?.(run.session, run, s);
  forget(run, s);
  run.event(s, 'freed');
}

/** Nobody has anything to do with it any more. */
export function forget(run: Scene, s: SceneSprite): void {
  const { session } = run;
  if (run.vars.sUserGrab === s) run.vars.sUserGrab = null;
  if (!session.shl.ending) {                                                                         // (not while the game ends)
    const b = s.pet?.brain, tell = (gone: SceneSprite): void => pushEventToAllPetz(run.forMinds, Event.destroyed, gone as never, gone as never, s);
    for (const place of [b?.caseSpot, b?.dockSpot, b?.walkSpot]) if (place) tell(place as unknown as SceneSprite);
    tell(s);
  }
  const links = s.dlinks ?? [];
  delete s.dlinks;
  for (const done of links) done();
  delete ((s.pet?.run ?? run) as Scene).beh[s.id];                                                // (a pet's may be in the room before)
  for (const b of petBrains(run.forMinds) as (Brain & { spriteFreed(gone: SceneSprite): void })[]) b.spriteFreed(s);
  for (const other of [...run.area, ...run.crib]) {
    const v = other.vars ?? {};
    // who holds it, held it or was about to, and what it is drawn beside
    for (const field of ['holder', 'lastHolder', 'releasedBy']) if (v[field] === s) v[field] = null;
    if (v.zNeighbour === s) { v.zNeighbour = null; other.zfix = other.zmode = null; }
  }
  for (const mouse of session.mice ?? []) mouse.spriteFreed(s);
  cursorForgets(run, s);
}
