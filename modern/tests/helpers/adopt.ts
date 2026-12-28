// A session in which the player has pets: they are taken from the Adoption Center, as a player does it.
import type { TestSession } from './session';

const CENTER = 'Adoption Center', HOME = 'Family Room';

export const middle = ([left, top, right, bottom]: readonly number[]): [number, number] => [Math.trunc((left! + right!) / 2), Math.trunc((top! + bottom!) / 2)];
export function goTo(g: TestSession, name: string): void {
  if (g.s.area !== name) { g.ob.goToAreaByName(name); g.until(() => g.s.area === name); }
  g.frames(3);
}
/** Up to three at once; they are out in the Family Room then. Each gets its breed as its name. */
export function adopt(g: TestSession, ...breeds: string[]): any[] {
  goTo(g, CENTER);
  const board = g.ob.run.adpt;
  breeds.forEach((breed, place) => {
    board.pick = place;
    board.loadPetz(3000 + g.ob.downloads.petz.findIndex((p: { display: string }) => p.display === breed), true);
    g.ob.shl.nextPetIn = 1e9;
  });
  g.until(() => board.slots.every((b: any) => !b || b.behindDoor === 0));
  const out = board.slots.slice(0, breeds.length);
  g.ob.pushRequest(4);
  for (const [i, breed] of breeds.entries()) {
    g.until(() => g.ob.ui?.id === 163);
    g.s.answer([`${breed} ${i}`, 'Player']);
    g.s.answer(true);
  }
  g.until(() => g.s.area === HOME);
  g.until(() => out.every((b: any) => !b.behindDoor && b.pet.s.rect[2] > 0));
  g.frames(3);
  return out;
}
/** Another nature than the pet was born with. */
export function withTraits(b: any, traits: Readonly<Record<number, number>>): void {
  const { personality } = b, trait = personality.trait.bind(personality);
  personality.trait = (t: number) => traits[t] ?? trait(t);
}
/** Everything that is played from now on. */
export function notes(b: any, method: string): any[][] {
  const calls: any[][] = [], does = b[method].bind(b);
  b[method] = (...args: any[]) => { calls.push(args); return does(...args); };
  return calls;
}
export async function putToy(g: TestSession, name: string, at: readonly [number, number], index = 0): Promise<any> {
  const { run, io } = g.ob;
  await run.loadToy(io, name);
  return run.makeToy(name, at, true, index);
}
/** The hand takes a thing. */
export function take(g: TestSession, t: any): void {
  const { run } = g.ob, at = middle(t.rect);
  run.move(...at); g.frames(3);
  run.press(...at, 'left'); g.frames(3);
}
