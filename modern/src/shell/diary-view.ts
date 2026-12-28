// The Travel Diary (Petz menu): the player's scrapbook, two pages at a time. What its commands do is in src/core/diary.ts,
// their words are the original's. Nothing is written before the player presses OK, and then all of it at once.
import { Diary, LONGEST_COMMENT, type DiaryPage } from '@/core/diary';
import { fileNameOf, pathsIn, readDiaryFile, sameName, sharedNames, type OldDiary } from '@/core/diary-file';
import type { MenuItem } from '@/engine/menus';
import { dataUrl } from '@/platform/assets';
import { NoRoomError, type DiaryFolder } from '@/platform/storage';
import { openDialog } from './dialog-view';
import { saveForOriginal, type Download } from './diary-out-view';
import { h } from './dom';
import { showMenu, type MenuPlace } from './menu-view';
import { bytesOf, isPicture } from './chosen-file';

const OK = 1, CANCEL = 2;
const TITLE = 'Petz Travel Diary';
const NOT_SAVED = 'Some data in your Travel Diary has changed, possibly on pages other than the current one. Do you want to save all of your changes?';
/** The game's own pictures: an open book, and "Picture No Longer Available". */
const BOOK = 'Petz_4/BITMAP/512.bmp', NOT_FOUND = 'Petz_4/BITMAP/513.bmp';
const PHOTOS = 'PetzPix\\';
const MEGABYTE = 1024 * 1024, LARGEST_PICTURE = 16 * MEGABYTE, LARGEST_DIARY = 16 * MEGABYTE;

const Command = { change: 20082, insertPage: 20083, deletePage: 20084, insertPair: 20085, deletePair: 20086, addPair: 20087 } as const;
const MENU: readonly MenuItem[] = [
  { id: Command.change, text: 'Change Picture' }, { id: Command.insertPage, text: 'Insert Page' }, { id: Command.deletePage, text: 'Delete Page' }, { id: 0, text: '', separator: true },
  { id: Command.insertPair, text: 'Insert Pair of Pages' }, { id: Command.deletePair, text: 'Delete Pair of Pages' }, { id: Command.addPair, text: 'Add Pair of Pages at End' },
];

interface Chosen { readonly bytes: Uint8Array; readonly from: string }

