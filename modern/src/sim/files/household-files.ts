// The player's pets and their files: which there are, how each is written down and read again, and what happens to them
// meanwhile, neglect and running away included. The names are those of the faithful version's petmodule.js.
//
// An entry of `adopted` has all that the file has (`petzinfo`), and while the pet is out the pet itself (`brain`),
// which then knows better.
import { getIcon, itemData } from '../session/pet-pictures';
import { isOn } from '@/core/fixes';
import { missedDay, type Neglect } from '@/core/neglect';
import { readLabels } from '../clothes/labels';
import type { Label } from '../clothes/outfit';
import type { BreedLibrary } from '../family/breed-library';
import { breedLnz, cstr, makeLoadinfo, pad, padName, strcpy } from '../family/identity';
import { asOnce, letters } from '../family/letters';
import { portraitOf, takePortrait } from '../draw/portrait';
import type { Rgb } from '../draw/colours';
import { savePaint } from '../draw/paint';
import { Age, Need } from '../mind/words';
import { ancestryOf, breedingHooks } from '../pet/breeding';
import { identHash } from '../pet/pet-ids';
import { dependentHooks, toPetzinfo } from '../pet/pet-record';
import { recordBiorhythms } from '../pet/petinit';
import type { Game } from '../session/game';
import type { Entry, Pet } from '../session/pets';
import { latin1 } from './bytes';
import { readOriginal } from './from-original';
import { writeLeft, type How } from './left-pets';
import { readLoadinfo, readPet, type Ancestry, type Loadinfo } from './original-file';
import { clothesInPetFile, isOurs, readPetFile, writePetFile, type PetFile, type PetRecord } from './pet-file';

export const BIO_AGE = Need.age;
const DAY = 86_400;
const NO_ID = -1, FIRST_ID = 3000, LAST_ID = 3999;
const PUREBRED = 1;
/** Texts of the game. */
const MIXED_BREED = 7173;

type Breed = { id: number; module: string; breed: string; display: string; dog: number };
type Household = Game;

