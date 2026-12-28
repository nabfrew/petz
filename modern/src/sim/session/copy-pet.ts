// "Copy Petz" in the Petz menu: a pet as a file of the original's, for another computer. As there it is the pet as it was
// last saved, so one that is out has to be put away first (the menu says which can be copied), and it stays the player's.
import { nameAmong, readFile } from '../files/household-files';
import { copyForOriginal } from '../files/to-original';
import type { Task } from './asking';
import type { Game } from './game';
import type { Entry } from './pets';

const Text = { failed: 0x12, done: 0x37 } as const, SORRY = [0x15a1, 0x15a2] as const, GOOD = [0x15a5, 0x15a6] as const;
/** What Windows says when a file is not there, and when what is in it cannot be used. */
const NO_FILE = '2 = The system cannot find the file specified.\r\n', BAD_FILE = '13 = The data is invalid.\r\n';

export function* copyPet(game: Game, index: number): Task {
  const e: Entry | undefined = game.adopted[index], { shl, dlg, store } = game;
  if (!e || shl.dialogsOpen) return;
  const key = nameAmong(store, `${e.name}.pet`);
  let copy: ReturnType<typeof copyForOriginal> | null = null;
  if (key !== null) try { copy = copyForOriginal(readFile(store.get(key)!, game.geneticsLib, game.pal), e.name, game.geneticsLib, game.pal); } catch { /* the player is told */ }
  if (!copy) { yield* game.warnErrMessageBox(Text.failed, ...SORRY, [key === null ? NO_FILE : BAD_FILE, e.name]); return; }
  shl.dialogsOpen += 1;
  dlg.skipFrames += 1;
  yield { kind: 'save', name: copy.file, bytes: copy.bytes };
  shl.dialogsOpen -= 1;
  yield* game.warnErrMessageBox(Text.done, ...GOOD, [e.loadinfo.load_type === 1 ? 'Dogz 4' : 'Catz 4']);
}
