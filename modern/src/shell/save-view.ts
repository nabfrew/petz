// "Save Game to a File" and "Load Game from a File": all of the player's in one file, and back from it (core/save-file.ts).
import { SaveFileError, readSaveFile, saveFileName, writeSaveFile, type SaveFileTrouble, type SavedGame } from '@/core/save-file';
import { readPages } from '@/core/diary';
import { DraftEntry, FORMAT, NoRoomError, type SaveStore, type StoreName } from '@/platform/storage';
import { openDialog } from './dialog-view';
import { h } from './dom';

export const SAVE_COMMAND = -31, LOAD_COMMAND = -32;
const OK = 1, CANCEL = 2, SHARE = 3;

type Files = ReadonlyMap<string, Uint8Array>;
const count = (n: number, one: string, many = `${one}s`): string => (n ? `${n} ${n === 1 ? one : many}` : '');
/** What the player is told of a folder; nothing: ''. Every folder has to be here. */
const WORDS: Record<StoreName, (files: Files) => string> = {
  pets: () => '',                                           // (they are named)
  photos: ({ size }) => count(size, 'photo'),
  pictures: ({ size }) => count(size, 'picture for the picture frames', 'pictures for the picture frames'),
  scenes: ({ size }) => count(size, 'playscene of your own', 'playscenes of your own'),
  tunes: ({ size }) => count(size, 'tune for the Music Box', 'tunes for the Music Box'),
  diary: (files) => { const pages = files.get('pages'), n = pages ? readPages(pages)?.length : 0; return n === 0 ? '' : 'your Travel Diary'; },
  publisher: (files) => count([...files.keys()].filter((n) => n.startsWith('page ')).length, 'page of the Petz Publisher', 'pages of the Petz Publisher'),
  unreadable: (files) => [files.has(DraftEntry.NAME) ? 'the playscene that you are making' : '', count(files.size - Number(files.has(DraftEntry.NAME)), 'file that could not be read', 'files that could not be read')].filter(Boolean).join(', '),
  left: ({ size }) => count(size, 'pet that ran away or was given back', 'Petz that ran away or were given back'),
  older: ({ size }) => count(size, 'older copy of a pet', 'older copies of Petz'),
};
const petsIn = ({ folders }: SavedGame): string[] => [...folders.get('pets')?.keys() ?? []].map((file) => file.replace(/\.pet$/i, '')).sort((a, b) => a.localeCompare(b));
const list = (all: readonly string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)!}`);
/** Besides the pets. */
const othersIn = ({ folders }: SavedGame): string[] => Object.entries(WORDS).map(([folder, words]) => words(folders.get(folder) ?? new Map())).filter(Boolean);
const isNothing = (game: SavedGame): boolean => !petsIn(game).length && !othersIn(game).length;

/** All that is in it, for the player. */
export function whatIsIn(game: SavedGame): string {
  const pets = petsIn(game), others = othersIn(game);
  return [pets.length ? `Petz: ${list(pets)}.` : 'No Petz.', `Also ${list([...others, 'the toys and rooms', 'your options'])}.`].join('\n');
}
const when = (time: number): string => new Date(time).toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' });
const size = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Something that takes a while, with nothing to answer meanwhile. */
async function during<T>(root: HTMLElement, text: string, work: Promise<T>): Promise<T> {
  const shown = openDialog(root, { title: '', buttons: [], cancel: null }, [h('p.pz-text', { role: 'status' }, text)]);
  try { return await work; } finally { shown.close(OK); }
}
async function tell(root: HTMLElement, title: string, text: string): Promise<void> {
  await openDialog(root, { title, cancel: OK, buttons: [{ id: OK, label: 'OK', primary: true }] }, [h('p.pz-text', {}, text)]).result;
}

/** Phones have a sheet for giving a file to another app, or to the cloud. */
const canShare = (file: File): boolean => { try { return matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] }); } catch { return false; } };

/** -> whether the player has been given the file. */
export async function showSave(root: HTMLElement, store: SaveStore, download: (name: string, file: Blob) => void): Promise<boolean> {
  const TITLE = 'Save Game to a File';
  let game: SavedGame, file: File;
  try {
    [game, file] = await during(root, 'Putting your game into a file...', (async () => {
      const all = await store.everything();
      return [all, new File([await writeSaveFile(all)], saveFileName(all.saved), { type: 'application/octet-stream' })] as const;
    })());
  } catch (e) {
    console.error(e);
    await tell(root, TITLE, 'The file could not be made. Your game here is as it was.');
    return false;
  }
  const shares = canShare(file);
  for (let said = '';;) {
    // (the browser gives away a file, or opens the sheet, only right after a click: the file has to be ready by then)
    const answer = await openDialog(root, { title: TITLE, cancel: CANCEL, buttons: [{ id: OK, label: 'Save', primary: true }, ...(shares ? [{ id: SHARE, label: 'Share...' }] : []), { id: CANCEL, label: 'Cancel' }] }, [
      h('p.pz-text', {}, `Everything of yours goes into one file, "${file.name}" (${size(file.size)}). Your game here stays as it is.`),
      h('p.pz-text', {}, whatIsIn(game)),
      h('p.pz-text', {}, 'Keep the file in a safe place. With "Load Game from a File" in the Options menu, or when the game starts, you can go on from it, on another computer or phone too.'),
      said ? h('p.pz-text', { role: 'status' }, said) : null,
    ].filter((el) => el !== null)).result;
    if (answer === CANCEL) return false;
    if (answer === OK) { download(file.name, file); return true; }
    try { await navigator.share({ files: [file] }); return true; } catch (e) {
      said = (e as Error | null)?.name === 'AbortError' ? '' : 'This browser cannot share the file. Choose Save instead.';
    }
  }
}

const TROUBLE: Record<SaveFileTrouble, string> = {
  foreign: 'This file is not a saved game. Choose one that you made with "Save Game to a File"; its name ends in ".petzgame".',
  damaged: 'This file is damaged, or a part of it is missing. Nothing was loaded. If you have another copy of it, try that one.',
  newer: 'This file was saved by a newer version of the game. This version cannot read it. Load the page again to get the newest version, then try once more.',
};

async function chooseGame(root: HTMLElement): Promise<SavedGame | null> {
  const said = h('p.pz-text', { role: 'status' });
  // (a phone does not know the ending, and may then let nobody choose the file)
  const field = h('input', { type: 'file', accept: matchMedia('(pointer: coarse)').matches ? null : '.petzgame' });
  let game: SavedGame | null = null, turn = 0;
  const shown = openDialog(root, { title: 'Load Game from a File', cancel: CANCEL, buttons: [{ id: CANCEL, label: 'Cancel' }] }, [
    h('p.pz-text', {}, 'Choose a file that you made with "Save Game to a File". You will see what is in it before anything changes.'),
    h('label.pz-field', {}, h('span', {}, 'File'), field), said,
  ]);
  field.addEventListener('change', async () => {
    const file = field.files?.[0], mine = ++turn;
    if (!file) return;
    said.textContent = 'Looking at the file...';
    let trouble = '';
    const found = await file.arrayBuffer().then((b) => readSaveFile(new Uint8Array(b), FORMAT)).catch((e: unknown) => {
      if (!(e instanceof SaveFileError)) console.error(e);
      trouble = e instanceof SaveFileError ? TROUBLE[e.why] : 'This file could not be read. Nothing was loaded.';
      return null;
    });
    if (mine !== turn) return;
    said.textContent = trouble;
    field.value = '';
    if (found) { game = found; shown.close(OK); }
  });
  return await shown.result === OK ? game : null;
}

/** -> whether another game is in the place of this one: then the page has to be loaded anew. `save`: the player wants to keep this one in a file first. */
export async function showLoad(root: HTMLElement, store: SaveStore, save: () => Promise<unknown>): Promise<boolean> {
  const game = await chooseGame(root);
  if (!game) return false;
  const here = await store.everything(), pets = petsIn(here), isNew = isNothing(here);
  const about = [h('p.pz-text', {}, `This game was saved on ${when(game.saved)}.`), h('p.pz-text', {}, whatIsIn(game)), h('p.pz-text', {}, 'For its Petz it will be as if you had been away since then.')];
  if (!isNew) {
    about.push(h('p.pz-text', {}, h('strong', {}, `It takes the place of the game that is here now${pets.length ? `, with ${list(pets)}` : ''}. Only a file can bring that one back.`)),
      h('p', {}, h('button.pz-button.small', { type: 'button', onclick: () => void save() }, 'Save the game that is here first...')));
  }
  if (await openDialog(root, { title: 'Load this game?', cancel: CANCEL, buttons: [{ id: OK, label: 'Load', primary: isNew }, { id: CANCEL, label: 'Cancel', primary: !isNew }] }, about).result !== OK) return false;
  try { await during(root, 'Loading your game...', store.replace(game)); return true; } catch (e) {
    console.error(e);
    await tell(root, 'Load Game from a File', `The game was not loaded, and the one that is here is as it was. ${e instanceof NoRoomError ? 'There is not enough room in this browser. Make some room on this device and try again.' : 'Something went wrong.'}`);
    return false;
  }
}