const days = (seconds: number): number => Math.trunc(seconds / DAY);
const isNothing = (guid: Uint8Array): boolean => guid.every((b) => b === 0);
const isSame = (a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

// ---------------------------------------------------------------- what is known of an entry

export const adoptedIndex = ({ adopted }: Pick<Household, 'adopted'>, id: number): number => adopted.findIndex((e) => e.id === id);
/** The pet, if it is out. */
export const live = (e: Entry): Pet | null => (e.brain && !e.brain.freed ? e.brain : null);
const podOf = (e: Entry): PetRecord['pod'] => e.petzinfo.pod;
const need = (e: Entry, which: Need): number => live(e)?.bio[which].val ?? podOf(e).biorhythms[which]!;
function setNeed(e: Entry, which: Need, value: number): void {
  const b = live(e);
  if (b) b.bio[which].setVal(value); else podOf(e).biorhythms[which] = Math.max(0, Math.min(100, value));
}
/** Is it a baby that goes with its mother? */
export const isDependent = (e: Entry): boolean => { const b = live(e); return !!(b ? b.petzinfo.dependent : e.petzinfo.dependent); };
const hasBaby = (e: Entry): boolean => { const b = live(e); return ((b ? b.petzinfo.baby : e.petzinfo.dependent_pet) ?? null) !== null; };
const isExpecting = (e: Entry): boolean => { const b = live(e); return !!(b ? b.petzinfo.litterGenes : e.petzinfo.pregnancy); };

/** Its breed, or that it is a mixed one. */
export function getBreedText(ob: Household, e: Entry): string {
  const b = live(e) ?? (e.petzinfo ? null : ob.allPets().find((q) => q.petId === e.id && !q.freed) ?? null);
  if (!b && !e.petzinfo) return e.display;
  return (b ? ancestryOf(b) : e.petzinfo.ancestry).flags & PUREBRED ? e.display : ob.petzString(MIXED_BREED);
}

/** Has it had enough? Mothers with a baby stay all the same, and forgive. */
export function getIsRunaway(e: Entry): boolean {
  const leavesAt: number = live(e)?.petzinfo.leavesAt ?? podOf(e).runaway_limit;
  if (leavesAt > need(e, Need.neglect)) return false;
  if (!isDependent(e) && !hasBaby(e)) return true;
  setNeed(e, Need.neglect, 0);
  return false;
}

/** How many there are, for the original's screen saver: without babies, their mothers, and those who expect some. */
export function setNumAdoptedPetz(ob: Household): number {
  const known = ob.adopted.filter((e) => e.petzinfo), n = ob.adopted.length - 2 * known.filter(isDependent).length - known.filter(isExpecting).length;
  ob.ssv.couldAdopt = Math.max(n, 0);
  ob.reg.set('SSV Num Adopted', ob.ssv.couldAdopt);
  return ob.ssv.couldAdopt;
}

/** All is forgotten, by those that are out and those in the case: nobody sulks any more, and nobody runs away. */
function forgetNeglect(ob: Household): void {
  for (const b of ob.allPets()) b.bio[Need.neglect].setVal(0);       // (one that is only just being named too)
  for (const e of ob.adopted) {
    if (!e.petzinfo) continue;
    setNeed(e, Need.neglect, 0);
    podOf(e).biorhythms[Need.neglect] = 0;
  }
}
/** The player's choice, from this moment on. When neglect is turned on again, the days it was off do not count: as if all had been played with and fed today. */
export function setNeglect(ob: Household, mode: Neglect): void {
  const wasOff = ob.neglect === 'off';
  ob.neglect = mode;
  if (mode === 'off') forgetNeglect(ob);
  else if (wasOff) {
    const now = ob.timeNow();
    for (const e of ob.adopted) {
      if (!e.petzinfo) continue;
      Object.assign(podOf(e), { time_30: now, time_38: now });
      Object.assign(live(e)?.petzinfo ?? {}, { lastPlayed: now, lastFed: now });
    }
  }
}

/** What decides who comes to the door by itself (keeping/calling-pets.ts). */
export function refreshEntries(ob: Household): void {
  const now = ob.timeNow();
  for (const e of ob.adopted) {
    if (!e.petzinfo) continue;
    const b = live(e);
    Object.assign(e, { days_since_out: days(now - (b ? b.petzinfo.aloneSince : podOf(e).time_44)), bio7: need(e, Need.neglect), sulksAt: b ? b.petzinfo.sulksAt : podOf(e).neglect_limit, runaway: getIsRunaway(e),
      dependent: isDependent(e), withYoung: isExpecting(e) || hasBaby(e) });
  }
}

export function adoptedEntry(ob: Household, b: Pet): Entry {
  const li: Loadinfo = b.loadinfo;
  return b.entry = { id: b.petId, species: li.load_type, module: b.module, lnz: b.lnz, name: cstr(li.name), display: b.display, labelFlags: li.flags, loadinfo: li, petzinfo: petzinfoOf(ob, b), brain: b, thumb: b.pet?.headShot ?? null };
}

// ---------------------------------------------------------------- writing

/** All that is known of a pet that is out. */
export function petzinfoOf(_ob: unknown, b: Pet): PetRecord {
  const p: PetRecord = { ...toPetzinfo(b), ancestry: { ...ancestryOf(b) } };
  return (b.adoptText ?? null) === null ? p : { ...p, text: letters(b.adoptText) };
}
dependentHooks.petzinfoOf = (b) => petzinfoOf(null, b);
breedingHooks.savePetToDisk = (ob, b) => { savePetToDisk(ob, b); };

/** The entry learns how the pet is by now, its paint too. */
export function savePetzInfo(ob: Household, b: Pet): void {
  const id: number | null | undefined = b.petId, entry = ob.adopted[adoptedIndex(ob, id ?? NO_ID)];
  if ((id ?? NO_ID) < FIRST_ID || id! > LAST_ID || b.noSave || !entry) return;
  b.petzinfo.savedAt = ob.timeNow();
  const p = petzinfoOf(ob, b);
  entry.petzinfo = b.pet?.drawer ? { ...p, pod: { ...p.pod, colors: savePaint(b.pet.drawer) } } : p;
}

const babyEntry = (ob: Household, { ancestry: { guid } }: PetRecord): Entry | null => ob.adopted.find((e) => e.petzinfo?.dependent && isSame(e.loadinfo.guid, guid)) ?? null;
const paletteOf = ({ pal }: Pick<Household, 'pal'>): readonly Rgb[] => pal;

function writeEntry(ob: Household, e: Entry): void {
  let petzinfo: PetRecord = e.petzinfo;
  const baby = petzinfo.dependent_pet ? babyEntry(ob, petzinfo.dependent_pet) : null, thumbs: Uint8Array[] = e.thumb ? [e.thumb] : [];
  if (e.thumb && baby?.thumb) thumbs.push(baby.thumb);
  if (baby && !live(e)) { const b = live(baby); petzinfo = { ...petzinfo, dependent_pet: b ? petzinfoOf(ob, b) : baby.petzinfo }; }
  ob.store.set(`${e.name}.pet`, writePetFile({ loadinfo: e.loadinfo, petzinfo, thumbs }, ob.geneticsLib, paletteOf(ob)));
}

/** `isOut`: how it is now has to be asked for first. */
export function saveAnAdoptedPet(ob: any, e: Entry, isOut: boolean): boolean {
  if (isOut) { const b = (ob as Household).allPets().filter((p) => p.petId === e.id && !p.deleted).at(-1); if (b) savePetzInfo(ob, b); }
  const b = live(e);
  if (b?.petzinfo && e.petzinfo) { const p = petzinfoOf(ob, b); e.petzinfo = { ...p, pod: { ...p.pod, colors: podOf(e).colors } }; }
  if (podOf(e).u9bc === 0) {
    podOf(e).u9bc = ob.qpc();
    if (b) b.petzinfo.stamp = podOf(e).u9bc;
  }
  writeEntry(ob, e);
  return true;
}

function savePetToDisk(ob: Household, b: Pet): boolean {
  if (!ob.shl.saves || !ob.shl.fullGame || b.noSave) return false;
  const entry = ob.adopted[adoptedIndex(ob, b.petId)];
  return !!entry && saveAnAdoptedPet(ob, entry, true);
}

/** A pet goes: it is written down once more, with a new portrait. A baby is in its mother's file. */
export function petDestroyed(ob: Household, b: Pet): void {
  if (ob.shl.saves && ob.shl.fullGame && !b.noSave) {
    const isBaby = !!b.petzinfo?.dependent;
    if (!isBaby) { ob.events.push([ob.tick, b.pet.s.id, 'createHeadShot', [0xf3]]); takePortrait(b.pet); }
    savePetzInfo(ob, b);
    if (!isBaby) savePetToDisk(ob, b);
  }
  // (its name may stand somewhere)
  for (const host of [ob.run?.adpt, ob.case] as any[]) if (host && ob.run.area.includes(host.s)) host.s.xsDirty = host.s.xsWhole = true;
  b.freed = true;
}

/** Who is out comes out again next time. (The game itself asks keeping/pets-out.ts.) */
export function savePetsLeftOut(ob: Household): void {
  const { shl } = ob;
  if (shl.ending || !shl.fullGame || !shl.saves) return;
  const ids: number[] = ob.allPets().filter((b) => !b.freed && !b.deleted && !b.petzinfo?.dependent && !b.behindDoor && (b.petId ?? null) !== null).map((b) => b.petId);
  shl.petsOut = [...ids, 0, 0].slice(0, 2);
  ob.reg.set('Pets in Playpen', [...shl.petsOut]);
}

/** `except`: one that is just being made. */
export function updatePetsStuff(ob: any, except: Pet | null = null): boolean {
  const game = ob as Household;
  if (!game.shl.fullGame || !game.shl.saves) return false;
  const now = game.timeNow();
  const dayOf = (time: number): number => { const d: Date = game.localtime(time); return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / (1000 * DAY)); };
  for (const b of [...game.allPets()].reverse()) {
    if (b === except || b.freed || b.deleted || !b.petzinfo) continue;
    recordBiorhythms(b, now, dayOf);
    savePetzInfo(game, b);
  }
  for (const e of game.adopted) {
    if (!e.petzinfo) continue;
    const pod = podOf(e), b = live(e);
    for (const [last, seen, field] of [['time_30', 'time_34', 'unplayedAt'], ['time_38', 'time_3c', 'unfedAt']] as const) {
      if (days(now - pod[last]!) <= 0) continue;
      pod[seen] = now;
      if (b) b.petzinfo[field] = now;
    }
  }
  return true;
}

