// The files of a page of the Petz Publisher: fetched, pictures that not every browser shows made into JPEG files, the live pet
// brought in; and all that as an address to look at, or as a ZIP file.
import { pageBytes, type FinishedPage } from '@/core/publisher/page';
import { zip } from '@/core/zip';
import { sceneBackground } from '@/platform/scene-media';
import { PET_FILE, PLAYER_FILE, forToday, sizeIn } from '@/player/place';
import type { PackOptions } from '@/player/pack';
import type { FromWorker, ToWorker } from '@/player/pack-worker';
import { fetchBuf } from '@/platform/assets';
import type { Session } from '@/engine/session';
import type { PublisherShelf } from './publisher-shelf';

/** For the browsers of today, or for the plug-in of 1999. */
export type Form = 'today' | 'original';
export type Files = ReadonlyMap<string, Uint8Array>;
export interface Page { readonly name: string; readonly files: Files }

/** A picture that cannot be used. */
export class BadPicture extends Error {
  constructor(readonly picture: string) { super(`${picture}: cannot be used`); }
}

async function asJpeg(file: Uint8Array): Promise<Uint8Array> {
  const picture = await createImageBitmap(new Blob([file.slice()]));
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height }), g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(picture, 0, 0);
    const blob = await new Promise<Blob | null>((made) => { canvas.toBlob(made, 'image/jpeg', 0.95); });
    if (!blob) throw new Error('no JPEG');
    return new Uint8Array(await blob.arrayBuffer());
  } finally { picture.close(); }
}

async function asWallpaper(session: Session, shelf: PublisherShelf, path: string): Promise<Uint8Array> {
  const file = await shelf.bytes(path), known = session.wallpaperFile(file);
  if (known) return known;
  const read = await sceneBackground(file), made = read && session.wallpaperFile(read.bytes);
  if (!made) throw new BadPicture(shelf.nameOf(path));
  return made;
}

/** All files of a page. `name`: that of its own. */
export async function pageFiles(session: Session, shelf: PublisherShelf, { html, files }: FinishedPage, name: string, form: Form): Promise<Page> {
  const out = new Map<string, Uint8Array>();
  let page = html;
  for (const [file, source] of files) {
    if (source.from === 'data') out.set(file, await shelf.bytes(source.path));
    else if (source.from === 'picture') {
      const bytes = await shelf.bytes(source.path);
      out.set(file, source.asJpeg ? await asJpeg(bytes).catch(() => { throw new BadPicture(shelf.nameOf(source.path)); }) : bytes);
    } else {
      const pet = session.petForPage(source.pet), wallpaper = source.wallpaper === null ? null : await asWallpaper(session, shelf, source.wallpaper);
      if (form === 'original') out.set(file, await session.plyWith(source.pet, pet, wallpaper));
      else page = await withLivePet(html, { name: source.pet, pet, wallpaper, pace: session.pace }, out);
    }
  }
  return { name, files: new Map([[name, pageBytes(page)], ...out]) };
}

/** The page with the player in it, whose files are added to `files`. */
export async function withLivePet(html: string, pet: Omit<PackOptions, 'size'>, files: Map<string, Uint8Array>): Promise<string> {
  const size = sizeIn(html);
  if (!size) return html;
  const [player, script] = await Promise.all([playerScript(), petScript({ ...pet, size })]);
  files.set(PLAYER_FILE, player);
  files.set(PET_FILE, script);
  return forToday(html);
}

let player: Promise<Uint8Array> | null = null;
/** The engine as one script (vite.config.ts makes it, src/player/main.ts). */
const playerScript = (): Promise<Uint8Array> => (player ??= fetch(new URL('page-player.js', document.baseURI)).then(async (r) => {
  if (!r.ok || !/javascript/.test(r.headers.get('Content-Type') ?? 'javascript')) throw new Error(`page-player.js: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}).catch((e) => { player = null; throw e; }));

/** The last one is kept: most often the page is looked at, and then finished. */
let last: { readonly key: string; readonly script: Promise<Uint8Array> } | null = null;
async function petScript(options: PackOptions): Promise<Uint8Array> {
  const key = await keyOf(options);
  if (last?.key !== key) {
    const script = pack(options);
    last = { key, script };
    script.catch(() => { if (last?.script === script) last = null; });
  }
  return last!.script;
}
/** What it is made from. */
async function keyOf({ name, pet, wallpaper, size, pace }: PackOptions): Promise<string> {
  const sum = (b: Uint8Array | null): string => { let n = 0; for (const v of b ?? []) n = Math.imul(n, 31) + v | 0; return `${b?.length}:${n}`; };
  return JSON.stringify([name, sum(pet), sum(wallpaper), size, pace]);
}
function pack(options: PackOptions): Promise<Uint8Array> {
  const worker = new Worker(new URL('../player/pack-worker.ts', import.meta.url), { type: 'module' });
  const say = (what: ToWorker): void => { worker.postMessage(what); };
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.addEventListener('error', (e) => reject(new Error(e.message || 'the worker does not start')));
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      switch (data.kind) {
        case 'ready': say({ kind: 'pack', options }); break;
        case 'want': fetchBuf(data.path).then((bytes) => say({ kind: 'file', path: data.path, bytes }), () => say({ kind: 'file', path: data.path, bytes: null })); break;
        case 'done': resolve(data.script); break;
        case 'failed': reject(new Error(data.why)); break;
      }
    });
  }).finally(() => worker.terminate());
}

/** (The ZIP has a folder: whoever unpacks it has not its files all over the place.) */
export const zipOf = async ({ name, files }: Page): Promise<Blob> => {
  const folder = name.replace(/\.html?$/i, ''), date = new Date();
  return new Blob([await zip([...files].map(([file, bytes]) => ({ name: `${folder}/${file}`, bytes, date })))], { type: 'application/zip' });
};

const TYPES: Readonly<Record<string, string>> = { js: 'text/javascript', html: 'text/html', htm: 'text/html', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', bmp: 'image/bmp' };
const urlOf = (name: string, bytes: Uint8Array): string => URL.createObjectURL(new Blob([bytes.slice()], { type: TYPES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream' }));

/** An address where the page can be looked at, until it is let go. Its files have addresses of their own there. */
export function lookAt({ name, files }: Page): { readonly url: string; letGo(): void } {
  const urls = new Map([...files].filter(([file]) => file !== name).map(([file, bytes]) => [file.toLowerCase(), urlOf(file, bytes)]));
  const html = new TextDecoder('windows-1252').decode(files.get(name)).replace(/\b(src|background|href)\s*=\s*"([^"]*)"/gi, (all, attribute: string, address: string) => {
    let file = address;
    try { file = decodeURIComponent(address); } catch { /* it is none of ours */ }
    const url = urls.get(file.toLowerCase());
    return url ? `${attribute}="${url}"` : all;
  });
  // (what is clicked in it opens beside the game)
  const url = urlOf(name, new TextEncoder().encode(html.replace(/<head[^>]*>|^/i, (head) => `${head}<base target="_blank">`)));
  return { url, letGo: () => { for (const u of [url, ...urls.values()]) URL.revokeObjectURL(u); } };
}
