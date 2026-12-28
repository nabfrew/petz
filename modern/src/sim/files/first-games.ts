// The pets of Dogz 1.0 and Catz 1.0. Each game had one, and wrote down in a settings file ("dogz.ini"; for Catz a
// ".cat") what it is called, how old it is and which breed; and which colours the player had given it, for a dog in a
// file of its own ("saved.lnz"). bringing-pets.ts makes a pet of ours with these.
import { LineReader } from '../looks/line-reader';
import type { OriginalPaint } from './original-file';
import { noPaint } from './pet-file';

/** Its breed as a file of the game, our breed, and which of our variants looks most as it did there. */
interface Breed { file: string; module: string; coat: number }
const DOGS: readonly Breed[] = [
  { file: 'bigdog.lnz', module: 'Dogz/Great_Dane', coat: 0x7463 }, { file: 'bulldog.lnz', module: 'Dogz/Bulldog', coat: 0x2c9 }, { file: 'chiua.lnz', module: 'Dogz/Chihuahua', coat: 0x47b9 },
  { file: 'scotty.lnz', module: 'Dogz/Scottie', coat: 0x64e2 }, { file: 'terrier.lnz', module: 'Dogz/Mutt', coat: 0x3cc },
];
const CATS: readonly Breed[] = [
  { file: 'aclown.lnz', module: 'Catz/Calico', coat: 0x20e2 }, { file: 'ahunter.lnz', module: 'Catz/B+W_Shorthair', coat: 0x7721 }, { file: 'apersian.lnz', module: 'Catz/Persian', coat: 0x52d1 },
  { file: 'asiamese.lnz', module: 'Catz/Siamese', coat: 0x221c }, { file: 'ascaredy.lnz', module: 'Catz/Orange_Shorthair', coat: 0x432 },
];

export interface FirstGamePet { name: string; /** In its years. */ years: number; module: string; isDog: boolean; coat: number; /** null: it looks as its breed does. */ paint: OriginalPaint | null }

/** More files that were chosen with it, by their names in small letters. */
export type Companions = ReadonlyMap<string, Uint8Array>;

const letters = (file: Uint8Array): string => { let s = ''; for (const b of file) s += String.fromCharCode(b); return s; };
const baseName = (path: string): string => path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1).toLowerCase();

// ---------------------------------------------------------------- settings files

/** One section of a settings file as Windows reads it: capitals do not matter, of two lines with one name the first counts. */
export function settingsIn(file: Uint8Array, section: string): Map<string, string> | null {
  let found: Map<string, string> | null = null;
  // (blanks and all that has no picture)
  const trim = (s: string): string => s.replace(/^[\0-\x20]+|[\0-\x20]+$/g, '');
  for (const raw of letters(file).split(/[\r\n]/)) {
    const line = trim(raw), is = line.indexOf('=');
    if (line.startsWith('[')) {
      if (found) return found;
      if (trim(line.slice(1).split(']')[0]!).toLowerCase() === section) found = new Map();
    } else if (found && is >= 0) {
      const name = trim(line.slice(0, is)).toLowerCase(), value = trim(line.slice(is + 1)), [quote] = value;
      if (!found.has(name)) found.set(name, value.length > 1 && (quote === '"' || quote === "'") && value.endsWith(quote) ? value.slice(1, -1) : value);
    }
  }
  return found;
}
const numberIn = (text: string | undefined, otherwise: number): number => { const n = /^\s*([+-]?\d{1,9})/.exec(text ?? ''); return n ? Number(n[1]) : otherwise; };

// ---------------------------------------------------------------- colours

/**
 * The colours of those games' palettes as ours: for each of the 256 the ten shades that are nearest, the first at 10.
 * (Made from the palettes in the original. It took the wrong ramp for most of the dogs' colours: OB-454.)
 */
const NEAREST = {
  cat: '38d6ebe1c1114414eded2e9a87a6333333333311111111112222222222bbbbbbbbbb44444444446666666666aaaaaaaaaa666666666688888888887777777777'
    + '12c111111122336898888858425c33224454333222c1111111116aaacc41dd3ddddddd1e1bb131be1bb3eeeeeeeeeeeee33333333333333333333311c8dae7e1',
  dog: '38d6ebe1c1114414cccccc666666666666888888555555888888555555ddddddccccccaaaaaa888888777777eeeeeeeeeeee333333666666eeeeee6666661111'
    + '116666661887777a3eeeeedededde33ddeed333222c1111111116aaacc412bb95ee8156a6cac11add111ddd111c75887e7777181187887766776a711c8dae7e1',
} as const;
export const nearestColour = (colour: number, isDog: boolean): number => 10 * parseInt(NEAREST[isDog ? 'dog' : 'cat'][colour & 0xff]!, 16);

