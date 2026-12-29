// Everything the game keeps in this browser, behind one door with one format version.
//
// - Small values (the engine's registry, our own settings) are in localStorage, which can still be
//   written while the page is being closed.
// - Files (the pets, photos, pictures for the picture frames, playscenes) are in an IndexedDB database, a store
//   per folder, name -> bytes. They are all read at the start, but for the player's own tunes, the Travel Diary
//   and the Petz Publisher's pages, which can be large.
//
// FORMAT is the version of both. Data of an older format is brought up to date in `migrate`; data
// of a newer one is left alone and the game does not start on it.
//
//   1  pets in the faithful version's form, that of the original's .pet files
//   2  pets in our own (src/sim/files/pet-file.ts); 'older' has the files they were made from. The files are converted
//      when a session starts (src/engine/older-pets.ts), which knows the breeds.
//   3  a folder for the player's own tunes. Nothing else is different
//   4  'scenes' has the playscenes that players made (src/sim/session/own-scenes.ts)
//   5  'diary' has the Travel Diary's pages (src/core/diary.ts) and their pictures. Nothing else is different
//   6  'publisher' has the pages made with the Petz Publisher (src/core/publisher) and the pictures in them
//   7  'left' has the pets that ran away or were given back (src/sim/files/left-pets.ts)
//
// All of it can go into one file and come back from it (everything, replace; core/save-file.ts): whatever is in the database
// or under our names in localStorage, so a new folder needs nothing for that but its words in shell/save-view.ts. A file has
// the FORMAT that it was saved with, and `migrate` brings it up to date too.
import { readPages, writePages, type DiaryPage } from '@/core/diary';
import type { SavedGame } from '@/core/save-file';
import { byTuneName } from '@/core/tunes';

export const FORMAT = 7;
const PREFIX = 'petz-modern.';
const DB_NAME = 'petz-modern';
const FOLDERS = ['pets', 'photos', 'pictures', 'unreadable', 'older', 'scenes', 'left'] as const;
/** The folders that are written together: a pet that goes from one to another is never in neither. */
const TOGETHER: readonly (readonly FolderName[])[] = [['pets', 'older', 'unreadable', 'left'], ['photos'], ['pictures'], ['scenes']];
export type FolderName = (typeof FOLDERS)[number];
const TUNES = 'tunes', DIARY = 'diary', PUBLISHER = 'publisher';
export type StoreName = FolderName | typeof TUNES | typeof DIARY | typeof PUBLISHER;

export class NewerSaveError extends Error {
  constructor(readonly found: number) {
    super(`The saved game is from a newer version (format ${found}; this one knows ${FORMAT}).`);
    this.name = 'NewerSaveError';
  }
}

/** The part of Web Storage the engine uses for its registry. */
export type KeyValues = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/**
 * A Web Storage of its own inside another: every key gets a prefix, and only those keys are seen.
 * A value there is no room for is remembered until there is (`retry`), so that a full storage does
 * not stop the game: it writes values in the middle of its frames.
 */
export class PrefixedStorage implements KeyValues {
  private readonly waiting = new Map<string, string>();
  constructor(private readonly base: KeyValues, private readonly prefix: string) {}
  private names(): string[] {
    const out = [...this.waiting.keys()];
    for (let i = 0; i < this.base.length; i++) {
      const k = this.base.key(i);
      if (k?.startsWith(this.prefix) && !this.waiting.has(k.slice(this.prefix.length))) out.push(k.slice(this.prefix.length));
    }
    return out;
  }
  get length(): number { return this.names().length; }
  key(i: number): string | null { return this.names()[i] ?? null; }
  getItem(k: string): string | null { return this.waiting.get(k) ?? this.base.getItem(this.prefix + k); }
  setItem(k: string, v: string): void {
    this.waiting.delete(k);
    try { this.base.setItem(this.prefix + k, v); } catch { this.waiting.set(k, String(v)); }
  }
  removeItem(k: string): void { this.waiting.delete(k); this.base.removeItem(this.prefix + k); }
  /** Writes what had no room; throws when there still is none. */
  retry(): void {
    for (const [k, v] of [...this.waiting]) {
      this.base.setItem(this.prefix + k, v);
      this.waiting.delete(k);
    }
  }
}