export function saveAdoptedPets(ob: Household): void {
  if (!updatePetsStuff(ob)) return;
  for (const b of ob.allPets()) if (!b.deleted && b.amIHostChar?.()) b.areaSetHostCharacterInfo();
  // a pet in the original's screen saver is a copy of the one at home
  for (const b of ob.allPets()) sharePet(ob, b);
  for (const e of ob.adopted) if (!e.petzinfo.dependent) saveAnAdoptedPet(ob, e, false);
}

/** What a copy has lived through counts for the pet at home. */
export function sharePet(ob: Household, b: Pet): void {
  const e: Entry | undefined = b.ssvEntry;
  if (!e?.petzinfo) return;
  const p = petzinfoOf(ob, b), { time_saved, colors } = podOf(e);
  e.petzinfo = { ...p, pod: { ...p.pod, time_saved: time_saved!, colors }, ancestry: e.petzinfo.ancestry };
}

export function quit(ob: Household): void {
  saveAdoptedPets(ob);
  for (const b of ob.allPets()) b.noSave = true;
  ob.ssv.saveGlobals(ob.reg);
}

// ---------------------------------------------------------------- reading

/** A pet's file, ours or one of the original's fourth game (which the faithful version wrote too, and so did this game once). Throws. */
export const readFile = (file: Uint8Array, library: BreedLibrary, palette: readonly Rgb[]): PetFile => (isOurs(file) ? readPetFile(file, library, palette) : readOriginal(file, library));
/** What is worn in it, for loading ahead. */
export const clothesIn = (file: Uint8Array): Label[] => {
  if (isOurs(file)) return clothesInPetFile(file);
  const { petzinfo } = readPet(file);
  return petzinfo ? readLabels(petzinfo.lnz.clothing_specs) : [];
};

