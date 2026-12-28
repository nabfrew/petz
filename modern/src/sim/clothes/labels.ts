// What a pet wears as it is written down: in its own file, and in the descriptions of breeds and of the pets that live
// in the scenes. Nothing is put on here: the looks a pet was made with get the garments, and it puts on copies of them.
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '../context';
import type { Looks } from '../looks/looks';
import type { LooseIo } from '../draw/drawer';
import type { Garment } from './garment';
import { Outfit, type Label } from './outfit';
import { kitOf, loadGarment, type Kit } from './wardrobe';

/** The names of the original's files: its modules for clothes, by the garment's name. */
export const moduleOf = (name: string): string => `\\Resource\\Clothes\\${name}.clo`;
export const nameIn = (module: string): string => module.replaceAll('/', '\\').split('\\').pop()!.replace(/\.clo$/i, '');

const loadNamed = async (io: LooseIo, modules: Iterable<string>): Promise<void> => {
  // (one that there is not is not worn)
  await Promise.all([...modules].map((m) => loadGarment(io, nameIn(m)).catch(() => null)));
};

type Dressed = { readonly drawer: { readonly adult: Looks | null } };

// ------------------------------------------------------------------ in a pet's file

const PLACES = 17;
/** What is worn, by the places on the body, seen or not. */
export function labelsOf(outfit: Outfit): Label[] {
  const all = [...outfit.unseen, ...outfit.labels];
  return Array.from({ length: PLACES }, (_, type) => all.filter((l) => l.type === type).at(-1)).flatMap((l) => (l?.type ? [{ type: l.type, dll: l.dll, clz: l.clz }] : []));
}

/** Loads what is worn in some files. */
export const loadSaved = (io: LooseIo, worn: Iterable<Label>): Promise<void> => loadNamed(io, new Set([...worn].map((l) => l.dll)));

/** Gives a pet what it wore when it was saved. What cannot be put on it keeps all the same (CH-36). */
export function dressSaved({ drawer: { adult }, run }: Dressed & { readonly run: HasSession }, worn: readonly Label[]): void {
  const looks = adult!, garmentOf = ({ type, dll }: Label): Garment | undefined => kitOf(nameIn(dll))?.for(looks.species).find((g) => !type || g.type === type);
  const known = worn.filter(({ dll }) => kitOf(nameIn(dll))), unseen = isOn(fixesOf(run), 'CH-36') ? worn.filter((label) => !garmentOf(label)) : [];
  if (!known.length && !unseen.length) return;
  looks.clothing = null;
  Outfit.of(looks).unseen.push(...unseen);
  for (const label of known) give(looks, garmentOf(label), label);
}

/** In the original's files: a label of a fixed length for each place, the first for none. */
const MODULE = 64, PATH = 128, LABEL = 4 + MODULE + PATH;
export function readLabels(raw: ArrayLike<number>): Label[] {
  const bytes = Uint8Array.from(raw), view = new DataView(bytes.buffer), labels: Label[] = [];
  const read = (from: number, room: number): string => String.fromCharCode(...bytes.subarray(from, from + room)).split('\0')[0]!;
  for (let at = LABEL; at + LABEL <= bytes.length; at += LABEL) {
    const label = { type: view.getUint32(at, true), dll: read(at + 4, MODULE), clz: read(at + 4 + MODULE, PATH) };
    if (label.dll && label.clz) labels.push(label);
  }
  return labels;
}

/** ... and back. */
export function labelBytes(labels: readonly Label[]): Uint8Array {
  const bytes = new Uint8Array(PLACES * LABEL), view = new DataView(bytes.buffer);
  const write = (text: string, from: number, room: number): void => { for (let i = 0; i < Math.min(text.length, room - 1); i++) bytes[from + i] = text.charCodeAt(i); };
  for (const { type, dll, clz } of labels) {
    if (!(type > 0 && type < PLACES)) continue;
    const at = type * LABEL;
    view.setUint32(at, type, true);
    write(dll, at + 4, MODULE);
    write(clz, at + 4 + MODULE, PATH);
  }
  return bytes;
}

// ------------------------------------------------------------------ in a description

/** What any variant of it wears. */
export const loadDescribed = (io: LooseIo, looks: Pick<Looks, 'c'>): Promise<void> => loadNamed(io, looks.c.clothesNamed ?? []);

/** Gives a new pet what its description says. */
export function dressDescribed({ drawer: { adult } }: Dressed): void {
  const looks = adult!, garments = [...looks.flatClothing.map((g) => ({ ...g, as: 'flat' })), ...looks.addClothing.map((g) => ({ ...g, as: 'add' }))];
  if (!garments.length) return;
  looks.clothing = null;
  const outfit = Outfit.of(looks);
  for (const { as, slot: type, dll, clz, removesSlot } of garments) {
    if (removesSlot) outfit.clear(type);
    else give(looks, kitOf(nameIn(dll))?.for(looks.species).find((g) => g.kind === as && g.type === type), { type, dll, clz });
  }
}

function give(looks: Looks, garment: Garment | undefined, label: Label): void {
  if (garment) Outfit.of(looks).addTo(garment, { ...label, type: garment.type }, null, true);
}

/** What a garment of a kit is called when it is put on. */
export const labelOf = (kit: Kit, { type }: Garment): Label => ({ type, dll: moduleOf(kit.name), clz: kit.path });
