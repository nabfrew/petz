// What is kept from one game to the next besides files: a value under each name. The names are the original's, which
// kept them in the registry of Windows, and are in the players' browsers: they must stay.
import type { Registry as Kept } from '../toys/types';

/** What the names begin with where they are kept. */
export const REG_PREFIX = 'petz4:';
/** Where to: localStorage, or what stands in for it. */
type Storage = { readonly length: number; key(i: number): string | null; getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

export class Registry implements Kept {
  /** Without a storage it is only kept in here. */
  readonly values: Map<string, unknown>;
  constructor(values: Readonly<Record<string, unknown>> | null = null, private readonly storage: Storage | null = null) { this.values = new Map(Object.entries(values ?? {})); }

  get<T>(name: string, unset: T): T {
    if (!this.storage) return (this.values.get(name) ?? unset) as T;
    const kept = this.storage.getItem(REG_PREFIX + name);
    return kept === null ? unset : JSON.parse(kept) as T;
  }
  set(name: string, value: unknown): void {
    if (this.storage) this.storage.setItem(REG_PREFIX + name, JSON.stringify(value)); else this.values.set(name, value);
  }
  /** All that something is kept under. */
  names(): string[] {
    const { storage } = this;
    if (!storage) return [...this.values.keys()];
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key?.startsWith(REG_PREFIX)).map((key) => key!.slice(REG_PREFIX.length));
  }
  delete(name: string): void {
    if (this.storage) this.storage.removeItem(REG_PREFIX + name); else this.values.delete(name);
  }
}