export async function showDiary(root: HTMLElement, folder: DiaryFolder, photos: ReadonlyMap<string, Uint8Array>, download: Download): Promise<void> {
  const kept = await folder.open(), diary = new Diary(kept ?? []), added = new Map<string, Uint8Array>();
  const asOpened = JSON.stringify(diary.pages);
  const hasChanged = (): boolean => JSON.stringify(diary.pages) !== asOpened;

  const book = h('div.pz-diary-book', { style: `--book: url("${dataUrl(BOOK)}")` }), said = h('p.pz-text', { role: 'status' });
  const button = (words: string, act: () => void): HTMLButtonElement => h('button.pz-button.small', { type: 'button', onclick: act }, words);
  const previous = button('← Prev', () => turn(-1)), next = button('Next →', () => turn(1));
  /** (On a phone it may be below what is seen.) */
  const say = (text: string): void => { said.textContent = text; if (text) said.scrollIntoView({ block: 'nearest' }); };

  /** The pictures shown now. They are given back to the browser when others are. */
  let urls: string[] = [];
  const letGo = (): void => { for (const url of urls) URL.revokeObjectURL(url); urls = []; };

  /** The two pages as they are now. */
  const draw = (): void => {
    letGo();
    const left = 2 * diary.pair;
    book.replaceChildren(pageEl(left), pageEl(left + 1));
    previous.disabled = diary.pair === 0;
    next.disabled = diary.pair + 1 >= diary.pairs;
  };

  const pageEl = (i: number): HTMLElement => {
    const page = diary.page(i), number = `Page ${i + 1} of ${2 * diary.pairs}`, comment = h('textarea', { maxlength: LONGEST_COMMENT, rows: 5 });
    comment.value = page.comment;
    comment.addEventListener('input', () => diary.change(i, { comment: comment.value }));
    const picture = h('button.pz-diary-picture', { type: 'button', title: 'Change Picture', onclick: () => void changePicture(i) });
    void fillPicture(picture, page);
    const more = h('button.pz-button.small.pz-diary-more', { type: 'button', 'aria-label': `Change ${number}`, 'aria-haspopup': 'menu', onclick: () => {
      const { left, bottom } = more.getBoundingClientRect();
      void menu(i, { x: left, y: bottom + 2 });
    } }, '⋯');
    const el = h('section.pz-diary-page', { 'aria-label': number, 'data-page': i }, h('div.pz-diary-head', {}, h('span', {}, number), more), picture,
      h('label.pz-field', {}, h('span', {}, 'Your Comments:'), comment));
    el.addEventListener('contextmenu', (e) => {
      // (over the comment it is the browser's, for copying and the like)
      if (e.target === comment) return;
      e.preventDefault();
      void menu(i, { x: e.clientX, y: e.clientY });
    });
    return el;
  };

  const pictureOf = async (name: string): Promise<Uint8Array | undefined> => added.get(name) ?? folder.picture(name).catch(() => undefined);
  const fillPicture = async (el: HTMLElement, page: DiaryPage): Promise<void> => {
    if (!page.picture && !page.from) { el.append(h('span', {}, 'Select a Picture')); return; }
    const bytes = page.picture ? await pictureOf(page.picture) : await undefined;
    if (!book.contains(el)) return;                        // (another page was turned to meanwhile; the waiting has let this one be put in)
    const name = fileNameOf(page.from), missing = (): void => el.replaceChildren(h('img', { src: dataUrl(NOT_FOUND), alt: 'Picture No Longer Available' }), h('span', {}, name));
    if (!bytes) { missing(); return; }
    const url = URL.createObjectURL(new Blob([bytes.slice()])), img = h('img', { src: url, alt: name });
    urls.push(url);
    img.addEventListener('error', missing);
    el.replaceChildren(img);
  };

  const focusOn = (i: number): void => book.querySelector<HTMLElement>(`[data-page="${i}"] .pz-diary-picture`)?.focus();
  const turn = (step: number): void => {
    const pressed = step < 0 ? previous : next, other = step < 0 ? next : previous;
    say('');
    diary.turn(step);
    draw();
    shown.body.scrollTop = 0;
    (pressed.disabled ? other : pressed).focus();
  };

  const menu = async (i: number, place: MenuPlace): Promise<void> => {
    const id = await showMenu(root, [...MENU], place, TITLE);
    if (id === null) return;
    say('');
    switch (id) {
      case Command.change: await changePicture(i); return;
      case Command.insertPage: diary.insertPage(i); break;
      case Command.deletePage: diary.deletePage(i); break;
      case Command.insertPair: diary.insertPair(); break;
      case Command.deletePair: diary.deletePair(); break;
      case Command.addPair: diary.addPair(); say(`There are ${2 * diary.pairs} pages now.`); break;
    }
    draw();
    focusOn(2 * diary.pair + i % 2);
  };

  const changePicture = async (i: number): Promise<void> => {
    const chosen = await choosePicture(root, photos);
    if (!chosen) return;
    const picture = folder.newName();
    added.set(picture, chosen.bytes);
    diary.change(i, { picture, from: chosen.from });
    draw();
    focusOn(i);
  };

  const bringIn = async (): Promise<void> => {
    const old = await chooseOldDiary(root);
    if (!old) return;
    const names = new Map([...old.pictures].map(([path, bytes]) => { const name = folder.newName(); added.set(name, bytes); return [path, name] as const; }));
    diary.append(old.diary.pages.map(({ comment, path }) => ({ comment, from: path, picture: names.get(path) ?? null })));
    draw();
    say('The pages are in your Travel Diary. Press OK to keep them.');
  };

  /** The pages as they are now, whether they are kept or not. */
  const takeOut = async (): Promise<void> => {
    if (diary.isEmpty) { say('There is nothing in your Travel Diary yet.'); return; }
    say('');
    forPetz4.disabled = true;
    try { await saveForOriginal(root, diary.pages, pictureOf, download); }
    catch (e) { console.error(e); say('Your Travel Diary could not be saved for Petz 4.'); }
    finally { forPetz4.disabled = false; }
  };
  const forPetz4 = button('Save for Petz 4...', () => void takeOut());

  const keep = async (): Promise<boolean> => {
    say('Saving...');
    try { await folder.keep(diary.pages, added); return true; }
    catch (e) {
      if (!(e instanceof NoRoomError)) console.error(e);
      say(e instanceof NoRoomError ? 'Your Travel Diary was not saved: there is no room left for it in this browser. Make room on this device, or take out some pictures, then press OK again.'
        : 'Your Travel Diary could not be saved. Press OK to try again.');
      return false;
    }
  };
  const mayClose = async (id: number): Promise<boolean> => {
    if (id === OK) return keep();
    if (!hasChanged()) return true;
    const BACK = 3, answer = await openDialog(root, { title: TITLE, cancel: BACK, buttons: [{ id: OK, label: 'Yes', primary: true }, { id: CANCEL, label: 'No' }] }, [h('p.pz-text', {}, NOT_SAVED)]).result;
    return answer === CANCEL || (answer === OK && await keep());
  };

  const leaving = (e: BeforeUnloadEvent): void => { if (hasChanged()) e.preventDefault(); };
  addEventListener('beforeunload', leaving);
  const shown = openDialog(root, { title: TITLE, look: 'diary', cancel: CANCEL, mayClose, buttons: [{ id: OK, label: 'OK', primary: true }, { id: CANCEL, label: 'Cancel' }] },
    [book, h('div.pz-diary-turn', {}, previous, h('div.pz-diary-files', {}, button('Import a Travel Diary...', () => void bringIn()), forPetz4), next), said]);
  if (!kept) say('What was in your Travel Diary cannot be read. It is put aside when you press OK, and nothing of it is thrown away.');
  draw();
  try { await shown.result; } finally { removeEventListener('beforeunload', leaving); letGo(); }
}