interface Coat { lids: number; balls: number[] }
/** So many balls have a colour in those files, and so many of them are the pet's. (Eyes, nose and tongue stay as they are.) */
const LISTED = 0x43, BALLS = 0x41;
const KEEP = { dog: [14, 38, 8, 32, 63, 64, 55], cat: [27, 28, 14, 15, 55, 56, 37, 57, 58, 59, 60, 61, 62] } as const;
const NONE = -1;

/** A description of one of those games. A line that should have a number and has none ends the list. */
export function coatIn(file: Uint8Array): Coat {
  const lines = letters(file).split('\x1a')[0]!.split(/\r?\n/), coat: Coat = { lids: NONE, balls: [] };
  const under = (title: string, most: number): number[] => {
    const at = lines.findIndex((line) => line.startsWith(title)), found: number[] = [];
    for (let i = at + 1; at >= 0 && found.length < most && i < lines.length; i++) {
      if (!lines[i]!.trim()) continue;
      const n = /^\s*([+-]?\d{1,9})/.exec(lines[i]!);
      if (!n) break;
      found.push(Number(n[1]));
    }
    return found;
  };
  coat.lids = under('[256 Eyelid Color]', 1)[0] ?? NONE;
  coat.balls = under('[256 Ball Color]', LISTED).slice(0, BALLS);
  return coat;
}

/** What the player has painted: where its colours are not its breed's (null: we do not know those). null: nothing. */
function paintOf(own: Coat, breed: Coat | null, isDog: boolean): OriginalPaint | null {
  const lids = own.lids === breed?.lids ? NONE : own.lids, balls = own.balls.map((c, i) => (c === breed?.balls[i] ? NONE : c));
  for (const ball of KEEP[isDog ? 'dog' : 'cat']) if (ball < balls.length) balls[ball] = NONE;
  if (lids < 0 && balls.every((c) => c < 0)) return null;
  const paint = noPaint(), none = NONE >>> 0;
  balls.forEach((c, ball) => { if (c >= 0) { paint.painted[ball] = 1; paint.balls[ball] = nearestColour(c, isDog); } });
  return { ...paint, isThere: 1, lids: lids < 0 ? none : nearestColour(lids, isDog), furs: paint.furs.map(() => none) };
}

// ---------------------------------------------------------------- the pets

export const firstGameOf = (file: Uint8Array): 'dog' | 'cat' | null => (settingsIn(file, 'dogz') ? 'dog' : settingsIn(file, 'catz') ? 'cat' : null);

/** Throws when there is no pet in it. */
export function readFirstGame(file: Uint8Array, more: Companions): FirstGamePet {
  const isDog = firstGameOf(file) === 'dog', says = settingsIn(file, isDog ? 'dogz' : 'catz'), get = (name: string): string | undefined => says?.get(name.toLowerCase());
  const name = get(isDog ? 'Pet Name' : 'petName') ?? '', lookedLike = baseName(get(isDog ? 'Your Pet' : 'Cat1') ?? ''), breed = (isDog ? DOGS : CATS).find((b) => b.file === lookedLike);
  if (!name || !breed) throw new Error('there is no pet in this file');
  const saved = more.get('saved.lnz'), colours = get('saved Cat 256 color'), usual = more.get(breed.file);
  let own: Coat | null = null;
  if (isDog) own = saved ? coatIn(saved) : null;
  else if (colours) own = { lids: numberIn(get('saved Cat 256 eyelid color'), NONE), balls: numbersOf(colours).slice(0, BALLS) };
  return { name, years: numberIn(get(isDog ? 'age' : 'Age1'), 1), module: breed.module, isDog, coat: breed.coat, paint: own && paintOf(own, usual ? coatIn(usual) : null, isDog) };
}

function numbersOf(line: string): number[] {
  const reader = new LineReader(line), all: number[] = [];
  while (all.length < LISTED && reader.more()) { const n = reader.readInt(null); if (n === null || reader.failed()) break; all.push(n); }
  return all;
}
