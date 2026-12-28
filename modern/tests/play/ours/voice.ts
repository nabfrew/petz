// The faithful version's voice.js for the comparisons: what is said, given to the game as its stand-in for a recogniser does.
import type { Game } from '@/sim/session/game';

/** (Ours needs no switching on: who listens is the page's affair.) */
export function startSessionVoice(_game: Game): void {}

/** Words, or how loud it is. */
export function applyInput({ voice }: Pick<Game, 'voice'>, items: readonly (string | number)[]): void {
  for (const item of items) if (typeof item === 'string') voice.heard(item); else voice.level = item;
}
