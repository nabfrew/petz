// The finished page of the Petz Publisher: which files belong to it, and its HTML with the gaps filled in.
//
// Mended against the original: a page gets the pet that was chosen last and none of those of earlier previews (OB-626),
// an address keeps its https: or mailto: (OB-627), and a file that is gone is left out and named, and not every file after
// it as well (OB-628). Two pictures of the same name are two files; there the original wrote one over the other.
import type { Draft } from './draft';
import { folderOf, type Question } from './template';

/** Where a file of the page comes from: the game's data, a picture of the player's, or it is the live pet. */
export type Source = { readonly from: 'data'; readonly path: string } | { readonly from: 'picture'; readonly path: string; readonly asJpeg: boolean } | { readonly from: 'pet'; readonly pet: string; readonly wallpaper: string | null };
export interface FinishedPage {
  readonly html: string;
  readonly files: ReadonlyMap<string, Source>;
  /** Pictures that are not there any more. */
  readonly missing: readonly string[];
}
export interface Shelf {
  /** Every file of a folder of the game's data and of those in it, relative to it. */
  files(folder: string): readonly string[];
  /** Whether there is such a picture, of the game's or the player's. */
  exists(path: string): boolean;
  /** The name that a picture of the player's has as a file. */
  nameOf(path: string): string;
  readonly pets: readonly string[];
}

