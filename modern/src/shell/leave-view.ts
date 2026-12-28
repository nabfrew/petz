// The question before the game leads to a page on the web: "Confirm Web Connection", as the original has it.
import { openDialog } from './dialog-view';
import { h } from './dom';
import type { Site } from './web-site';

const YES = 1, NO = 2;

/** -> whether to open the page, and whether to ask again. */
export async function askToLeave(root: HTMLElement, { name }: Site): Promise<{ leaves: boolean; asksAgain: boolean }> {
  const box = h('input', { type: 'checkbox' });
  const shown = openDialog(root, { title: 'Confirm Web Connection', cancel: NO, buttons: [{ id: YES, label: 'Yes', primary: true }, { id: NO, label: 'No' }] }, [
    h('p.pz-text', {}, `Do you want to connect to ${name} at this time? The site itself closed long ago: this leads to the Internet Archive, a library of old web pages, which still shows it as it was in 2000.`),
    h('p.pz-text', {}, 'The page opens in a new tab, at web.archive.org, and needs an internet connection. Your game waits here. Some pages and pictures are missing there, and downloads, shops and logging on no longer work.'),
    h('label.pz-check', {}, box, h('span', {}, "Don't Ask for Confirmation Next Time")),
  ]);
  const leaves = await shown.result === YES;
  return { leaves, asksAgain: !leaves || !box.checked };
}