/** Of the breeds that are installed the one a file names. */
export function breedOf<B extends { module: string }>(petz: readonly B[], { path }: Pick<Loadinfo, 'path'>): B | null {
  const file = cstr(path).replace(/\.[^.\\]*$/, '').replaceAll('\\', '/').replaceAll(' ', '_').toLowerCase();
  return petz.find((d) => file.endsWith(`/${d.module.toLowerCase()}`)) ?? null;
}
/** A pet whose breed is not installed is one of the household all the same; it cannot come out (module ''). */
const noBreed = (li: Loadinfo): Pick<Breed, 'dog' | 'module' | 'breed' | 'display'> => { const breed = cstr(li.breed); return { dog: li.load_type, module: '', breed, display: breed }; };

function entryOf(ob: Household, dl: Pick<Breed, 'dog' | 'module' | 'display'>, name: string, loadinfo: Loadinfo, petzinfo: unknown, thumbs: Uint8Array[]): Entry {
  return { id: loadinfo.session_id, species: dl.dog, module: dl.module, lnz: dl.module ? breedLnz(ob.manifest, dl.module) : null, name, display: dl.display, labelFlags: loadinfo.flags, loadinfo, petzinfo,
    brain: null, thumb: thumbs[0] ?? null, thumbs };
}

/** The baby that a mother's file has with her. */
export function dependentLoadEntry(ob: Household, e: Entry, portrait: Uint8Array | null = null): Entry {
  const baby: PetRecord = e.petzinfo.dependent_pet, { guid, ...tree } = baby.ancestry, name = cstr(tree.name), breed = cstr(tree.breed), petz: Breed[] = ob.downloads.petz;
  const known = petz.find((d) => d.breed === breed) ?? petz.find((d) => d.module === e.module), li: Loadinfo = { ...e.loadinfo, guid, session_id: NO_ID, name: padName(name, 256), breed: pad(breed, 256) };
  if (known) li.path = makeLoadinfo(known as never, 0).path;
  baby.dependent = 1;
  return { ...entryOf(ob, known ?? noBreed(li), name, li, baby, portrait ? [portrait] : []), id: NO_ID };
}

/** Only one of the days that a pet was not played with counts in what it expects and what the vet knows. */
function leaveOutDays(p: PetRecord, now: number): void {
  const away = days(now - p.pod.time_saved!);
  if (away <= 1) return;
  shiftTimes(p, (away - 1) * DAY);
}
function shiftTimes(p: PetRecord, by: number): void {
  for (const r of p.vet.records) r.times = r.times.map((t) => t + by);
  if (p.pregnancy?.conceived) p.pregnancy.conceived += by;
}

