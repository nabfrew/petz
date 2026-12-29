// "Bring Back Petz" in the Petz menu: the pets that ran away or were given back, from which the player can have one again
// (CH-38). In the original their files were in two folders of the disk.
import type { MenuItem } from '@/engine/menus';
import type { PetThatLeft, Session } from '@/engine/session';
import { openDialog } from './dialog-view';
import { h, pictureEl } from './dom';

export const BRING_BACK_COMMAND = -41;
const IMPORT_LAST = 20039;
const OK = 1, CANCEL = 2;

/** The Petz menu with it, below the ways to import pets. */
export function withBringBack(items: readonly MenuItem[]): MenuItem[] {
  const at = items.findIndex((i) => i.id === IMPORT_LAST) + 1 || items.length;
  return [...items.slice(0, at), { id: BRING_BACK_COMMAND, text: 'Bring Back Petz...' }, ...items.slice(at)];
}

const day = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString('en', { dateStyle: 'long' });
const said = ({ pet }: PetThatLeft): string => (pet ? `${pet.how === 'ranAway' ? 'Ran away' : 'Given back'} on ${day(pet.when)}` : 'The file of this pet is damaged. It cannot be brought back.');

/** -> the file of the one to bring back, or null. */
export async function showLeft(root: HTMLElement, session: Pick<Session, 'petsThatLeft' | 'forgetLeft'>): Promise<string | null> {
  const list = h('ul.pz-left'), note = h('p.pz-text', { role: 'status' });
  let chosen: string | null = null;

  const draw = (focus = -1): void => {
    const pets = session.petsThatLeft();
    list.replaceChildren(...pets.map((one, i) => {
      const { key, name, pet } = one;
      const button = (words: string, act: () => void): HTMLElement => h('button.pz-button.small', { type: 'button', 'aria-label': `${words} ${name}`, onclick: act }, words);
      const row = h('li', {}, h('div.pz-portrait', {}, pet?.portrait ? pictureEl(pet.portrait) : null),
        h('div.pz-left-words', {}, h('strong', {}, `${pet?.text ?? name}${pet?.withYoung ? ' and child' : ''}`), h('span', {}, said(one)), pet?.isAngry ? h('span', {}, 'Still feels neglected') : null),
        h('div.pz-left-buttons', {}, pet ? button('Bring back', () => { chosen = key; shown.close(OK); }) : null, button('Delete...', () => void remove(one, i))));
      if (i === Math.min(focus, pets.length - 1)) queueMicrotask(() => row.querySelector('button')?.focus());
      return row;
    }));
    if (!pets.length) {
      list.append(h('li', {}, 'There are none.'));
      if (focus >= 0) queueMicrotask(() => shown.el.querySelector<HTMLElement>('.primary')?.focus());
    }
    angry.hidden = !pets.some(({ pet }) => pet?.isAngry);
  };

  const remove = async ({ key, name }: PetThatLeft, i: number): Promise<void> => {
    const asked = openDialog(root, { title: 'Delete for Good', cancel: CANCEL, buttons: [{ id: OK, label: 'Delete' }, { id: CANCEL, label: 'Cancel', primary: true }] },
      [h('p.pz-text', {}, `Delete ${name} for good? Nothing can bring ${name} back after that, except a game that you saved to a file before.`)]);
    if (await asked.result !== OK) return;
    session.forgetLeft(key);
    note.textContent = `${name} is deleted.`;
    draw(i);
  };

  const angry = h('p.pz-text', {}, 'A pet that ran away because it was neglected still feels so when it comes back. Play with it and feed it, or it will soon run away again.');
  const shown = openDialog(root, { title: 'Bring Back Petz', cancel: CANCEL, look: 'wide', buttons: [{ id: CANCEL, label: 'Close', primary: true }] }, [
    h('p.pz-text', {}, 'Petz that ran away, or that you gave back to the Adoption Center, are kept here until you bring them back or delete them.'),
    angry, note, list,
  ]);
  draw();
  return await shown.result === OK ? chosen : null;
}
