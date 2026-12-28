// Two items of the Petz menu: another name for a pet, and spaying or neutering it.
import * as Files from '../files/household-files';
import { portraitOf } from '../draw/portrait';
import { NO_NAME, cstr, strcpy, stripUserName, validateNewPetName } from '../family/identity';
import { letters } from '../family/letters';
import type { Task } from './asking';
import type { Game } from './game';
import type { Entry, Pet } from './pets';
import { textOf } from './words';

const Dialog = { rename: 160, neuter: 184, forEver: 185 } as const;
const Trouble = { expecting: 0x3b, isNeutered: 0x3c } as const, SORRY = 0x1589, NAME_TITLE = 0x158b, NEUTER_TITLE = 0x15ab, NEUTER_OPENING = 0x15ac;
const SPAY = 7148, NEUTER = 7149;
const LONGEST = 255;
/** The pointer's sound, and what pets are told. */
const NAMING = 0x14, BEING_NAMED = 0x33;

/** A pet as its file would have it now. */
export function recordOf(game: Game, entry: Entry): any {
  const b: Pet | null = Files.live(entry);
  return b ? Files.petzinfoOf(game, b) : entry.petzinfo;
}

export function* renamePet(game: Game, index: number): Task {
  const { shl, dlg } = game, e: Entry = game.adopted[index];
  if (shl.dialogsOpen || !e) return;
  shl.dialogsOpen++;
  const record = recordOf(game, e), b: Pet | null = Files.live(e);
  let name: string = e.name, user = cstr(record.text) || shl.playerName as string;
  dlg.skipFrames++;
  game.cursorFoley(NAMING);
  game.pushEventToAllPetz(BEING_NAMED);
  for (let error: number | null = null; error !== 0;) {
    const answer: [name: string, user: string] | null | undefined = yield { kind: 'dialog', id: Dialog.rename, name, user, breed: Files.getBreedText(game, e), female: !!record.female };
    if (!answer) { shl.dialogsOpen--; return; }
    [name, user] = answer.map((text) => text.slice(0, LONGEST)) as [string, string];
    [, name, error] = validateNewPetName(game, name, index);
    if (!error) {
      user = stripUserName(user);
      if (!user) error = NO_NAME;
    }
    if (error) yield* game.warnErrMessageBox(error, NAME_TITLE, SORRY);
  }
  const file = `${e.name}.pet`;
  e.name = name;
  // (a pet that is out goes on with the old one: OB-520)
  e.loadinfo = { ...e.loadinfo, name: strcpy(e.loadinfo.name, name) };
  Object.assign(e.petzinfo, { ancestry: { ...e.petzinfo.ancestry, name: letters(name), adopter: letters(user) }, text: letters(user) });
  if (b) {
    if ((b.ancestryName ?? null) === null) b.ancestryTime = record.ancestry.adopted;
    Object.assign(b, { adoptText: user, ancestryName: name, ancestryAdopter: user });
  }
  shl.playerName = user;
  game.store.delete(file);
  Files.saveAnAdoptedPet(game, e, true);
  shl.dialogsOpen--;
}

export function* neuterPet(game: Game, index: number): Task {
  const { shl, dlg } = game, e: Entry = game.adopted[index];
  if (!e) return;
  const record = recordOf(game, e), female = !!record.female;
  if (record.pregnancy) { yield* game.warnErrMessageBox(Trouble.expecting, NEUTER_TITLE, NEUTER_OPENING); return; }
  if (record.neutered) {
    const done = textOf(game, female ? SPAY : NEUTER);
    yield* game.warnErrMessageBox(Trouble.isNeutered, NEUTER_TITLE, NEUTER_OPENING, [done, done]);
    return;
  }
  if (shl.dialogsOpen) return;
  for (const id of [Dialog.neuter, Dialog.forEver]) {
    shl.dialogsOpen++;
    dlg.skipFrames++;
    const isSure: unknown = yield { kind: 'dialog', id, name: e.name, female, ...(id === Dialog.neuter ? { portrait: portraitOf(e) } : {}) };
    shl.dialogsOpen--;
    if (!isSure) return;
  }
  e.petzinfo.neutered = 1;
  const b: Pet | null = Files.live(e);
  if (b) b.petzinfo.neutered = 1;
}
