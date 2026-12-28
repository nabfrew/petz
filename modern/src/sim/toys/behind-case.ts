// CH-16: toys that a naughty pet has hidden behind the carrying case, or is carrying there.
import type { Brain } from '../mind/brain';
import type { Sprite } from '../mind/sprites';
import { Goal, Plan } from '../mind/words';
import { overlap } from './geometry';
import { drawBeside } from './holding';

interface Place { readonly area: readonly (Sprite | null)[]; readonly case?: { readonly s: { readonly id: string; readonly rect: readonly number[] }; inArea(): boolean } | null }

export const goesBehind = (thing: Sprite, kase: Sprite): void => drawBeside(thing, kase, 0);
/** It has its place behind the case. */
export const isBehind = (t: Sprite, run: Place): boolean => !!run.case && t.zfix === run.case.s.id && !t.pet && !(t as { mouse?: unknown }).mouse;

/** It lies behind the case. */
export const isHidden = (run: Place, t: Sprite): boolean => isBehind(t, run) && overlap(t.rect, run.case!.s.rect as never);

/** Every frame: a toy that is clear of the case is before it again like any other, and so is a pet that was called away while it hid toys. */
export function comeOutFromCase(run: Place): void {
  const { case: kase } = run;
  if (!kase) return;
  const isClear = (s: Sprite): boolean => !kase.inArea() || !overlap(s.rect, kase.s.rect as never);
  for (const s of run.area) {
    if (s === null) continue;
    const b = s.pet?.brain;
    if (!b) { if (isBehind(s, run) && isClear(s)) drawBeside(s, null, -1); } else if (b.toHide.length && !isHidingToys(b)) {
      if (b.drawnWith === (kase.s as unknown) && !isClear(s)) continue;
      if (b.drawnWith === (kase.s as unknown)) drawBeside(s, null, -1);
      b.toHide = [];
    }
  }
}
const isHidingToys = (b: Brain): boolean => { const { goal, pt } = b.gm.activeGoalToken(); return goal === Goal.Naughty && pt.plan === Plan.NaughtyHideAllToys; };
