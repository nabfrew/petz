// "Import ..." in the Petz menu: pets of other games become the player's own. The player chooses files; what kind of
// file each one is, it says itself, whichever item of the menu was used.
//
// Nothing that is in a file is trusted. A pet joins the household only after it has been read, put right (soundness.ts),
// written down in our form, read again, and been alive for a moment; until then nothing of the player's is touched.
import * as Files from '../files/household-files';
import { nameIn } from '../clothes/labels';
import type { Label } from '../clothes/outfit';
import { isOn } from '@/core/fixes';
import { draws, fixesOf } from '../context';
import { loadPaint, savePaint } from '../draw/paint';
import { paintingIn, takePortrait } from '../draw/portrait';
import { breedLnz, makeLoadinfo, newGuid, padName, stripUserName, NO_NAME } from '../family/identity';
import { kitsOfPets } from '../family/mixed-kits';
import { text } from '../files/bytes';
import { firstGameOf, readFirstGame, type Companions, type FirstGamePet } from '../files/first-games';
import { readOriginal, writeSafely } from '../files/from-original';
import { babyOf, entryFor } from '../files/household-files';
import { VERSION3, readLoadinfo, type OriginalPaint } from '../files/original-file';
import { moduleOfBreed, moduleOfLabel, noPaint, readPetFile, type PetFile } from '../files/pet-file';
import { petInPly } from '../files/ply-files';
import { isSecondGame, readSecondGame, secondGameBreed } from '../files/second-game';
import { makeSound } from '../files/soundness';
import { F_ALL, PetzMatch, areaHost, getHostList, type Sprite } from '../mind/sprites';
import { Need } from '../mind/words';
import { computeMatchmakerId } from '../pet/petinit';
import { deleteAtOnce } from '../scene/deleting';
import { isInGame } from '../stage/scene-file';
import type { Task } from './asking';
import type { Game } from './game';
import type { Entry, Pet } from './pets';
import { filled, textOf } from './words';

interface Chosen { name: string; bytes: Uint8Array }

/** The items of the menu, and what each says: whether pets are out, which files it wants, that this is none. */
interface Item { command: number; putAway: number; files: number; isNone: number; accept: string; title?: string }
const ITEMS: readonly Item[] = [
  { command: 20036, putAway: 7114, files: 7161, isNone: 7104, accept: '.ini,.lnz' },
  { command: 20037, putAway: 7115, files: 7162, isNone: 7105, accept: '.cat,.ini,.lnz' },
  { command: 20038, putAway: 7163, files: 7165, isNone: 7167, accept: '.pet' },
  { command: 20039, putAway: 7163, files: 7177, isNone: 7179, accept: '.pet,.ply', title: 'Petz 3 and Petz 4 Files' },
];
export const isImport = (command: number): boolean => ITEMS.some((item) => item.command === command);

const Text = { putAwayTitle: 7116, imported: 7100, dog: 7101, cat: 7102, trouble: 7103, noBreedFile: 7113, illegal: 7118, illegalTitle: 7119, unknownUser: 7170, wait: 7171, noBreed: 7174 } as const;
const Dialog = { found: 192, heOrShe: 171, nameTaken: 170, userName: 189 } as const;
const Answer = { female: 1207, unknown: 1208 } as const;
const CHOOSE_SEX = 0x3d, NAME_TITLE = 0x158b, SEX_TITLE = 0x1588, SORRY = 0x1589;
/** In `flags`: the original did not know yet whether it is a he or a she. */
const NOT_ASKED = 0xc00;
const FIRST_ID = 3000, LAST_ID = 3999;
const LONGEST_NAME = 100, LONGEST_USER = 255;
const FEMALE = 2;

const kindOf = (isDog: boolean): string => (isDog ? 'Dogz' : 'Catz');
/** A pet whose file cannot be used, and what the player is told. */
class Refused extends Error {
  constructor(readonly told: number, readonly about: readonly string[]) { super(`text ${told}`); }
}

