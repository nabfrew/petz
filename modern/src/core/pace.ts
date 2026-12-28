// The two paces of the game. Version 4.0 (1999) did a frame every 30 ms, Ubi Soft's 4.2 (2002)
// every 50 ms, and that is the only difference between them a player notices. Whatever the game counts in frames (walking, animations, toys) is slower in 4.2; whatever
// it reads off the clock (needs, moods, some goals) is not. So the frame's length is always given
// to both: whoever makes the frames, and the engine's clock.

export type Pace = '4.0' | '4.2';
export const PACES: readonly Pace[] = ['4.0', '4.2'];
/** What the faithful version follows: a session that names no pace has this one. */
export const PORT_PACE: Pace = '4.0';
/** What the game plays at until the player chooses. */
export const GAME_PACE: Pace = '4.2';

const FRAME_MS: Record<Pace, number> = { '4.0': 30, '4.2': 50 };

export const isPace = (v: unknown): v is Pace => PACES.includes(v as Pace);

/** How long a frame is, in milliseconds. */
export function frameMs(pace: Pace = PORT_PACE): number {
  if (!isPace(pace)) throw new Error(`no such pace: '${String(pace)}' (${PACES.join(', ')})`);
  return FRAME_MS[pace];
}
