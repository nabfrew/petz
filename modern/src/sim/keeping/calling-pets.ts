// Which pets come out of the case, and when. The player calls one from the menu; now and then one comes by itself, first
// of all those that nobody has looked after for long. Two at most are out. (In the Adoption Center: any breed, by its board.)
import { isOn } from '@/core/fixes';
import { draws, type Draws, type HasSession } from '../context';
import { Channel } from '../body/fudgers';
import { readText, type Adopted, type Resident } from '../family/household';
import { BREEDS } from '../looks/breeds';
import { arrives } from '../mind/coming-out';
import { redraw, rulesOf, type Panel, type Where } from './door';

/** An adopted pet, with what is looked up about it every frame. */
export interface Candidate extends Adopted {
  days_since_out?: number;
  /** How neglected it is, and from when on it sulks. */
  bio7?: number;
  sulksAt?: number;
  runaway?: boolean; dependent?: boolean; withYoung?: boolean;
}
export type Pet = Resident & {
  deleted?: boolean; ssvEntry?: Candidate | null; clipOn: number; isOut: number; behindDoor: number;
  start(clock: null, wasOut: boolean): void; leaveHost(): void; moveAlpoToHere(): void; pushLayeredUAction(action: number, layer: number, how: number): void;
};
interface Shell {
  /** Counts frames; when the last pet was called; frames until the next may come. */
  frame: number; lastCameAt: number; nextPetIn: number;
  /** How many frames the player has spent on the way to far places (OB-640). */
  onTheWay?: number;
  /** The pets that were out when the game ended, 0 none. */
  petsOut: number[];
  readonly firstRun: number; readonly place: number; readonly product?: number; readonly screenSaver?: number; readonly menuOpen: number; readonly dialogsOpen: number; readonly noPetsInSaver?: number;
}
interface Session {
  timeNow(): number;
  warnErrMessage(error: number, caption: number, before: number, words: string[]): void;
  makeSaverPet(run: Place, e: Candidate): Pet | null;
  transferPet(b: Pet, run: Place): void;
  switchToNewEnvironment(b: Pet): void;
}
interface Board { pickLoadPetz(): boolean; loadPetz(breed: number, wasOut: boolean, says: boolean): Pet | null }
export type Place = Where & { readonly tick: number; readonly session: Session & HasSession['session']; readonly adpt?: Board | null; readonly isPassage?: boolean };
/** The case, as far as it hands out pets. */
export interface Keeper { readonly run: Where; readonly s: Panel; pick: number; readonly pickSlots: (Pet | null)[]; pickLoadPetz(): boolean }
type Make = (e: Candidate) => Pet | null;

/** Time goes in steps of so many frames here. */
const STEP = 14;
const FIRST_FRAME = 14;
/** When the pets come that were out the last time: at the start, and three seconds later. */
const COME_BACK = [1, 56] as const;
const MOST = 2;
const BOARD = 3000;
const GREETS = 0x265;

const sessionOf = (run: Where): Session => (run.cribRun ? run : run.session) as unknown as Session;
const diceOf = (run: Where): Draws => draws((run.cribRun ? { session: run } : run) as HasSession, 'calling');
/** Which adopted pet it is: in the screen saver there are copies. */
export const adoptedId = (b: Pet): number => b.ssvEntry?.id ?? b.petId;
const isIt = (e: Candidate) => (b: Pet): boolean => adoptedId(b) === e.id;

// ---------------------------------------------------------------- one is called

/** Lets a pet come out. `wasOut`: when the game ended, or it was called. `says`: tells the player why it cannot. */
export function callPet(c: Keeper, shl: Shell, adopted: readonly Candidate[], id: number, wasOut: boolean, make: Make, pets: readonly Pet[], says = false): Pet | null {
  const button = c.pick, { run } = c, session = sessionOf(run);
  c.pick = -1;
  if (pets.some((b) => b.petId === id)) return null;
  shl.nextPetIn = (diceOf(run).int(30) + 15) * STEP;
  shl.lastCameAt = shl.frame;
  redraw(run, c.s);
  const e = adopted.find((one) => one.id === id);
  if (e === undefined) return null;
  if ((e.species === 1 && shl.product === 0) || (e.species === 0 && shl.product === 1)) {                   // of the game that is not there
    if (says) session.warnErrMessage(0x39, 0x159a, 0x1589, e.species === 1 ? ['Dogz', 'Dogz II'] : ['Catz', 'Catz II']);
    return null;
  }
  return letOut(c, e, button, wasOut, make, says);
}