const TIMES = ['time_30', 'time_34', 'time_38', 'time_3c', 'time_40', 'time_44'] as const, NEVER = 0;
/** It was last out later than now, by a clock that was ahead: it is as if that was just now. Else nothing would count for it, no meal and no play, until the clock is there. (CH-34) */
function setClockBack(p: PetRecord, now: number): void {
  const { pod } = p, by = Math.min(0, now - pod.time_saved!);
  const shifted = (time: number): number => (time === NEVER ? NEVER : Math.max(1, Math.min(now, time + by)));
  for (const time of [...TIMES, 'time_saved'] as const) pod[time] = shifted(pod[time]!);
  p.time_5bbc0 = shifted(p.time_5bbc0);
  p.time_5bbc4 = shifted(p.time_5bbc4);
  p.associations.timestamps = p.associations.timestamps.map(shifted);
  for (const checkup of p.vet.biorhythms) checkup.time = shifted(checkup.time);
  for (const loves of [p.records_5bbcc, p.records_5bbd8, p.records_5bbe4]) for (const love of loves) love[1] = shifted(love[1]);
  if (by) shiftTimes(p, by);
  if (p.dependent_pet) setClockBack(p.dependent_pet, now);
}

/** Family trees in files of the faithful version's first days have holes. */
function repairFamily(name: string, li: Loadinfo | null, tree: Ancestry): void {
  if (isNothing(tree.guid)) tree.guid = identHash(`repair:${name}`);
  if (li) {
    if (isNothing(li.guid)) li.guid = tree.guid;
    if (!tree.breed.length) tree.breed = latin1(cstr(li.breed));
  }
  const parents = [tree.parent0, tree.parent1].filter((p) => p !== null);
  for (const p of parents) repairFamily(`${name}/${cstr(p.name)}`, null, p);
  if (tree.generations === 0 && !parents.length) tree.flags |= PUREBRED;
  tree.generations = Math.max(tree.generations, 1, ...parents.map((p) => p.generations + 1));
}

/** The files of a folder as the original's system lists them. */
export const fileOrder = (folder: ReadonlyMap<string, unknown>): string[] => [...folder.keys()].map((name) => [name.toUpperCase(), name] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, name]) => name);
const withoutEnding = (file: string): string => file.replace(/\.pet$/i, '');

type Trouble = 'other' | 'bad';
const DOGS_ONLY = 1, CATS_ONLY = 0;
/** The entry for a pet as it was read, which goes by this name from now on. */
export function entryFor(ob: Household, name: string, { loadinfo: li, petzinfo: p, thumbs }: PetFile): Entry {
  const dl = breedOf<Breed>(ob.downloads.petz, li) ?? noBreed(li);
  li.name = strcpy(li.name, name);
  p.ancestry = { ...p.ancestry, name: letters(name) };
  repairFamily(name, li, p.ancestry);
  if (isOn(ob.fixes, 'CH-34')) setClockBack(p, ob.timeNow());
  leaveOutDays(p, ob.timeNow());
  p.pod.flag_04 = 0;
  return entryOf(ob, dl, name, li, p, thumbs);
}
/** The entry of the baby that she looks after, if she has one. */
export function babyOf(ob: Household, e: Entry): Entry | null {
  if (!e.petzinfo.dependent_pet) return null;
  repairFamily(`${e.name}/baby`, null, e.petzinfo.dependent_pet.ancestry);
  return dependentLoadEntry(ob, e, e.thumbs[1] ?? null);
}

/** Is a pet of this kind (0 a cat, 1 a dog) of the game that is not installed? Each was sold on a CD of its own. */
export const isOfOtherGame = (product: number | undefined, kind: number | null): boolean => (product === DOGS_ONLY && kind === 0) || (product === CATS_ONLY && kind === 1);

/** The entry for a file; or why there is none: of the game that is not installed, damaged. */
export function loadPetFile(ob: any, file: string): [Entry, null] | [null, Trouble] {
  const game = ob as Household, data = game.store.get(file)!, only: number | undefined = game.shl.product;
  if (game.unusable?.has(file)) return [null, 'bad'];
  try {
    const kind = isOurs(data) ? null : readLoadinfo(data).load_type;
    if (isOfOtherGame(only, kind)) return [null, 'other'];
    return [entryFor(game, withoutEnding(file), readFile(data, game.geneticsLib, paletteOf(game))), null];
  } catch { return [null, 'bad']; }
}

