// Who has what: a thing lies in the scene, waits outside of it, is in a pet's mouth, in another toy or on the case's
// shelf. Moving it from one to another, and what follows from where it is: whoever has it shows it, and runs it.
//
// (Loaded before hand.ts, for toys with bodies need it: it must not import that.)
import { hostOf, isToy, type Sprite, type Thing } from '@/sim/mind/sprites';
import { setDirty, setDirtyRect as setOwnDirtyRect, tracksOf } from '../stage/dirty';
import { headingOf } from './heading';
import { stateOf } from './state';
import type { ToyCode, ToyRun, ToySprite } from './types';

/** Holds a thing: a pet, a mouse, a toy or the case. */
type Holder = Sprite;
const varsOf = (s: Sprite): ToySprite['vars'] => (s.vars ??= {}) as ToySprite['vars'];
const codeOf = (run: ToyRun, s: Thing | undefined): ToyCode | null => (s !== null && typeof s === 'object' ? run.beh[s.id] ?? null : null);

/** What a pet has in its mouth: there is one place, null when nothing is there. */
export const mouthOf = (pet: Holder): (Sprite | null)[] => (varsOf(pet).heldSlot ??= [null]);
/** The pet or mouse that has it. */
export const carrierOf = (thing: Thing): Sprite | null => (thing !== null && typeof thing === 'object' ? (thing.vars as ToySprite['vars'] | undefined)?.hostPet ?? null : null);

// ------------------------------------------------------------------ from one to another

function wasTaken(run: ToyRun, thing: Sprite): void { if (isToy(thing)) codeOf(run, thing)?.remInHostExtra(run, thing as ToySprite, null, null); }
function wasPut(run: ToyRun, thing: Sprite): void { if (isToy(thing)) codeOf(run, thing)?.addInHostExtra(run, thing as ToySprite, 3); }

/** The toy, or the case, that it is in. */
function boxOf(run: ToyRun, thing: Sprite): Sprite | null {
  const known = varsOf(thing).host_toy ?? null;
  return known ?? [...run.area, ...run.crib].find((s) => hostOf(s, run as never)?.children.includes(thing)) ?? null;
}

function takeOutOfBox(run: ToyRun, box: Sprite, thing: Sprite): void {
  const code = codeOf(run, box);
  if (code?.hostRemove) { code.hostRemove(run, box as ToySprite, thing); return; }
  const inside = varsOf(box).hosted!, v = varsOf(thing), isCase = run.case?.s === box;
  for (let i = inside.length - 1; i >= 0; i--) if (inside[i] === thing) { if (varsOf(box).slotted) inside[i] = null; else inside.splice(i, 1); }
  setDirty(box);
  // (some toys want to know what they come out of)
  if (isCase) { delete v.in_case; v.rem_host = 'case'; } else v.rem_eopen = varsOf(box).eopen;
  wasTaken(run, thing);
  if (isCase) delete v.rem_host; else delete v.rem_eopen;
}

/** Takes it from whoever has it, or out of the scene. It is nowhere then. */
export function takeAway(run: ToyRun, thing: Sprite): void {
  if (run.area.includes(thing)) {
    run.xstage?.fixStage(thing);
    run.areaRemove(thing);
    wasTaken(run, thing);
    return;
  }
  if (run.crib.includes(thing)) {
    for (let i = run.crib.length - 1; i >= 0; i--) if (run.crib[i] === thing) run.crib.splice(i, 1);          // (the list is all scenes' own)
    wasTaken(run, thing);
    return;
  }
  const carrier = carrierOf(thing);
  if (carrier !== null) {
    const mouth = mouthOf(carrier);
    mouth.forEach((s, i) => { if (s === thing) mouth[i] = null; });
    setDirty(carrier);
    varsOf(thing).hostPet = null;
    wasTaken(run, thing);
    return;
  }
  const box = boxOf(run, thing);
  if (box?.vars && 'hosted' in box.vars) takeOutOfBox(run, box, thing);
}

/** A toy on the case's shelf is run by the scene it came from: it is to be this one's. Shelves are the case's affair, which says here how that is done. */
let comeHere: ((session: NonNullable<ToyRun['session']>, thing: Sprite, run: ToyRun) => void) | null = null;
export function setComeHere(how: NonNullable<typeof comeHere>): void { comeHere = how; }

function move(run: ToyRun, thing: Sprite, put: () => void): void {
  if (run.session && isToy(thing)) comeHere?.(run.session, thing, run);
  takeAway(run, thing);
  put();
  run.numberSprites();
}

/** Into a pet's mouth. */
export function giveTo(run: ToyRun, thing: Sprite, pet: Holder): void {
  move(run, thing, () => {
    mouthOf(pet)[0] = thing;
    setDirty(pet);
    varsOf(thing).hostPet = pet;
    wasPut(run, thing);
  });
}

