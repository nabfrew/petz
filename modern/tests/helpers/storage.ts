// What a browser keeps, in memory: its localStorage, and the database with the folders that `migrate` makes in it.
import { migrate, type Changes, type FileBackend, type KeyValues } from '@/platform/storage';

export class Values implements KeyValues {
  readonly m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
  removeItem(k: string): void { this.m.delete(k); }
}

export const allFolders = (): string[] => { const out: string[] = []; migrate({ createObjectStore: (name: string) => { out.push(name); return null as never; } }, 0); return out; };

export class Files implements FileBackend {
  readonly disk = new Map<string, Uint8Array>();
  readonly folders = allFolders();
  broken = false;
  writes = 0;
  async read(folder: string): Promise<Map<string, Uint8Array>> {
    return new Map([...this.disk].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, v]) => [k.slice(folder.length + 1), v]));
  }
  async names(folder: string): Promise<string[]> { return [...this.disk.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1)); }
  async readOne(folder: string, name: string): Promise<Uint8Array | undefined> { return this.disk.get(`${folder}/${name}`); }
  async write(changes: Changes): Promise<void> {
    this.writes++;
    if (this.broken) throw new Error('full');
    for (const [folder, files] of changes) for (const [k, v] of files) if (v) this.disk.set(`${folder}/${k}`, v); else this.disk.delete(`${folder}/${k}`);
  }
  async replace(folders: ReadonlyMap<string, ReadonlyMap<string, Uint8Array>>): Promise<void> {
    await null;
    if (this.broken) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    this.disk.clear();
    for (const [folder, files] of folders) for (const [k, v] of files) this.disk.set(`${folder}/${k}`, v.slice());
  }
}
