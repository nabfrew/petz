// The residents of the far places from one visit to the next (OB-281). Of each is kept what is kept of any pet, in the form
// of a pet's file (pet-file.ts), under the names the original has for it. What it looks like and wears is not in it: that
// is the scene's.
import type { BreedLibrary } from '../family/breed-library';
import { makeLoadinfo, type Breed } from '../family/identity';
import type { Rgb } from '../draw/colours';
import type { Personality } from '../mind/character';
import type { AssociationMatrix } from '../mind/memory';
import { identKey } from '../pet/pet-ids';
import { personalityFromSaved, petzinfoFromSaved, toPetzinfo } from '../pet/pet-record';
import { NewPet } from '../pet/petinit';
import type { Registry } from '../toys/types';
import { hex } from './bytes';
import { moduleOfLabel, noPaint, readPetFile, writePetFile, type PetRecord } from './pet-file';
import { makeSound } from './soundness';

export interface HostKeeping {
  readonly reg: Registry; readonly geneticsLib: BreedLibrary; readonly pal: readonly Rgb[];
  readonly shl: { readonly saves?: unknown; readonly fullGame?: unknown };
  timeNow(): number;
}
/** Who it is, and all that was kept of it. */
export interface KnownHost { readonly guid: Uint8Array; readonly record: PetRecord }

const isNobody = (guid: Uint8Array): boolean => guid.every((n) => n === 0);

/** `b`: the resident, as it is now. */
export function keepHost(game: HostKeeping, key: string, breed: Breed, guid: Uint8Array, b: unknown): void {
  if (!game.shl.saves || !game.shl.fullGame) return;
  const p: PetRecord = toPetzinfo(b), petzinfo: PetRecord = { ...p, pod: Object.assign({ ...p.pod }, { f4c: 0, colors: noPaint() }), looks: { number: 0 }, clothes: [], pregnancy: null, dependent_pet: null };
  const file = writePetFile({ loadinfo: { ...makeLoadinfo(breed, 0), guid }, petzinfo, thumbs: [] }, game.geneticsLib, game.pal);
  game.reg.set(key, JSON.parse(new TextDecoder().decode(file)));
}

/** null: it has not been met yet, or what was kept cannot be read. Then somebody new lives there. */
export function knownHost(game: HostKeeping, key: string, breed: Breed): KnownHost | null {
  try {
    const kept = game.reg.get<unknown>(key, null);
    if (!kept) return null;
    const { loadinfo, petzinfo } = readPetFile(new TextEncoder().encode(JSON.stringify(kept)), game.geneticsLib, game.pal);
    if (moduleOfLabel(loadinfo) !== breed.module || loadinfo.guid.length !== 16 || isNobody(loadinfo.guid)) return null;
    const known = { guid: loadinfo.guid, record: makeSound({ ...petzinfo, pregnancy: null, dependent_pet: null, dependent: 0 }, !!breed.dog, game.timeNow()) };
    personalityFromSaved(known.record);                    // (that it can be made of it is better known now)
    return known;
  } catch { return null; }
}

/** So many pets it remembers. */
export const PETS_KNOWN = 50;
/** Of more pets than that, those it has not had to do with for longest are strangers again; as with a pet that is gone for good, it keeps what it learnt with them. */
export function forgetLongAgo(m: AssociationMatrix, own: Uint8Array): void {
  const guidOf = (who: string): Uint8Array => identKey(who)[0], me = hex(own);
  const last = (places: readonly number[]): number => Math.max(0, ...places.map((i) => m.stamps[i]!));
  const pets = m.spriteKeys.filter(([who]) => { const guid = guidOf(who); return !isNobody(guid) && hex(guid) !== me; }).sort(([, a], [, b]) => last(b) - last(a));
  for (const [who] of pets.slice(PETS_KNOWN)) m.deleteSpriteKey(who, true);
  const known = new Set(m.spriteKeys.map(([who]) => hex(guidOf(who))));
  m.affinities = m.affinities?.filter(({ guid }) => known.has(hex(guid)));
  // what belongs to nobody any more goes
  const used = [...new Set(m.spriteKeys.flatMap(([, places]) => places))].sort((a, b) => a - b), placeOf = new Map(used.map((old, i) => [old, i]));
  for (const key of [...m.spriteKeys, ...m.goalKeys]) key[1] = key[1].flatMap((old) => placeOf.get(old) ?? []);
  m.values = used.map((old) => m.values[old]!);
  m.stamps = used.map((old) => m.stamps[old]!);
}

/** It comes back: as new in body and needs as it always was, but who it was, with its character and all it remembers. */
export class ReturningHost extends NewPet {
  constructor(breed: string, females: number, private readonly known: KnownHost) { super(breed, females, { host: true, fur: 'lnz' }); }

  override afterLoadScripts(pet: any): void {
    super.afterLoadScripts(pet);
    const { pi } = this, { coat, female } = pi;
    petzinfoFromSaved(pi, this.known.record);
    Object.assign(pi, { coat, female, saved: null });
  }
  override initPersonality(b: any, breed: string): void {
    super.initPersonality(b, breed);
    const its: Personality = b.personality = personalityFromSaved(this.known.record);
    forgetLongAgo(its.matrix, this.known.guid);
  }
}