// ---------------------------------------------------------------- choosing a picture

/** One of the saved photos, or a file of the player's. The diary gets a copy: it stays whatever becomes of the other. */
async function choosePicture(root: HTMLElement, photos: ReadonlyMap<string, Uint8Array>): Promise<Chosen | null> {
  let chosen: Chosen | null = null;
  const said = h('p.pz-text', { role: 'status' }), file = h('input', { type: 'file', accept: 'image/*,.bmp' });
  const names = [...photos.keys()].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })), urls: string[] = [];
  const list = h('div.pz-diary-photos', {}, ...names.map((name) => {
    const bytes = photos.get(name)!, url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/bmp' }));
    urls.push(url);
    return h('button', { type: 'button', onclick: () => { chosen = { bytes: bytes.slice(), from: PHOTOS + name }; shown.close(OK); } }, h('img', { src: url, alt: '', loading: 'lazy' }), h('span', {}, name));
  }));
  const shown = openDialog(root, { title: 'Select a Picture', look: 'wide', cancel: CANCEL, buttons: [{ id: CANCEL, label: 'Cancel' }] }, [
    names.length ? h('section.pz-field', {}, h('span', {}, 'Your saved photos'), list) : h('p.pz-text', {}, 'You have not saved any photos of your Petz yet.'),
    h('label.pz-field', {}, h('span', {}, 'A picture of your own'), file), said]);
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    const isLarge = f.size > LARGEST_PICTURE, bytes = !isLarge && await isPicture(f) ? await bytesOf(f) : null;
    if (bytes) { chosen = { bytes, from: f.name }; shown.close(OK); return; }
    said.textContent = `"${f.name}" cannot be used: ${isLarge ? `it is too large. A picture can have ${LARGEST_PICTURE / MEGABYTE} megabytes.` : 'this browser cannot show it.'}`;
    file.value = '';
  });
  await shown.result;
  for (const url of urls) URL.revokeObjectURL(url);
  return chosen;
}

