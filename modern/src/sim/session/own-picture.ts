// A picture of the player's own for a frame, or for the poster of the Wild West.
import { isOn } from '@/core/fixes';
import { ownerRun } from '../keeping/homes';
import type { Sprite } from '../mind/sprites';
import { putPicture, readPicture } from '../toys/pictures';
import type { Task } from './asking';
import type { Game } from './game';

const TITLE = 0x15ad, SORRY = 0x1589;
/** The original has the words for it, and never says them (CH-40). They are about frames; the poster has another size. */
const MADE_TO_FIT = 0x42, WARNING = 0x15a3, NOTHING = 0, IN_A_FRAME = { w: 100, h: 70 } as const;

/** The answer is the name under which the page has put the file among the game's pictures. */
export function* choosePicture(game: Game, t: Sprite): Task {
  const { shl, dlg } = game;
  if (shl.dialogsOpen !== 0) return;
  shl.dialogsOpen = 1;
  dlg.skipFrames += 1;
  const name: string | null | undefined = yield { kind: 'openfile', title: 'Select a Picture', filter: 'Picture files (*.BMP)', file: (t.vars as { pictName?: string }).pictName ?? '' };
  shl.dialogsOpen -= 1;
  if (!name) return;
  if (isOn(game.fixes, 'CH-40') && (t as { toy?: string }).toy) {
    const picture = readPicture(game.pictures.get(name));
    // (a smaller one stays as it is, in the middle)
    if (typeof picture !== 'number' && (picture.w > IN_A_FRAME.w || picture.h > IN_A_FRAME.h)) yield* game.warnErrMessageBox(MADE_TO_FIT, WARNING, NOTHING, [name]);
  }
  const error = putPicture(game, t, name);
  if (error) yield* game.warnErrMessageBox(error, TITLE, SORRY, [name]);
  const run = ownerRun(game as never, t as never) ?? game.run!;
  (run.beh[t.id] as { pictureLoaded?(run: object, t: Sprite): void } | null | undefined)?.pictureLoaded?.(run, t);
}
