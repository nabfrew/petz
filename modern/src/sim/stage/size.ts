// How large the game's window is. It is one size for all sessions, as it was one for the program; whoever reads
// `W` and `H` sees a change.
import { StagePicture } from '../draw/picture';

export let W = 1024;
export let H = 768;
/** The desktop behind it: what is drawn may reach out of the window, up to the desktop's size and a margin. */
export let DESKTOP: readonly [number, number] = [1280, 1024];
export const MARGIN = 128;

/** `desktop`: null when it stays as it is. */
export function setStageSize(w = 1024, h = 768, desktop: readonly number[] | null = null): void {
  W = w; H = h;
  if (desktop) DESKTOP = [desktop[0]!, desktop[1]!];
}

const pictures = new WeakMap<object, { size: string; picture: StagePicture }>();
/** What `owner` draws its body on. Each has its own, for one body can be drawn in the middle of another: what a pet holds. */
export function stagePicture(owner: object): StagePicture {
  const size = `${W} ${H} ${DESKTOP}`;
  let kept = pictures.get(owner);
  if (kept?.size !== size) pictures.set(owner, kept = { size, picture: new StagePicture(W, H, DESKTOP) });
  return kept.picture;
}
