// The game's menus as plain data: what the engine's menu bar and popups hold, less what this
// version does not have.

export interface Picture { w: number; h: number; rgba: Uint8ClampedArray<ArrayBuffer> }

export interface MenuItem {
  id: number;
  text: string;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  sub?: MenuItem[];
  /** The Paint Can's colours: css colours side by side. */
  swatch?: string[];
  /** A pet or a breed: its picture (made by the game, or a file of the game's data). */
  portrait?: Picture | null;
  image?: string;
  /** Beside the words: a place's little picture (place-pictures.ts). */
  icon?: Picture;
  sex?: 'female' | 'male';
  runaway?: boolean;
}

/**
 * Commands left out, by id: they lead to parts of the original this version does not have (yet),
 * or that make no sense in a browser.
 */
export const LEFT_OUT: ReadonlySet<number> = new Set([
  11020,                                      // www.petz.com in the Go To menu: the page puts its own there (withWebItems)
  20020,                                      // the Windows help file
  20021,                                      // How To Order: nobody sells it
]);

/** www.petz.com in the Go To menu: the page's to open, the engine knows nothing of it. */
export const WEB_SITE = 11020;
/** The same in the Web menu, and the Web Fun Pack there: pages from the CD, in a tab of their own. */
export const WEB_SITE_TOO = 20048, FUN_PACK = 20047;
/** The Travel Diary in the Petz menu: the page's too. */
export const TRAVEL_DIARY = 20034;
/** The Petz Publisher in the Web menu, and in the Go To menu (shell/publisher-view.ts). */
export const PUBLISHER = 20044, PUBLISHER_TOO = 11022;
/** The Playscene Editor in the Go To menu: the page's too (shell/scene-editor.ts). */
export const SCENE_EDITOR = 11003;
/** Activate Screen Saver Now: the page makes room for it first. */
export const SAVER_NOW = 20001;
/** Of the engine's own menus: the page does these. */
export const THE_PAGES: ReadonlySet<number> = new Set([WEB_SITE_TOO, FUN_PACK, TRAVEL_DIARY, PUBLISHER, PUBLISHER_TOO]);
const EXIT = 11021;
/** The Go To menu with it, where the original has it: before Exit. */
export function withWebItems(items: readonly MenuItem[]): MenuItem[] {
  const at = items.findIndex((i) => i.id === EXIT), end = at < 0 ? items.length : at;
  return [...items.slice(0, end), { id: WEB_SITE, text: 'www.petz.com' }, { id: PUBLISHER_TOO, text: 'Petz Publisher' }, { id: 0, text: '', separator: true }, ...items.slice(end)];
}

/** Those that do more than their words say: Petz 4's own files come in the way of Petz 3's. */
const WORDS: Readonly<Record<number, string>> = { 20039: 'Import Petz 3 or 4...' };

const isLeftOut = (id: number | null): boolean => id !== null && LEFT_OUT.has(id);

/** "&Rename Petz...\tCtrl+R" -> "Rename Petz..." */
export const menuText = (s: string): string => s.split('\t')[0]!.replace(/&(.)/g, '$1');

/** One of the engine's popup items. */
export interface EngineItem { id?: number | null; text?: string; sep?: boolean; disabled?: boolean; checked?: boolean; sub?: readonly EngineItem[] | null }

/** The engine's items as ours: without what is left out, and without separators that then separate nothing. */
export function cleanMenu(items: readonly EngineItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of items) {
    if (it.sep) {
      if (out.length && !out[out.length - 1]!.separator) out.push({ id: 0, text: '', separator: true });
      continue;
    }
    if (isLeftOut(it.id ?? null)) continue;
    const m: MenuItem = { id: it.id ?? 0, text: WORDS[it.id ?? 0] ?? menuText(it.text ?? '') };
    if (it.checked) m.checked = true;
    if (it.sub) {
      m.sub = cleanMenu(it.sub);
      if (!m.sub.length) m.disabled = true;
    }
    if (it.disabled) m.disabled = true;
    out.push(m);
  }
  while (out[out.length - 1]?.separator) out.pop();
  return out;
}
