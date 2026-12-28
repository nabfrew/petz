// The game's dialog resources, as Windows has them in a program: what is in a dialog, and where.
import type { Template, TemplateItem } from './dialogs';

/** What Windows' own controls go by. */
const KINDS: Readonly<Record<number, string>> = { 0x80: 'button', 0x81: 'edit', 0x82: 'static', 0x83: 'listbox', 0x84: 'scrollbar', 0x85: 'combobox' };
const HAS_FONT = 0x40, NUMBER_FOLLOWS = 0xffff;

export function parseDialog(file: ArrayBuffer): Template {
  const v = new DataView(file), isNewer = v.getUint16(0, true) === 1 && v.getUint16(2, true) === 0xffff;
  let at = 0;
  const skip = (bytes: number): void => { at += bytes; }, short = (): number => { skip(2); return v.getInt16(at - 2, true); }, word = (): number => short() & 0xffff, long = (): number => { skip(4); return v.getUint32(at - 4, true); };
  const text = (): string => { let s = ''; for (let c; (c = word());) s += String.fromCharCode(c); return s; };
  const textOrNumber = (): string | number => { if (word() === NUMBER_FOLLOWS) return word(); at -= 2; return text(); };
  const place = (): Pick<TemplateItem, 'x' | 'y' | 'cx' | 'cy'> => ({ x: short(), y: short(), cx: short(), cy: short() });
  /** (The two kinds of resource have the same in another order.) */
  const styleOf = (): number => { if (isNewer) { skip(8); return long(); } const style = long(); skip(4); return style; };

  if (isNewer) skip(4);
  const style = styleOf(), count = word(), { cx, cy } = place();
  textOrNumber();                                          // its menu, its class
  textOrNumber();
  const title = text();
  if (style & HAS_FONT) { skip(isNewer ? 6 : 2); text(); }
  const items = Array.from({ length: count }, (): TemplateItem => {
    at = (at + 3) & ~3;
    const look = styleOf(), its = place(), id = isNewer ? long() : word(), kind = textOrNumber(), words = textOrNumber();
    skip(word());
    return { id: id === 0xffff || id === 0xffffffff ? -1 : id, style: look, ...its, cls: String(typeof kind === 'number' ? KINDS[kind] ?? kind : kind).toLowerCase(), text: words };
  });
  return { title, cx, cy, items };
}
