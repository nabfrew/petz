// The words the player can say to the pets, from the game's own files: one for the whole game, and one that comes with
// each toy that has a name to be called by (the Milk Bottle). A word goes by its place in the list of all of them, and
// a pet's name by the pet's place in the household: those are the numbers that pets are told (mind/events.ts).
import { Said } from '../mind/commands';
import { textsOf, type Installed } from '../session/installed';

/** The kinds of meaning, as the files call them; what a pet makes of each is in mind/commands.ts. */
const MEANINGS = ['generalSound', 'myName', 'otherName', 'positiveFeedback', 'negativeFeedback', 'getAttention', 'beQuiet', 'comeHere', 'fetchPrefix', 'sit', 'rollover', 'playDead', 'hold', 'speak', 'up',
  'down', 'hide', 'beg', 'userName', 'ball', 'stick', 'milkBottle', 'tossToy', 'foodBowl', 'brush', 'chewMan', 'clothes', 'shell', ...Array.from({ length: 49 }, (_, i) => `future${String(i + 1).padStart(2, '0')}`)];
const TAG = 'eWordConceptIndex_';
const SOUND = 0, MY_NAME = 1, OTHER_NAME = 2;

/** Nothing was said; something was, but no word that the game knows; the first of the names. */
export const NOTHING = -1, NO_WORD = -2, NAMES = 1000;
/** A word with this added: what it names is to be fetched (CH-18). */
export const TO_FETCH = 500;
const NAMES_END = 10_000;

export interface Word { readonly text: string; readonly meaning: number }

/** A file: a meaning, then its words in quotes, the last one empty; behind a semicolon nothing counts. What follows a meaning that is none is not read. */
export function readWords(file: string): Word[] {
  const parts = [...file.replace(/\r/g, '').matchAll(/;[^\n]*|"([^"\t\n]*)"?|[^\t\n ,;"][^\t\n ,]*/g)].filter(([all]) => !all.startsWith(';')), words: Word[] = [];
  for (let i = 0; i < parts.length;) {
    const tag = parts[i++]![0], meaning = tag.startsWith(TAG) ? MEANINGS.indexOf(tag.slice(TAG.length)) : -1;
    if (meaning < 0) break;
    for (let text; i < parts.length && (text = parts[i++]![1] ?? parts[i - 1]![0]) !== '';) words.push({ text, meaning });
  }
  return words;
}

export class Vocabulary {
  /** Those of one meaning stand together, whichever files they are from. */
  readonly words: readonly Word[];

  constructor(files: readonly string[]) {
    const byMeaning = new Map<number, Word[]>();
    for (const word of files.flatMap(readWords)) byMeaning.set(word.meaning, [...byMeaning.get(word.meaning) ?? [], word]);
    this.words = [...byMeaning.values()].flat();
  }

  static async load(io: { fetchBuf(path: string): Promise<ArrayBuffer> }, manifest: Readonly<Record<string, readonly string[]>>, toys: readonly Installed[]): Promise<Vocabulary> {
    const HAS_WORDS = 0x80, FILES_NAME = 1002, read = async (path: string): Promise<string> => new TextDecoder('latin1').decode(await io.fetchBuf(path));
    const ofToys = toys.filter((toy) => toy.flags & HAS_WORDS && !toy.extra).map(async ({ module }) => read(`${module}/TXT/VOICEREC_${(await textsOf(io, manifest, module)).get(FILES_NAME)!.toUpperCase()}.txt`));
    return new Vocabulary(await Promise.all([read('Petz_4_Rez/TXT/VOICEREC_GLOBAL.txt'), ...ofToys]));
  }

  /** Whether there are words with this meaning. */
  getConcept(meaning: number): boolean { return this.words.some((w) => w.meaning === meaning); }

  /** The words with this meaning, without those that only say more than another of them ("get the ball": "ball"). */
  shortest(meaning: number): string[] {
    const all = this.words.filter((w) => w.meaning === meaning).map((w) => w.text);
    return all.filter((text) => !all.some((other) => other !== text && ` ${text} `.includes(` ${other} `)));
  }

  /** How one asks for what a word names: "fetch the ball". */
  asking(word: number): string {
    const { text, meaning } = this.words[word]!;
    return meaning === Said.anything ? 'fetch' : /^(get|bring) /.test(text) ? text : `fetch the ${text}`;
  }

  /** What a number means to the pet of that name. */
  conceptForPhrase(phrase: number, name: string, names: readonly string[]): number {
    if (phrase === NO_WORD) return SOUND;
    if (phrase >= NAMES && phrase < NAMES_END) return names[phrase - NAMES] === name ? MY_NAME : OTHER_NAME;
    if (phrase >= TO_FETCH && phrase < NAMES) return Said.fetch + (this.words[phrase - TO_FETCH]?.meaning ?? Said.anything);
    return this.words[phrase]?.meaning ?? -1;
  }

  /** The original's way: the whole of what was said is a word of the list or a name; capitals and more than one space make no difference. */
  exactly(said: string, names: readonly string[]): number {
    const plain = said.split(/\s+/).filter(Boolean).join(' ').toLowerCase(), is = (text: string): boolean => text.toLowerCase() === plain;
    const word = this.words.findIndex((w) => is(w.text)), name = names.findIndex(is);
    return word >= 0 ? word : name >= 0 ? NAMES + name : NO_WORD;
  }
}
