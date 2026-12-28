// Picture frames: they hang on walls, and the player can put a picture of his own into them.
import type { Rect } from '@/sim/mind/sprites';
import { Kind, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { loadOurPicture, openingOf, pictureIn, recallPicture, tinyPicture } from './pictures';
import { WallToy } from './wall-toy';
import { Color } from './nature';
import type { Io, ToyRun, ToySprite } from './types';

/** What the shell is asked for: the dialog that chooses a picture. */
const CHOOSE_PICTURE = 12;
/** So many frames later in its strip is the opening of each picture of the frame. */
const OPENING = 9;
/** The wall must go on so far below it. */
const WALL_BELOW = 7;

class PictureFrame extends WallToy {
  static async preload(io: Io): Promise<void> { await loadOurPicture(io); }

  protected override readonly keepsPicture = true;
  private opening: Rect = [0, 0, 0, 0];

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    recallPicture(run.session ?? null, t);
    this.pictureLoaded(run, t);
  }

  /** (The dialog calls this too.) */
  pictureLoaded(run: ToyRun, t: ToySprite): void { this.fixRects(run, t, true); }
  override fixRects(_run: ToyRun, t: ToySprite, all: boolean): void {
    if (!t.vars.moved && !all) return;
    t.vars.moved = false;
    const now = t.player!.cur;
    this.opening = openingOf(t.strip!, now, t.rect, now + OPENING);
  }

  override runClicksClicked(run: ToyRun, t: ToySprite): void { run.session?.pushRequest(CHOOSE_PICTURE, t); }
  protected override wallFor({ rect: [left, top, right, bottom] }: ToySprite): Rect { return [left, top, right, bottom + WALL_BELOW]; }

  /** On a shelf the picture is seen too, very small. */
  awayOps(t: ToySprite): unknown[] {
    const [picture, frame, x, y] = tinyPicture(t, t.rect);
    return [['frame', picture, frame, [x, y]]];
  }
  drawItems(_run: ToyRun, t: ToySprite): unknown[] { return [[t.strip, t.frame, t.rect[0], t.rect[1]], pictureIn(t, this.opening)]; }
}

const frame = (color: number): ToyModule => toy(PictureFrame, { nature: { kind: Kind.picture, color, stuff: Stuff.wood, size: 100, weight: [80, 90], roughness: [28, 32],
  bouncy: [15, 25] }, sounds: { used: { own: [0, 2] } } });

export const PICTURE_FRAMES: Record<string, ToyModule> = {
  'Blue Picture Frame': frame(Color.blue), 'Brown Picture Frame': frame(Color.brown), 'Green Picture Frame': frame(Color.green),
  'Red Picture Frame': frame(Color.red), 'Yellow Picture Frame': frame(Color.yellow),
};
