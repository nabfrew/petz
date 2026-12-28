// The pets' files of Petz II: a head like that of the later games, then one block of numbers. Such a pet has no genes
// and no sex yet, and its coat is only a number: bringing-pets.ts makes a pet of the same breed with these.
import { text } from './bytes';
import { V2_BLOCK, VERSION2, checksum, loadinfoChecksum, readLoadinfo } from './original-file';

/** What the breeds were called: in English, German, French and Italian. */
const NAMES: Readonly<Record<string, readonly string[]>> = {
  'Dogz/Bulldog': ['Bulldog', 'Boxer', 'Bouledogue'],
  'Dogz/Chihuahua': ['Chihuahua'],
  'Dogz/Great_Dane': ['Great Dane', 'Rottweiler', 'Danois', 'Grande danese'],
  'Dogz/Mutt': ['Mutt', 'K\xf6ter', 'Corniaud', 'Meticcio'],
  'Dogz/Scottie': ['Scottie', 'Scottish Terrier', 'Scotchterrier', 'Scottish-terrier', 'Terrier Scozzese'],
  'Catz/B+W_Shorthair': ['B+W Shorthair', 'Schwarzweisse', 'N+B \xe0 poils ras', 'Pelo Corto B e N'],
  'Catz/Calico': ['Calico', 'Kattunkatze', 'Calicot'],
  'Catz/Orange_Shorthair': ['Orange Shorthair', 'Kurzhaarkatze', 'Roux \xe0 poils ras', 'Soriano Fulvo'],
  'Catz/Persian': ['Persian', 'Perserkatze', 'Persan', 'Persiano'],
  'Catz/Siamese': ['Siamese', 'Siamkatze', 'Siamois'],
};

/** Our breed of that name; null: we have none. */
export function secondGameBreed(name: string, isDog: boolean): string | null {
  const wanted = name.toLowerCase(), kind = isDog ? 'Dogz/' : 'Catz/';
  return Object.keys(NAMES).find((module) => module.startsWith(kind) && NAMES[module]!.some((n) => n.toLowerCase() === wanted)) ?? null;
}

export interface SecondGamePet {
  breed: string;
  isDog: boolean;
  /** Which of its breed's variants it is. */
  coat: number;
  /** By the numbers of the needs; the age is that of our game. */
  needs: number[];
  /** By their names in an original record: its patience, when it was last fed ... */
  numbers: Record<string, number>;
  /** For eight kinds of treat what it does at each gesture. */
  tricks: Uint8Array;
}

const HEAD = 0x320;
/** The first numbers of the block. (`unused`: the later games keep no such number, and did not save it.) */
const FIRST = ['flag_04', 'f08', 'f0c', 'f10', 'f14', 'f18', 'neglect_limit', 'unused', 'f24', 'runaway_limit', 'flag_2c', 'time_30', 'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved', 'coat'] as const;
const TRICKS_AT = 0x450c, TRICKS_OF_A_TREAT = 300, TREATS = [0x14, 0x15, 0x16, 0x17, 0xf, 0xe, 0x11, 0x10];
const NEEDS_AT = [0x7c98, 0x7c9c, 0x7ca0, 0x7ca4, 0x7ca8, 0x7cac, 0x7cd0, 0x7cd4, 0x7cd8], OLDER = 12;

export const isSecondGame = (file: Uint8Array): boolean => file.length >= HEAD && readLoadinfo(file).version === VERSION2;

/** Throws when it is not whole. Behind the block there is a portrait, which nobody needs. (Between the first numbers and
 *  the tricks is what the pet had come to think of others. What its numbers mean is not known.) */
export function readSecondGame(file: Uint8Array): SecondGamePet {
  const head = readLoadinfo(file), block = file.subarray(HEAD, HEAD + V2_BLOCK);
  if (head.version !== VERSION2 || block.length < V2_BLOCK || loadinfoChecksum(head) !== head.loadinfo_checksum || checksum(block) !== head.petzinfo_checksum) throw new Error('the pet\'s file is damaged');
  const view = new DataView(block.buffer, block.byteOffset, block.length), { coat, unused: _, ...numbers } = Object.fromEntries(FIRST.map((name, i) => [name, view.getInt32(4 * i, true)])) as Record<(typeof FIRST)[number], number>;
  const tricks = new Uint8Array(TREATS.length * TRICKS_OF_A_TREAT);
  TREATS.forEach((place, i) => { const at = TRICKS_AT + place * TRICKS_OF_A_TREAT; tricks.set(block.subarray(at, at + TRICKS_OF_A_TREAT), i * TRICKS_OF_A_TREAT); });
  const needs = NEEDS_AT.map((at) => view.getInt32(at, true));
  needs[needs.length - 1]! += OLDER;
  return { breed: text(head.breed), isDog: head.load_type === 1, coat, needs: needs.map((n) => Math.max(0, Math.min(100, n))), numbers: { ...numbers, flag_04: 0, flag_2c: numbers.flag_2c ? 1 : 0 }, tricks };
}
