// The Playpen: no room, but a wallpaper the player picks in the options, on which pets and toys are seen from above.
// There is no ground to fall to, and nothing in it but what is brought.
import { hangWallpaper } from '../session/wallpaper';
import type { SurfaceMap as Ground } from '../toys/ground';
import { SurfaceMap } from '../toys/ground';
import type { Scene } from '../scene/scene';

const CELL = 8;

export class Playpen {
  readonly sc = { background: '', sprites: [], ledges: [], toys: [] };
  /** Seen from above: things slide until they stop. */
  readonly physics2d = true;
  /** What the pets find here: a wall to climb, no holes, no echo of their steps. */
  readonly climbable: boolean = true;
  readonly footsteps = false;
  readonly indoor = true;
  /** It is no larger than the screen. */
  readonly grow = [0, 0, 0] as const;
  /** Tips are shown, and the Petz menu can be used. */
  readonly banner: boolean = true;
  readonly menu: boolean = true;

  surface(run: Scene): Ground {
    const cols = (run.playpen[2] + CELL - 1) >> 3, rows = (run.playpen[3] + CELL - 1) >> 3, flat = (): number[] => new Array<number>(cols).fill(0);
    return new SurfaceMap({ cellSize: CELL, cols, map: new Uint8Array(cols * rows), horizon: flat(), wall: flat() } as never, run.playpen);
  }
  /** Shows the wallpaper; one that is still being loaded comes when it is there. */
  loadBackground(run: Scene & { readonly session: { loadTilePort(run: Scene): void } }): void { if (hangWallpaper(run.session as never, run)) run.session.loadTilePort(run); }
  usesBackground(_run?: Scene): boolean { return true; }

  // no mice live here
  lairs(): never[] { return []; }
  hasMice(): boolean { return false; }
  moveMice(): void {}
  belowAt(): { sounds: never[] } { return { sounds: [] }; }
  play(): void {}
}
