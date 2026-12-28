// The game's dialogs as plain data: what each one says and asks, for the page to show as it likes,
// and what the engine wants to hear back. The words come from the game's own dialog resources
// (their "templates"), so none are written here.
//
// `describe` turns a template into blocks: texts, fields with their labels, check boxes, groups.
// That covers any dialog; `dialogFor` adds what the common ones need.
import { NO_PETS_YET, SAVER_OPTIONS } from '@/sim/session/screen-saver';
import type { Picture } from './menus';

/** One control of a dialog resource, in the resource's own units. */
export interface TemplateItem { id: number; cls: string; style: number; x: number; y: number; cx: number; cy: number; text: string | number }
export interface Template { title: string; cx: number; cy: number; items: TemplateItem[] }

export type Value = string | number | boolean;

export type Block =
  | { type: 'text'; id: number; text: string; heading?: boolean }
  | { type: 'field'; id: number; label: string; value: string; lines?: number }
  | { type: 'info'; id: number; label: string; text: string }
  | { type: 'check'; id: number; label: string; value: boolean; /** Off while this other check box is off. */ needs?: number }
  | { type: 'radio'; id: number; label: string }
  | { type: 'once'; id: number; label: string; note: string }
  | { type: 'list'; id: number; options: string[]; choose: boolean }
  | { type: 'select'; id: number; label: string; options: string[]; value: number; previews?: string[] }
  | { type: 'group'; label: string; blocks: Block[] }
  | { type: 'portrait'; picture: Picture | null }
  | { type: 'gallery'; pets: { name: string; picture: Picture | null }[] }
  | { type: 'image'; src: string; alt: string; /** The part shown: x, y, w, h of a picture of size [w, h]. */ crop?: [number, number, number, number]; size?: [number, number] };

export interface Button { id: number; label: string; primary?: boolean }

export interface DialogSpec {
  title: string;
  blocks: Block[];
  buttons: Button[];
  /** The button Escape stands for. */
  cancel: number | null;
  look?: 'pledge' | 'birth' | 'wide';
}

export interface DialogResult { button: number; values: Readonly<Record<number, Value>> }

/** A dialog and the translation of its result into the engine's answer. */
export interface DialogModel { spec: DialogSpec; answer(r: DialogResult): unknown }

export interface DialogSources {
  template(id: number, module?: string): Promise<Template>;
  /** The game's string table. */
  text(id: number): string;
  /** An engine portrait -> a picture. */
  picture(portrait: unknown): Picture | null;
  image(path: string): string;
  has(path: string): boolean;
  /** The engine's check boxes of General Options, in its order: the control ids. */
  generalChecks: readonly number[];
}

export const OK = 1, CANCEL = 2, HELP = 9;
/** The screen saver was a program of its own. */
const SAVER_MODULE = 'Petz_4_scr';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "%s the %s" with its arguments. */
export function format(s: string, ...args: (string | number)[]): string {
  let i = 0;
  return s.replace(/%[sd]/g, () => String(args[i++] ?? ''));
}
const label = (t: string | number): string => String(t).replace(/&(.)/g, '$1').trim();
const lines = (t: string): string => t.replace(/\r\n?/g, '\n').trim();

export function ordinal(d: number): string {
  if (d % 100 >= 11 && d % 100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][d % 10] ?? 'th';
}

interface Fill {
  /** Texts that replace the template's; '' hides one. */
  text?: Record<number, string>;
  values?: Record<number, Value>;
  hide?: number[];
  lists?: Record<number, string[]>;
  labels?: Record<number, string>;
  /** Blocks to put in the place of a control. */
  replace?: Record<number, Block>;
}

const VISIBLE = 0x10000000, READ_ONLY = 0x800, MULTI_LINE = 4;
const kind = (i: TemplateItem): string => {
  if (i.cls !== 'button') return i.cls;
  const s = i.style & 0xF;
  return s === 7 ? 'group' : s === 2 || s === 3 ? 'check' : s === 4 || s === 9 ? 'radio' : 'push';
};
const inside = (g: TemplateItem, i: TemplateItem): boolean => i !== g && i.x >= g.x && i.y >= g.y && i.x + i.cx <= g.x + g.cx + 2 && i.y + i.cy <= g.y + g.cy + 2;