/** A folder of files in memory that knows which of them are not saved yet. */
export class FileMap extends Map<string, Uint8Array> {
  private changed = new Set<string>();
  override set(name: string, bytes: Uint8Array): this {
    this.changed?.add(name);
    return super.set(name, bytes);
  }
  override delete(name: string): boolean {
    const was = super.delete(name);
    if (was) this.changed.add(name);
    return was;
  }
  override clear(): void {
    for (const k of this.keys()) this.changed.add(k);
    super.clear();
  }
  get dirty(): boolean { return this.changed.size > 0; }
  /** What to write (null: remove), and from now on nothing is unsaved. */
  takeChanges(): Map<string, Uint8Array | null> {
    const out = new Map<string, Uint8Array | null>();
    for (const k of this.changed) out.set(k, this.get(k)?.slice() ?? null);
    this.changed.clear();
    return out;
  }
  /** Marks files as unsaved again (their write failed), unless they changed since. */
  markChanged(names: Iterable<string>): void { for (const n of names) this.changed.add(n); }
}

/** Puts a file into a folder where nothing is ever overwritten: another file of its name makes it 'Rex (2).pet'. */
export function addFile(folder: Map<string, Uint8Array>, name: string, bytes: Uint8Array): void {
  const cut = name.lastIndexOf('.') < 0 ? name.length : name.lastIndexOf('.');
  const isThis = (b: Uint8Array): boolean => b.length === bytes.length && b.every((x, i) => x === bytes[i]);
  let free = name;
  for (let k = 2; folder.has(free); k++) {
    if (isThis(folder.get(free)!)) return;
    free = `${name.slice(0, cut)} (${k})${name.slice(cut)}`;
  }
  folder.set(free, bytes);
}

/** By folder and name; null: remove it. */
export type Changes = ReadonlyMap<StoreName, ReadonlyMap<string, Uint8Array | null>>;
/** Where the folders really are: IndexedDB, or memory in the tests. */
export interface FileBackend {
  /** All there are. */
  readonly folders: readonly string[];
  read(folder: string): Promise<Map<string, Uint8Array>>;
  names(folder: StoreName): Promise<string[]>;
  readOne(folder: StoreName, name: string): Promise<Uint8Array | undefined>;
  /** All of `changes` or none. */
  write(changes: Changes): Promise<void>;
  /** These in place of everything that is there, or nothing at all is changed. A folder that is not among them is empty then. */
  replace(folders: SavedGame['folders']): Promise<void>;
}

/** Once another game has taken the place of this one, nothing of this one is written any more, whatever is still going on in the page. */
class UntilReplaced implements FileBackend {
  private replacing: Promise<boolean> | null = null;
  constructor(private readonly files: FileBackend) {}
  get folders(): readonly string[] { return this.files.folders; }
  read(folder: string): Promise<Map<string, Uint8Array>> { return this.files.read(folder); }
  names(folder: StoreName): Promise<string[]> { return this.files.names(folder); }
  readOne(folder: StoreName, name: string): Promise<Uint8Array | undefined> { return this.files.readOne(folder, name); }
  async write(changes: Changes): Promise<void> { if (!this.replacing || !await this.replacing) await this.files.write(changes); }
  async replace(folders: SavedGame['folders']): Promise<void> {
    const work = this.files.replace(folders);
    this.replacing = work.then(() => true, () => false);
    try { await work; } catch (e) { this.replacing = null; throw e; }
  }
}

/** There is no room for it. */
export class NoRoomError extends Error {}

/** Left free for the pets when something large is added. */
const SPARE = 50 * 1024 * 1024;
async function makeSureOfRoom(size: number, storage: Partial<StorageManager> | undefined): Promise<void> {
  const { quota, usage = 0 } = await storage?.estimate?.().catch(() => null) ?? {};
  if (quota !== undefined && quota - usage < size + SPARE) throw new NoRoomError();
}
const orNoRoom = (e: unknown): never => { throw (e as Error | null)?.name === 'QuotaExceededError' ? new NoRoomError() : e; };

/**
 * The player's own tunes. Each is read when it is played, and written at once: when that fails, only the tune is missing,
 * and what is kept of the pets goes on as before.
 */
export class TuneFolder {
  constructor(private readonly files: FileBackend, private list: readonly string[]) {}
  /** Their files; another list after every change. */
  get names(): readonly string[] { return this.list; }
  read(name: string): Promise<Uint8Array | undefined> { return this.files.readOne(TUNES, name); }

