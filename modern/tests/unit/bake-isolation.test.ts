// The original's generator is build-time only (src/bake/): nothing the game runs may import it,
// or the game would depend on draw-for-draw details again.
import { expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.(ts|js|mjs)$/.test(e.name) ? [join(dir, e.name)] : [],
  );

test('no game code imports src/bake', () => {
  const offenders = files('src')
    .filter((f) => relative('src', f).split(sep)[0] !== 'bake')
    .filter((f) => /from\s+['"](@\/bake|[./]+bake)\b|import\(\s*['"](@\/bake|[./]+bake)\b|\bMsvcRand\b/.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
