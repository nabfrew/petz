// The pets of a session. The player has an entry for each of theirs, whether it is out or not; a pet is made when it
// comes out, belongs to the scene it is in, and is written down when it goes.
import { looksOfPet } from '../family/mixed-kits';
import { kitName } from '../family/kit-names';
import { makeRegistry } from '../mind/repertoire';
import { arrives } from '../mind/coming-out';
import { femalesIn } from '../looks/breeds';
import { NewPet } from '../pet/petinit';
import * as Files from '../files/household-files';
import { timeGetTime } from '../math/petmath';
import { GoalManager } from '../mind/goal-manager';
import { F_ALL, PetzMatch, areaHost, getHostList, isPet, type Sprite } from '../mind/sprites';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import type { Game } from './game';

/** A pet as the faithful version's modules know it: its brain, with who it is. */
export type Pet = any;
/** One of the player's pets: its number, name and breed, its file (`petzinfo`), and the pet when it is out (`brain`). */
export type Entry = any;

const HALF_FRAME = 17;
/** From this number on. */
const COPIES_FROM = 4000;

/** Makes a pet; `saved`: what is known about it, for one that is not new; `coat`: which of the variants of its breed a new one is (0: any). It is in no place yet, and has yet to be started. */
export function newPet(game: Game, run: Scene, module: string, who: any, saved?: any, coat = 0): Pet {
  const looks = looksOfPet(game.manifest, module, saved?.looks, game.geneticsLib), breed = game.downloads.petz.find((d) => d.module === module)!;
  const record = new NewPet(module, femalesIn(module), { loaded: saved, lnzSeed: coat });
  record.li = who;
  record.cls = breed.id;
  // (its files were loaded ahead: a pet comes at once)
  const name = kitName(looks), kit = game.kitFor(name);
  game.made.push(name);
  const pet = new game.PetSprite(run, kit.pd, kit.getBdt, kit.scp, [], [0, 0], `pet:${game.petSerial++}`, kit.tables, { newpet: record, start: false });
  pet.s.sid = who.session_id;
  belongTo(run, pet);
  const b: Pet = pet.brain;
  record.finish(b);
  pet.vm.sprite = pet;
  Object.assign(b, { shl: game.shl, loadinfo: who, module, lnz: looks[0], display: breed.display, noSave: false, freed: false });
  (pet.s.dlinks ??= []).push(() => game.petFreed(b));
  return b;
}

export function makeAdoptedPet(game: Game, run: Scene, entry: Entry): Pet {
  const b = newPet(game, run, entry.module, entry.loadinfo, entry.petzinfo);
  entry.brain = b;
  b.entry = entry;
  return b;
}

/** A copy of one of the player's pets, for the screen saver: it is never written down, but what it knows and feels is the pet's own. */
export function makeSaverPet(game: Game, run: Scene, entry: Entry): Pet {
  const b = newPet(game, run, entry.module, { ...entry.loadinfo, session_id: game.newSessionId(COPIES_FROM) }, entry.petzinfo);
  b.pet.s.dlinks.push(() => Files.sharePet(game, b));
  b.ssvEntry = entry;
  b.start(null, false);
  b.noSave = true;
  return b;
}

/** Its life begins. `wasOut`: it comes out of the case, not through the door. */
export function startPet(game: Game, b: Pet, wasOut: boolean): void {
  const { run } = b.pet;
  b.sm.clock = () => Math.trunc(timeGetTime(run) / HALF_FRAME);
  b.gm = new GoalManager(makeRegistry(), () => game.timeNow());
  b.numbSince = game.timeNow();
  b.gm.initGoalManager(b);
  arrives(b, wasOut);
}

/** It is gone: it is written down, and nobody has it any more. */
export function petFreed(game: Game, b: Pet): void {
  Files.petDestroyed(game, b);
  delete b.pet.run.props[b.pet.s.id];
  const without = (pets: (Pet | null)[]): (Pet | null)[] => pets.map((p) => (p === b ? null : p));
  game.case.pickSlots = without(game.case.pickSlots);
  for (const { adpt } of game.runs()) if (adpt) adpt.slots = without(adpt.slots);
  for (const e of game.adopted) if (e.brain === b) e.brain = null;
}

const belongTo = (run: Scene, pet: { readonly s: SceneSprite }): void => { run.beh[pet.s.id] = pet as never; run.props[pet.s.id] = pet.s; };

/** From the scene it belonged to into another. */
export function transferPet(b: Pet, to: Scene): void {
  const { pet } = b, from = pet.run as Scene;
  if (from === to) return;
  delete from.beh[pet.s.id];
  delete from.props[pet.s.id];
  belongTo(to, pet);
  pet.run = to;
}

/** All there are, visitors too, in the order they were made. */
export function allPets(game: Game): Pet[] {
  const pets = new Set<Pet>();
  for (const run of game.runs()) for (const code of Object.values(run.beh)) if (code?.brain && isPet(code.s)) pets.add(code.brain);
  return [...pets].sort((a, b) => (a.pet.s.alpoN ?? 0) - (b.pet.s.alpoN ?? 0));
}

/** Those in a scene, in things too; a mother with her newborn counts as one. */
export function petsOut(run: Scene): Pet[] {
  const found: Sprite[] = [];
  getHostList(areaHost(run.forMinds), found, new PetzMatch(), F_ALL, run.forMinds);
  return found.map((s) => s.pet!.brain as Pet).filter((b) => b && !b.petzinfo?.dependent);
}