/** What the player is told about it. A file that cannot be read goes out of the way, but is kept: or it would be told at every start. */
export function loadFault(ob: any, file: string, why: Trouble): Generator<unknown, unknown, any> | null {
  if (why === 'other') return null;
  const game = ob as Household;
  game.storeInvalid.set(file, game.store.get(file)!);
  game.store.delete(file);
  return game.warnErrMessageBox(9, 0x1597, 0x1598, [`\\${FOLDER}\\${file}`]);
}

/** Two pets of one identity (a file was copied): the later one gets another. */
function tellApart(ob: Household, e: Entry): void {
  const same = ob.adopted.find((x) => x.petzinfo && isSame(x.loadinfo.guid, e.loadinfo.guid));
  if (!same) return;
  const stamp = ob.qpc(), later = e.ftime < same.ftime ? same : e, guid = identHash(`fixup:${later.name}:${stamp}:${ob.adopted.length}`), p: PetRecord = later.petzinfo;
  later.loadinfo.guid = p.ancestry.guid = guid;
  p.pod.u9bc = stamp;
  if (p.dependent_pet?.ancestry.parent0) p.dependent_pet.ancestry.parent0.guid = guid;
}

function enter(ob: Household, file: string): void {
  const [e, why] = loadPetFile(ob, file);
  if (e === null) {
    const box = loadFault(ob, file, why!);
    if (box) ob.loadBoxes.push(box as never);
    return;
  }
  e.ftime = podOf(e).time_saved;
  const same = ob.adopted.find((x) => x.id === e.id && x.petzinfo);
  if (same) {
    const later = e.ftime < same.ftime ? same : e;
    later.id = later.loadinfo.session_id = NO_ID;
    podOf(later).u9bc = ob.qpc();
  }
  tellApart(ob, e);
  ob.adopted.push(e);
  const baby = babyOf(ob, e);
  if (!baby) return;
  baby.ftime = e.ftime;
  tellApart(ob, baby);
  ob.adopted.push(baby);
}

/** Of a parent that was renamed the trees of its young once kept what `asOnce` says. Where it is still one of the household, and has a name of which just that would have become, that is its name. */
function mendNames(ob: Household): void {
  const mend = (tree: Ancestry | null | undefined): void => {
    if (!tree) return;
    const e = ob.adopted.find((x) => x.petzinfo && isSame(x.loadinfo.guid, tree.guid)), was = cstr(tree.name);
    if (e && was !== e.name && was === asOnce(e.name)) tree.name = letters(e.name);
    mend(tree.parent0); mend(tree.parent1);
  };
  for (const { petzinfo: p } of ob.adopted) for (const tree of [p?.ancestry, p?.pregnancy?.ancestry]) { mend(tree?.parent0); mend(tree?.parent1); }
}

/** Growing up by itself, on a day the player is not there for all of it: so much a day. */
const OLDER = { young: 3, grown: 6 } as const;

export function loadAdoptedPets(ob: Household): void {
  for (const file of fileOrder(ob.store)) enter(ob, file);
  mendNames(ob);
  if (ob.neglect === 'off') forgetNeglect(ob);
  const now = ob.timeNow();
  for (const e of ob.adopted) {
    if (!e.petzinfo) continue;
    if (e.id === NO_ID) {
      e.id = e.loadinfo.session_id = ob.newSessionId(FIRST_ID);
      if (!e.petzinfo.dependent) saveAnAdoptedPet(ob, e, false);
    }
    const pod = podOf(e), minds = !e.petzinfo.dependent && !hasBaby(e);
    // neglect: a day on which nobody played with it, and one on which nobody fed it (once each, however long it was).
    // The days are noted in every mode.
    for (const [last, seen, most, step] of [['time_30', 'time_34', 'f20', 'f0c'], ['time_38', 'time_3c', 'f24', 'f10']] as const) {
      if (days(pod[seen]! - pod[last]!) <= 0 || days(now - pod[seen]!) <= 0 || need(e, Need.neglect) >= (pod[most] ?? 0)) continue;
      if (minds) setNeed(e, Need.neglect, need(e, Need.neglect) + missedDay(ob.neglect, pod[step]!));
      pod[last] = pod[seen]!;
    }
    pod.flag_04 = 0;
    if (ob.shl.newDay) {
      const age = need(e, Need.age);
      setNeed(e, Need.age, Math.min(100, age + (age <= Age.juvenile ? OLDER.young : OLDER.grown)));
      pod.flag_04 = 1;
    }
  }
}

// ---------------------------------------------------------------- who is there to be called, and who leaves

