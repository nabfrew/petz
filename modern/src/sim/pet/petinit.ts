// How a pet is made (petinit.js in the faithful version): a new one of a breed, one from its file, or one that
// is born (born.js builds on NewPet). The sprite calls NewPet at certain moments while it comes into being.
import { isOn } from '@/core/fixes';
import { dressDescribed, dressSaved } from '../clothes/labels';
import { draws, fixesOf, type HasSession } from '../context';
import type { BreedLibrary } from '../family/breed-library';
import { checkUp, note } from '../family/medical';
import { drawLot } from '../family/new-pet';
import { looksFile } from '../looks/breeds';
import type { Choices } from '../looks/variants';
import { Attr } from '../mind/words';
import { trickRow } from './breedinit';
import { PetzInfo, personalityFromSaved, petzinfoFromSaved } from './pet-record';
import { makePersonality } from './personality';

type PortRandom = HasSession & { rand(): number };

/** How long ago a pet that is new was "saved": so long that everything about it is settled anew. */
export const PORT_EPOCH_MINUTES = 15_000_000;

/** In seconds: the session's clock, or that of a scene by itself. */
export const timeNow = (run: any): number => ((run.session ?? run).now || 0) + Math.trunc((run.tick * (run.session?.frameMs ?? 30)) / 1000);

/** What is settled by chance about a new pet. `force`: its looks are for females, or males, only. `asDog`: born.js says no of every newborn (OB-411). */
export function initNewPetSprite(rng: PortRandom, pi: PetzInfo, module: string, asDog: boolean, females: number, force: readonly unknown[]): void {
  const isDog = asDog || (isOn(fixesOf(rng), 'OB-411') && module.startsWith('Dogz/'));
  const lot = drawLot(module, { isDog, females }, draws(rng, 'new pets'));
  Object.assign(pi, { newDay: 0, slights: lot.slights, unplayedStep: 10, unfedStep: 10, scoldedStep: 1, playedStep: 10, sulksAt: lot.sulksAt, unplayedBelow: 101, unfedBelow: 101, leavesAt: lot.leavesAt, f2C: 0, tricks: lot.tricks.map(trickRow),
    female: lot.female ? 1 : 0, neutered: 0, registration: lot.registration, loveGrewAt: 0, loveShrankAt: 0, f5BBC8: 0, matchmakerNumber: 0 });
  if (pi.dependent) return;
  if (force[0]) pi.female = 1;
  if (force[1]) pi.female = 0;
}

/** Its number for the matchmaker: the registration, and what counts for a match in the digits before it. */
export function computeMatchmakerId(b: any): number {
  const pi: PetzInfo = b.petzinfo;
  return (pi.registration % 1_000_000 + (b.getAdjValue(Attr.species) === 1 ? 1_000_000 : 0) + (b.getIsAtBreedableAge() ? 10_000_000 : 0)
    + (b.amILoyalToSomeoneElse(b.sprite) ? 100_000_000 : 0) + (b.amIFertileOf(b.sprite) && !pi.litterGenes ? 1_000_000_000 : 0)) | 0;
}

export function vetRecord(b: any, what: string, value: number, pause: number): void {
  if (b.petzinfo.vet) note(b.petzinfo.vet, what, value, b.timeNow(), pause);
}
export const recordBiorhythms = (b: any, now: number, dayOf: (time: number) => number): void => checkUp(b.petzinfo.vet, b.bio.map((need: any) => need.val), now, dayOf);

interface Options {
  /** One of the residents of the scenes. */
  host?: boolean;
  lnzSeed?: number;
  /** 'lnz': its coat is what it looks like, not what its breed does. */
  fur?: false | 'lnz' | number[];
  /** Its record, for a pet that is not new. */
  loaded?: any;
}

export class NewPet {
  readonly host!: boolean;
  readonly lnzSeed!: number;
  readonly fur!: false | 'lnz' | number[];
  loaded: any;
  readonly pi = new PetzInfo();
  hairballs = 0;
  /** A place on the floor. */
  haul: [x: number, y: number] | null = null;
  /** The number its variants come from: as the drawing is told, then for good. */
  coat: number | null = null;
  seed: number | null = null;
  /** Who it is, and its breed's number. */
  li: any = null;
  cls = 0xfffe;

