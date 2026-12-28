// A pet is adopted: the player is asked for its name and gets the certificate, and from then on it is one of theirs.
import * as Files from '../files/household-files';
import type { Game } from '../session/game';
import type { Pet } from '../session/pets';
import type { AdoptionBoard } from '../rooms/adoption-board';
import { Portrait, portraitsOf, takePortrait } from '../draw/portrait';
import { Age, Need } from '../mind/words';
import { NO_NAME, cstr, strcpy, stripUserName, validateNewPetName, type Identity } from './identity';

/** The dialogs: that many pets already?; the names; the certificate. */
const CARE = 177, NAMES = 163, CERTIFICATE = 164;
/** From that many pets on the player is asked. */
const MANY = 3;
/** The titles and first words of messages. */
const TITLE = 0x158b, SORRY = 0x1589;
const LONGEST = 255;
/** The pointer's sounds, and what pets are told, while the dialogs are up. */
const Cue = { care: 0x13, names: 0x14, first: 0x10, certificate: 0x15 } as const, ADOPTING = 0x33;
const NEUTERED = 8;

/** True when it is adopted. `who`: its name is written there. `first`: whether the fanfare is still to come. */
export function* nameAndAdopt(game: Game, who: Identity, b: Pet, first: { done: boolean }): Generator<unknown, boolean, any> {
  const { shl, dlg } = game;
  if (shl.dialogsOpen) return false;
  shl.dialogsOpen = 1;                                            // (the pets start on nothing meanwhile)
  game.event(null, 'adoptFonts');
  if (game.adopted.length >= MANY) {
    dlg.skipFrames += 2;
    game.cursorFoley(Cue.care);
    const yes: unknown = yield { kind: 'dialog', id: CARE, count: game.adopted.length, pets: game.adopted.map((e) => e.name), portraits: portraitsOf(game.adopted) };
    if (!yes) { shl.dialogsOpen -= 1; return false; }
  }
  const about = { breed: b.display as string, female: b.petzinfo.female as number };
  let user: string = shl.playerName, name = cstr(who.name);
  dlg.skipFrames += 1;
  game.cursorFoley(Cue.names);
  game.pushEventToAllPetz(ADOPTING);
  for (let error: number | null = null; error !== 0;) {
    const answer: [name: string, user: string] | null | undefined = yield { kind: 'dialog', id: NAMES, name, user, ...about };
    if (!answer) { shl.dialogsOpen -= 1; return false; }
    [name, user] = answer.map((text) => text.slice(0, LONGEST)) as [string, string];
    [, name, error] = validateNewPetName(game, name);
    if (!error) {
      user = stripUserName(user);
      if (!user) error = NO_NAME;
    }
    if (error) yield* game.warnErrMessageBox(error, TITLE, SORRY);
  }
  who.name = strcpy(who.name, name);
  Object.assign(b, { adoptText: user, ancestryName: name, ancestryAdopter: user });
  shl.playerName = user;
  photograph(game, b);
  if (!first.done) { first.done = true; game.cursorFoley(Cue.first); }
  dlg.skipFrames += 1;
  game.cursorFoley(Cue.certificate);
  const yes: unknown = yield { kind: 'dialog', id: CERTIFICATE, name, user, ...about, date: game.localDate(), portrait: new Portrait(b.pet.headShot ?? null) };
  shl.dialogsOpen -= 1;
  return !!yes;
}

function photograph(game: Game, b: Pet): void {
  game.event(b.pet.s, 'createHeadShot', 0xf3);
  takePortrait(b.pet);
}

/** Both pets on the board, one after the other. If one is adopted, the other one goes, and the player goes home. */
export function* runAdoptCertificate(game: Game, board: AdoptionBoard): Generator<unknown, void, any> {
  const adopted = new Set<Pet>(), first = { done: false };
  for (const place of [0, 1] as const) {
    const b = board.slots[place];
    if (!b || b.behindDoor !== 0) continue;                     // (it is still on its way out of the door)
    const who: Identity = { ...b.loadinfo };
    if (!(yield* nameAndAdopt(game, who, b, first))) continue;
    b.name = cstr(who.name);
    b.loadinfo.name = strcpy(b.loadinfo.name, b.name);
    photograph(game, b);
    b.petzinfo.dependent = 0;                                 // it needs no mother
    b.petzinfo.stamp = game.qpc();
    b.ancestryTime = game.timeNow();
    b.bio[Need.age].setVal(Age.juvenile);
    if (b.loadinfo.flags & NEUTERED) b.petzinfo.neutered = 1;
    b.noSave = false;
    adopted.add(b);
    const entry = Files.adoptedEntry(game, b);
    game.adopted.push(entry);
    Files.saveAnAdoptedPet(game, entry, true);
  }
  if (!adopted.size) return;
  for (const b of board.slots) if (b && !adopted.has(b)) b.setShouldIBeDeleted();
  board.slots = [null, null];
  game.goToAreaByName('Family Room');
  Files.setNumAdoptedPetz(game);
  game.event(null, 'SetNumAdoptedPetz', game.adopted.length);
}
