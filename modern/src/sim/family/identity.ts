// What a pet's file says at its head: who it is. Texts have a fixed length there and end with a 0; what comes after
// that is whatever was there before.
import { identHash } from '../pet/pet-ids';
import { letters, type Letters } from './letters';

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** A text of that length for a file. */
export function pad(text: string | Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  out.set((typeof text === 'string' ? bytes(text) : text).subarray(0, length));
  return out;
}
/** A name of that length, in whatever letters. */
export function padName(name: string, length: number): Letters {
  const its = letters(name), out = its instanceof Uint16Array ? new Uint16Array(length) : new Uint8Array(length);
  out.set(its.subarray(0, length));
  return out;
}
/** Another text in the place of one: "Rex" over "Jester" leaves "er" behind it. */
export function strcpy(old: Letters, text: string): Letters {
  const name = letters(text);
  if (name instanceof Uint16Array || old instanceof Uint16Array) return padName(text, old.length);
  const out = Uint8Array.from(old);
  out.set(bytes(`${text}\0`));
  return out;
}
export function cstr(file: Letters): string {
  const end = file.indexOf(0);
  return Array.from(end < 0 ? file : file.subarray(0, end), (c) => String.fromCharCode(c)).join('');
}

/** A breed, as the list of what is installed has it. */
export interface Breed { readonly module: string; readonly name: string; readonly breed: string; readonly display: string; /** 1 for dogs. */ readonly dog: number; readonly flags: number }

export interface Identity {
  session_id: number; name: Letters; breed: Uint8Array; path: Uint8Array; pad306: Uint8Array; dll_index: number; id_30c: number;
  /** 1 for dogs. */
  load_type: number;
  flags: number; version: number; loadinfo_checksum: number; petzinfo_checksum: number;
  /** Its own for ever. */
  guid: Uint8Array;
}

const NAME = 256, PATH = 260, ID = 16, VERSION = 0x0acb0002;

/** Of a new pet of that breed, which has its breed's name until it is given one. */
export function makeLoadinfo({ module, name, breed, dog, flags }: Breed, number: number): Identity {
  const [folder] = module.split('/');
  return { session_id: number, name: pad(name, NAME), breed: pad(breed, NAME), path: pad(`\\Resource\\${folder}\\${breed}${dog ? '.dog' : '.cat'}`, PATH), pad306: new Uint8Array(2),
    dll_index: 0, id_30c: -1, load_type: dog, flags, version: VERSION, loadinfo_checksum: 0, petzinfo_checksum: 0, guid: new Uint8Array(ID) };
}
/** What makes a pet itself comes from where and when it was found, not from chance: the same game again has the same pets. */
export const newGuid = (where: string, time: number, frame: number, number: number): Uint8Array => identHash(`${where}:${time}:${frame}:${number}`);

/** The file with the looks of a breed when it is grown up. */
export function breedLnz(manifest: Readonly<Record<string, readonly string[]>>, module: string): string {
  const [first] = (manifest[`${module}/LNZ`] ?? []).filter((f) => /\.lnz$/i.test(f) && !/^RAW_/i.test(f)).sort();
  return `${module}/LNZ/${first}`;
}

// ---------------------------------------------------------------- names

/** Messages about a name (Asking.warnErrMessageBox). */
export const NO_NAME = 0x1c, NAME_TAKEN = 0x1d;

const trimmed = (name: string): string => name.replace(/ +$/, '');

/** May a pet be called that? `except`: which of the player's pets it is, if it is one. */
export function validateNewPetName(session: { readonly adopted: readonly { readonly name: string }[] }, wanted: string, except = -1): [ok: boolean, name: string, error: number] {
  const name = trimmed(wanted);
  if (!name) return [false, name, NO_NAME];
  const isTaken = session.adopted.some((e, i) => i !== except && e.name.toLowerCase() === name.toLowerCase());
  return isTaken ? [false, name, NAME_TAKEN] : [true, name, 0];
}
/** The player's name goes into file names. */
export const stripUserName = (name: string): string => trimmed(name.replace(/[\\/:*?"<>|]/g, ''));
