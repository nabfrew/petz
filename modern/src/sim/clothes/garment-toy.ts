// Garments that lie about: toys that can be put on a pet, in the Clothes Closet only. Some are flat pictures; hats and
// the like have a body, which wears them.
import { takePortrait } from '../draw/portrait';
import { CURSOR, F_ALL, Match, PetzMatch, areaHost, collect, type Point, type Sprite } from '../mind/sprites';
import { Attr, Event } from '../mind/words';
import { BodyToy } from '../toys/body-toy';
import { contains, middle } from '../toys/geometry';
import { setGrabbing, toyRunClicksDropped } from '../toys/hand';
import { Sound, diceOf } from '../toys/sounds';
import { Toy } from '../toys/toy';
import type { ToyCode, ToyRun, ToySprite } from '../toys/types';
import { putOnNearest, takeOffAt, type Dressable } from './dressing';
import { labelOf, nameIn } from './labels';
import { Outfit } from './outfit';
import { kitOf, ofDog, type Kit } from './wardrobe';

const CLOSET = 'Clothes_Closet';
/** What the scene's log says when a pet's portrait is taken. */
const PORTRAIT = ['createHeadShot', 0xf3] as const;

type DressablePet = Dressable & { readonly species: number; readonly brain?: { pushEvent(event: number, about: Sprite, by: typeof CURSOR): void } | null };
const petOf = (s: Sprite): DressablePet => s.pet as unknown as DressablePet;
const kitFor = (t: ToySprite): Kit => kitOf(t.toy)!;

function giveNature(run: ToyRun, code: ToyCode, t: ToySprite): void {
  const dice = diceOf(run, t, 'nature');
  for (const [attr, base, spread] of kitFor(t).asToy.adj) code.setAdj(t, attr, spread === null ? base : base + dice.int(spread));
}

/** After it was made as a toy: it is clothing (`clot`: so everybody can tell). */
function becomeClothing(run: ToyRun, code: ToyCode, t: ToySprite): void {
  code.setAdj(t, Attr.type, 1);
  code.setAdj(t, 21, 15);
  t.vars.clot = {};
}

/** The pet it was let go over puts it on. */
function dropOnPet(run: ToyRun, code: ToyCode, t: ToySprite): boolean {
  if (run.name !== CLOSET) return false;
  const at: Point = middle(t.rect), theCase = run.case?.s, kit = kitFor(t);
  const all = collect(areaHost(run as never), new Match(), F_ALL, run as never), behindCase = (pet: Sprite): boolean => !!theCase && contains(theCase.rect, at) && all.lastIndexOf(theCase) > all.indexOf(pet);
  for (const s of collect(areaHost(run as never), new PetzMatch(), 0, run as never)) {
    const pet = petOf(s);
    if (!contains(s.rect, at) || behindCase(s) || !putOnNearest(pet, kit, kit.for(pet.species), at)) continue;
    run.event(s, ...PORTRAIT);
    takePortrait(pet as never);
    pet.brain?.pushEvent(Event.dressed, t, CURSOR);
    code.foley(run, t, Sound.putDown, -1);
    code.setShouldIBeDeleted(run, t);
    return true;
  }
  return false;
}

class FlatClothes extends Toy {
  static override HOLD_MAGIC = [128, 112];
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void { if (first) giveNature(run, this, t); }
  initToyAfter(run: ToyRun, t: ToySprite): void { becomeClothing(run, this, t); }
}
// (the hand's part of a toy is no method that could be overridden: hand.ts)
Object.assign(FlatClothes.prototype, {
  runClicksDropped(this: Toy, run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (!dropOnPet(run, this, t)) toyRunClicksDropped(run, this, t, dropped, resting);
  },
});

/** How some lie, and are held: tipped and turned, in 256ths. */
const TURNED: Readonly<Record<string, readonly [tilt: number, turn: number]>> = {
  'Black Cap': [0, 32], 'White Fedora': [0, 32], 'Blue Baseball Cap': [0, -32], 'Pink Bow': [24, 0], 'Wedding Veil': [-16, -16],
};

class ClothesWithBody extends BodyToy {
  static override LNZ = 'CLOTHES';
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void { if (first) giveNature(run, this, t); }
  initToyAfter(run: ToyRun, t: ToySprite): void {
    becomeClothing(run, this, t);
    this.initLnzAndScp(run, t);
    const kit = kitFor(t), [garment] = ofDog(kit), { drawer } = t.ballz!, outfit = Outfit.of(drawer!.L);
    if (!garment) return;
    outfit.addTo(garment, labelOf(kit, garment), null);
    outfit.putOnAll(drawer!);
  }
  override getGrabbedX(_run: ToyRun, t: ToySprite): number { return TURNED[t.toy]?.[0] ?? 0; }
  override getGrabbedY(_run: ToyRun, t: ToySprite): number { return TURNED[t.toy]?.[1] ?? 0; }
  override getRestingX(run: ToyRun, t: ToySprite): number { return this.getGrabbedX(run, t); }
  override getRestingY(run: ToyRun, t: ToySprite): number { return this.getGrabbedY(run, t); }
  override getFreeBallToAttachTo(): [ball: number, angle: number] { return [0, 0]; }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (!dropOnPet(run, this, t)) super.runClicksDropped(run, t, dropped, resting);
  }
}

/** The code of a garment, which has to be loaded. */
export const garmentToy = (name: string): typeof FlatClothes | typeof ClothesWithBody => (kitOf(name)!.asToy.kind === 'More' ? ClothesWithBody : FlatClothes);

/** The hand takes off what is on that ball of the pet, and holds it. */
export function takeOffByHand(run: ToyRun, pet: DressablePet & { readonly s: Sprite }, ball: number): ToySprite | null {
  const label = takeOffAt(pet, ball);
  if (!label) return null;
  run.event(pet.s, ...PORTRAIT);
  takePortrait(pet as never);
  const t = run.dllNew(nameIn(label.dll));
  pet.brain?.pushEvent(Event.undressed, t, CURSOR);
  run.initToy(t, true);
  setGrabbing(run, t, CURSOR);
  run.beh[t.id]!.foley(run, t, Sound.pickedUp, -1);
  run.moveToArea(t);
  return t;
}