function letOut(c: Keeper, e: Candidate, button: number, wasOut: boolean, make: Make, says: boolean): Pet | null {
  const b = e.module === '' ? null : make(e), hasButton = button >= 0;
  if (b === null) {
    if (hasButton) c.pickSlots[button] = null;
    if (e.module === '' && says) sessionOf(c.run).warnErrMessage(0x2e - (e.loadinfo.flags & 1), 0x159a, 0x159b, [readText((e.loadinfo as unknown as { path: Uint8Array }).path), e.name]);
    return null;
  }
  if (hasButton) c.pickSlots[button] = (b.iconFixedTo as Pet | undefined) ?? b;                          // (one that has just grown up takes its mother's place)
  if ((b.gm as unknown) == null) b.start(null, wasOut); else arrives(b as never, wasOut);
  if (wasOut) (hasButton ? c.pickSlots[button]! : b).pushLayeredUAction(GREETS, 1, 2);
  return b;
}

// ---------------------------------------------------------------- one comes by itself

/** By which it is told when somebody comes back: it stands still while the player is on the way to a far place. */
const clockOf = (shl: Shell): number => shl.frame - (shl.onTheWay ?? 0);

/** Every frame. `pets`: those that are out here, without babies; `allPets`: all there are. */
export function whoComesOut(run: Place, shl: Shell, adopted: readonly Candidate[], make: Make, { case: c, pets: here, allPets }: { case: Keeper; pets: readonly Pet[]; allPets: readonly Pet[] }): Pet | null {
  const chance = diceOf(run), isSaver = !!shl.screenSaver, hasCase = !!shl.place;
  shl.frame = run.tick;
  // OB-640: the case is not there on the way to a far place, nor its door. Who came out would stay behind in the
  // passage for good. So nobody does, and whoever is due comes that much later.
  if (run.isPassage && isOn(rulesOf(run), 'OB-640')) {
    shl.onTheWay = (shl.onTheWay ?? 0) + 1;
    return null;
  }
  const now = clockOf(shl);
  let last = hasCase && shl.petsOut[0] !== 0 && COME_BACK.some((frame) => frame === now) ? (shl.petsOut[1] ? 1 : 0) : -1;
  shl.nextPetIn -= 1;
  if (shl.nextPetIn > 0 && last === -1 && !(shl.firstRun && now === FIRST_FRAME)) return null;
  const pets = here.filter((b) => !b.deleted);
  let isBack = false;
  if (last !== -1 && pets.some((b) => b.petId === shl.petsOut[last])) {
    isBack = true;
    shl.petsOut[last] = 0;
    last = -1;
  }
  let out: Pet | null = null;
  if (hasRoom(shl, c, pets, run.adpt ?? null, adopted.length) && !isBack) out = choose(run, shl, adopted, make, c, pets, allPets, last, chance);
  shl.nextPetIn = (hasCase && !isSaver ? chance.int(30) + 30 : chance.int(8) + 2) * STEP;
  return out;
}

function choose(run: Place, shl: Shell, adopted: readonly Candidate[], make: Make, c: Keeper, pets: readonly Pet[], allPets: readonly Pet[], last: number, chance: Draws): Pet | null {
  const isSaver = !!shl.screenSaver, wasOut = last !== -1;
  if (!shl.place) {
    const breed = isSaver ? -1 : anyBreed(shl, pets.length, chance);
    return breed < 0 ? null : run.adpt?.loadPetz(breed + BOARD, wasOut, false) ?? null;
  }
  // (into the screen saver no pet comes of a breed that is not there: outside of it, callPet sees to that)
  const inside = adopted.filter((e) => !pets.some(isIt(e)) && !e.runaway && !e.dependent && !(isSaver && (e.withYoung || e.module === '')));
  let chosen: Candidate | undefined;
  if (wasOut) {
    chosen = adopted.find((e) => e.id === shl.petsOut[last]);
    shl.petsOut[last] = 0;
  }
  const neglected = isSaver ? undefined : mostNeglected(inside, chance);
  if (neglected && !chosen) {
    if (chance.percent(30)) forgives(run, neglected);
    chosen = neglected;
  }
  chosen ??= anyOf(inside, shl, pets.length, chance);
  if (chosen === undefined) return null;
  const e = chosen;
  if (allPets.some((b) => isIt(e)(b) && (b.deleted || (b.pet.s.vars as { delete?: boolean } | undefined)?.delete))) return null;       // it is on its way out
  if (isSaver) return intoTheSaver(run, shl, e, allPets);
  return e.dependent ? null : callPet(c, shl, adopted, e.id, wasOut, make, allPets);
}