const PET_MENU = 9;
/** The menu of one of the case's two buttons. */
export function casePickPetz(ob: Household, theCase: any, place: number): void {
  theCase.pick = place;
  const out: number[] = ob.allPets().filter((b) => !b.freed).map((b) => b.petId);
  const items = ob.adopted.filter((e) => !isDependent(e)).map((e) => ({ id: e.id, text: `${e.name} the ${getBreedText(ob, e)}${hasBaby(e) ? ' and child' : ''}`, disabled: out.includes(e.id), icon: itemData(e), bmp: getIcon(ob, e),
    module: e.module, portrait: portraitOf(e) }));
  const button = theCase.buttons[place !== 0 ? 1 : 0];
  ob.pushRequest(PET_MENU, { items, at: [button[2], button[1]] } as never);
}

/** What the folder of the pets is called; and what Windows says when a file is not there. */
const FOLDER = 'Adopted Petz', NO_FILE = '2 = The system cannot find the file specified.\r\n';
/** Capitals do not count in the names of files. */
export const nameAmong = (files: ReadonlyMap<string, unknown>, name: string): string | null => [...files.keys()].find((k) => k.toLowerCase() === name.toLowerCase()) ?? null;

/** Its file is kept with those of all that left. (session/bring-back.ts) */
function* moveOut(ob: Household, name: string, how: How, ...message: [error: number, caption: number, before: number]): Generator<unknown, boolean, any> {
  const file: string | null = nameAmong(ob.store, `${name}.pet`);
  if (file === null) {
    yield* ob.warnErrMessageBox(...message, [NO_FILE, name]);
    return false;
  }
  let as = `${name}.pet`;
  for (let n = 2; nameAmong(ob.left, as) !== null; n++) as = `${name}${n}.pet`;
  ob.left.set(as, writeLeft({ how, when: ob.timeNow(), pet: ob.store.get(file)! }));
  ob.store.delete(file);
  return true;
}

const Dialog = { ranAway: 180, giveBack: [161, 162] } as const;
/** Before a pet comes out: false, it has run away. */
export function* thisPetIsStillHere(ob: Household, id: number): Generator<unknown, boolean, any> {
  const at = adoptedIndex(ob, id), e = ob.adopted[at], { shl } = ob;
  if (!e || !getIsRunaway(e)) return true;
  if (shl.dialogsOpen === 0) {
    shl.dialogsOpen = 1;
    ob.dlg.skipFrames += 1;
    yield { kind: 'dialog', id: Dialog.ranAway, name: e.name, breed: getBreedText(ob, e) };
    shl.dialogsOpen -= 1;
  }
  if (!(yield* moveOut(ob, e.name, 'ranAway', 0x28, 0x1594, 0x1595))) return false;
  ob.adopted.splice(at, 1);
  setNumAdoptedPetz(ob);
  ob.events.push([ob.tick, null, 'SetNumAdoptedPetz', [ob.adopted.length]]);
  ob.events.push([ob.tick, null, 'voiceRebuildPetNames', []]);
  return false;
}

/** The player gives a pet back to the Adoption Center. */
export function* returnPet(ob: Household, at: number): Generator<unknown, void, any> {
  const e = ob.adopted[at], { shl, dlg } = ob, message = [0x15b4, 0x15b5] as const;
  if (isDependent(e)) return;
  for (const id of Dialog.giveBack) {
    shl.dialogsOpen += 1;
    dlg.skipFrames += 1;
    const yes: unknown = yield { kind: 'dialog', id, name: e.name, breed: getBreedText(ob, e) };
    shl.dialogsOpen -= 1;
    if (!yes) return;
  }
  if (ob.allPets().some((b) => b.petId === e.id && !b.freed)) {
    yield* ob.warnErrMessageBox(0x49, ...message, [e.name]);
    return;
  }
  if (!(yield* moveOut(ob, e.name, 'givenBack', 0x11, ...message))) return;
  // her baby goes with her (it comes after her in the list)
  const baby = hasBaby(e) ? ob.adopted.findIndex((x) => x.petzinfo && isDependent(x) && isSame(x.petzinfo.ancestry.parent0?.guid, e.loadinfo.guid)) : NO_ID;
  if (baby >= 0) ob.adopted.splice(baby, 1);
  ob.adopted.splice(at, 1);
  setNumAdoptedPetz(ob);
}