  constructor(readonly breed: string, readonly femalePct: number, { host = false, lnzSeed = 0, fur = false, loaded = null }: Options = {}) {
    Object.assign(this, { host, lnzSeed, fur, loaded });
  }

  /** 0: it has none yet. */
  private firstSeed(): number { return this.loaded === null ? this.lnzSeed : this.loaded.pod.f4c; }

  coatSeed(run: any): number {
    const known = this.firstSeed();
    if (known !== 0) this.coat = known;
    else this.coat = 1 + draws(run, 'new pets').int(0x7fff);
    return this.coat!;
  }

  /** Its variants, as its file says them; null: those of the number, as for a pet that was not saved with its looks. */
  coatChoices(run: any): Choices | null {
    const library: BreedLibrary | null | undefined = run.session?.geneticsLib;
    return this.loaded === null ? null : library?.choices({ module: this.breed, number: this.coat! }) ?? null;
  }

  beforeScriptSprite(pet: any): void {
    const chance = draws(pet.run, 'new pets');
    this.hairballs = chance.percent(5) ? 1 : 0;
  }

  afterScriptSprite(pet: any): void {
    const { run } = pet, chance = draws(run, 'new pets'), [left, top, right, bottom] = run.playpen;
    this.haul = [chance.int(right - left - 100) + left + 50, chance.int(bottom - top - 100) + top + 50];
    this.seed = this.coat;
    if (this.loaded === null) dressDescribed(pet);
    else dressSaved(pet, this.loaded.clothes);
  }

  afterLoadScripts(pet: any): void {
    const { run } = pet, { pi } = this, { forceToFemale, forceToMale } = pet.xb.L;
    if (this.loaded !== null) { petzinfoFromSaved(pi, this.loaded); return; }
    initNewPetSprite(run.rng, pi, this.breed, pet.species !== 1, this.femalePct, [forceToFemale, forceToMale]);
    pi.lastPlayed = pi.unplayedAt = pi.unfedAt = timeNow(run);
    pi.lastFed = pi.lastStrike = pi.aloneSince = pi.savedAt = 0;
    pi.coat = this.seed!;
  }

  initPersonality(b: any, breed: string): void {
    const { loaded } = this;
    b.personality = loaded === null ? this.newPersonality(b, breed) : personalityFromSaved(loaded);
    b.PORT_SAVED_BIO = loaded === null ? {} : Object.fromEntries(loaded.pod.biorhythms.map((need: number, i: number) => [i, need]));
    if (loaded !== null) b.PORT_SAVED_BRAINS = loaded.brains ?? null;
    b.PORT_MINUTES_SINCE_SAVE = loaded === null || loaded.pod.flag_04 ? PORT_EPOCH_MINUTES : (timeNow(b.pet.run) - loaded.pod.time_saved) / 60;
  }

  private newPersonality(b: any, breed: string) {
    const { run } = b.pet, hasLooks = b.pet.isCatz || b.pet.isDogz;                        // (the Bunny and the Pig pass none on)
    const coat = !hasLooks || !this.fur ? null : this.fur === 'lnz' ? b.pet.xb.L.fur?.traits.map((t: any) => t.baseBall ?? -1) ?? null : this.fur;
    return makePersonality(breed, b.adjSpecies === 1, null, coat, run.rng, hasLooks ? this.looksOf(run, breed) : null);
  }

  /** The breed's looks with its own number. */
  private looksOf(run: any, module: string) {
    const library: BreedLibrary | undefined = run.session?.geneticsLib, entry = run.session?.downloads.petz.find((d: any) => d.module === module), file = looksFile(module);
    if (!library || !entry || file === null || this.fur !== false) return null;
    return { classid: entry.id as number, seed: this.seed!, L: library.looks(library.forGenes(file), this.seed!), pal: library.palette };
  }

  finish(b: any): void {
    const { pi } = this, now = timeNow(b.pet.run);
    b.hairballs = this.hairballs;
    b.hoardAt = this.haul;
    if (this.loaded === null) pi.commentTime = now;
    pi.loveShrankAt = pi.loveGrewAt = now;
    b.petzinfo = pi;
    b.newpet = this;
    pi.matchmakerNumber = computeMatchmakerId(b);
  }
}
