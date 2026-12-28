// What the items of the menus do.
import * as Files from '../files/household-files';
import { destroyAllToys } from '../keeping/case';
import { ownerRun } from '../keeping/homes';
import { cleanUp } from '../keeping/clean-up';
import { clearUpCloset } from '../toys/closet';
import { PaintCan } from '../toys/paint-can';
import { about, aboutArea, startScreens } from './about';
import { bringPets, isImport } from './bring-pets';
import { isAboutOwnScenes, ownSceneCommand } from './own-scenes';
import type { Task } from './asking';
import { copyPet } from './copy-pet';
import type { Game } from './game';
import { chooseOptions } from './general-options';
import { EXIT, goTo } from './go-to-menu';
import { Command } from './menu-bar';
import { AFTER_LAST_ITEM, restoreColours } from './original-colours';
import { neuterPet, renamePet } from './pet-dialogs';
import { showProfile } from './profile';
import { activate, chooseSaverOptions } from './screen-saver';

/** The colours of the Paint Can. */
const COLOURS = 100, NO_COLOUR = 114;
const MOST_PETS = 1000;

export function* carryOut(game: Game, id: number): Task {
  if (goTo(game, id)) return;
  const pet = (from: number): number => (id >= from && id < from + MOST_PETS ? id - from : -1);
  if (id >= COLOURS && id < NO_COLOUR) paintIs(game, id - COLOURS);
  else if (id >= Command.restore && id < AFTER_LAST_ITEM) restoreColours(game, id - Command.restore);
  else if (pet(Command.profile) >= 0) yield* showProfile(game, pet(Command.profile));
  else if (pet(Command.neuter) >= 0) yield* neuterPet(game, pet(Command.neuter));
  else if (pet(Command.rename) >= 0) yield* renamePet(game, pet(Command.rename));
  else if (pet(Command.giveBack) >= 0) { if (game.adopted[pet(Command.giveBack)] && !game.shl.dialogsOpen) yield* Files.returnPet(game, pet(Command.giveBack)); }
  else if (pet(Command.copy) >= 0) yield* copyPet(game, pet(Command.copy));
  else if (isImport(id)) yield* bringPets(game, id);
  else if (isAboutOwnScenes(id)) yield* ownSceneCommand(game, id);
  else switch (id) {
    case EXIT: case Command.exit: game.event(null, 'close'); break;
    // (the counter looks at this)
    case Command.adopt: if (game.shl.place === 0) game.dlg.adoptPicked = 1; break;
    case Command.tidyToyCloset: clearUpCloset(game as never, 'Toy_Closet'); break;
    case Command.tidyClothesCloset: clearUpCloset(game as never, 'Clothes_Closet'); break;
    case Command.screenSaver: yield* activate(game); break;
    case Command.saverOptions: yield* chooseSaverOptions(game); break;
    case Command.options: yield* chooseOptions(game); break;
    case Command.clearCase: destroyAllToys(game as never); break;
    case Command.cleanUp: cleanUp(game as never, true); break;
    case Command.startScreens: yield* startScreens(game); break;
    case Command.about: yield* about(game); break;
    case Command.aboutArea: yield* aboutArea(game); break;
    default: game.event(null, 'unported', 'WM_COMMAND', id);
  }
}

/** The player has chosen a colour for the can he clicked on. */
function paintIs(game: Game, colour: number): void {
  const can = game.shl.paintCan ?? null, run = can && ownerRun(game as never, can), code = run?.beh[can!.id];
  if (code instanceof PaintCan) code.setColor(run as never, can!, colour);
  game.shl.paintCan = null;
}
