// What a sentence says to the pets (CH-08). Today's recognisers write down whatever was said ("Pepper, come here,
// please!"), not one word of a list: here the words that the game knows are found in it, and who is meant.
import { Said } from '../mind/commands';
import type { Vocabulary } from './vocabulary';

/** Something to be told to the pets. */
export interface Order {
  /** The word's place in the vocabulary, or the name itself. */
  readonly what: number | string;
  /** For the pets of these names; none: for whoever listens. */
  readonly to: readonly string[];
  /** It is to be fetched (CH-18). */
  readonly fetch?: boolean;
}

/** Small letters and figures of any script, with single spaces between the words: "Where's" is "wheres", as in the game's files. */
export const plain = (text: string): string => text.normalize('NFD').replace(/[\p{M}'\u2018\u2019`\u00b4]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** What a recogniser writes, or people say, for a word of the game's. */
const SAME_AS: Readonly<Record<string, string>> = { disc: 'disk', frisbee: 'disk', lay: 'lie', heal: 'heel' };
/** Nobody makes anything of these: they are passed over when there is something else in the sentence. */
const WITHOUT_EFFECT: ReadonlySet<number> = new Set([5, 6, Said.anything, Said.lastKnown, Said.doll]);
/** Praise to the original; before an order they only call somebody. */
const GREETINGS: ReadonlySet<string> = new Set(['hi', 'hello', 'hey', 'hi there']);
/** Parts of names that are not enough of one. */
const TITLES: ReadonlySet<string> = new Set(['the', 'mister', 'miss', 'mrs', 'lady', 'lord', 'sir', 'big', 'little', 'old', 'and', 'von', 'van']);

/** The sounds of a word, roughly, without its vowels: "Max" and "macs" are the same. */
export function soundsOf(word: string): string {
  const s = word.replace(/ /g, '').replace(/^wr/, 'r').replace(/^kn/, 'n').replace(/ch(?=[lr])/g, 'k').replace(/t?ch|sh/g, '$').replace(/ph/g, 'f').replace(/ck|q/g, 'k').replace(/x/g, 'ks')
    .replace(/c(?=[eiy])|z/g, 's').replace(/c/g, 'k').replace(/dg|g(?=[ei])/g, 'j').replace(/th/g, 't');
  return s.slice(0, 1).replace(/[aeiou]/, 'a') + s.slice(1).replace(/[aeiouhwy]/g, '').replace(/(.)\1+/g, '$1');
}
/** How many letters have to be changed, put in, left out or swapped to make one word the other. */
export function lettersApart(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1, swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? rows[i - 2]![j - 2]! + 1 : Infinity;
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + same, swapped);
    }
  }
  return rows[a.length]![b.length]!;
}
/** May this be how a recogniser spells that name? The fewer letters it has the less it may differ. Null: no. */
function likeness(name: string, heard: string): number | null {
  const [a, b] = [name, heard].map((x) => x.replace(/ /g, '')) as [string, string], apart = lettersApart(a, b);
  if (apart === 0) return 0;
  const [one, two] = [soundsOf(a), soundsOf(b)];
  if (a.length < 3 || b.length < 2 || one[0] !== two[0]) return null;
  return one === two && (one.length >= 3 || apart === 1) || (a.length >= 4 && apart === 1) || (a.length >= 7 && apart === 2) ? apart : null;
}

type Found = { readonly length: number; readonly name?: string; readonly word?: number; readonly fetch?: boolean };

/** "Fetch the ball", "bring me my ball", "get your ball"; but not "where's the ball". */
const FETCHING: ReadonlySet<string> = new Set(['fetch', 'bring', 'get']);

