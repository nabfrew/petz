// The pets of the household as a session keeps them: a list of the adopted ones, each with its file and, while it is
// out, the pet itself.
import type { Brain } from '../mind/brain';
import type { BreedLibrary } from './breed-library';
import type { Letters } from './letters';
import type { PetLooks } from './pet-looks';

type Text = Letters;
/** What of a pet's file is asked for by itself, without reading the rest. */
export interface Label { name: Text; readonly breed: Uint8Array; guid: Uint8Array; session_id: number; readonly load_type: number; flags: number }
/** Where a pet comes from; its parents have such a tree too. */
export interface Tree { guid: Uint8Array; name: Text; readonly breed: Uint8Array; adopter: Text; born: number; parent0?: Tree | null; parent1?: Tree | null }
/** A pet's file. */
export interface PetFile { female: number; dependent: number; ancestry?: Tree; text: Text; readonly looks?: PetLooks; readonly pregnancy?: { ancestry?: Tree; looks: PetLooks } | null; readonly dependent_pet?: PetFile | null }

/** A pet that is out. */
export interface Resident extends Omit<Brain, 'petzinfo' | 'pet'> {
  readonly pet: Brain['pet'] & { headShot?: Uint8Array | null };
  petzinfo: any;
  readonly petId: number;
  entry?: Adopted;
  loadinfo: Label;
  module: string; lnz: string; display: string;
  noSave: boolean; freed: boolean;
  newpet?: { readonly seed: number | null } | null;
  /** Its name, who adopted it and when, in its family tree; and in its own file. */
  ancestryName?: string; ancestryAdopter?: string; ancestryTime?: number; adoptText?: string;
  /** Behind the pet door: it has said that it is on its way out; it may come out. */
  tookPlace: number; isShown: number;
  /** The baby that takes its place in the case. */
  iconFixedTo?: Resident;
  carryBaby(): boolean;
}

/** An adopted pet. */
export interface Adopted {
  readonly id: number; readonly species: number; readonly module: string; lnz: string | null; name: string; readonly display: string; readonly labelFlags: number;
  loadinfo: Label; petzinfo: PetFile | null; brain: Resident | null; readonly thumb?: Uint8Array | null;
}
export interface Breed { readonly id: number; readonly module: string; readonly breed: string; readonly display: string; readonly dog: number; readonly name: string; readonly flags: number }

/** The session, as far as families go. */
export interface Household {
  readonly manifest: Readonly<Record<string, string[]>>;
  readonly downloads: { readonly petz: readonly Breed[] };
  readonly geneticsLib?: BreedLibrary | null;
  readonly adopted: Adopted[];
  readonly store: ReadonlyMap<string, Uint8Array>;
  readonly shl: { fullGame: number; place: number; dialogsOpen: number; playerName: string };
  readonly dlg: { skipFrames: number };
  /** The name that was typed last. */
  dlgPetName?: string;
  readonly case?: { pickSlots: (Resident | null)[] } | null;
  readonly inFrame: boolean;
  readonly posted: [request: number, about: number][];
  readonly events: unknown[];
  readonly tick: number;
  readonly made: string[];
  petSerial: number;
  readonly PetSprite: new (...what: any[]) => any;
  kitFor(name: string): any;
  allPets(): Resident[];
  timeNow(): number;
  newSessionId(from: number): number;
  startPet(b: Resident, wasOut: boolean): void;
  petFreed(b: Resident): void;
  pushRequest(request: number, about: number): void;
  cursorFoley(kind: number): void;
  warnErrMessageBox(error: number, caption: number, before: number): Generator<unknown, void, unknown>;
}
/** A scene. */
export interface Place { readonly beh: Record<string, unknown>; readonly props: Record<string, unknown> }

/** A name nobody has yet: the given one with the first number, from 2 on, that is free. */
export function freeName({ store, adopted }: Household, base: string): string {
  for (let n = 2; ; n++) {
    const name = `${base}${n}`;
    if (!store.has(`${name}.pet`) && !adopted.some((e) => isNamed(e, name))) return name;
  }
}
export const isNamed = (e: Adopted, name: string): boolean => e.name.toLowerCase() === name.toLowerCase();
export const indexOf = ({ adopted }: Household, id: number): number => adopted.findIndex((e) => e.id === id);

/** Of a text in a pet's file, which ends at its first zero: read, and as bytes. */
export function readText(text: Text | string | null | undefined): string {
  if (text === null || text === undefined) return '';
  if (typeof text === 'string') return text;
  const end = text.indexOf(0);
  return String.fromCharCode(...(end < 0 ? text : text.subarray(0, end)));
}