/** The template's controls as blocks in reading order, and its buttons. */
export function describe(t: Template, fill: Fill = {}): { blocks: Block[]; buttons: Button[] } {
  const hidden = new Set([HELP, ...(fill.hide ?? [])]);
  const all = t.items.filter((i) => !hidden.has(i.id));
  const textOf = (i: TemplateItem): string => lines(fill.text?.[i.id] ?? label(i.text));
  const shown = (i: TemplateItem): boolean => !!(i.style & VISIBLE) || fill.text?.[i.id] !== undefined || fill.replace?.[i.id] !== undefined;
  const groups = all.filter((i) => kind(i) === 'group' && shown(i));
  const rest = all.filter((i) => kind(i) !== 'group' && shown(i));

  // A field's label is the text on its left in the same row, or else right above it.
  const labels = new Map<TemplateItem, TemplateItem>();
  for (const f of rest.filter((i) => i.cls === 'edit' || i.cls === 'combobox')) {
    const statics = rest.filter((s) => s.cls === 'static' && textOf(s) && ![...labels.values()].includes(s));
    const left = statics.find((s) => s.x + s.cx <= f.x + 4 && Math.abs(s.y + s.cy / 2 - (f.y + Math.min(f.cy, 14) / 2)) < 8);
    const above = statics.find((s) => Math.abs(s.x - f.x) < 8 && f.y - (s.y + s.cy) >= -2 && f.y - (s.y + s.cy) < 10);
    const l = left ?? above;
    if (l) labels.set(f, l);
  }
  const used = new Set(labels.values());

  const block = (i: TemplateItem): Block | null => {
    const given = fill.replace?.[i.id];
    if (given) return given;
    const name = fill.labels?.[i.id] ?? (labels.has(i) ? textOf(labels.get(i)!) : textOf(i));
    const value = fill.values?.[i.id];
    switch (kind(i)) {
      case 'static': { const text = textOf(i); return text && typeof i.text === 'string' && (i.style & 0x1F) <= 2 || fill.text?.[i.id] ? { type: 'text', id: i.id, text } : null; }
      case 'edit':
        if (i.style & READ_ONLY) return { type: 'info', id: i.id, label: name, text: lines(String(value ?? '')) };
        return { type: 'field', id: i.id, label: name, value: String(value ?? ''), ...(i.style & MULTI_LINE ? { lines: 5 } : {}) };
      case 'check': return { type: 'check', id: i.id, label: name, value: !!value };
      case 'radio': return { type: 'radio', id: i.id, label: name };
      case 'combobox': return { type: 'select', id: i.id, label: name, options: fill.lists?.[i.id] ?? [], value: Number(value ?? 0) };
      case 'listbox': return { type: 'list', id: i.id, options: fill.lists?.[i.id] ?? [], choose: true };
      default: return null;
    }
  };
  const inOrder = (items: TemplateItem[]): Block[] => items
    .filter((i) => kind(i) !== 'push' || fill.replace?.[i.id])
    .filter((i) => !used.has(i))
    .sort((a, b) => (Math.abs(a.y - b.y) <= 4 ? a.x - b.x : a.y - b.y))
    .map(block).filter((b) => b !== null);

  const owner = new Map(rest.map((i) => [i, groups.find((g) => inside(g, i)) ?? null]));
  const parts: { x: number; y: number; blocks: Block[] }[] = groups.map((g) => {
    const blocks = inOrder(rest.filter((i) => owner.get(i) === g));
    return { x: g.x, y: g.y, blocks: blocks.length ? [{ type: 'group', label: label(g.text), blocks }] : [] };
  });
  const loose = rest.filter((i) => owner.get(i) === null);
  if (groups.length) for (const i of loose) parts.push({ x: i.x, y: i.y, blocks: inOrder([i]) });
  else parts.push({ x: 0, y: 0, blocks: inOrder(loose) });
  // Groups stand in columns: down the first, then the next.
  parts.sort((a, b) => (Math.abs(a.x - b.x) > t.cx / 4 ? a.x - b.x : a.y - b.y));

  const push = rest.filter((i) => kind(i) === 'push' && !fill.replace?.[i.id]);
  const main = push.find((i) => i.id === OK) ?? push.find((i) => (i.style & 0xF) === 1);
  return {
    blocks: parts.flatMap((p) => p.blocks),
    buttons: push.map((i) => ({ id: i.id, label: fill.labels?.[i.id] ?? label(i.text), ...(i === main ? { primary: true } : {}) })),
  };
}

const cancelOf = (buttons: Button[]): number | null => (buttons.find((b) => b.id === CANCEL) ?? (buttons.length === 1 ? buttons[0] : undefined))?.id ?? null;

