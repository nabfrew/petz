// Settings of ours in the game's Options menu: its pace (src/core/pace.ts) and what becomes of neglected Petz
// (src/core/neglect.ts), with a dialog each, and whether Petz are drawn sharp. Also there: own tunes, and the whole game to a file and back.
import { NEGLECTS, isNeglect, type Neglect } from '@/core/neglect';
import { PACES, isPace, type Pace } from '@/core/pace';
import type { MenuItem } from '@/engine/menus';
import { openDialog } from './dialog-view';
import { h } from './dom';
import { LOAD_COMMAND, SAVE_COMMAND } from './save-view';
import { TUNES_COMMAND } from './tunes-view';

/** Not among the game's commands, whose numbers are all above 0. */
export const PACE_COMMAND = -1, SHARP_COMMAND = -2, NEGLECT_COMMAND = -3;

/** The Options menu with our settings below the game's own options. */
export function withOurs(items: readonly MenuItem[], sharp: boolean): MenuItem[] {
  const line = items.findIndex((i) => i.separator), at = line < 0 ? items.length : line;
  return [...items.slice(0, at), { id: PACE_COMMAND, text: 'Game Speed...' }, { id: NEGLECT_COMMAND, text: 'Neglected Petz...' }, { id: SHARP_COMMAND, text: 'Sharp Petz', checked: sharp }, { id: TUNES_COMMAND, text: 'Music Box Tunes...' },
    { id: SAVE_COMMAND, text: 'Save Game to a File...' }, { id: LOAD_COMMAND, text: 'Load Game from a File...' }, ...items.slice(at)];
}

/** A choice in a dialog: what it is called, and what it does. */
type Words = [string, string];
const SPEEDS: Record<Pace, Words> = {
  '4.0': ['As in Petz 4 (version 4.0)', '33 pictures a second.'],
  '4.2': ['As in the later version 4.2', '20 pictures a second. Petz walk and play more slowly, but get hungry and tired as fast as ever.'],
};
const CARE: Record<Neglect, Words> = {
  normal: ['Normal', 'Petz that you leave alone or do not feed for days sulk, and in the end they run away.'],
  easy: ['Easy', 'The same, but your Petz are far more patient when you stay away.'],
  off: ['Off', 'Your Petz never sulk because you stayed away or scolded them, and never run away. Those that have had enough of you forgive you at once.'],
};

/** Asks for one of several -> the value picked, or undefined. `more`: what is said below them. */
async function askFor<T extends string>(root: HTMLElement, title: string, values: readonly T[], text: Record<T, Words>, chosen: T, more: string): Promise<string | undefined> {
  const picks = values.map((value) => {
    const input = h('input', { type: 'radio', name: 'pz-choice', value });
    input.checked = value === chosen;
    return h('label.pz-check', {}, input, h('span', {}, h('strong', {}, text[value][0]), h('br'), text[value][1]));
  });
  const shown = openDialog(root, { title, cancel: 2, buttons: [{ id: 1, label: 'OK', primary: true }, { id: 2, label: 'Cancel' }] }, [...picks, h('p.pz-text', {}, more)]);
  return await shown.result === 1 ? shown.body.querySelector<HTMLInputElement>('input:checked')?.value : undefined;
}

/** Asks for the pace -> the one picked, or null. `playing`: the running game's; `chosen`: the next one's. */
export async function askPace(root: HTMLElement, playing: Pace, chosen: Pace): Promise<Pace | null> {
  const v = await askFor(root, 'Game Speed', PACES, SPEEDS, chosen, `A change counts from the next time you start the game. This game goes on at the speed of ${playing}. Your Petz are the same at both speeds.`);
  return isPace(v) ? v : null;
}

/** Asks what becomes of neglected Petz -> the choice, or null. */
export async function askNeglect(root: HTMLElement, chosen: Neglect): Promise<Neglect | null> {
  const v = await askFor(root, 'Neglected Petz', NEGLECTS, CARE, chosen, 'A change counts at once. Petz that have already run away do not come back by themselves: see "Bring Back Petz..." in the Petz menu.');
  return isNeglect(v) ? v : null;
}
