// Files that the player chooses, for pets from other games.
import { expect, it } from 'vitest';
import { readFiles } from '@/shell/ui-view';

it('are read; those that are too large or cannot be read are empty, and stop nothing', async () => {
  const large = { name: 'large.pet', size: 17 * 1024 * 1024, arrayBuffer: () => { throw new Error('not to be read'); } } as unknown as File;
  const gone = { name: 'gone.pet', size: 5, arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as File;
  const read = await readFiles([new File([Uint8Array.of(1, 2, 3)], 'Rex.pet'), large, gone]);
  expect(read.map((f) => [f.name, [...f.bytes]])).toEqual([['Rex.pet', [1, 2, 3]], ['large.pet', []], ['gone.pet', []]]);
});
