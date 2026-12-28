// What the player is asked about his pets' young: a name for a newborn, and, when it is grown up and goes by itself
// from now on, another one if its name is taken by then.
import { saveAnAdoptedPet } from '../files/household-files';
import { isOn } from '@/core/fixes';
import { NO_NAME, strcpy, stripUserName, validateNewPetName } from './identity';
import { fixesOf } from '../context';
import { Portrait, portraitOf } from '../draw/portrait';
import { letters } from './letters';
import { freeName, isNamed, readText, type Adopted, type Household, type Resident } from './household';

/** The requests that bring these dialogs, among those of the game's shell. */
export const Ask = { birth: 10, growingUp: 11 } as const;
const Dialog = { birth: 188, growingUp: 186, growingUpNamed: 187 } as const;
const BIRTH_SOUND = 18;
/** The title of a message about a name, and how it begins. */
const NAME_MESSAGE = [0x158b, 0x1589] as const;
const LONGEST = { pet: 255, player: 49 } as const;

/** With the next frame; or, after what is asked for already, at the end of this one. */
export function ask(ob: Household, request: number, about: number): void { if (ob.inFrame) ob.pushRequest(request, about); else ob.posted.push([request, about]); }

type Questions = Generator<unknown, void, any>;

/** The names of a newborn's parents, for the certificate. */
class Parents extends Portrait {
  constructor(readonly names: readonly [string, string]) { super(null); }
}
function parentsOf({ petzinfo, brain }: Adopted): Parents {
  const tree = brain?.petzinfo.saved?.ancestry ?? petzinfo?.ancestry;
  return new Parents([readText(tree?.parent0?.name), readText(tree?.parent1?.name)]);
}

/** OB-510: the original does not tell the pet itself, by which the case goes, until it is taken out again. */
function rename(ob: Household, e: Adopted, name: string): void {
  e.name = name;
  e.loadinfo = { ...e.loadinfo, name: strcpy(e.loadinfo.name, name) };
  if (e.brain) {
    e.brain.ancestryName = name;
    if (isOn(fixesOf({ session: ob as never }), 'OB-510')) e.brain.loadinfo = e.loadinfo;
  }
}
/** The player has seen to it: it may come out of the door. */
function letItOut(ob: Household, { id }: Adopted): void {
  const pets = ob.allPets(), b: Resident | undefined = pets.find((p) => p.petId === id) ?? pets[0];
  if (b) { b.tookPlace = 0; b.isShown = 1; }
}
/** OB-25: when the box is closed without an answer the original goes on with the name that was typed last, wherever that was. */
const keepsNames = (ob: Household): boolean => isOn(fixesOf({ session: ob as never }), 'OB-25');

export function* askForName(ob: Household, index: number): Questions {
  const { shl, dlg } = ob;
  if (shl.dialogsOpen) return;
  ob.events.push([ob.tick, null, 'adoptFonts', []]);
  shl.dialogsOpen++;
  ob.cursorFoley(BIRTH_SOUND);
  dlg.skipFrames++;
  const e = ob.adopted[index]!, b = e.brain, female = b ? b.petzinfo.female : e.petzinfo?.female ? 1 : 0, player = shl.playerName;
  let isNamedNow = false;
  while (!isNamedNow) {
    const answer = yield { kind: 'dialog', id: Dialog.birth, user: shl.playerName, female, text: female ? 3 : 2, breed: e.display, dog: e.loadinfo.load_type === 0 ? 1 : 0,
      portrait: portraitOf(e), parents: parentsOf(e) };
    if (!answer) break;
    shl.playerName = answer[1].slice(0, LONGEST.player);
    const [isGood, name, error] = validateNewPetName(ob, answer[0].slice(0, LONGEST.pet), index);
    ob.dlgPetName = name;
    if (isGood) shl.playerName = stripUserName(shl.playerName);
    if (isGood && shl.playerName) isNamedNow = true; else yield* ob.warnErrMessageBox(isGood ? NO_NAME : error, ...NAME_MESSAGE);
  }
  shl.dialogsOpen--;
  const isLeft = !isNamedNow && keepsNames(ob);
  if (isLeft) shl.playerName = player;
  rename(ob, e, isLeft ? e.name : ob.dlgPetName ?? '');
  if (b) b.adoptText = b.ancestryAdopter = shl.playerName;
  if (e.petzinfo) {
    e.petzinfo.ancestry = { ...e.petzinfo.ancestry!, name: letters(e.name), adopter: letters(shl.playerName) };
    e.petzinfo.text = letters(shl.playerName);
  }
  letItOut(ob, e);
}

export function* tellItIsGrown(ob: Household, index: number): Questions {
  const { shl, dlg } = ob, e = ob.adopted[index];
  if (!e || shl.dialogsOpen) return;
  const isTaken = ob.adopted.some((other) => other !== e && isNamed(other, e.name));
  let isNamedNow = false;
  shl.dialogsOpen++;
  dlg.skipFrames++;
  while (!isNamedNow) {
    const answer = yield { kind: 'dialog', id: isTaken ? Dialog.growingUpNamed : Dialog.growingUp, name: e.name, breed: e.display, dog: e.loadinfo.load_type === 0 ? 1 : 0, portrait: portraitOf(e) };
    if (!isTaken || !answer) break;
    const [isGood, name, error] = validateNewPetName(ob, typeof answer === 'string' ? answer : answer[0], index);
    ob.dlgPetName = name;
    if (isGood) isNamedNow = true; else yield* ob.warnErrMessageBox(error, ...NAME_MESSAGE);
  }
  shl.dialogsOpen--;
  if (isTaken) {
    // (two pets of one name would have one file)
    rename(ob, e, !isNamedNow && keepsNames(ob) ? freeName(ob, e.name) : ob.dlgPetName ?? '');
    if (e.petzinfo) e.petzinfo.ancestry = { ...e.petzinfo.ancestry!, name: letters(e.name) };
  }
  saveAnAdoptedPet(ob, e, true);
  letItOut(ob, e);
}
