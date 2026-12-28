// The holes mice live in, scenery of some rooms: a mouse at home is in its hole as a toy is in a box.
import { setDirtyRect, setDirtyRegion, takeAway as takeOut } from '../toys/holding';
import { lairList, type Run, type Sprite } from '@/sim/mind/sprites';
import { middle } from '@/sim/toys/geometry';
import type { Mouse, MouseRun, MouseSession, MouseSprite } from './mouse';

const FULLY_OPEN = 3;
type Hole = Sprite & { xsDirty?: boolean; xsWhole?: boolean };

const setDirty = (hole: Hole): void => { hole.xsDirty = hole.xsWhole = true; };
const miceIn = (hole: Sprite): MouseSprite[] => ((hole.vars?.hosted ?? []) as MouseSprite[]).filter((s) => s?.mouseObj);

/** The code of a hole that somebody has been in. */
const holeCode = {
  click(run: MouseRun, hole: Hole): void { for (const s of miceIn(hole).reverse()) s.mouseObj.click(run, s); },
  update(run: MouseRun, hole: Hole): void {
    for (const s of miceIn(hole).reverse()) if (hole.vars!.hosted!.includes(s)) s.mouseObj.update(run, s);
    for (const s of miceIn(hole)) { setDirtyRect(run, hole, s.rect, false); setDirtyRegion(run, hole, s, false); }
  },
};

/** Out of wherever it is, in whatever scene. */
function takeAway(ses: MouseSession, m: Mouse): void {
  const { s } = m;
  for (const { run } of ses.areas) {
    if (!run) continue;
    const isHere = run === ses.run;
    if (run.area.includes(s)) {
      if (isHere) { run.xstage?.fixStage(s); run.areaRemove(s); } else run.area.splice(run.area.indexOf(s), 1);
    }
    if (!isHere && run.beh[s.id] as unknown === m) delete run.beh[s.id];
  }
  if (s.vars.hostPet) takeOut(ses.run, s);
  const hole = s.vars.host_toy as Hole | null | undefined;
  delete s.vars.host_toy;
  if (!hole) return;
  const inside = hole.vars!.hosted ?? [], at = inside.indexOf(s);
  if (at >= 0) inside.splice(at, 1);
  setDirty(hole);
}

function isIn(run: MouseRun, m: Mouse): void {
  m.run = run;
  run.beh[m.s.id] = m as never;
  run.numberSprites();
}

export function enterHole(ses: MouseSession, m: Mouse, hole: Hole): void {
  const { run } = ses, v = (hole.vars ??= {});
  m.moveTo(middle(hole.rect));
  takeAway(ses, m);
  (v.hosted ??= []).push(m.s);
  v.eopen ??= FULLY_OPEN;
  m.s.vars.host_toy = hole as never;
  setDirty(hole);
  run.beh[hole.id] ??= holeCode as never;
  isIn(run, m);
}

export function leaveHole(ses: MouseSession, m: Mouse): void {
  takeAway(ses, m);
  ses.run.area.push(m.s);
  isIn(ses.run, m);
}

/** Somebody has come into a room: all mice are in holes there. */
export function moveMice(ses: MouseSession, run: MouseRun): void {
  if (run.user) { run.user.moveMice(ses, run); return; }
  const holes = lairList(run as unknown as Run);
  if (holes.length) for (const m of ses.mice) enterHole(ses, m, holes[m.dice.int(holes.length)]!);
}
