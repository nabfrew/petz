// "Select an image" in the Petz Publisher: a photo, a wallpaper, something from the Web Fun Pack, or a file of the player's own.
import { fileOf } from '@/core/publisher/template';
import { NoRoomError, type PublisherFolder } from '@/platform/storage';
import { bytesOf, isPicture } from './chosen-file';
import { openDialog } from './dialog-view';
import { h } from './dom';
import { ownPath, type PublisherShelf } from './publisher-shelf';

const OK = 1, CANCEL = 2;
const MEGABYTE = 1024 * 1024, LARGEST = 16 * MEGABYTE;

export interface PictureNeeds {
  readonly shelf: PublisherShelf;
  readonly folder: PublisherFolder;
  readonly photos: ReadonlyMap<string, Uint8Array>;
  readonly isWallpaper: boolean;
  /** The template's own picture, if the page can have it. */
  readonly first: string | null;
}

/** -> its path (publisher-shelf.ts), or null. */
export async function choosePublisherPicture(root: HTMLElement, { shelf, folder, photos, isWallpaper, first }: PictureNeeds): Promise<string | null> {
  let chosen: string | null = null;
  const urls: string[] = [], said = h('p.pz-text', { role: 'status' });
  const choose = (path: string): void => { chosen = path; shown.close(OK); };
  /** The page keeps a copy: it stays whatever becomes of the other. */
  const copy = async (name: string, bytes: Uint8Array): Promise<void> => {
    try { choose(ownPath(await folder.addPicture(name, bytes))); }
    catch (e) {
      if (!(e instanceof NoRoomError)) console.error(e);
      said.textContent = e instanceof NoRoomError ? 'There is no room left for this picture in this browser.' : 'The picture could not be kept.';
    }
  };
  const button = (name: string, url: string, act: () => void): HTMLElement => h('button', { type: 'button', onclick: act }, h('img', { src: url, alt: '', loading: 'lazy' }), h('span', {}, name));
  const grid = (paths: readonly string[]): HTMLElement[] => paths.map((path) => button(fileOf(path).replace(/\.\w+$/, ''), shelf.urlHere(path), () => choose(path)));
  const section = (title: string, ...content: (HTMLElement | null)[]): HTMLElement => h('section.pz-field', {}, h('span', {}, title), ...content);

  const saved = [...photos.keys()].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((name) => {
    const bytes = photos.get(name)!, url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/bmp' }));
    urls.push(url);
    return button(name, url, () => void copy(name, bytes.slice()));
  });
  const own = saved.length ? section('Your saved photos', h('div.pz-diary-photos', {}, ...saved)) : isWallpaper ? null
    : h('p.pz-text', {}, 'You have not saved any photos of your Petz yet. The camera in the toy closet takes them.');
  const walls = isWallpaper ? section('Wallpaper', h('div.pz-diary-photos', {}, ...grid(shelf.wallpapers))) : null;

  const pack = shelf.funPack, list = h('div.pz-diary-photos', { hidden: true });
  const which = h('select', { 'aria-label': 'Folder of the Web Fun Pack', onchange: () => {
    const paths = pack.get(which.value) ?? [];
    list.hidden = !paths.length;
    list.replaceChildren(...grid(paths));
  } }, h('option', { value: '' }, 'Choose a folder...'), ...[...pack.keys()].map((name) => h('option', { value: name }, name.replaceAll('/', ' - '))));
  const file = h('input', { type: 'file', accept: 'image/*,.bmp' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    const isLarge = f.size > LARGEST, bytes = !isLarge && await isPicture(f) ? await bytesOf(f) : null;
    if (bytes) { await copy(f.name, bytes); return; }
    said.textContent = `"${f.name}" cannot be used: ${isLarge ? `it is too large. A picture can have ${LARGEST / MEGABYTE} megabytes.` : 'this browser cannot show it.'}`;
    file.value = '';
  });
  const shown = openDialog(root, { title: 'Select an Image', look: 'wide', cancel: CANCEL, buttons: [{ id: CANCEL, label: 'Cancel' }] }, [
    ...(first ? [h('div', {}, h('button.pz-button.small', { type: 'button', onclick: () => choose(first) }, 'The picture that comes with the template'))] : []),
    ...[walls, own].filter((s) => s !== null), pack.size ? section('Web Fun Pack', which, list) : null, h('label.pz-field', {}, h('span', {}, 'A picture of your own'), file), said].filter((s) => s !== null));
  await shown.result;
  for (const url of urls) URL.revokeObjectURL(url);
  return chosen;
}