function specOf(t: Template, fill: Fill = {}, title?: string): DialogSpec {
  const { blocks, buttons } = describe(t, fill);
  return { title: title ?? label(t.title), blocks, buttons, cancel: cancelOf(buttons) };
}

/** A request of the engine's: `kind` 'dialog' with the dialog's id and what it is about. */
export type DialogRequest = { id: number; module?: string } & Record<string, any>;

export async function dialogFor(ui: DialogRequest, src: DialogSources): Promise<DialogModel> {
  const t = await src.template(ui.id, ui.id === SAVER_OPTIONS || ui.id === NO_PETS_YET ? SAVER_MODULE : ui.module);
  const raw = (id: number): string => String(t.items.find((i) => i.id === id)?.text ?? '');
  const yes = (r: DialogResult): boolean => r.button === OK;
  const str = (r: DialogResult, id: number): string => String(r.values[id] ?? '');
  const portrait: Block = { type: 'portrait', picture: src.picture(ui.portrait) };
  const image = (n: number): string => src.image(`Petz_4/BITMAP/${n}.bmp`);

  if (ui.module === 'Intro_Retail') return introPage(ui, t, src);

  switch (ui.id) {
    case 163: case 160: {                      // Name your new pet; Rename
      const sex = src.text(ui.female ? 7140 : 7141);
      const spec = specOf(t, { text: { 1104: format(raw(1104), ui.breed) }, hide: [1108], values: { 1102: ui.name, 1103: ui.user } },
        format(raw(1108), sex, ui.breed));
      return { spec, answer: (r) => (yes(r) ? [str(r, 1102), str(r, 1103)] : null) };
    }
    case 164: {                                // the Adoption Pledge
      const [d, m, y] = ui.date as [number, number, number];
      const text: Record<number, string> = { 1118: format(raw(1118), '', ui.user), 1123: format(raw(1123), ui.name, ui.breed),
        1124: format(raw(1124), d, ordinal(d), MONTHS[m - 1]!, y), 1204: raw(1204) };
      for (const k of [1119, 1120, 1121, 1122]) text[k] = format(raw(k), '', ui.name, ui.breed);
      const spec = specOf(t, { text, replace: { 1125: portrait } }, 'Adoption Pledge');
      spec.look = 'pledge';
      spec.blocks.unshift({ type: 'image', src: image(511), alt: 'Adoption Pledge', crop: [118, 22, 320, 48], size: [570, 452] });
      return { spec, answer: yes };
    }
    case 188: {                                // the Certificate of Birth
      const words = src.text(7156).split(/\s+/), young = words[ui.dog] ?? '';
      const [a, b] = (ui.parents?.names ?? ['', '']) as [string, string];
      const spec = specOf(t, {
        text: { 1200: format(src.text(7152), a, b, young), 1210: format(src.text(7153), young, words[ui.text] ?? ''),
          1201: format(src.text(7154), young), 1202: src.text(7155) },
        replace: { 1199: portrait }, values: { 1197: '', 1198: ui.user } }, 'Certificate of Birth');
      spec.look = 'birth';
      spec.blocks.unshift({ type: 'image', src: image(510), alt: 'Certificate of Birth', crop: [86, 26, 392, 54], size: [570, 452] });
      return { spec, answer: (r) => (yes(r) ? [str(r, 1197), str(r, 1198)] : null) };
    }
    case 177: {                                // Care Alert: you have that many already
      const names = ui.pets as string[];
      const slots = Array.from({ length: 9 }, (_, k) => [1140 + k, 1150 + k]).flat();
      const spec = specOf(t, { text: { 1160: format(raw(1160), ui.count) }, hide: [...slots, 1162, 1163, 1167] });
      spec.blocks.splice(1, 0, { type: 'gallery', pets: names.map((name, k) => ({ name, picture: src.picture(ui.portraits?.[k]) })) });
      spec.look = 'wide';
      return { spec, answer: yes };
    }
    case 180: return { spec: specOf(t, { text: { 1170: format(raw(1170), ui.name, ui.breed, ui.name, ui.name) } }), answer: yes };
    case 161: case 162: return { spec: specOf(t, { text: { 1107: format(raw(1107), ui.name, ui.breed) } }), answer: yes };
    case 184: {                                // Spay / Neuter, and "are you absolutely sure"
      const what = src.text(ui.female ? 7148 : 7149);
      const spec = specOf(t, { text: { 1190: format(raw(1190), what, ui.name, src.text(ui.female ? 7146 : 7147)),
        1191: format(raw(1191), what, ui.name) }, replace: { 1189: portrait } });
      return { spec, answer: yes };
    }
    case 185: {
      const labels: Record<number, string> = ui.female ? { [OK]: src.text(7150), [CANCEL]: src.text(7151) } : {};
      return { spec: specOf(t, { text: { 1192: format(raw(1192), src.text(ui.female ? 7148 : 7149), ui.name) }, labels }), answer: yes };
    }
    case 186: case 187: {                      // Growing Up; with a new name when it is taken
      const spec = specOf(t, { text: { 1194: format(raw(1194), ui.name, ui.name), 1195: format(raw(1195), ui.name, ui.name) },
        replace: { 1193: portrait }, values: { 1196: ui.name } });
      if (ui.id === 186) return { spec, answer: yes };
      // Closing it is no answer the game knows: it asks again.
      return { spec, answer: (r) => (yes(r) ? str(r, 1196) : null) };
    }
    case 215: {                                // More Scenes...
      const spec = specOf(t, { lists: { 1256: ui.list } }, ui.title);
      return { spec, answer: (r) => (yes(r) && Number(r.values[1256] ?? -1) >= 0 ? Number(r.values[1256]) : null) };
    }
    case 129: {                                // About
      const spec = specOf(t, { text: { 165: format(raw(165), ui.version) },
        replace: { 1079: { type: 'list', id: 1079, options: ui.credits, choose: false } } });
      return { spec, answer: () => true };
    }
    case 192: {                                // Import: a pet was found; and is it a he or a she?
      const names = [ui.name, ui.name, ui.name] as string[];
      return { spec: specOf(t, { text: { 1131: format(raw(1131), ui.what, ui.name, ui.name, ui.what), 1133: format(raw(1133), ...names) } }), answer: yes };
    }
    case 171: {
      const names = [ui.name, ui.name, ui.name] as string[];
      const spec = specOf(t, { text: { 1131: format(raw(1131), ui.what, ui.name, ui.name, ui.what), 1132: format(raw(1132), ...names), 1133: format(raw(1133), ...names) } });
      return { spec, answer: (r) => (yes(r) ? [1206, 1207, 1208].find((id) => r.values[id]) ?? 0 : null) };
    }
    case 128: return generalOptions(ui, t, src);
    case SAVER_OPTIONS: return saverOptions(ui, t);
    case NO_PETS_YET: return { spec: specOf(t, {}, 'Slide Show'), answer: () => true };
    case 170: return { spec: specOf(t, { text: { 1127: format(raw(1127), ui.name) }, values: { 1128: '' } }), answer: (r) => (yes(r) ? str(r, 1128) : null) };
    case 189: return { spec: specOf(t, { values: { 1211: ui.user } }), answer: (r) => (yes(r) ? str(r, 1211) : null) };
    default: return { spec: specOf(t), answer: yes };
  }
}

