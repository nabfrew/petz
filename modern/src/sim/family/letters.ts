// Names and other texts of the player's in what is known of a pet. The original has a byte for a letter, those of
// Western Europe (code page 1252), and so have these as long as that is enough; a text with any other letter is kept
// in units of 16 bits, whole. In our files they are plain text (files/pet-file.ts).

export type Letters = Uint8Array | Uint16Array;

export function letters(text: string): Letters {
  const units = Uint16Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));
  return units.some((unit) => unit > 0xff) ? units : Uint8Array.from(units);
}
/** What became of a name before that was so: of every letter only the lower half, and the end where that was 0. */
export function asOnce(name: string): string {
  return Array.from(name, (c) => String.fromCharCode(c.charCodeAt(0) & 0xff)).join('').split('\0')[0]!;
}

const BYTES: ReadonlyMap<string, number> = (() => {
  const all = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i));
  return new Map([...all].map((c, i) => [c, i] as const).filter(([c]) => !/\p{Cc}/u.test(c)));
})();
/** Those that are no other letter with something on it. */
const NEAREST: Readonly<Record<string, string>> = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', Ħ: 'H', ħ: 'h', ı: 'i', Ŧ: 'T', ŧ: 't' };
/** The original's byte for a letter; of one that it does not have that of the letter it is without its marks; else null. */
export function byteOf(letter: string): number | null {
  return BYTES.get(letter) ?? BYTES.get(NEAREST[letter] ?? letter.normalize('NFD').replace(/\p{M}/gu, '')) ?? null;
}