const NO_NAME = 'My Pet', NO_TEXT = 'Your custom text here', NO_LINK = { text: 'Your custom link text here', address: 'Your custom link address here' };
/** Pictures that every browser shows; others become JPEG files, as bitmaps did in the original. */
const SHOWN = /\.(jpe?g|gif|png|webp)$/i;
const pictureFile = (name: string): string => { const file = safe(name); return SHOWN.test(file) ? file : `${file.replace(/\.\w+$/, '')}.jpg`; };
/** What makes trouble in an address, or on some web spaces. */
const safe = (name: string): string => name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|[#%?&"'<>:*|\\/]/g, '_');
/** The file of a pet, without its end. */
export const petFile = (pet: string): string => safe(pet).replaceAll(' ', '_');

/** An address without a scheme is one of the web's. */
export const fullAddress = (address: string): string => (address === '' || /^(https?:\/\/|mailto:|[a-z][a-z0-9+.-]*:\/\/|#)/i.test(address.trim()) ? address.trim() : `http://${address.trim()}`);

export function finishPage(draft: Draft, shelf: Shelf): FinishedPage {
  const folder = folderOf(draft.template.path), files = new Map<string, Source>(), taken = new Set<string>(), missing: string[] = [], names = new Map<string, string>();
  const add = (name: string, source: Source): void => { files.set(name, source); taken.add(name.toLowerCase()); };
  for (const file of shelf.files(folder)) {
    if (file.startsWith('_preview_/') || file.startsWith('_default_/') || (!file.includes('/') && file.endsWith('.html'))) continue;
    add(file, { from: 'data', path: `${folder}/${file}` });
  }
  for (const q of draft.questions) {
    if (q.kind !== 'picture' || q.picker || !draft.isAsked(q)) continue;
    const path = String(draft.answer(q)), key = path.toLowerCase();
    if (names.has(key)) continue;
    const name = freeName(pictureFile(shelf.nameOf(path)), taken);
    names.set(key, name);
    if (shelf.exists(path)) add(name, { from: 'picture', path, asJpeg: !SHOWN.test(path) }); else missing.push(shelf.nameOf(path));
  }
  const { live } = draft, pet = live && draft.isAsked(live) ? draft.answer(live) as string | null : null;
  if (pet !== null) {
    const paper = draft.named(live!.wallpaper), path = paper && draft.isAsked(paper) ? String(draft.answer(paper)) : null, isThere = path !== null && shelf.exists(path);
    if (path !== null && !isThere) missing.push(shelf.nameOf(path));
    add(`${petFile(pet)}.ply`, { from: 'pet', pet, wallpaper: isThere ? path : null });
  }
  const html = asSpelled(new Filler(draft, shelf, names).fill(draft.template.body), files.keys());
  return { html, files, missing };
}

/**
 * Some templates write a picture's name in other letters than the file has ("paw.GIF" for paw.gif). Windows did not mind, but
 * most web servers do, and would not show it (CH-27).
 */
function asSpelled(html: string, files: Iterable<string>): string {
  const spelled = new Map(Array.from(files, (file) => [file.toLowerCase(), file]));
  return html.replace(/(\s(?:src|background)\s*=\s*")([^"]*)(?=")/gi, (all, before: string, file: string) => { const right = spelled.get(file.toLowerCase()); return right === undefined ? all : before + right; });
}

function freeName(name: string, taken: ReadonlySet<string>): string {
  const [, base, end] = /^(.*?)(\.\w+)?$/.exec(name)!;
  let free = name;
  for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${base}_${n}${end ?? ''}`;
  return free;
}

/** `{name}`: what the question of that name gives; `{name.field}`: a part of its answer. */
class Filler {
  constructor(private readonly draft: Draft, private readonly shelf: Shelf, private readonly names: ReadonlyMap<string, string>) {}

  /** (Without its end a gap goes to the end of the line.) */
  fill(body: string): string { return body.replace(/\{([^}\n]+)(?:\}|(?=\n)|$)/g, (_all, name: string) => this.look(name) ?? ''); }

  private look(name: string): string | null {
    const [question, field] = name.split(/\.(.*)/s), q = this.draft.named(question!);
    return !q ? null : field ? this.fields(q)[field] ?? null : this.output(q);
  }
  private output(q: Question): string {
    if (!this.draft.isAsked(q)) return '';
    const fields = this.fields(q);
    if (!q.gives) return defaultOf(q, fields);
    return q.gives.replace(/\{([^}]+)\}/g, (all, name: string) => fields[name] ?? (name === q.name ? '' : this.look(name)) ?? all);
  }
  /** An answer in its parts. */
  private fields(q: Question): Readonly<Record<string, string>> {
    const a = this.draft.answer(q);
    switch (q.kind) {
      case 'text': return { text: (a as string).replaceAll('\n', '<br>') };
      case 'link': { const { text, address } = a as { text: string; address: string }; return { text, address: fullAddress(address) }; }
      case 'choice': return { label: q.label, choice: q.options[a as number]?.value ?? '' };
      case 'picture': { const path = String(a); return { source: this.names.get(path.toLowerCase()) ?? pictureFile(this.shelf.nameOf(path)) }; }
      case 'pet': { const pet = (a as string | null) ?? NO_NAME; return { petName: pet, filename: petFile(pet), numPets: String(this.shelf.pets.length) }; }
      default: return {};
    }
  }
}

function defaultOf(q: Question, fields: Readonly<Record<string, string>>): string {
  switch (q.kind) {
    case 'text': return fields.text || NO_TEXT;
    case 'link': return `<a href="${fields.address || NO_LINK.address}">${fields.text || NO_LINK.text}</a>`;
    case 'choice': return fields.choice!;
    case 'picture': return fields.source!;
    case 'pet': return fields.petName!;
    default: return '';
  }
}

/** The site of the game's makers is gone: links to any page of it lead to `there`. */
export const withPetzLinks = (html: string, there: string): string => html.replace(/(\shref\s*=\s*")http:\/\/www\.petz\.com(?:\/[^"]*)?(?=")/gi, (_all, before: string) => before + there);

/**
 * The bytes of a page. Its templates say that they are iso-8859-1, and web spaces have ideas of their own: any other letter
 * than those of ASCII is written as a number, which means the same everywhere.
 */
export const pageBytes = (html: string): Uint8Array =>
  Uint8Array.from(Array.from(html.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'), (c) => (c.codePointAt(0)! < 0x80 ? c : `&#${c.codePointAt(0)};`)).join(''), (c) => c.charCodeAt(0));