function introPage(ui: DialogRequest, t: Template, src: DialogSources): DialogModel {
  const PREVIOUS = 10000, NEXT = 10001, EXIT = 10002, HOW_TO_ORDER = 2000;
  const hide = [HOW_TO_ORDER];
  if (ui.flags & 2) hide.push(PREVIOUS);
  if (ui.flags & 1) hide.push(NEXT);
  if (ui.noExit) hide.push(EXIT);
  const replace: Record<number, Block> = {};
  for (const i of t.items) {
    if (i.cls !== 'static' || i.id < 6000 || i.id > 6099) continue;
    const own = `Intro_Retail/BITMAP/${i.text}.bmp`;
    replace[i.id] = { type: 'image', src: src.image(src.has(own) ? own : `Petz_4/BITMAP/${i.text}.bmp`), alt: '' };
  }
  const spec = specOf(t, { hide, replace, labels: { [EXIT]: ui.exit } });
  spec.look = 'wide';
  const last = spec.buttons.some((b) => b.id === NEXT) ? NEXT : EXIT;
  spec.buttons = spec.buttons.map(({ id, label: l }) => ({ id, label: l, ...(id === last ? { primary: true } : {}) }));
  spec.cancel = spec.buttons.find((b) => b.id === EXIT || b.id === OK)?.id ?? null;
  return { spec, answer: (r) => r.button };
}