/** All that is said in a text, in its order. Nothing: no word of it is known. `canFetch`: things can be asked for. */
export function understand(text: string, vocabulary: Vocabulary, names: readonly string[], canFetch = false): Order[] {
  const said = plain(text).split(' ').filter(Boolean).map((w) => SAME_AS[w] ?? w);
  const words = vocabulary.words.map((w) => plain(w.text).split(' ')), called = names.map((name) => ({ name, parts: plain(name).split(' ').filter(Boolean) })).filter((n) => n.parts.length);
  const isAt = (parts: readonly string[], at: number): boolean => parts.every((p, i) => said[at + i] === (SAME_AS[p] ?? p));

  const wordAt = (at: number): Found | null => words.reduce<Found | null>((best, parts, word) => (parts.length > (best?.length ?? 0) && isAt(parts, at) ? { length: parts.length, word } : best), null);
  const nameAt = (at: number): Found | null => called.reduce<Found | null>((best, { name, parts }) => (parts.length > (best?.length ?? 0) && isAt(parts, at) ? { length: parts.length, name } : best), null);
  /** One part of a longer name that no other pet has. */
  const partAt = (at: number): Found | null => {
    const w = said[at]!, whose = w.length < 3 || TITLES.has(w) ? [] : called.filter(({ parts }) => parts.includes(w));
    return whose.length === 1 ? { length: 1, name: whose[0]!.name } : null;
  };
  /** A name spelt otherwise, also in more or fewer words ("Cup cake"), as long as those mean nothing else. */
  const likeAt = (at: number): Found | null => {
    let best: Found | null = null, least = Infinity;
    for (const { name, parts } of called) {
      for (let length = 1; length <= parts.length + 1 && at + length <= said.length && (length === 1 || !wordAt(at + length - 1)); length++) {
        const apart = likeness(parts.join(' '), said.slice(at, at + length).join(' '));
        if (apart !== null && apart < least) { least = apart; best = { length, name }; }
      }
    }
    return best;
  };

  const found: (Found & { at: number })[] = [];
  for (let at = 0; at < said.length;) {
    // (a pet that is called Sweetie is called, not praised)
    const word = wordAt(at), name = nameAt(at), exact = name && name.length >= (word?.length ?? 0) ? name : word, it = exact ?? partAt(at) ?? likeAt(at);
    if (it) found.push({ ...it, at });
    at += it?.length ?? 1;
  }
  return ordersOf(canFetch ? asksFor(said, found, vocabulary) : found, vocabulary);
}

/**
 * Which of the things are to be fetched: those with "fetch" or the like before them, and nothing else that they are told in
 * between. "Fetch" and "bring" without a thing mean anything there is.
 */
function asksFor(said: readonly string[], found: readonly (Found & { at: number })[], vocabulary: Vocabulary): Found[] {
  const fetchWord = vocabulary.words.findIndex((w) => w.meaning === Said.anything), out: Found[] = [];
  let asked = '', isNamed = false, at = 0;
  const listen = (end: number): void => {
    for (; at < end; at++) {
      if (FETCHING.has(said[at]!) && !/^(dont|not|never)$/.test(said[at - 1] ?? '')) { asked = said[at]!; isNamed = false; } else if (/^wheres?$/.test(said[at]!)) asked = '';
    }
  };
  const orAnything = (): void => { if (asked && asked !== 'get' && !isNamed) out.push({ length: 1, word: fetchWord, fetch: true }); asked = ''; };
  for (const it of found) {
    const meaning = it.word === undefined ? null : vocabulary.words[it.word]!.meaning, isThing = meaning !== null && meaning > Said.lastKnown;
    listen(it.at);
    if (isThing || meaning === Said.anything) listen(it.at + it.length); else if (meaning !== null) orAnything();
    at = it.at + it.length;
    if (meaning === Said.anything && asked) continue;
    out.push(isThing && asked ? { ...it, fetch: true } : it);
    isNamed ||= isThing;
  }
  listen(said.length);
  orAnything();
  return out;
}

type Told = { readonly word: number; readonly fetch: boolean };
/** Who is told what: a name counts for what comes after it, up to the next; before the first it is that one who is meant ("Sit, Pepper"). */
function ordersOf(found: readonly Found[], vocabulary: Vocabulary): Order[] {
  const parts: { to: string[]; does: Told[] }[] = [{ to: [], does: [] }];
  for (const { name, word, fetch } of found) {
    let last = parts[parts.length - 1]!;
    if (name === undefined) { last.does.push({ word: word!, fetch: !!fetch }); continue; }
    if (last.does.length) parts.push(last = { to: [], does: [] });
    if (!last.to.includes(name)) last.to.push(name);
  }
  const first = parts[0]!;
  if (!first.to.length && parts.length > 1) first.to.push(...parts[1]!.to);

  const meaning = ({ word }: Told): number => vocabulary.words[word]!.meaning, all = parts.flatMap((p) => p.does);
  const isWeak = (it: Told): boolean => !it.fetch && (WITHOUT_EFFECT.has(meaning(it)) || GREETINGS.has(vocabulary.words[it.word]!.text)), hasMore = all.some((it) => !isWeak(it));
  const told = parts.map(({ to, does }) => ({ to, kept: does.filter((it) => !hasMore || !isWeak(it)).filter((it, k, list) => !k || meaning(it) !== meaning(list[k - 1]!) || it.fetch !== list[k - 1]!.fetch) }));
  const isTold = (name: string): boolean => told.some(({ to, kept }) => kept.length > 0 && to.includes(name));
  // (who is only called hears the name; for others it says who is meant)
  return told.flatMap(({ to, kept }): Order[] => (kept.length ? kept.map(({ word, fetch }) => ({ what: word, to, ...(fetch && { fetch }) })) : to.filter((name) => !isTold(name)).map((name) => ({ what: name, to: [name] }))));
}
