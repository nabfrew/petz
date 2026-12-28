// Going from one place to another: what is left behind, and what comes along. The carrying case does, and the pets that
// are out, wherever the player's pets are allowed; on the way to one of the far places they are nowhere.
import { isOn } from '@/core/fixes';
import { moveMice } from '../mice/holes';
import { F_ALL, Match, PetzMatch, areaHost, getAdj, getHostList, isPet, isToy, type Rect, type Sprite } from '../mind/sprites';
import { Attr } from '../mind/words';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { clipToPlaypen } from '../toys/place';
import type { Game } from './game';
import { petsOut, transferPet, type Pet } from './pets';
import type { Place } from './place';
import { Playpen } from '../rooms/playpen';
import { ScreenSaver, sizeFor } from '../rooms/whole-screen';

/** Who waits while a place is changed: the pets, and what the places of the case's menu show. */
export class Waiting {
  pets: Pet[] = [];
  places: unknown[] = [];
}

const without = <T>(list: T[], one: T): void => { const at = list.indexOf(one); if (at >= 0) list.splice(at, 1); };

/** Everybody leaves. */
export function leave(game: Game, place: Place): void {
  const run = place.run!;
  run.leave();
  place.whole?.leaves(run);
  if (place.trn) { run.clear(); game.heart.end(run); return; }
  if (place.takesPets && (!run.user || run.user.stopsSound)) run.event(null, 'XSoundStopAll');
  run.clear();
  const all: Sprite[] = [];
  getHostList(areaHost(run.forMinds), all, new Match(), F_ALL, run.forMinds);
  for (const s of all as SceneSprite[]) {
    if (isPet(s) && s.pet.brain) (s.pet.brain as Pet).resetPet();
    else if (s.mouseObj) s.mouseObj.resetMouse();
    else if (isToy(s)) {
      // a toy that plays on by itself; a bottle that somebody sucks at
      const code = run.beh[s.id] as { fixSound?(run: Scene, s: SceneSprite): void } | null | undefined;
      if (code?.fixSound) code.fixSound(run, s); else if (getAdj(s, Attr.body) === 100) (s.vars as Record<string, unknown>).puller = 0;
    }
  }
  game.heart.end(run);
  // (those who left home for the screen saver are still waiting to go back there)
  if (!place.isSaver) hidePets(game, run);
}

/** Only pets that are in the scene itself come along, not those in a basket. */
function hidePets(game: Game, run: Scene): void {
  const which = new PetzMatch(), pets = run.area.filter((s) => which.screenAlpo(s) !== null), { waiting, case: theCase } = game;
  if (!pets.length) return;
  for (const b of waiting.pets) b?.setShouldIBeDeleted();
  waiting.pets = pets.map((s) => s.pet!.brain);
  if (run.adpt && run.area.includes(run.adpt.s)) waiting.places = run.adpt.getIconList(run);
  if (theCase.run === run && run.area.includes(theCase.s)) waiting.places = [...theCase.pickSlots];
}

/** They arrive. */
export function arrive(game: Game, place: Place): void {
  const run = place.run!, { shl, dlg, xstage } = game, hasPhoto = dlg.photoThere && dlg.photoOpen;
  // on the way there are no photos, and the dialog of the last one waits
  if (place.trn) {
    dlg.noPhotoNow = 1;
    if (hasPhoto) game.event(null, 'photoDialog');
  }
  run.beforeCursor = null;                                 // (the hand comes last)
  sizeFor(game, run);
  run.enter();
  place.whole?.arrives(run);
  shl.place = place.mode;
  if (!place.trn) xstage.mode = shl.place;
  if (run.user) run.user.loadBackground(run); else game.loadTilePort(run);
  run.furnish();
  if (!place.trn) {
    // one that got into a basket here, but still belongs where it came from
    for (const b of petsOut(run)) transferPet(b, run);
    if (place.takesPets) {
      bringCase(game, place);
      bringPets(game, run);
    }
    if (game.mice?.length) moveMice(game as never, run as never);
  }
  fixSpritesOffscreen(game, run);
  run.fixZOrder(true);
  place.whole?.settled(run);
  if (place.trn) return;
  if (hasPhoto && dlg.noPhotoNow) game.photoPost = true;
  dlg.noPhotoNow = 0;
}

function bringCase(game: Game, place: Place): void {
  const theCase = game.case, { s } = theCase, run = place.run!, from = theCase.run as Scene | Game;
  if (from !== game) {
    const old = from as Scene;
    without(old.area, s);
    delete old.props[s.id];
    delete old.beh[s.id];
    old.case = null;
  }
  without(game.crib, s);
  run.area.push(s);
  run.props[s.id] = s;
  run.beh[s.id] = theCase;
  run.case = theCase;
  theCase.run = theCase.door.run = run;
  for (const b of [...theCase.door.inside]) transferPet(b, run);
  run.numberSprites();
  theCase.areaMoveCode(place.isFar);
}

function bringPets(game: Game, run: Scene): void {
  const { waiting } = game;
  game.waiting = new Waiting();
  for (const b of waiting.pets) {
    if (!b) continue;
    b.leaveHost();
    transferPet(b, run);
    b.moveAlpoToHere();
    run.numberSprites();
    game.switchToNewEnvironment(b);
  }
  if (waiting.places.length) game.case.pickSlots = [...waiting.places];
}

const isInView = ([left, top, right, bottom]: Rect, [l, t, r, b]: Rect): boolean => right > l && left < r && bottom > t && top < b;

/** Nothing is left so far outside of the screen that it cannot come back. */
export function fixSpritesOffscreen(game: Game, run: Scene): void {
  // (the Desktop can be smaller than it was, and in the Playpen nothing falls back that was let go outside: a toy there could not be reached any more)
  const user = run.user as unknown, showsToys = user instanceof Playpen && !(user instanceof ScreenSaver) && isOn(game.fixes, 'CH-37');
  for (const s of [...run.area]) {
    if (s === game.case.s) game.case.clipToPlaypen();
    else if (isToy(s)) {
      (s as { clip?(): void }).clip?.();
      if (showsToys && !isInView(s.rect, run.playpen)) clipToPlaypen(run.forToys, s as never, run.playpen);
    }
    else if (isPet(s)) clipToPlaypen(run.forToys, s as never);
  }
}