  async add(name: string, bytes: Uint8Array, storage: Partial<StorageManager> | undefined = globalThis.navigator?.storage): Promise<void> {
    await makeSureOfRoom(bytes.length, storage);
    await this.write([[name, bytes]]);
  }
  /** The file itself stays as it is. */
  async rename(from: string, to: string): Promise<void> {
    if (from === to) return;
    const bytes = await this.read(from);
    if (bytes) await this.write([[from, null], [to, bytes]]);
  }
  remove(name: string): Promise<void> { return this.write([[name, null]]); }

  private async write(changes: readonly (readonly [string, Uint8Array | null])[]): Promise<void> {
    await this.files.write(new Map([[TUNES, new Map(changes)]])).catch(orNoRoom);
    const names = new Set(this.list);
    for (const [name, bytes] of changes) if (bytes) names.add(name); else names.delete(name);
    this.list = [...names].sort(byTuneName);
  }
}

const PAGES = 'pages', UNREADABLE_PAGES = 'pages that could not be read', PICTURE = /^picture (\d+)$/;

/**
 * The Travel Diary: its pages in one file, each picture in one of its own. It is read when it is opened, a picture when it
 * is shown, and written at once when the player keeps it: all of it or, when that fails, nothing.
 */
export class DiaryFolder {
  private last = 0;
  constructor(private readonly files: FileBackend) {}

  /** null: what is there cannot be read. (keep() puts it aside then.) */
  async open(): Promise<DiaryPage[] | null> {
    const [names, file] = await Promise.all([this.files.names(DIARY), this.files.readOne(DIARY, PAGES)]);
    this.last = Math.max(this.last, ...names.map((n) => Number(PICTURE.exec(n)?.[1] ?? 0)));
    return file ? readPages(file) : [];
  }
  /** What a new picture is to be kept under. */
  newName(): string { return `picture ${++this.last}`; }
  picture(name: string): Promise<Uint8Array | undefined> { return this.files.readOne(DIARY, name); }

  /** `added`: the pictures that are not kept yet, by name. Those that no page has any more go. */
  async keep(pages: readonly DiaryPage[], added: ReadonlyMap<string, Uint8Array>, storage: Partial<StorageManager> | undefined = globalThis.navigator?.storage): Promise<void> {
    const inUse = new Set(pages.map((p) => p.picture)), changes = new Map<string, Uint8Array | null>([[PAGES, writePages(pages)]]);
    const [names, before] = await Promise.all([this.files.names(DIARY), this.files.readOne(DIARY, PAGES)]);
    let isAside = names.includes(UNREADABLE_PAGES);
    if (before && !readPages(before)) {
      // (the first such file is the one worth keeping)
      if (!isAside) changes.set(UNREADABLE_PAGES, before);
      isAside = true;
    }
    // (whose pictures they are is not known while there are pages that nobody can read)
    if (!isAside) for (const name of names) if (PICTURE.test(name) && !inUse.has(name)) changes.set(name, null);
    let size = 0;
    for (const [name, bytes] of added) if (inUse.has(name)) { changes.set(name, bytes); size += bytes.length; }
    if (size) await makeSureOfRoom(size, storage);
    await this.files.write(new Map([[DIARY, changes]])).catch(orNoRoom);
  }
}

const PAGE = 'page ', OWN = 'picture ';

/**
 * The Petz Publisher's: what the player has made of its pages, by their names, and copies of the pictures that he chose, by
 * the names of their files. It is read when the Publisher is opened, and written at once.
 */
export class PublisherFolder {
  private names = new Set<string>();
  constructor(private readonly files: FileBackend) {}

  /** The pages, as they were kept. Pictures that none of them has go. */
  async open(): Promise<Map<string, string>> {
    const names = await this.files.names(PUBLISHER), pages = new Map<string, string>(), read = new TextDecoder();
    for (const name of names) if (name.startsWith(PAGE)) pages.set(name.slice(PAGE.length), read.decode(await this.files.readOne(PUBLISHER, name)));
    this.names = new Set(names.flatMap((name) => (name.startsWith(OWN) ? [name.slice(OWN.length)] : [])));
    // (as it is written in them, in JSON)
    const all = [...pages.values()], unused = [...this.names].filter((name) => !all.some((page) => page.includes(JSON.stringify(name).slice(1, -1))));
    if (unused.length) await this.write(unused.map((name) => [OWN + name, null]));
    for (const name of unused) this.names.delete(name);
    return pages;
  }
  async keep(name: string, page: string): Promise<void> { await this.write([[PAGE + name, new TextEncoder().encode(page)]]); }
  async rename(from: string, to: string, page: string): Promise<void> { await this.write([[PAGE + from, null], [PAGE + to, new TextEncoder().encode(page)]]); }
  async remove(names: readonly string[]): Promise<void> { await this.write(names.map((name) => [PAGE + name, null])); }