function generalOptions(ui: DialogRequest, t: Template, src: DialogSources): DialogModel {
  const WALLPAPER = 1020, WALLPAPER_NAME = 1022, WALLPAPER_PREVIEW = 1029, RESET = 1139;
  const SOUNDS = 1016, WITH_WINDOWS = 1023, DESKTOP_START = 1024;
  const ids = src.generalChecks, checks = ui.checks as boolean[], names = ui.wallpapers as string[];
  const values = Object.fromEntries(ids.map((id, i) => [id, checks[i]!]));
  const resetNote = t.items.find((i) => i.cls === 'static' && i.id === -1 && String(i.text).startsWith('Turn All'));
  const spec = specOf({ ...t, items: t.items.filter((i) => i !== resetNote) }, {
    values, hide: [WITH_WINDOWS, DESKTOP_START, WALLPAPER_NAME, WALLPAPER_PREVIEW],
    replace: {
      [WALLPAPER]: { type: 'select', id: WALLPAPER, label: label(t.items.find((i) => String(i.text).startsWith('Playpen'))?.text ?? ''), value: ui.index,
        options: names.map((n) => { const s = n.replace(/\.[^.]*$/, '').toLowerCase(); return s.slice(0, 1).toUpperCase() + s.slice(1); }),
        previews: names.map((n, i) => (i < names.length - 1 ? src.image(`Wallpaper/${encodeURIComponent(n)}`) : src.image('Petz_4/BITMAP/508.bmp'))) },
      [RESET]: { type: 'once', id: RESET, label: label(raw(t, RESET)), note: label(resetNote?.text ?? '') },
    },
  });
  // The two boxes about sounds mean nothing with the sounds off.
  const needSound = (b: Block): Block => (b.type === 'group' ? { ...b, blocks: b.blocks.map(needSound) }
    : b.type === 'check' && (b.id === 1025 || b.id === 1027) ? { ...b, needs: SOUNDS } : b);
  spec.blocks = spec.blocks.map(needSound);
  spec.look = 'wide';
  return { spec, answer: (r) => ({ id: r.button === OK ? OK : CANCEL, index: Number(r.values[WALLPAPER] ?? ui.index), reset: !!r.values[RESET],
    checks: ids.map((id, i) => (id in r.values ? !!r.values[id] : checks[i]!)) }) };
}
/** Minutes without the player until the screen saver begins by itself. */
const WAITS = [0, 1, 2, 5, 10, 15, 30, 60];
function saverOptions(ui: DialogRequest, t: Template): DialogModel {
  const MODE = 3128, SECONDS = 3123, WALLPAPER = 3124, SOUNDS = 3125, AFTER = -30;
  // (what the seconds are of stands above them, and their unit beside them)
  const unit = 3130, above = 3131, bar = 3122, words = ui.modes as string[];
  const spec = specOf(t, { hide: [unit, above, bar], values: { [SECONDS]: String(ui.seconds), [WALLPAPER]: ui.wallpaper, [SOUNDS]: ui.sound },
    replace: {
      [MODE]: { type: 'select', id: MODE, label: 'Mode', options: words.map((w) => w.slice(0, 1) + w.slice(1).toLowerCase()).map((w) => (w === 'Slide show' ? 'Slide Show' : w)), value: ui.mode },
      [SECONDS]: { type: 'field', id: SECONDS, label: `${label(raw(t, above))} (${label(raw(t, unit)).toLowerCase()})`, value: String(ui.seconds) },
    } });
  // (a group shows no names of its fields: with two of them, the second needs one)
  for (const b of spec.blocks) if (b.type === 'group') { const at = b.blocks.findIndex((f) => f.type === 'field' && f.id === SECONDS); if (at >= 0) b.blocks.splice(at, 0, { type: 'text', id: above, text: `${label(raw(t, above))} (${label(raw(t, unit)).toLowerCase()})` }); }
  spec.blocks.push({ type: 'group', label: 'Starts by itself', blocks: [
    { type: 'select', id: AFTER, label: 'Starts by itself', options: WAITS.map((n) => (n ? `After ${n} minute${n > 1 ? 's' : ''} without you` : 'Never')), value: Math.max(0, WAITS.indexOf(ui.after ?? 0)) },
    { type: 'text', id: -31, text: 'By itself it can only fill this page. To fill the whole screen, choose Activate Screen Saver Now: browsers want a click for that.' }] });
  return { spec, answer: (r) => ({ id: r.button === OK ? OK : CANCEL, mode: Number(r.values[MODE] ?? ui.mode), seconds: Number(r.values[SECONDS]), wallpaper: !!r.values[WALLPAPER], sound: !!r.values[SOUNDS], after: WAITS[Number(r.values[AFTER] ?? 0)] ?? 0 }) };
}
const raw = (t: Template, id: number): string => String(t.items.find((i) => i.id === id)?.text ?? '');