function hasRoom(shl: Shell, c: Keeper, pets: readonly Pet[], board: Board | null, adopted: number): boolean {
  if (shl.screenSaver) return pets.length < MOST && adopted > 0;
  if (pets.length >= MOST || shl.menuOpen || shl.dialogsOpen) return false;
  const isFree = shl.place ? c.pickLoadPetz() : board?.pickLoadPetz() ?? true;
  return isFree && pets[0]?.behindDoor !== 1;                                                               // one after the other
}

function mostNeglected(inside: readonly Candidate[], chance: Draws): Candidate | undefined {
  let most = -1, who: Candidate | undefined;
  for (const e of inside) {
    if ((e.days_since_out ?? 0) <= 0) continue;
    const neglect = e.bio7 ?? 50;
    if ((most < neglect || chance.percent(50)) && (e.sulksAt ?? 0) <= neglect) { who = e; most = neglect; }
  }
  return who;
}
/** It counts as having been out today: it does not run away. */
function forgives(run: Place, e: Candidate): void {
  const now = run.session.timeNow();
  e.days_since_out = 0;
  if (!e.petzinfo) return;
  if (e.brain !== null && !e.brain.freed) e.brain.petzinfo.aloneSince = now;
  (e.petzinfo as unknown as { pod: { time_44: number } }).pod.time_44 = now;
}

const LONG = 1680, NOT_BEFORE = 840;
function anyOf(inside: readonly Candidate[], shl: Shell, out: number, chance: Draws): Candidate | undefined {
  if (!inside.length) return undefined;
  const any = (): Candidate => inside[chance.int(inside.length)]!;
  if (shl.screenSaver) return chance.percent(out ? 50 : 100) ? any() : undefined;
  const isLucky = chance.percent(out ? 5 : 20), isAlone = !out && shl.frame - shl.lastCameAt > LONG, isFirst = !!shl.firstRun && clockOf(shl) === FIRST_FRAME;
  return (isLucky || isAlone || isFirst) && (!out || shl.frame > NOT_BEFORE) ? any() : undefined;
}

/** Of the games that are there. */
export function breedCount(shl: Pick<Shell, 'product'>): number {
  const product = shl.product ?? 2, of = (kind: string): number => Object.keys(BREEDS).filter((module) => module.startsWith(kind)).length;
  return (product !== 1 ? of('Catz/') : 0) + (product !== 0 ? of('Dogz/') : 0);
}
function anyBreed(shl: Shell, out: number, chance: Draws): number {
  if (!chance.percent(out ? 5 : 50)) return -1;
  const count = breedCount(shl);
  return count < 2 ? count - 1 : chance.int(count);
}

/** Into the screen saver comes the pet itself, or, when it is there more than once or not at all, a copy. */
function intoTheSaver(run: Place, shl: Shell, e: Candidate, allPets: readonly Pet[]): Pet | null {
  if (e.withYoung || e.dependent || shl.noPetsInSaver) return null;
  const { session } = run, [b, another] = allPets.filter(isIt(e));
  if (b === undefined || another !== undefined) return session.makeSaverPet(run, e);
  if (b.behindDoor) {
    b.behindDoor = 0;
    b.clipOn = 0;
    b.isOut = 1;
    for (const size of [Channel.BallScale, Channel.PetScale]) {
      const fudger = (b.pet as unknown as { vm: { fudge: { fudgers: { aimOff: number; setFudgerNow(value: number): void }[] } } }).vm.fudge.fudgers[size]!;
      fudger.aimOff = 1;
      fudger.setFudgerNow(0);
    }
  }
  (b.gm as { processing: boolean }).processing = true;
  b.leaveHost();
  session.transferPet(b, run);
  b.moveAlpoToHere();
  session.switchToNewEnvironment(b);
  return b;
}
