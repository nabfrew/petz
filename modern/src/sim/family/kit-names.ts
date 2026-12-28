// The names of what a pet is made of, by which it is loaded ahead: the description of its breed's looks, or its own. A
// mixed pet's are in its own file, as descriptions; while the game runs they go by a made-up file name.

/** Descriptions of mixed pets, which are in no file: by upper-case file name. */
export const OWN_DESCRIPTIONS = new Map<string, string>();

const hash = (text: string): number => [...text].reduce((h, c) => Math.imul(h ^ (c.charCodeAt(0) & 0xff), 0x01000193) >>> 0, 0x811c9dc5);

/** The name for a description, which from then on can be read under it; null for none. */
export function newbornLnz(module: string, text: Uint8Array | string | null | undefined): string | null {
  const s = text instanceof Uint8Array ? Array.from(text, (c) => String.fromCharCode(c)).join('') : text;
  if (!s) return null;
  const name = `MIX${hash(s).toString(16).toUpperCase().padStart(8, '0')}.lnz`;
  OWN_DESCRIPTIONS.set(name.toUpperCase(), s);
  return `${module}/LNZ/${name}`;
}

/** A pet's two descriptions in one name; no second one: its breed's young. */
export const kitName = ([grown, young]: readonly [string, string | null]): string => (young === null ? grown : `${grown}|${young}`);
export const kitLnz = (name: string): [grown: string, young: string | null] => { const [grown, young] = name.split('|'); return [grown!, young ?? null]; };
