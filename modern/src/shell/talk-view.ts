// Talking to the pets, as the page shows it: the items of the game's Voice Rec menu that are left, what is said when
// listening is not possible, and the panel with what can be said. Its words can be tapped on, which needs no microphone.
import type { MenuItem } from '@/engine/menus';
import type { Session, Subject } from '@/engine/session';
import type { Possible, Trouble } from '@/platform/listener';
import { openDialog } from './dialog-view';
import { h } from './dom';
import type { Last, Microphone, Talking } from './talking';

/** Not among the game's commands (see pace-view.ts). */
export const LISTEN_COMMAND = -11, WORDS_COMMAND = -12;

export const talkMenu = (microphone: Microphone): MenuItem[] => [
  { id: LISTEN_COMMAND, text: 'Listen to Me', checked: microphone !== 'closed' }, { id: WORDS_COMMAND, text: 'What You Can Say...' }];

const WORDS_TOO = 'You can still tap on words: Voice Rec, What You Can Say.';
const NOT_POSSIBLE: Readonly<Record<'online' | 'none', string>> = {
  online: `This browser can only recognize speech by sending what you say over the Internet. The game does not do that, so your Petz cannot listen here.\n\n${WORDS_TOO}`,
  none: `This browser cannot recognize speech on your device, so your Petz cannot listen here.\n\n${WORDS_TOO}`,
};
export const TROUBLE: Readonly<Record<Trouble, string>> = {
  refused: 'The browser does not let the game use the microphone. You can allow it in the settings for this page.',
  'no microphone': 'No microphone was found.',
  failed: 'The browser stopped recognizing speech.',
};
export const NO_FILES = 'The browser could not get what it needs to recognize speech.';

/** Before the first time -> whether to go on; when it is not possible that is said, and the answer is no. */
export async function askToListen(root: HTMLElement, possible: Possible): Promise<boolean> {
  if (possible === 'ready') return true;
  const text = possible === 'download'
    ? 'Your browser can recognize speech on this device. What you say is not sent anywhere.\n\nIt may have to download a file for that first, once, and may ask you about it. You can play on in the meantime.' : NOT_POSSIBLE[possible];
  const shown = openDialog(root, { title: 'Talk to Your Petz', cancel: 2, buttons: possible === 'download' ? [{ id: 1, label: 'Go on', primary: true }, { id: 2, label: 'Cancel' }] : [{ id: 2, label: 'OK', primary: true }] }, [h('p.pz-text', {}, text)]);
  return await shown.result === 1;
}

const TITLES: Readonly<Record<Subject, string>> = { praise: 'Praise', scolding: 'Scolding', calling: 'Calling', tricks: 'Tricks', toys: 'Toys and clothes', fetching: 'Fetching' };

/** What was understood, in the words of the game: "Rex: sit". */
export const inWords = ({ text, understood }: Last): string => (understood.length ? understood.map(({ words, to }) => [...to, words].join(', ')).join('; ') : `${text}?`);

export class TalkPanel {
  private el: HTMLElement | null = null;
  private readonly names = h('div.pz-words', { role: 'group', 'aria-label': 'Names' });
  private readonly last = h('p.pz-heard', { role: 'status' });
  private readonly sign = h('p.pz-text');
  private shown = '';

  constructor(private readonly root: HTMLElement, private readonly session: Session, private readonly talking: Talking, private readonly toggle: () => void) {}

  get isOpen(): boolean { return this.el !== null; }

  open(): void {
    if (this.el) return;
    const close = h('button.pz-button.small', { type: 'button', onclick: () => this.close() }, 'Close');
    const listen = h('button.pz-button.small', { type: 'button', 'data-listen': true, onclick: () => this.toggle() });
    this.el = h('aside.pz-talk', { 'aria-label': 'What You Can Say' },
      h('div.pz-talk-head', {}, h('h2', {}, 'What You Can Say'), listen, close), this.sign, this.last,
      h('div.pz-talk-words', {}, h('h3', {}, 'Names'), this.names,
        ...this.session.words().flatMap(({ subject, words }) => [h('h3', {}, TITLES[subject]), h('div.pz-words', { role: 'group', 'aria-label': TITLES[subject] }, ...words.map((same) => h('span.pz-same', {}, ...same.map((w) => this.word(w)))))])));
    this.root.append(this.el);
    this.shown = '';
    this.sync();
    close.focus({ preventScroll: true });
  }

  close(): void {
    this.el?.remove();
    this.el = null;
  }

  /** After every frame, and when the microphone or what was heard changes. */
  sync(): void {
    if (!this.el) return;
    const { talking } = this, names = this.session.listeners(), state = JSON.stringify([names, talking.microphone, talking.last]);
    if (state === this.shown) return;
    this.shown = state;
    // (kept as they are when only somebody else is meant, for the button may be in use)
    const buttons = [...this.names.querySelectorAll('button')];
    if (!names.length) this.names.replaceChildren('None of your Petz is here.');
    else if (buttons.map((b) => b.textContent).join('\n') !== names.map((n) => n.name).join('\n')) this.names.replaceChildren(...names.map(({ name }) => this.word(name)));
    this.names.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(!!names[i]?.isMeant)));
    this.sign.textContent = { closed: 'Tap on a word to say it. First a name, if only one is meant.', opening: 'The browser is opening the microphone.', open: 'The microphone is on. Say a name, then what you want.' }[talking.microphone];
    this.last.hidden = !talking.last;
    this.last.textContent = talking.last && inWords(talking.last);
    this.last.classList.toggle('not', !talking.last?.understood.length);
    const listen = this.el.querySelector('[data-listen]')!, isOn = talking.microphone !== 'closed';
    listen.textContent = isOn ? 'Stop' : 'Listen';
    listen.classList.toggle('primary', isOn);
  }

  private word(text: string): HTMLElement { return h('button.pz-word', { type: 'button', onclick: () => this.talking.say(text) }, text); }
}
