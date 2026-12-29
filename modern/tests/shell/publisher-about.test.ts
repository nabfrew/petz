// "About Publisher..." on the first page of the Petz Publisher: the original's box, in its words.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { showPublisher } from '@/shell/publisher-view';
import { madeUpPage } from '../helpers/page';
import { haveData } from '../helpers/port';

afterEach(() => { vi.unstubAllGlobals(); });

test.skipIf(!haveData)('the Petz Publisher says what it is, and its first page is still there after it', async () => {
  const { root, globals } = madeUpPage();
  for (const [k, v] of Object.entries(globals)) vi.stubGlobal(k, v);
  Object.assign(globals.document as object, { baseURI: 'http://data.invalid/' });
  vi.stubGlobal('fetch', async (url: string) => { const file = `public${decodeURIComponent(new URL(url).pathname)}`; return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 }); });
  const end = showPublisher(root as never, { session: { petsToPublish: () => [] } as never, folder: { open: async () => new Map(), hasPicture: () => false } as never, photos: new Map(), download() {} });
  const dialogs = () => root.querySelectorAll('dialog').filter((d) => d.open), button = (text: string) => dialogs().at(-1)?.querySelectorAll('button').find((b) => b.textContent === text);
  const press = async (text: string): Promise<void> => { await vi.waitFor(() => { expect(button(text)).toBeDefined(); }); await button(text)!.fire('click'); };
  for (let twice = 0; twice < 2; twice++) {
    await press('About Publisher...');
    await vi.waitFor(() => { expect(dialogs()).toHaveLength(2); });
    const box = dialogs().at(-1)!;
    expect(box.textContent).toContain('About the Petz Publisher');
    expect(box.querySelectorAll('p').map((p) => p.textContent)).toEqual(['Petz Publisher V 4.0', 'Copyright (C) 1999']);
    expect(box.querySelectorAll('button').map((b) => b.textContent)).toEqual(['OK']);
    await press('OK');
    await vi.waitFor(() => { expect(dialogs()).toHaveLength(1); });
    await new Promise((r) => setTimeout(r));
  }
  await press('Exit');
  await end;
  expect(dialogs()).toHaveLength(0);
});
