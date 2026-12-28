// Moving things about on the screen: what every sprite of a scene does the same way, toy or scenery.
// (Imports nothing of the engine: the modules that everything else is built on use it.)
import type { Point, Rect, Sprite } from '@/sim/mind/sprites';
import { isEmpty, middle, shifted } from './geometry';
import { across, down, headingOf } from './heading';
import { stateOf } from './state';
import type { ToySprite } from './types';

/** A sprite of the scene as it is drawn. */
export interface Drawn extends Sprite {
  /** It is to be drawn again; all of it. */
  xsDirty?: boolean;
  xsWhole?: boolean;
  /** It may show its next picture in this frame. */
  armed?: boolean;
  /** Keeps a toy inside the scene. */
  clip?(): void;
}

/** Puts the middle of a sprite there. */
export function moveTo(s: Drawn, [x, y]: Point): void {
  const [x0, y0] = middle(s.rect);
  s.rect = shifted(s.rect, x - x0, y - y0);
  s.xsDirty = s.xsWhole = true;
  if (!s.toy) return;
  (s.vars as { moved?: boolean }).moved = true;
  stateOf(s).grabRect = [0, 0, 0, 0];
  s.clip?.();
}

/** Moves it that far that way. What falls short of whole pixels counts the next time. */
export function glide(s: Drawn, distance: number, heading: number): void {
  const state = stateOf(s), [x, y] = middle(s.rect);
  const toX = x + across(heading, distance), toY = down(heading, distance) + y;
  const restX = toX - Math.trunc(toX) + state.restX, restY = toY - Math.trunc(toY) + state.restY;
  state.restX = restX - Math.trunc(restX);
  state.restY = restY - Math.trunc(restY);
  moveTo(s, [Math.trunc(toX) + Math.trunc(restX), Math.trunc(toY) + Math.trunc(restY)]);
  // (what the edge of the scene has done to the part that can be taken goes by this step once more)
  const grab = state.grabRect;
  if (isEmpty(grab)) return;
  const [nowX, nowY] = middle(s.rect) as Point;
  state.grabRect = shifted(grab, nowX - x, nowY - y);
}

/** The last eight places it was drawn at, the newest first. */
export function rememberPlace(s: { vars?: object }, rect: Rect): void { const state = stateOf(s); state.trail = [[...rect], ...state.trail.slice(0, 7)]; }

/** A new frame begins for it. */
export function endFrame(s: Drawn): void {
  const state = stateOf(s);
  state.animated = true;
  s.armed = true;
  state.bounced = false;
  rememberPlace(s, s.rect);
}

/** Pushes it: that comes on top of the way it is going. */
export function push(t: ToySprite, speed: number, heading: number): void {
  const s = stateOf(t), x = across(heading, speed) + across(s.heading, s.speed), y = down(heading, speed) + down(s.heading, s.speed);
  s.speed = Math.sqrt(x * x + y * y);
  s.heading = x === 0 && y === 0 ? 0 : headingOf(x, Math.fround(y));     // (rounded so by the faithful version)
  s.restX = s.restY = 0;
}
