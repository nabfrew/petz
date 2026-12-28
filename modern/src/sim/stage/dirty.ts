// What each sprite tells the stage about itself: that it looks different, or moved, and where that shows.
import { Region } from '../draw/region';
import type { Rect } from '../mind/sprites';
import { isEmpty } from '../toys/geometry';
import type { Drawable } from './parts';

/** `old`: where it was drawn last. `newreg`, `oldreg`: what it says has changed, since then and before that. */
export interface Tracks { old: Rect; newreg: Region; oldreg: Region; /** How it looked (`looksOf`). */ sig: string | null; own?: string }

/** What it has said. */
export interface Marks {
  xs?: Tracks;
  /** It is to be drawn again. */
  xsDirty?: boolean;
  /** In one go, wherever something changed. */
  xsWhole?: boolean;
}
export interface OnStage extends Drawable, Marks {
  /** So it always is (bodies are). A number counts how many ask for it. */
  xsAlways?: boolean | number;
  /** False: what was there before it stays. */
  xsErase?: boolean;
  readonly pet?: { readonly vm: Steps } | null;
  readonly ballz?: { readonly vm: Steps } | null;
  readonly mouseObj?: { readonly vm: Steps } | null;
}
interface Steps { readonly nbs: { readonly frame: number }; advanceToNextBallState(drawn: boolean): void }

export const tracksOf = (s: Marks): Tracks => (s.xs ??= { old: [0, 0, 0, 0], newreg: new Region(), oldreg: new Region(), sig: null });

export function setDirty(s: Marks, dirty = true): void {
  if (dirty) s.xsDirty = true;
  s.xsWhole = true;
}
/** Only there. */
export function setDirtyRect(s: Marks, rect: readonly number[], dirty = true): void {
  if (dirty) s.xsDirty = true;
  tracksOf(s).newreg.realAppend(rect);
}

const stripNumbers = new WeakMap<object, number>();
let strips = 0;
function numberOf(strip: object | null): number {
  if (!strip) return 0;
  let n = stripNumbers.get(strip);
  if (n === undefined) stripNumbers.set(strip, n = ++strips);
  return n;
}

/** How it looks, for things that do not say when that changes; null: it says so, or it is a body. */
export function looksOf(s: OnStage): string | null {
  if (s.petDraw) return null;
  if (s.caseDraw) return JSON.stringify(s.caseDraw().map((p): unknown[] => {
    if (p[0] === 'frame') return [p[0], numberOf(p[1]), p[2], p[3][0], p[3][1]];
    if (p[0] === 'clipframe') return [p[0], numberOf(p[1]), p[2], ...p[3]];
    if (p[0] === 'pet') return [p[0], p[1].id, ...p[1].rect, p[1].frame, (p[1] as OnStage).pet?.vm.nbs.frame ?? null];
    if (p[0] === 'text') return [p[0], p[1].text, ...p[1].rect];
    return p;
  }));
  return s.toyDraw ? null : `${numberOf(s.strip)}:${s.frame}`;
}

/** It is drawn. A body goes on to its next step only now: what is not drawn stands still. */
export function drawn(s: OnStage): void {
  const t = tracksOf(s);
  s.xsDirty = s.xsWhole = false;
  t.old = [...s.rect];
  t.oldreg.copyFrom(t.newreg);
  t.newreg.clear();
  t.sig = looksOf(s);
  (s.pet ?? s.ballz ?? s.mouseObj)?.vm?.advanceToNextBallState(true);
}

/** Before the stage draws: what has moved is dirty, and some things only show it. */
export function notice(s: OnStage): { moved: boolean; sig: string | null } {
  const t = tracksOf(s), sig = looksOf(s), moved = String(s.rect) !== String(t.old);
  if (moved) setDirty(s);
  if (s.ownDirty) {
    const own = s.ownDirty();
    if (own !== (t.own ?? own)) setDirty(s);
    t.own = own;
  } else if (s.caseDraw) {
    if (sig !== t.sig && !s.xsWhole) setDirty(s);
  } else if (s.toyDraw) for (const q of s.vars?.hosted ?? []) if (q?.pet && !isEmpty(q.rect)) setDirtyRect(s, q.rect);
  return { moved, sig };
}
