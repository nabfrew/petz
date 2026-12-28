// What a pet can find out about the things around it: which there are, what each is like, who has what.
import { partsOf, type HasParts } from '../draw/region';
import type { Brain } from './brain';
import {
  CURSOR, Match, MiceMatch, M_ALL, PetzMatch, areaHost, attributeOf, collect, cursorPoint, drawPoint, getAllToys, getDistanceToSprite, getOtherPetSprites,
  getSpriteHoldingSprite, getWhatThisSpriteIsHolding, isBasketLike, isMouse, isPet, isRooted, isShelfHere, isShelfMinimized, isSprite, isSpriteInContainer,
  isSpriteInStrongContainer, isToy, myGet1AlpoByAdj, type Rect, type Run, type Sprite, type Thing,
} from './sprites';
import { otherPet } from './find-toys';

/** The parts of the scene that mean something; a pig can add to them. */
const PARTS = new WeakMap<Run, { sc: unknown; parts: Record<number, Rect[]> }>();
function partsOfScene(run: Run): Record<number, Rect[]> {
  let known = PARTS.get(run);
  if (known?.sc !== run.sc) PARTS.set(run, known = { sc: run.sc, parts: partsOf(run.sc as HasParts) });
  return known!.parts;
}
const copied = (rects: Rect[] | undefined): Rect[] => (rects ?? []).map((r) => [...r]);

/** Out in the open in the scene. */
const inScene = (b: Brain, match: Match, flags = 0): Sprite[] => collect(areaHost(b.pet.run), match, flags, b.pet.run);

export const METHODS = {
  // ---- which there are
  otherPets() { return inScene(this, new PetzMatch(M_ALL)); },
  getOtherPetSprites(species: number) { return getOtherPetSprites(this, [], species)[1]; },
  getOtherSuitablePet() { return otherPet(this); },
  miceInArea() { return inScene(this, new MiceMatch(M_ALL)); },
  areaCollectHosts(match: Match, flags: number) { return inScene(this, match, flags); },
  getAllToys(where: Thing, everywhere = false, loose = false, out: Sprite[] | null = null) { return getAllToys(this, everywhere, where, out ?? [], loose, false); },
  myGet1AlpoByAdj(everywhere: unknown, where: Thing, ...terms: (number | number[])[]) { return myGet1AlpoByAdj(this, everywhere, where || null, ...terms); },
  getAdjRegion(region: number) { return copied(partsOfScene(this.pet.run)[region]); },
  copyAdjRegion(from: number, to: number) { const parts = partsOfScene(this.pet.run); parts[to] = copied(parts[from]); },

  // ---- what each is like
  getAdjValue(attr: number) { return attributeOf(this.sprite, attr); },
  getAdjValueOf(thing: Thing, attr: number) { return attributeOf(thing, attr); },
  getIsCatz() { return !!(this.pet.isCatz ?? this.adjSpecies === 0); },
  getIsDogz() { return !!(this.pet.isDogz ?? this.adjSpecies === 1); },
  getIsPetzOf(thing: Thing) { return isPet(thing); },
  isThisAMouse(thing: Thing) { return isMouse(thing); },
  isBasketLikeOf(thing: Thing) { return isBasketLike(thing); },
  getRootedOf(thing: Thing) { return isRooted(thing); },
  /** It plays a love song. */
  getLoveOf(thing: Thing) { return isToy(thing) && !!this.pet.run.beh[thing.id]?.getLove?.(this.pet.run, thing); },
  spriteState(thing: Thing) { return isMouse(thing) ? thing.state ?? 0 : isPet(thing) ? thing.pet.brain?.sm.cur ?? 0 : 0; },

  // ---- where they are, and who has them
  getDrawPointOf(thing: Thing) { return isSprite(thing) ? drawPoint(thing) : thing === CURSOR ? cursorPoint(this) : [0, 0]; },
  getDrawRect() { return [...this.pet.s.rect]; },
  getDistanceToSprite1(thing: Thing) { return getDistanceToSprite(this, thing); },
  getGrabbingOf(thing: Thing) {
    if (!isSprite(thing)) return null;
    if (thing === this.userGrabSprite) return this.cursorSprite;
    return (isPet(thing) ? thing.pet.brain?.getGrabbing() : thing.vars?.holder) ?? null;
  },
  getWhatThisSpriteIsHolding1(thing: Thing) { return getWhatThisSpriteIsHolding(this, thing); },
  getSpriteHoldingSprite1(thing: Thing) { return getSpriteHoldingSprite(this, thing); },
  isSpriteInContainer1(thing: Thing) { return isSpriteInContainer(this, thing); },
  isSpriteInStrongContainer1(thing: Thing) { return isSpriteInStrongContainer(this, thing); },
  isShelfHere() { return isShelfHere(this); },
  isShelfMinimized() { return isShelfMinimized(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;