  hasPicture(name: string): boolean { return this.names.has(name); }
  picture(name: string): Promise<Uint8Array | undefined> { return this.files.readOne(PUBLISHER, OWN + name); }
  /** -> what it is called here: another one of that name has it already, then it gets a number. */
  async addPicture(name: string, bytes: Uint8Array, storage: Partial<StorageManager> | undefined = globalThis.navigator?.storage): Promise<string> {
    const [, base, end = ''] = /^(.*?)(\.\w+)?$/s.exec(name)!;
    let free = name;
    for (let n = 2; this.names.has(free); n++) {
      const there = await this.picture(free);
      if (there && there.length === bytes.length && there.every((b, i) => b === bytes[i])) return free;
      free = `${base} (${n})${end}`;
    }
    await makeSureOfRoom(bytes.length, storage);
    await this.write([[OWN + free, bytes]]);
    this.names.add(free);
    return free;
  }
  private write(changes: readonly (readonly [string, Uint8Array | null])[]): Promise<void> { return this.files.write(new Map([[PUBLISHER, new Map(changes)]])).catch(orNoRoom); }
}

/**
 * The playscene that is being made (shell/kept-draft.ts). It lies in the folder 'unreadable', which nobody ever looks through,
 * so that no version of the game takes it for a scene; and is written by itself: it may be large, and the pets need no waiting for it.
 */
export class DraftEntry {
  static readonly NAME = 'playscene being made';
  /** As it is now, written or not. */
  now: Uint8Array | null;
  constructor(private readonly files: FileBackend, /** As it was at the start. */ readonly before: Uint8Array | null) { this.now = before; }
  write(bytes: Uint8Array | null): Promise<void> { this.now = bytes; return this.files.write(new Map([['unreadable', new Map([[DraftEntry.NAME, bytes]])]])); }
}

/** The small values of a game that came from a file, until the next start puts them into localStorage: in 'unreadable', as the draft. */
const FROM_FILE = 'values of a loaded game';
/** What says something of this browser, not of the game: it is in no file, and stays when a game is loaded. */
const OF_THIS_BROWSER: ReadonlySet<string> = new Set(['format', 'settings.asked to stay', 'settings.sharp was too slow']);

export class SaveStore {
  /** The engine's registry. */
  readonly engine: PrefixedStorage;
  private readonly settings: PrefixedStorage;
  private readonly folders = new Map<FolderName, FileMap>();
  tunes!: TuneFolder;
  readonly diary: DiaryFolder;
  readonly publisher: PublisherFolder;
  draft!: DraftEntry;

  private constructor(private readonly values: KeyValues, private readonly files: FileBackend) {
    this.engine = new PrefixedStorage(values, `${PREFIX}engine.`);
    this.settings = new PrefixedStorage(values, `${PREFIX}settings.`);
    this.diary = new DiaryFolder(files);
    this.publisher = new PublisherFolder(files);
  }

  static async open(values: KeyValues = localStorage, files?: FileBackend): Promise<SaveStore> {
    const found = Number(values.getItem(`${PREFIX}format`) ?? FORMAT);
    if (found > FORMAT) throw new NewerSaveError(found);
    const s = new SaveStore(values, new UntilReplaced(files ?? await openDatabase()));
    await s.takeLoaded();
    try { values.setItem(`${PREFIX}format`, String(FORMAT)); } catch { /* full: written at a later start */ }
    for (const f of FOLDERS) {
      const m = new FileMap(await s.files.read(f));
      m.takeChanges();
      s.folders.set(f, m);
    }
    const lost = s.folder('unreadable');
    s.draft = new DraftEntry(s.files, lost.get(DraftEntry.NAME) ?? null);
    lost.delete(DraftEntry.NAME);
    lost.takeChanges();
    s.tunes = new TuneFolder(s.files, (await s.files.names(TUNES)).sort(byTuneName));
    return s;
  }