export function* bringPets(game: Game, command: number): Task {
  const item = ITEMS.find((i) => i.command === command)!, { shl } = game;
  if (petsAreOut(game)) { yield* say(game, item.putAway, Text.putAwayTitle); return; }
  yield* askWhoPlays(game);
  shl.dialogsOpen += 1;
  const chosen: Chosen[] | null = yield { kind: 'files', title: item.title ?? textOf(game, item.files).split('@')[0], accept: item.accept };
  const more: Companions = new Map((chosen ?? []).map(({ name, bytes }) => [name.toLowerCase(), bytes]));
  const isCompanion = ({ name }: Chosen): boolean => /\.lnz$/i.test(name), files = (chosen ?? []).filter((file) => !isCompanion(file));
  for (const file of files.length ? files : chosen ?? []) {
    try {
      yield* bring(game, file, more, item);
    } catch (e) {
      // (whatever it was, the game goes on)
      const [told, about] = e instanceof Refused ? [e.told, e.about] : [item.isNone, [file.name]];
      yield* say(game, told, Text.trouble, ...about);
    }
  }
  shl.dialogsOpen -= 1;
}

function bring(game: Game, file: Chosen, more: Companions, item: Item): Task {
  // (from a page of the Petz Publisher: the pet in it is an ordinary file)
  const inPage = petInPly(file.bytes);
  if (inPage) return bringLater(game, { name: `${inPage.name}.pet`, bytes: inPage.pet });
  if (isSecondGame(file.bytes)) return bringSecond(game, file);
  if (file.bytes.length >= HEAD && readLoadinfo(file.bytes).version === VERSION3) return bringLater(game, file);
  if (firstGameOf(file.bytes)) return bringFirst(game, readFirstGame(file.bytes, more));
  throw new Refused(item.isNone, [file.name]);
}
/** So long is the head of a file of the third and the fourth game. */
const HEAD = 0x330;

// ---------------------------------------------------------------- what is asked and told

/** Pets that the player could put away. Those the Adoption Center offers are nobody's yet, and nothing gets rid of them but to leave. */
function petsAreOut(game: Game): boolean {
  const run = game.run.forMinds, found: Sprite[] = [], offered: readonly (Pet | null)[] = isOn(fixesOf({ session: game }), 'CH-06') ? game.run.adpt?.slots ?? [] : [];
  getHostList(areaHost(run), found, new PetzMatch(), F_ALL, run);
  return found.some((s) => !offered.includes(s.pet?.brain ?? null));
}

function* say(game: Game, words: number, title: number, ...about: string[]): Task {
  game.dlg.skipFrames += 1;
  yield { kind: 'message', caption: textOf(game, title), text: filled(textOf(game, words), ...about) };
}
function* ask(game: Game, id: number, more: object): Task {
  game.dlg.skipFrames += 1;
  return (yield { kind: 'dialog', id, ...more }) ?? null;
}

/** The pets get an owner. */
function* askWhoPlays(game: Game): Task {
  const { shl } = game;
  if ((shl.playerName && shl.playerName !== textOf(game, Text.unknownUser)) || shl.dialogsOpen) return;
  shl.dialogsOpen = 1;
  for (let user: string = shl.playerName; ;) {
    const answer: string | null = yield* ask(game, Dialog.userName, { user });
    if (answer === null) break;
    user = stripUserName(answer.slice(0, LONGEST_USER));
    if (user) { shl.playerName = user; break; }
    yield* game.warnErrMessageBox(NO_NAME, NAME_TITLE, SORRY);
  }
  shl.dialogsOpen -= 1;
}

/** null: it is not wanted after all. */
function* isFemale(game: Game, name: string, isDog: boolean): Generator<unknown, boolean | null, any> {
  for (;;) {
    const answer: number | null = yield* ask(game, Dialog.heOrShe, { name, what: kindOf(isDog) });
    if (answer === null) return null;
    if (answer) return answer === Answer.unknown ? draws({ session: game }, 'new pets').percent(50) : answer === Answer.female;
    yield* game.warnErrMessageBox(CHOOSE_SEX, SEX_TITLE, SORRY);
  }
}

/** What pets that are to be made need is loaded; they come at once then. */
function* loadAhead(game: Game, kits: readonly string[], worn: readonly Label[] = []): Task {
  const done: boolean = yield { kind: 'wait', text: textOf(game, Text.wait), until: game.loadAhead(kits, worn).then(() => true, () => false) };
  if (!done) throw new Error('what the pet looks like could not be loaded');
}

