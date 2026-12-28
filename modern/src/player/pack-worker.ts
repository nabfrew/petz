// Finds the files for a pet on a page, beside the game (pack.ts). The game's page gets them for it, from what it has already.
import { writeArchive } from './archive';
import { filesForPet, type PackOptions } from './pack';

export type ToWorker = { readonly kind: 'pack'; readonly options: PackOptions } | { readonly kind: 'file'; readonly path: string; readonly bytes: ArrayBuffer | null };
export type FromWorker = { readonly kind: 'ready' } | { readonly kind: 'want'; readonly path: string } | { readonly kind: 'done'; readonly script: Uint8Array } | { readonly kind: 'failed'; readonly why: string };

const say = (what: FromWorker): void => { postMessage(what); };
const files = new Map<string, Promise<ArrayBuffer>>(), waiting = new Map<string, (bytes: ArrayBuffer | null) => void>();
const fetchBuf = (path: string): Promise<ArrayBuffer> => {
  let file = files.get(path);
  if (!file) files.set(path, file = new Promise((resolve, reject) => {
    waiting.set(path, (bytes) => { if (bytes) resolve(bytes); else reject(new Error(`${path}: not in the data`)); });
    say({ kind: 'want', path });
  }));
  return file;
};

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.kind === 'file') { waiting.get(data.path)?.(data.bytes); waiting.delete(data.path); return; }
  filesForPet(fetchBuf, data.options).then(writeArchive).then((script) => say({ kind: 'done', script }), (e) => say({ kind: 'failed', why: String((e as Error)?.stack ?? e) }));
});
say({ kind: 'ready' });
