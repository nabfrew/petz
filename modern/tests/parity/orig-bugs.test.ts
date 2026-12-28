// Every original bug the faithful version has catalogued (../docs/reverse-engineering/orig_bugs.md) must have a row in
// ../docs/bug-fixes.md (fix / ask / keep / moot / safe). A bug that is added there needs a row here.
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { origBugIds } from '../helpers/port';

describe('original bugs', () => {
  test('each id in orig_bugs.md is triaged in bug-fixes.md', () => {
    const known = origBugIds(readFileSync('../docs/reverse-engineering/orig_bugs.md', 'utf8'));
    const triaged = origBugIds(readFileSync('../docs/bug-fixes.md', 'utf8'));
    expect(known.size).toBeGreaterThan(0);
    expect([...known].filter((id) => !triaged.has(id)).sort()).toEqual([]);
  });
});