// ---------------------------------------------------------------- names

/** Without what a pet's name cannot have in it (it is a file's name too), and what cannot be seen. Any letters are right; some computers write "š" in a file's name as two. */
const legal = (name: string): string => [...name.normalize('NFC').replace(/[\\/:*?<>|"&\p{C}]/gu, '')].slice(0, LONGEST_NAME).join('').trim();
const isTaken = (game: Game, name: string): boolean => Files.nameAmong(game.store, `${name}.pet`) !== null || game.adopted.some((e) => e.name.toLowerCase() === name.toLowerCase());
function freeName(game: Game, name: string, second: number): string {
  let free = name;
  for (let n = second; isTaken(game, free); n++) free = `${name}${n}`;
  return free;
}
const withoutEnding = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');

// ---------------------------------------------------------------- the third game and the fourth

function* bringLater(game: Game, { name: file, bytes }: Chosen): Task {
  const head = readLoadinfo(bytes), breed = text(head.breed), isDog = head.load_type === 1;
  const named = moduleOfBreed(breed), module = moduleOfLabel(head) ?? (named?.startsWith(`${kindOf(isDog)}/`) ? named : null), dl = installed(game, module);
  if (!dl) throw new Refused(Text.noBreed, [file]);
  const pet = readOriginal(bytes, game.geneticsLib), { loadinfo: who, petzinfo: p } = pet;
  const { path, load_type } = makeLoadinfo(dl, 0);
  Object.assign(who, { path, load_type });
  const name = legal(withoutEnding(file)) || legal(text(head.name)) || dl.display;
  if (who.flags & NOT_ASKED) {
    const female = yield* isFemale(game, name, !!load_type);
    if (female === null) return;
    who.flags = (who.flags & ~NOT_ASKED) >>> 0;
    p.female = female ? 1 : 0;
    p.ancestry.flags = (p.ancestry.flags & ~FEMALE) | (female ? FEMALE : 0);
  } else if (!(yield* ask(game, Dialog.found, { name, what: kindOf(!!load_type) }))) return;
  makeSound(p, !!load_type, game.timeNow());
  for (const { name: its, petzinfo: { clothes } } of yield* join(game, pet, name, { isTried: true })) if (isOn(fixesOf({ session: game }), 'CH-36')) yield* tellOfUnseen(game, its, clothes);
}

// ---------------------------------------------------------------- the games before

function* bringSecond(game: Game, { name: file, bytes }: Chosen): Task {
  const old = readSecondGame(bytes), dl = installed(game, secondGameBreed(old.breed, old.isDog));
  if (!dl) throw new Refused(Text.noBreed, [file]);
  const name = legal(withoutEnding(file)) || dl.display, female = yield* isFemale(game, name, old.isDog);
  if (female === null) return;
  const pet = yield* newPet(game, { module: dl.module, name, female, coat: old.coat, needs: old.needs, paint: null });
  const { petzinfo: { pod } } = pet;
  Object.assign(pod, old.numbers, { block_50: withTricks(pod.block_50, old.tricks) });
  makeSound(pet.petzinfo, old.isDog, game.timeNow());
  yield* join(game, pet, name, { isTried: false });
}
function withTricks(block: Uint8Array, tricks: Uint8Array): Uint8Array {
  const all = block.slice();
  all.set(tricks);
  return all;
}

const AGES = { of: 12, least: 1, most: 99 } as const;
function* bringFirst(game: Game, old: FirstGamePet): Task {
  const { isDog, module, coat, paint, years } = old, dl = installed(game, module);
  if (!dl) throw new Refused(Text.noBreedFile, [old.name, module]);
  const female = yield* isFemale(game, old.name, isDog);
  if (female === null) return;
  let name = legal(old.name);
  if (name !== old.name.trim()) {
    name ||= dl.display;
    yield* say(game, Text.illegal, Text.illegalTitle, old.name, name);
  }
  while (!name || isTaken(game, name)) {
    const other: string | null = yield* ask(game, Dialog.nameTaken, { name });
    if (other === null) return;
    name = legal(other);
    if (!name) yield* game.warnErrMessageBox(NO_NAME, NAME_TITLE, SORRY);
  }
  const pet = yield* newPet(game, { module, name, female, coat, needs: null, age: Math.max(AGES.least, Math.min(AGES.most, AGES.of + years)), paint });
  yield* join(game, pet, name, { isTried: false });
  yield* say(game, isDog ? Text.dog : Text.cat, Text.imported, name, name);
}

interface Wanted { module: string; name: string; female: boolean; coat: number; /** By their numbers; null: those of any new pet. */ needs: readonly number[] | null; age?: number; paint: OriginalPaint | null }

/** A pet as one of its breed that is adopted, but for what is known. */
function* newPet(game: Game, { module, name, female, coat, needs, age, paint }: Wanted): Generator<unknown, PetFile, any> {
  yield* loadAhead(game, [breedLnz(game.manifest, module)]);
  const dl = installed(game, module)!, id = newId(game), who = makeLoadinfo(dl, id);
  Object.assign(who, { name: padName(name, who.name.length), guid: newGuid('import', game.timeNow(), game.qpc(), id) });
  return whileAlive(game, () => game.newPet(game.run, module, who, undefined, coat), (b): PetFile => {
    const { petzinfo: pi } = b, now = game.timeNow();
    needs?.forEach((value, i) => b.bio[i].setVal(value));
    if (age !== undefined) b.bio[Need.age].setVal(age);
    pi.female = female ? 1 : 0;
    pi.savedAt = now;
    pi.stamp = game.qpc();
    pi.matchmakerNumber = computeMatchmakerId(b);
    Object.assign(b, { ancestryName: name, ancestryAdopter: game.shl.playerName, ancestryTime: now, adoptText: game.shl.playerName });
    if (paint) loadPaint(b.pet.drawer, paint);
    takePortrait(b.pet);
    const p = Files.petzinfoOf(game, b);
    return { loadinfo: who, petzinfo: { ...p, pod: { ...p.pod, colors: paint ? savePaint(b.pet.drawer) : noPaint() } as never }, thumbs: [b.pet.headShot] };
  });
}

/** Makes a pet for as long as `use` takes; whatever happens, nothing is left of it. */
function whileAlive<T>(game: Game, make: () => Pet, use: (b: Pet) => T): T {
  const { run, shl } = game, before = new Set(Object.keys({ ...run.beh, ...run.props })), place = shl.place;
  // (not as if it came out of the case)
  shl.place = 0;
  try {
    const b = make();
    b.noSave = true;
    return use(b);
  } finally {
    shl.place = place;
    for (const id of Object.keys({ ...run.beh, ...run.props })) {
      if (before.has(id)) continue;
      const s = run.props[id], b = (run.beh[id] as { brain?: Pet } | undefined)?.brain;
      if (b) b.noSave = true;
      try { deleteAtOnce(run, s as never); } catch { /* it was never whole */ }
      delete run.beh[id];
      delete run.props[id];
    }
  }
}

// ---------------------------------------------------------------- into the household

const installed = (game: Game, module: string | null) => game.downloads.petz.find((d) => d.module === module) ?? null;
/** All numbers for pets are taken. */
export class TooManyPets extends Error {}
/** The number of a new pet of the player's. */
function newId(game: Game, from = FIRST_ID): number {
  const id = game.newSessionId(from);
  if (id > LAST_ID) throw new TooManyPets('there are too many pets');
  return id;
}
const isSame = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

interface Joining {
  /** Nobody has seen it alive yet. */
  readonly isTried: boolean;
  /** What is put after a name that is taken: this number, or the next that is free. */
  readonly second?: number;
  /** Called at the moment that it is the player's. */
  joined?(): void;
}
/** -> its entry, and that of its baby. Throws, and then nothing has changed. */
export function* join(game: Game, pet: PetFile, wanted: string, { isTried, second = 1, joined }: Joining): Generator<unknown, Entry[], any> {
  const { geneticsLib: library, pal } = game, file = writeSafely(pet, library, pal), read = (): PetFile => readPetFile(file, library, pal);
  const kits = [...kitsOfPets(new Map([['', file]]), game.manifest, game.downloads.petz, library), ...plainKits(game, pet)], worn = [...pet.petzinfo.clothes, ...pet.petzinfo.dependent_pet?.clothes ?? []];
  const portraits: Uint8Array[] = [];
  if (isTried) {
    yield* loadAhead(game, kits, worn);
    const e = entryFor(game, wanted, read());
    for (const one of [e, babyOf(game, e)]) if (one) portraits.push(tryOut(game, one));
  }
  yield* loadAhead(game, kits, worn);                       // (what was used up)
  // from here on nothing is asked
  const name = freeName(game, wanted, second), e = entryFor(game, name, read());
  e.thumbs = e.thumbs.map((t: Uint8Array, i: number) => (isPortrait(t) ? t : portraits[i])).filter(Boolean);
  if (!e.thumbs.length) e.thumbs = portraits;
  e.thumb = e.thumbs[0] ?? null;
  const baby = babyOf(game, e), comers: Entry[] = baby ? [e, baby] : [e];
  settle(game, comers);
  // (as for those that are here already: it does not bring its grudge along)
  if (game.neglect === 'off') for (const { petzinfo: { pod } } of comers) pod.biorhythms[Need.neglect] = 0;
  const before = game.adopted.length;
  try {
    game.adopted.push(...comers);
    Files.saveAnAdoptedPet(game, e, false);
  } catch (error) {
    game.adopted.length = before;
    game.store.delete(`${name}.pet`);
    throw error;
  }
  joined?.();
  Files.setNumAdoptedPetz(game);
  game.event(null, 'SetNumAdoptedPetz', game.adopted.length);
  game.event(null, 'voiceRebuildPetNames');
  return comers;
}

/** Players made garments of their own. */
function* tellOfUnseen(game: Game, name: string, clothes: readonly Label[]): Task {
  const names = clothes.map(({ dll }) => nameIn(dll)).filter((garment) => !isInGame(game.manifest, garment)).map((garment) => `"${garment}"`), one = names.length === 1;
  if (!names.length) return;
  const all = [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ');
  game.dlg.skipFrames += 1;
  yield { kind: 'message', caption: textOf(game, Text.imported),
    text: `${name} also wears ${all}, which this game does not have: you will not see ${one ? 'it' : 'them'}, but ${name} keeps ${one ? 'it' : 'them'} until you put something else on in ${one ? 'its' : 'their'} place.` };
}

/** Those of its breed, and of its baby's. */
function plainKits(game: Game, { loadinfo, petzinfo }: PetFile): string[] {
  const baby = petzinfo.dependent_pet;
  return [moduleOfLabel(loadinfo), baby && moduleOfBreed(text(baby.ancestry.breed))].flatMap((module) => (module ? [breedLnz(game.manifest, module)] : []));
}

function tryOut(game: Game, e: Entry): Uint8Array {
  return whileAlive(game, () => game.newPet(game.run, e.module, e.loadinfo, e.petzinfo), (b) => { takePortrait(b.pet); return b.pet.headShot; });
}

const LARGEST = 512;
const isPortrait = (file: Uint8Array): boolean => { const p = paintingIn(file); return p !== null && p.w <= LARGEST && p.h <= LARGEST; };

/** Numbers and identities that nobody has yet: a pet keeps its own if it can. */
function settle(game: Game, comers: readonly Entry[]): void {
  const [mother] = comers, guids: Uint8Array[] = game.adopted.map((e) => e.loadinfo.guid);
  for (const e of comers) {
    const own: number = e.loadinfo.session_id, isFree = e === mother && own >= FIRST_ID && own <= LAST_ID && game.newSessionId(own) === own;
    e.id = e.loadinfo.session_id = isFree ? own : newId(game);
    if (e !== mother && e.id === mother.id) e.id = e.loadinfo.session_id = newId(game, e.id + 1);
    if (guids.some((guid) => isSame(guid, e.loadinfo.guid))) {
      e.loadinfo.guid = e.petzinfo.ancestry.guid = newGuid('import', game.timeNow(), game.qpc(), e.id);
      e.petzinfo.pod.u9bc = game.qpc();
    }
    guids.push(e.loadinfo.guid);
  }
  const [, baby] = comers;
  if (baby?.petzinfo.ancestry.parent0) baby.petzinfo.ancestry.parent0.guid = mother.loadinfo.guid;
}