// ---------------------------------------------------------------- an original diary

/** The pictures by the paths that the diary has for them. */
interface OldChosen { readonly diary: OldDiary; readonly pictures: ReadonlyMap<string, Uint8Array> }

async function chooseOldDiary(root: HTMLElement): Promise<OldChosen | null> {
  let diary: OldDiary | null = null;
  const files = new Map<string, File>(), looked = new Map<File, boolean>(), pictures = new Map<string, Uint8Array>();
  const input = h('input', { type: 'file', multiple: true }), said = h('p.pz-text', { role: 'status' });

  const missing = async (): Promise<string[]> => {
    const out: string[] = [];
    for (const path of diary ? pathsIn(diary) : []) {
      const file = files.get(sameName(path));
      if (file && !looked.has(file)) looked.set(file, file.size <= LARGEST_PICTURE && await isPicture(file));
      if (!file || !looked.get(file)) out.push(path);
    }
    return out;
  };
  const tell = async (): Promise<void> => {
    if (!diary) return;
    const lines = [`${diary.pages.length} pages, ${pathsIn(diary).length} different pictures.`], gone = await missing(), shared = sharedNames(diary), SOME = 10;
    if (!diary.isWhole) lines.push('The file is damaged: only the pages before that place can be read.');
    if (gone.length) lines.push(`Not found, or not to be read: ${gone.slice(0, SOME).join(', ')}${gone.length > SOME ? ` and ${gone.length - SOME} more` : ''}.`, 'Choose these files too, or press OK: the pages keep their comments and the names of the pictures.');
    if (shared.length) lines.push(`Different pictures are called ${shared.join(', ')}: look whether their pages have the right one.`);
    said.textContent = lines.join('\n');
  };
  const take = async (): Promise<void> => {
    const chosen = [...input.files ?? []], trouble: string[] = [];
    said.textContent = 'Reading...';
    for (const file of chosen) {
      if (!/\.dat$/i.test(file.name)) { files.set(sameName(file.name), file); continue; }
      const bytes = file.size <= LARGEST_DIARY ? await bytesOf(file) : null, found = bytes && readDiaryFile(bytes);
      if (found) diary = found; else trouble.push(`"${file.name}" is no Travel Diary, or there is nothing in it.`);
    }
    said.textContent = diary || trouble.length ? '' : NO_DIARY;
    await tell();
    if (trouble.length) said.textContent = [...trouble, said.textContent].filter(Boolean).join('\n');
    input.value = '';
  };
  const NO_DIARY = 'Choose the file Travel Diary.dat, too.';

  let reading = Promise.resolve();
  input.addEventListener('change', () => { reading = reading.then(take); });
  const mayClose = async (id: number): Promise<boolean> => {
    if (id !== OK) return true;
    await reading;
    if (!diary) { said.textContent = NO_DIARY; return false; }
    said.textContent = 'Reading...';
    const gone = new Set(await missing());
    for (const path of pathsIn(diary)) {
      const bytes = gone.has(path) ? null : await bytesOf(files.get(sameName(path))!);
      if (bytes) pictures.set(path, bytes);
    }
    return true;
  };
  const shown = openDialog(root, { title: 'Import a Travel Diary', cancel: CANCEL, mayClose, buttons: [{ id: OK, label: 'OK', primary: true }, { id: CANCEL, label: 'Cancel' }] }, [
    h('p.pz-text', {}, 'Choose the file "Travel Diary.dat" in the folder of Petz 4, and the pictures that are in it: most are in the folder "PetzPix" there. You can choose several files at once, and more after them. The pages go behind those you have.'),
    h('label.pz-field', {}, h('span', {}, 'Files'), input), said]);
  return await shown.result === OK && diary ? { diary, pictures } : null;
}
