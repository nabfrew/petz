// A picture of the player's own for a frame, or for the poster of the Wild West.
import { ownerRun } from '../keeping/homes';
import type { Sprite } from '../mind/sprites';
import { putPicture } from '../toys/pictures';
import type { Task } from './asking';
import type { Game } from './game';

const TITLE = 0x15ad, SORRY = 0x1589;

/** The answer is the name under which the page has put the file among the game's pictures. */
export function* choosePicture(game: Game, t: Sprite): Task {
  const { shl, dlg } = game;
  if (shl.dialogsOpen !== 0) return;
  shl.dialogsOpen = 1;
  dlg.skipFrames += 1;
  const name: string | null | undefined = yield { kind: 'openfile', title: 'Select a Picture', filter: 'Picture files (*.BMP)', file: (t.vars as { pictName?: string }).pictName ?? '' };
  shl.dialogsOpen -= 1;
  if (!name) return;
  const error = putPicture(game, t, name);
  if (error) yield* game.warnErrMessageBox(error, TITLE, SORRY, [name]);
  const run = ownerRun(game as never, t as never) ?? game.run!;
  (run.beh[t.id] as { pictureLoaded?(run: object, t: Sprite): void } | null | undefined)?.pictureLoaded?.(run, t);
}
