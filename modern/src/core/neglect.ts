// What becomes of pets that nobody looks after: a setting of the player's. Neglect goes
// from 0 to 100: from some point on a pet sulks, further on it runs away. It grows with every start after days on which
// nobody played with the pet, or fed it, and when the player scolds it; playing makes it less.

export type Neglect = 'normal' | 'easy' | 'off';
export const NEGLECTS: readonly Neglect[] = ['normal', 'easy', 'off'];
/** As in the faithful version: a session that names none has this one, and the game until the player chooses. */
export const PORT_NEGLECT: Neglect = 'normal';

/** What a missed day adds in the easy mode. */
const EASY = 2;

export const isNeglect = (v: unknown): v is Neglect => NEGLECTS.includes(v as Neglect);

/** What a missed day adds. `usual`: what the pet itself says, which stays as it is for the normal mode. */
export const missedDay = (mode: Neglect, usual: number): number => ({ normal: usual, easy: EASY, off: 0 })[mode];
