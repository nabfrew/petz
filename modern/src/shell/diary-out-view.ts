// Saving the Travel Diary for the original Petz 4: a ZIP to unpack into its folder (src/sim/files/diary-out.ts).
import type { DiaryPage } from '@/core/diary';
import { zip } from '@/core/zip';
import { DIARY_FILE, PICTURES, ROOM, diaryOut, isOriginalPicture } from '@/sim/files/diary-out';
import { pictureFile } from '@/sim/rooms/own-pictures';
import { openDialog } from './dialog-view';
import { h } from './dom';

const OK = 1, CANCEL = 2;
const ZIP_FILE = 'Petz Travel Diary.zip';
export type Download = (name: string, bytes: Uint8Array) => void;

/** As a .bmp of the size it has on a page there; null: this browser cannot show it. */
async function asBitmap(bytes: Uint8Array): Promise<Uint8Array | null> {
  const url = URL.createObjectURL(new Blob([bytes.slice()])), img = new Image();
  try {
    img.src = url;
    await img.decode();
    const by = Math.min(1, ROOM.w / img.naturalWidth, ROOM.h / img.naturalHeight), w = Math.max(1, Math.round(img.naturalWidth * by)), k = Math.max(1, Math.round(img.naturalHeight * by));
    const to = h('canvas', { width: w, height: k }).getContext('2d')!;
    to.fillStyle = '#fff';                                   // (behind what is clear)
    to.fillRect(0, 0, w, k);
    to.imageSmoothingQuality = 'high';
    to.drawImage(img, 0, 0, w, k);
    return pictureFile({ w, h: k, rgba: to.getImageData(0, 0, w, k).data });
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const onPages = (pages: readonly number[]): string => { const SOME = 12, more = pages.length - SOME; return `on page ${pages.slice(0, SOME).join(', ')}${more > 0 ? ` and ${more} more` : ''}`; };

/** `pictureOf`: a picture as the diary has it. */
export async function saveForOriginal(root: HTMLElement, pages: readonly DiaryPage[], pictureOf: (name: string) => Promise<Uint8Array | undefined>, download: Download): Promise<void> {
  const pictures = new Map<string, Uint8Array>(), asOther = new Set<string>();
  for (const name of new Set(pages.flatMap((p) => p.picture ?? []))) {
    const kept = await pictureOf(name);
    if (!kept) continue;
    const bytes = isOriginalPicture(kept) ? kept : await asBitmap(kept);
    if (!bytes) continue;
    pictures.set(name, bytes);
    if (bytes !== kept) asOther.add(name);
  }
  const out = diaryOut(pages, pictures, new Date()), changed = pages.flatMap((p, i) => (p.picture && asOther.has(p.picture) ? i + 1 : []));
  const lost = [
    out.otherLetters.length ? `Petz 4 does not have all the letters and signs ${onPages(out.otherLetters)}. It gets the nearest letter, or "?".` : '',
    out.cutShort.length ? `The comment is too long for Petz 4 ${onPages(out.cutShort)}: its end is left out.` : '',
    changed.length ? `Petz 4 cannot read the kind of picture ${onPages(changed)}: it gets a .bmp of it, of the size it is shown at there.` : '',
    out.missing.length ? `The picture is missing ${onPages(out.missing)}: only the name of its file is saved.` : '',
  ].filter(Boolean);
  const count = out.pictures === 1 ? '1 picture' : `${out.pictures} pictures`;
  // (some browsers give a file away only right after a click)
  const file = await zip(out.files);
  const shown = openDialog(root, { title: 'Save for Petz 4', cancel: CANCEL, buttons: [{ id: OK, label: 'Save', primary: true }, { id: CANCEL, label: 'Cancel' }] }, [
    h('p.pz-text', {}, `You get your Travel Diary in the format of the original Petz 4: a ZIP file with "${DIARY_FILE}"${out.pictures ? ` and ${count} in the folder "${PICTURES}"` : ''}. Unpack it into the folder of the game, where "Petz 4.exe" is.`),
    h('p.pz-text', {}, 'It takes the place of the Travel Diary that is there: make a copy of that first if you want to keep it.'),
    ...(lost.length ? [h('p.pz-text', {}, `Not everything can go along:\n${lost.join('\n')}\nYour Travel Diary here stays as it is.`)] : [])]);
  if (await shown.result === OK) download(ZIP_FILE, file);
}