  /** All that is kept, as it is now: also what is not written yet, or had no room. */
  async everything(now = Date.now()): Promise<SavedGame> {
    const values = new Map<string, string>(), folders = new Map<string, Map<string, Uint8Array>>();
    for (const [prefix, from] of [['', new PrefixedStorage(this.values, PREFIX)], ['engine.', this.engine], ['settings.', this.settings]] as const) {
      for (let i = 0, n = from.length; i < n; i++) { const k = from.key(i)!; if (!OF_THIS_BROWSER.has(prefix + k)) values.set(prefix + k, from.getItem(k)!); }
    }
    // (first what the game may change while the rest is read)
    for (const [name, files] of this.folders) folders.set(name, new Map([...files].map(([k, bytes]) => [k, bytes.slice()])));
    if (this.draft.now) folders.get('unreadable')!.set(DraftEntry.NAME, this.draft.now);
    for (const name of this.files.folders) if (!folders.has(name)) folders.set(name, await this.files.read(name));
    return { format: FORMAT, saved: now, values, folders };
  }

  /**
   * Another game in place of this one: all of it, or an error and this one is as it was. After it the page has to be loaded
   * anew. The files are written in one go, and with them the small values: the next start puts those where they belong, so
   * it does not matter when the page is closed.
   */
  async replace({ format, values, folders }: SavedGame): Promise<void> {
    const all = new Map(folders);
    migrate({ createObjectStore: (name: string) => { if (!all.has(name)) all.set(name, new Map()); return null as never; } }, format);
    for (const name of all.keys()) if (!this.files.folders.includes(name)) throw new Error(`a folder that is not known: ${name}`);
    const kept = [...values].filter(([k]) => !OF_THIS_BROWSER.has(k));
    this.makeSureOfRoomFor(kept);
    all.set('unreadable', new Map(all.get('unreadable')).set(FROM_FILE, new TextEncoder().encode(JSON.stringify(kept))));
    await this.files.replace(all).catch(orNoRoom);
  }

  private get gamesOwn(): string[] {
    const mine = new PrefixedStorage(this.values, PREFIX);
    return Array.from({ length: mine.length }, (_, i) => mine.key(i)!).filter((k) => !OF_THIS_BROWSER.has(k));
  }
  /** localStorage says only by trying what it has room for. */
  private makeSureOfRoomFor(values: readonly (readonly [string, string])[]): void {
    const TRIAL = `${PREFIX}room`, size = (all: readonly (readonly [string, string])[]): number => all.reduce((n, [k, v]) => n + PREFIX.length + k.length + v.length, 0);
    const more = size(values) - size(this.gamesOwn.map((k) => [k, this.values.getItem(PREFIX + k)!]));
    if (more <= 0) return;
    try { this.values.setItem(TRIAL, 'x'.repeat(more)); } catch { throw new NoRoomError(); } finally { this.values.removeItem(TRIAL); }
  }
  private async takeLoaded(): Promise<void> {
    const file = await this.files.readOne('unreadable', FROM_FILE);
    if (!file) return;
    for (const k of this.gamesOwn) this.values.removeItem(PREFIX + k);
    for (const [k, v] of JSON.parse(new TextDecoder().decode(file)) as [string, string][]) this.values.setItem(PREFIX + k, v);
    await this.files.write(new Map([['unreadable', new Map([[FROM_FILE, null]])]]));
  }

  folder(name: FolderName): FileMap { return this.folders.get(name)!; }

  /** Writes what is not written yet: files changed in any folder, values that had no room. */
  async flush(): Promise<void> {
    let full: unknown = null;
    try { this.engine.retry(); } catch (e) { full = e; }
    await Promise.all(TOGETHER.map((names) => names.filter((n) => this.folder(n).dirty)).filter((names) => names.length).map(async (names) => {
      const changes = new Map(names.map((n) => [n, this.folder(n).takeChanges()] as const));
      try { await this.files.write(changes); }
      catch (e) { for (const [n, files] of changes) this.folder(n).markChanged(files.keys()); throw e; }
    }));
    if (full) throw full;
  }

