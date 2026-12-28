// A template of the Petz Publisher: an HTML page with gaps, and before it the questions whose answers go into them, in
// tags of its own. The game has 21 of them (Templates/, twice as many files with their previews); players cannot add any.

interface Common {
  /** Its place among all questions of the template: what the answers go by (draft.ts). */
  readonly id: number;
  readonly name: string;
  /** How many <SEPARATOR>s stand before it. */
  readonly gap: number;
  /** The check box that switches it on and off, by its id. */
  readonly group: number | null;
  /** What it puts into the page, with gaps itself; '': just the answer. */
  readonly gives: string;
}
export interface Instruction extends Common { readonly kind: 'instruction'; readonly text: string; readonly isBold: boolean; readonly isIndented: boolean }
export interface TextQuestion extends Common { readonly kind: 'text'; readonly text: string; readonly lines: number }
export interface LinkQuestion extends Common { readonly kind: 'link'; readonly text: string; readonly address: string }
export interface ChoiceQuestion extends Common { readonly kind: 'choice'; readonly label: string; readonly options: readonly { readonly label: string; readonly value: string }[]; readonly chosen: number }
/** `picker`: it is the wallpaper of the live pet of that question. */
export interface PictureQuestion extends Common { readonly kind: 'picture'; readonly source: string; readonly picker: string }
/** `isLive`: the pet itself goes into the page. `wallpaper`: the question for its wallpaper. */
export interface PetQuestion extends Common { readonly kind: 'pet'; readonly isLive: boolean; readonly wallpaper: string }
export interface Group extends Common { readonly kind: 'group'; readonly text: string; readonly isOn: boolean }
export type Question = Instruction | TextQuestion | LinkQuestion | ChoiceQuestion | PictureQuestion | PetQuestion | Group;

export interface Template {
  /** Its file, in the game's data: "Templates/Snow_Live/Snow_Live.html". */
  readonly path: string;
  readonly pages: readonly (readonly Question[])[];
  /** The page with its gaps. */
  readonly body: string;
}

const HEADER = '<!-- #PublisherTemplate V1.0 ->';
const TAG = /<(\/?)(PAGE|INSTRUCTION|TEXT|PETZ_PICKER|CHOICE|IMAGE|ENABLE_GROUP|LINK|SEPARATOR)(?=[\s>])((?:[^">]|"[^"]*")*)>/g;
const PARAMETER = /(\w+)\s*=\s*"([^"]*)"/g;
const HAS_VALUE = new Set(['TEXT', 'PETZ_PICKER', 'CHOICE', 'IMAGE', 'LINK']);

export const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
export const fileOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** `text`: the file, read as code page 1252. */
export function readTemplate(path: string, text: string): Template {
  const start = /<DEFINE_FILE\s+name\s*=\s*"MAIN"\s*>/.exec(text), end = text.lastIndexOf('</DEFINE_FILE>');
  if (!text.startsWith(HEADER) || !start || end < start.index) throw new Error(`${path}: not a template`);
  const body = text.slice(start.index + start[0].length, text.lastIndexOf('\n', end) + 1).replaceAll('\r\n', '\n');
  return { path, pages: readPages(text.slice(HEADER.length, start.index)), body };
}

function readPages(text: string): Question[][] {
  const pages: Question[][] = [];
  let gap = 0, id = 0, group: number | null = null;
  TAG.lastIndex = 0;
  for (let tag = TAG.exec(text); tag; tag = TAG.exec(text)) {
    const [, closing, name, raw] = tag;
    if (closing) { if (name === 'ENABLE_GROUP') { group = null; gap = 0; } continue; }
    if (name === 'PAGE') { pages.push([]); gap = 0; continue; }
    if (name === 'SEPARATOR') { gap++; continue; }
    const given = new Map(Array.from(raw!.matchAll(PARAMETER), ([, k, v]) => [k!, inOneLine(v!)]));
    const question = make(name!, given, { id, gap, group, name: given.get('name') ?? '', gives: HAS_VALUE.has(name!) ? valueAt(text, name!) : '' });
    if (question.kind === 'group') group = id;
    pages.at(-1)!.push(question);
    id++;
    gap = 0;
  }
  return pages;
}

const inOneLine = (text: string): string => text.replace(/\s*\r?\n\s*/g, ' ').replace(/^[ \t]+/, '');

/** What stands between the tag and its end, from where the search is; it goes on after it. */
function valueAt(text: string, name: string): string {
  const end = text.indexOf(`</${name}>`, TAG.lastIndex);
  if (end < 0) throw new Error(`a <${name}> without its end`);
  const lines = text.slice(TAG.lastIndex, end).split('\n').map((line) => line.trim()).filter(Boolean);
  TAG.lastIndex = end;
  return lines.join('\n\t\t');
}

function make(tag: string, given: ReadonlyMap<string, string>, common: Common): Question {
  const of = (name: string): string => given.get(name) ?? '', is = (name: string, otherwise: boolean): boolean => (given.has(name) ? of(name).toUpperCase() === 'TRUE' : otherwise);
  switch (tag) {
    case 'INSTRUCTION': return { ...common, kind: 'instruction', text: of('text'), isBold: of('style') === 'BOLD', isIndented: is('indent', true) };
    case 'TEXT': return { ...common, kind: 'text', text: of('text').replaceAll('<br>', '\n'), lines: Math.max(1, Number(of('numLines')) || 1) };
    case 'LINK': return { ...common, kind: 'link', text: of('text'), address: of('address') };
    case 'IMAGE': return { ...common, kind: 'picture', source: of('source').replaceAll('\\', '/'), picker: of('petzPickerLink') };
    case 'PETZ_PICKER': return { ...common, kind: 'pet', isLive: is('publish', false), wallpaper: of('imageLink') };
    case 'ENABLE_GROUP': return { ...common, kind: 'group', text: of('text'), isOn: is('enabled', false) };
    default: {
      // "Small|400,Medium|500,Large|600:1", at the end the one that is chosen, from 1
      const [, list, chosen] = /^(.*?)(?::(\d+))?$/.exec(of('choices'))!, options = list!.split(',').map((one) => { const [label, value] = one.split('|'); return { label: label!, value: value ?? '' }; });
      const at = Number(chosen ?? 1) - 1;
      return { ...common, kind: 'choice', label: of('label'), options, chosen: at < options.length ? Math.max(0, at) : 0 };
    }
  }
}