/** Into the scene. */
export function putInScene(run: ToyRun, thing: Sprite): void {
  move(run, thing, () => {
    if (run.area.includes(thing)) return;
    run.area.push(thing);
    wasPut(run, thing);
  });
}

// ------------------------------------------------------------------ what is done to it

/** It is carried no longer, and carries nothing. */
export function endHolding(thing: Sprite): void { Object.assign(varsOf(thing), { hanging: null, holdingBall: -1, carrier: null }); }

/** It is drawn right before (0) or behind (3) something. A pet has that in its brain. */
export function drawBeside(thing: Sprite, other: Thing, mode: number): void {
  if (thing.pet?.brain) Object.assign(thing.pet.brain, { drawnWith: other, drawnHow: mode });
  else Object.assign(varsOf(thing), { zNeighbour: other, zMode: mode });
  const there = other !== null && typeof other === 'object';
  thing.zfix = there ? other.id : null;
  thing.zmode = there ? mode : null;
}

export function setSpeed(thing: Sprite, speed: number): void { stateOf(thing).speed = speed; }
export function setHeading(thing: Sprite, heading: number): void { stateOf(thing).heading = heading; }
/** So many pixels per frame to the right and down. */
export function setVelocity(thing: Sprite, x: number, y: number): void {
  Object.assign(stateOf(thing), { speed: Math.sqrt(x * x + y * y), heading: x === 0 && y === 0 ? 0 : headingOf(x, y), restX: 0, restY: 0 });
}

/** A pet uses it: chews it, drinks of it. False: its code does not say what that does. */
export function use(run: ToyRun, thing: Sprite, who: Thing): boolean {
  const code = codeOf(run, thing);
  if (code === null || (code.constructor as { SET_USED_TBD?: boolean }).SET_USED_TBD) return false;
  code.setUsed(run, thing as ToySprite, who);
  return true;
}

// ------------------------------------------------------------------ where it shows

/** Whoever has it: a pet, a toy, the case; null: nobody, it is in the scene or outside. */
export function hostSpriteOf(run: ToyRun, thing: Sprite): Sprite | null {
  const v = varsOf(thing);
  // (a pet behind the case's door is in the door, which is in the case or the adoption board)
  return v.hostPet ?? v.host_toy ?? (v.in_case || null) ?? (thing.pet?.brain as { host?: { case?: { s?: Sprite } } } | undefined)?.host?.case?.s ?? null;
}
const outermost = (run: ToyRun, thing: Sprite): Sprite => {
  for (let host; (host = hostSpriteOf(run, thing)) !== null;) thing = host;
  return thing;
};
/** The stage that keeps track of what changes; none in a scene that is drawn as a whole. */
export const stageOf = (run: ToyRun): object | null => run.xstage ?? (run.session as { xstage?: object } | null | undefined)?.xstage ?? null;

/** That place is to be drawn again: by whoever has it. */
export function setDirtyRect(run: ToyRun, thing: Sprite, rect: readonly number[], dirty = true): void {
  const shown = outermost(run, thing);
  if (stageOf(run)) setOwnDirtyRect(shown, rect, dirty);
  else if (dirty) shown.xsDirty = true;
}
/** The same for all places where `changed` says that it changed. */
export function setDirtyRegion(run: ToyRun, thing: Sprite, changed: Sprite, dirty = true): void {
  const shown = outermost(run, thing);
  if (dirty) shown.xsDirty = true;
  if (stageOf(run)) for (const rect of tracksOf(changed).newreg.rectList()) setOwnDirtyRect(shown, rect, dirty);
}
/**
 * It looks different. What something else has only passes on what it knows to have changed, and keeps that: a toy that has not
 * been dirty before it was put on the case's shelf does not make the case dirty.
 */
export function setShownDirty(run: ToyRun, thing: Sprite, dirty = true): void {
  const host = hostSpriteOf(run, thing);
  if (host === null) { setDirty(thing, dirty); return; }
  if (thing.xsWhole) setDirtyRect(run, host, thing.rect, dirty);
  setDirtyRegion(run, host, thing, dirty);
}

// ------------------------------------------------------------------ a frame of what a pet has in its mouth

const inMouth = (pet: Holder): Sprite[] => mouthOf(pet).filter((s) => s !== null).reverse();
export function clickInMouth(run: ToyRun, pet: Holder): void { for (const s of inMouth(pet)) codeOf(run, s)?.click?.(run, s as ToySprite); }
export function runInMouth(run: ToyRun, pet: Holder): void { for (const s of inMouth(pet)) run.runAlwaysOne(s); }
export function updateInMouth(run: ToyRun, pet: Holder): void { for (const s of inMouth(pet)) codeOf(run, s)?.update(run, s as ToySprite); }
