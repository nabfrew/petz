// What lies on a pet or a mouse, drawn with it: the thing in its mouth or paws, the bowl its nose is in. The body says
// when (draw/body.ts): after the ball it lies on, or behind and in front of the head.
import type { Stacked, StackMode } from '../draw/scene';
import type { Canvas8 } from '../body/filmstrip';
import type { Sprite } from '../mind/sprites';
import type { ToyRun, ToySprite } from '../toys/types';
import { cut, drawPart, partsOf, type Drawable } from './parts';
import type { SceneState } from './scene-file';

/** `s`: the pet. `headTotal`: how many balls its head has. null: nothing lies on it. */
export function onBodyOf(run: ToyRun, s: Sprite, headTotal: number): Stacked | null {
  const { ballzStacked: arr = [], ballzStacked1: one = null } = (s.vars ?? {}) as { ballzStacked?: (Sprite | null)[]; ballzStacked1?: Sprite | null };
  if (one === null && !arr.some((thing) => thing)) return null;
  return { arr, one, headTotal, draw: (to, thing, mode) => drawOnBody(run, to, thing as ToySprite & Drawable, mode) };
}

/** Pictures are cut off at the thing's rectangle, but for strings and what is in it. */
function drawOnBody(run: ToyRun, to: Canvas8, thing: ToySprite & Drawable, mode: StackMode): void {
  if (thing.petDraw) { thing.petDraw(to); return; }
  const code = run.beh[thing.id], { rect } = thing;
  if (mode !== 2 || !code?.drawFrontItems) { for (const part of partsOf(thing, run.st as SceneState, rect, true)) drawPart(part, to); return; }
  if (rect[2] > rect[0] && rect[3] > rect[1]) for (const [strip, frame, left, top] of code.drawFrontItems(run, thing)) drawPart(cut(strip, frame, left, top, rect), to);
}