  setting<T>(key: string, fallback: T): T {
    const s = this.settings.getItem(key);
    if (s === null) return fallback;
    try { return JSON.parse(s) as T; } catch { return fallback; }
  }
  /** False: the storage is full, and the setting is only for this visit. */
  setSetting(key: string, value: unknown): boolean {
    this.settings.setItem(key, JSON.stringify(value));
    try { this.settings.retry(); return true; } catch { return false; }
  }

  /**
   * Asks the browser not to throw anything of ours away when it wants room, or when nobody has played for a while. Some
   * browsers ask the player, who is asked once, whatever comes of it. One that answers by itself may think better of it
   * another time, and is asked again at the next start.
   */
  async askToStay(storage: Partial<StorageManager> | undefined = navigator.storage, now: () => number = () => performance.now()): Promise<void> {
    const ASKED = 'asked to stay', AT_ONCE = 500;
    try {
      if (!storage?.persist || this.setting(ASKED, false) || await storage.persisted?.()) return;
      const start = now();
      // (written down first: the page may be closed with the question open)
      this.setSetting(ASKED, true);
      const stays = await storage.persist();
      if (!stays && now() - start < AT_ONCE) this.setSetting(ASKED, false);
    } catch { /* then it stays as long as it stays */ }
  }
}

function openDatabase(): Promise<FileBackend> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, FORMAT);
    r.onupgradeneeded = (e) => migrate(r.result, e.oldVersion);
    r.onerror = () => reject(r.error?.name === 'VersionError' ? new NewerSaveError(FORMAT + 1) : r.error);
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close();
      resolve(new Database(db));
    };
  });
}

export function migrate(db: Pick<IDBDatabase, 'createObjectStore'>, from: number): void {
  if (from < 1) for (const f of ['pets', 'photos', 'pictures', 'unreadable']) db.createObjectStore(f);
  if (from < 2) db.createObjectStore('older');
  if (from < 3) db.createObjectStore(TUNES);
  if (from < 4) db.createObjectStore('scenes');
  if (from < 5) db.createObjectStore(DIARY);
  if (from < 6) db.createObjectStore(PUBLISHER);
  if (from < 7) db.createObjectStore('left');
}

class Database implements FileBackend {
  constructor(private readonly db: IDBDatabase) {}
  get folders(): readonly string[] { return [...this.db.objectStoreNames]; }

  read(folder: string): Promise<Map<string, Uint8Array>> {
    return new Promise((resolve, reject) => {
      const out = new Map<string, Uint8Array>();
      const r = this.db.transaction(folder).objectStore(folder).openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (!c) { resolve(out); return; }
        out.set(String(c.key), new Uint8Array(c.value as Uint8Array));
        c.continue();
      };
      r.onerror = () => reject(r.error);
    });
  }

  names(folder: StoreName): Promise<string[]> {
    return new Promise((resolve, reject) => {
      const r = this.db.transaction(folder).objectStore(folder).getAllKeys();
      r.onsuccess = () => resolve(r.result.map(String));
      r.onerror = () => reject(r.error);
    });
  }
  readOne(folder: StoreName, name: string): Promise<Uint8Array | undefined> {
    return new Promise((resolve, reject) => {
      const r = this.db.transaction(folder).objectStore(folder).get(name) as IDBRequest<Uint8Array | undefined>;
      r.onsuccess = () => resolve(r.result && new Uint8Array(r.result));
      r.onerror = () => reject(r.error);
    });
  }

  write(changes: Changes): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction([...changes.keys()], 'readwrite');
      for (const [folder, files] of changes) {
        const s = t.objectStore(folder);
        for (const [name, bytes] of files) if (bytes) s.put(bytes, name); else s.delete(name);
      }
      t.oncomplete = () => resolve();
      t.onerror = t.onabort = () => reject(t.error);
      t.commit?.();                                 // (the page may be closing: do not wait to be asked)
    });
  }

  replace(folders: SavedGame['folders']): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction([...this.folders], 'readwrite', { durability: 'strict' });
      t.oncomplete = () => resolve();
      t.onabort = () => reject(t.error);
      try {
        for (const folder of this.folders) {
          const s = t.objectStore(folder);
          s.clear();
          // (a part of a larger piece of memory would be kept with all of it)
          for (const [name, bytes] of folders.get(folder) ?? []) s.put(bytes.slice(), name);
        }
      } catch (e) { t.onabort = null; t.abort(); reject(e); }
    });
  }
}
