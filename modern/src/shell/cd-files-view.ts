// The files that came with the original's Playscene Editor, to choose from: pictures to look at, sounds to listen to.
import { CLEAR_CORNER, NO_CLEAR } from '@/sim/files/scene-draft';
import { PictureStrip } from '@/sim/rooms/own-pictures';
import { openDialog } from './dialog-view';
import { h } from './dom';
import type { CdFile, CdFolder, EditorFiles } from './editor-files';

export const FROM_CD = 'From the Petz 4 CD';
const OK = 1, CANCEL = 2, CHOSEN = 3;
/** Large enough for the clouds as they are. */
const WIDE = 200, HIGH = 150;

/** In the game's colours, without what is `clear` in it. null: it cannot be read here. */
export function painted(file: Uint8Array, clear: number, palette: readonly (readonly number[])[]): HTMLCanvasElement | null {
  const strip = new PictureStrip([file], clear);
  if (!strip.length) return null;
  const { w, h: high, px } = strip.pixels(0), key = strip.key(0), to = new ImageData(w, high), canvas = h('canvas', { width: w, height: high });
  px.forEach((c, i) => {
    if (c === key) return;
    const [r, g, b] = palette[c]!;
    to.data[4 * i] = r!; to.data[4 * i + 1] = g!; to.data[4 * i + 2] = b!; to.data[4 * i + 3] = 255;
  });
  canvas.getContext('2d')!.putImageData(to, 0, 0);
  return canvas;
}

export interface CdNeeds {
  readonly files: EditorFiles;
  readonly palette: readonly (readonly number[])[];
  /** `say`: where to tell that it cannot be heard. */
  readonly listenButton: (file: CdFile, say: (words: string) => void) => HTMLElement;
}

/** `several`: more than one can be chosen. None: the player thought better of it. */
export async function chooseCdFiles(root: HTMLElement, { files, palette, listenButton }: CdNeeds, folders: readonly CdFolder[], several: boolean): Promise<CdFile[]> {
  const all = folders.flatMap((folder) => files.list(folder)), chosen = new Set<CdFile>(), said = h('p.pz-text', { role: 'status' });
  const picture = (file: CdFile): HTMLElement => {
    const place = h('span.pz-cd-picture'), button = h('button.pz-cd-file', { type: 'button', 'aria-pressed': several ? 'false' : null, onclick: () => {
      if (!several) { chosen.add(file); shown.close(CHOSEN); return; }
      if (!chosen.delete(file)) chosen.add(file);
      button.setAttribute('aria-pressed', String(chosen.has(file)));
    } }, place, h('span', {}, file.name));
    files.load(file).then((bytes) => {
      const whole = painted(bytes, file.folder === 'Backgrounds' ? NO_CLEAR : CLEAR_CORNER, palette);
      if (!whole) return;
      const scale = Math.min(1, WIDE / whole.width, HIGH / whole.height), small = h('canvas', { width: Math.round(whole.width * scale), height: Math.round(whole.height * scale), 'aria-hidden': 'true' }), to = small.getContext('2d')!;
      to.imageSmoothingQuality = 'high';
      to.drawImage(whole, 0, 0, small.width, small.height);
      place.replaceChildren(small);
    }).catch(() => { said.textContent = 'Not all of the pictures could be loaded.'; });
    return button;
  };
  const sound = (file: CdFile): HTMLElement => {
    const tick = h('input', { type: 'checkbox', onchange: () => { if (tick.checked) chosen.add(file); else chosen.delete(file); } });
    return h('div.pz-scene-sound', {}, h('label.pz-check', {}, tick, h('span', {}, file.name)), listenButton(file, (words) => { said.textContent = words; }));
  };
  const isSound = folders.includes('Sounds');
  const shown = openDialog(root, { title: FROM_CD, cancel: CANCEL, look: 'cd-files', buttons: [...(several ? [{ id: OK, label: 'OK', primary: true }] : []), { id: CANCEL, label: 'Cancel' }] },
    [said, h(isSound ? 'div.pz-cd-sounds' : 'div.pz-cd-pictures', {}, ...all.map(isSound ? sound : picture))]);
  return await shown.result === CANCEL ? [] : all.filter((file) => chosen.has(file));
}
