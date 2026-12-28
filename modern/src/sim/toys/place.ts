// Where a toy is drawn, and what the ground under it is.
import { setShownDirty } from './holding';
import type { Rect } from '@/sim/mind/sprites';
import { half, isEmpty, shifted } from './geometry';
import { stateOf } from './state';
import type { ToyRun, ToySprite } from './types';

/** For what a kind of ground counts: sounds and footprints go by it. */
export const SURFACE_TABLE = [0, 1, 2, 0, 0, 0, 5, 0, 0, 0, 0, 1, 3, 0, 0, 0];

type Scene = Pick<ToyRun, 'surface'>;

export const surfaceAt = (run: Scene, x: number, y: number): number => run.surface?.kindAt(x, y) ?? 0;

/** What the ground sounds like when something lands on it: sand and earth crunch, water splashes. */
export const Ground = { wet: 0, loose: 1, cloth: 2, plain: 3 } as const;
export function surfaceAdjAt(run: Scene, x: number, y: number): number {
  if (!run.surface) return Ground.plain;
  const kind = SURFACE_TABLE[surfaceAt(run, x, y)]!;
  return kind === 3 ? Ground.wet : kind === 1 || kind === 2 ? Ground.loose : kind === 5 ? Ground.cloth : Ground.plain;
}

export const horizonAt = (run: Scene, x: number): number => run.surface?.horizonAt(x) ?? 0;
export const smoothHorizonAt = (run: Scene): number => run.surface?.meanHorizon() ?? 0;

/** Scenes under the open sky: things can fly far above them. */
export const OPEN_SKY = new Set(['Beach', 'South_Seas_Island', 'Arabia', 'Snow_Scene', 'Gypsy_Circus', 'Adoption_Center', 'Back_Yard', 'Wild_West']);

/** How far out of the screen things can be. */
export function worldBoundary(run: ToyRun): Rect {
  if (run.session && run.session.current === null) return [...run.session.startRect];
  const [left, top, right, bottom] = run.playpen, wide = run.name === 'Wild_West' ? 200 : 0;
  const [l, t, r] = run.user ? run.user.grow : [-wide, OPEN_SKY.has(run.name) ? -1000 : 0, wide];
  return [left - 200 + l, top - 200 + t, right + 200 + r, bottom + 200];
}

/** Brings a thing back that has got outside. Only what lies in the scene itself; what is held or in something goes with that. */
export function clipToPlaypen(run: ToyRun, t: ToySprite, bounds: Rect | null = null): void {
  const code = run.beh?.[t.id];
  if (typeof code?.clipOverride === 'function') { code.clipOverride(run, t); return; }
  const v = t.vars, s = stateOf(t);
  if (!s.clipable || v.hostPet || v.host_toy || v.in_case) return;
  const [left, top, right, bottom] = bounds ?? worldBoundary(run), before = t.rect;
  let r = before;
  if (r[2] > right) r = shifted(r, right - r[2], 0);
  if (r[3] > bottom) r = shifted(r, 0, bottom - r[3]);
  if (r[0] < left) r = shifted(r, left - r[0], 0);
  if (r[1] < top) r = shifted(r, 0, top - r[1]);
  if (r === before) return;
  t.rect = r;
  v.moved = true;
  t.xsDirty = t.xsWhole = true;
  const grab = isEmpty(s.grabRect) ? before : s.grabRect;
  if (!isEmpty(grab)) s.grabRect = shifted(grab, half(r[0], r[2]) - half(before[0], before[2]), half(r[1], r[3]) - half(before[1], before[3]));
}

/** Puts a thing somewhere. `clip` false: it is in nothing yet. */
export function setDrawRect(run: ToyRun, t: ToySprite, rect: Rect, clip = true): void {
  t.vars.moved = true;
  stateOf(t).grabRect = [0, 0, 0, 0];
  t.rect = [...rect];
  setShownDirty(run, t, true);
  if (clip) clipToPlaypen(run, t);
}
