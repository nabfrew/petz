// What the Petz Publisher takes its files from: the game's data (the templates, wallpapers and the Web Fun Pack) and the
// pictures that the player has chosen, of which it has copies.
//
// A picture is a path: "Wallpaper/Stars.BMP" in the game's data, "own:Rex.jpg" for one of the player's.
import type { Shelf } from '@/core/publisher/page';
import { fileOf, folderOf, readTemplate, type Template } from '@/core/publisher/template';
import { parseDialog } from '@/engine/template';
import { dataUrl, fetchBuf, getManifest } from '@/platform/assets';
import type { PublisherFolder } from '@/platform/storage';

const OWN = 'own:';
export const ownPath = (name: string): string => OWN + name;
const TEMPLATES = 'Templates', WALLPAPERS = 'Wallpaper', FUN_PACK = 'Web Fun Pack';
const ABOUT = { folder: 'Publisher/DIALOG', file: '100.bin' } as const;
const PICTURE = /\.(bmp|jpe?g|gif)$/i;
const inAddress = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

export interface TemplateChoice { readonly path: string; readonly name: string; /** With a live pet. */ readonly isLive: boolean; readonly picture: string; readonly sample: string }

export class PublisherShelf implements Shelf {
  /** In small letters -> as they are. */
  private readonly paths: ReadonlyMap<string, string>;
  private readonly read = new Map<string, Promise<Template>>();
  private constructor(private readonly manifest: Readonly<Record<string, readonly string[]>>, private readonly own: PublisherFolder, readonly pets: readonly string[]) {
    this.paths = new Map([TEMPLATES, WALLPAPERS, FUN_PACK].flatMap((top) => (manifest[top] ?? []).map((f) => [`${top}/${f}`.toLowerCase(), `${top}/${f}`] as const)));
  }
  static async open(own: PublisherFolder, pets: readonly string[]): Promise<PublisherShelf> { return new PublisherShelf(await getManifest(), own, pets); }

  /** The first page in each folder. Those with pictures come first. */
  get templates(): readonly TemplateChoice[] {
    const found = new Map<string, TemplateChoice>();
    for (const file of [...this.manifest[TEMPLATES] ?? []].sort(byName)) {
      const [folder, page, more] = file.split('/');
      if (!page || more || !/\.html$/i.test(page) || found.has(folder!)) continue;
      const name = page.replace(/\.html$/i, ''), sample = `${TEMPLATES}/${folder}/_preview_`;
      found.set(folder!, { path: `${TEMPLATES}/${file}`, name: name.replace(/_Live$/i, '').replaceAll('_', ' '), isLive: /_Live$/i.test(name), picture: `${sample}/preview.bmp`, sample: `${sample}/preview.html` });
    }
    return [...found.values()].sort((a, b) => Number(a.isLive) - Number(b.isLive) || byName(a.name, b.name));
  }
  template(path: string): Promise<Template> {
    let template = this.read.get(path);
    if (!template) this.read.set(path, template = this.bytes(path).then((b) => readTemplate(path, new TextDecoder('windows-1252').decode(b))));
    return template;
  }

  /** What the original's box about itself says: its title, its lines. null: it is not in this copy of the data. */
  async about(): Promise<{ readonly title: string; readonly lines: readonly string[] } | null> {
    if (!this.manifest[ABOUT.folder]?.includes(ABOUT.file)) return null;
    const { title, items } = parseDialog(await fetchBuf(`${ABOUT.folder}/${ABOUT.file}`));
    return { title, lines: items.filter((i) => i.cls === 'static' && typeof i.text === 'string').map((i) => String(i.text)) };
  }

  files(folder: string): readonly string[] { return this.in(`${folder}/`); }
  private in(top: string): string[] { return [...this.paths].filter(([small]) => small.startsWith(top.toLowerCase())).map(([, path]) => path.slice(top.length)).sort(byName); }
  exists(path: string): boolean { return path.startsWith(OWN) ? this.own.hasPicture(path.slice(OWN.length)) : this.paths.has(path.toLowerCase()); }
  nameOf(path: string): string { return path.startsWith(OWN) ? path.slice(OWN.length) : fileOf(path); }

  async bytes(path: string): Promise<Uint8Array> {
    if (!path.startsWith(OWN)) return new Uint8Array(await fetchBuf(inAddress(this.paths.get(path.toLowerCase()) ?? path)));
    const bytes = await this.own.picture(path.slice(OWN.length));
    if (!bytes) throw new Error(`${path}: not kept`);
    return bytes;
  }
  /** For an <img>; one of the player's has to be given back (URL.revokeObjectURL). */
  async url(path: string): Promise<string> { return path.startsWith(OWN) ? URL.createObjectURL(new Blob([(await this.bytes(path)).slice()])) : this.urlHere(path); }
  /** Of the game's data. */
  urlHere(path: string): string { return dataUrl(inAddress(this.paths.get(path.toLowerCase()) ?? path)); }

  get wallpapers(): readonly string[] { return this.in(`${WALLPAPERS}/`).map((f) => `${WALLPAPERS}/${f}`); }
  /** The pictures of the Web Fun Pack, by its folders. */
  get funPack(): ReadonlyMap<string, readonly string[]> {
    const folders = new Map<string, string[]>();
    for (const file of this.in(`${FUN_PACK}/`)) {
      if (!PICTURE.test(file)) continue;
      const folder = folderOf(file), all = folders.get(folder);
      if (all) all.push(`${FUN_PACK}/${file}`); else folders.set(folder, [`${FUN_PACK}/${file}`]);
    }
    return folders;
  }
}
