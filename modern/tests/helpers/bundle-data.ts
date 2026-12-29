// Once before all tests (vitest.config.ts, globalSetup): the small files of the game's data in one (tests/play/runner/data-bundle.ts).
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TestProject } from 'vitest/node';
import { makeBundle } from '@play/data-bundle';

export default function setup(project: TestProject): void {
  const folder = project.config.env.PETZ_DATA_BUNDLE, data = resolve(project.config.root, 'public/data');
  if (folder && existsSync(data)) makeBundle(data, folder);
}
