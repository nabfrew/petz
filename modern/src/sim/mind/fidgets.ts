// The small things a body does whatever else it is doing: it blinks, purrs, licks its lips, holds itself in a certain way.
import { petDraws, type Brain } from './brain';
import { areWeAsleep } from './goal-manager';
import { Event, Move, Need, Voice } from './words';

/** The layers of movement on top of the main one. */
const Layer = { face: 0, posture: 1, head: 2 } as const;
/** How far back a pet is drawn that is behind the case, and where it comes back to. */
export const AT_THE_BACK = -30000;
const IN_FRONT = 50;
const CLOSED = 100;

/** Its own fidgets. */
export interface Fidgets {
  /** Frames until it blinks, or opens its eyes again; and how far down its eyelids were before. */
  blinkIn: number;
  blinks: boolean;
  lids: number;
  /** Frames until it may do some other little thing. */
  next: number;
}
export const newFidgets = (): Fidgets => ({ blinkIn: 0, blinks: false, lids: 0, next: 42 });

export function blink(b: Brain): void {
  const { fidgets: f } = b, { lids } = b.vm.nbs, chance = petDraws(b, 'blink');
  if (f.blinkIn > 0) { f.blinkIn--; return; }
  f.blinks = !f.blinks;
  if (f.blinks) {
    f.lids = lids[1]!;
    lids[0] = lids[1] = CLOSED;
    f.blinkIn = 2 + chance.int(2);
    return;
  }
  lids[0] = lids[1] = f.lids;
  f.blinkIn = 30 + chance.int(100);
  if (b.content && b.vm.env.shl30 && !areWeAsleep(b)) {
    b.mapAndPlayPetSound(Voice.content);
    if (chance.percent(50)) f.blinkIn *= 2;
    if (chance.percent(5)) b.content = 0;
  } else if ((b.getPetBiorhythm2(Need.fullness) >= 98 || b.getPetBiorhythm2(Need.fatness) >= 90) && chance.percent(10)) b.mapAndPlayPetSound(Voice.stuffed);
}

export function fidget(b: Brain): void {
  const { vm, fidgets: f } = b, chance = petDraws(b, 'fidget'), isFree = (layer: number): boolean => !vm.layeredFramesRemaining(layer);
  blink(b);
  if (b.poseNow && isFree(Layer.posture)) b.pushLayeredUAction(b.poseNow, 1, Layer.posture);
  if (b.purring && isFree(Layer.face)) b.pushLayeredUAction(b.purring === 1 ? Move.purr : Move.purrLoudly, 1, Layer.face);
  if (f.next > 0) f.next--;
  else {
    if (isFree(Layer.face) && chance.percent(25) && b.drowsiness !== 100 && !areWeAsleep(b)) {
      if (chance.percent(50) && (b.adjSpecies !== 0 || vm.env.shl30)) b.pushLayeredUAction(Move.fidget, 1, Layer.face);
      else if (vm.nbs.head[1] === 0) b.pushLayeredUAction(Move.fidgetWithHead, 1, Layer.head);
    }
    f.next = 60 + chance.int(200);
  }
  if (b.hasEaten) {
    b.pushLayeredUAction(Move.chew, chance.range(1, 2), Layer.face);
    b.pushLayeredUAction(Move.swallow, 1, Layer.face);
    b.hasEaten = 0;
  }
}

/** It comes out from behind everything once it is clear of the case, and hears that it was scolded too often. */
export function mindTheCase(b: Brain): void {
  if (b.depth === AT_THE_BACK && b.headsForCase === null && b.isShelfHere() && !b.amIOverlappingWithSprite1(b.caseSprite())) b.setZ(IN_FRONT);
  if (b.fedUp) {
    b.pushEvent(Event.overDisciplined, null, null);
    b.fedUp = 0;
  }
}
