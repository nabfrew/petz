// When a sprite leaves the game nothing in a pet's mind may still point at it.
import type { Brain } from './brain';
import { SpritePair } from './goal-tokens';
import type { Thing } from './sprites';

/** The pet hears that it is gone: it gives up what it meant to do with it, feels nothing for it any more and looks away. */
export function hearItIsGone(b: Brain, gone: Thing): void {
  b.gm.deleteAllGoalsWithSprite(gone, true);
  b.emotions.deleteAllEmotionsWithSprite(gone);
  if (b.lookedAt === gone) {
    b.lookedAt = null;
    b.stopAnySocialDiversion();
  }
  if (b.glancesAt === gone) b.stopAnySocialDiversion();
  if (b.eyesOn === gone) b.lookForward();
  if (b.catnip === gone) b.catnip = null;
}

/** Whatever field of the pet, its body, its goals, events and feelings holds the sprite is emptied, by name or in a list. */
export function forgetSprite(b: Brain, gone: Thing): void {
  const { gm, vm } = b, goals = [gm.saved, ...gm.goals];
  if (b.walksTo === gone) b.walksToPlace = true;               // (its walk was to it: now to where it was)
  for (const holder of [b, vm, gm, ...goals, ...goals.map((g) => g.pt), ...b.eventsQ, ...b.emotions.tokens]) {
    if (holder instanceof SpritePair) holder.forgetSprite(gone);
    const fields = holder as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(fields)) {
      if (value === gone) fields[name] = null;
      else if (Array.isArray(value)) value.forEach((v, i) => { if (v === gone) value[i] = null; });
    }
  }
}
