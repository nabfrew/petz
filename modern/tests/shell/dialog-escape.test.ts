// Escape and dialogs that lie on top of each other, as Chrome tells of it: one press goes to all that were opened without a
// click since the last one, from the top down and in one breath; and one that it closes itself is told of afterwards.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDialog } from '@/shell/dialog-view';
import { madeUpPage, type PageElement } from '../helpers/page';

const OK = 1, CANCEL = 2;
let root: PageElement;
beforeEach(() => { const page = madeUpPage(); root = page.root; for (const [k, v] of Object.entries(page.globals)) vi.stubGlobal(k, v); });
afterEach(() => { vi.unstubAllGlobals(); });

const open = (title: string, more = {}) => {
  const shown = openDialog(root as never, { title, cancel: CANCEL, buttons: [{ id: OK, label: 'OK', primary: true }], ...more }, []), its = { el: shown.el as unknown as PageElement, answer: null as number | null };
  void shown.result.then((id) => { its.answer = id; });
  return its;
};
const nextKey = (): Promise<void> => new Promise((go) => { setTimeout(go, 0); });
/** (Listeners are called one after the other, without a pause.) */
const press = (...told: PageElement[]): void => { for (const el of told) void el.fire('cancel'); };

it('one press closes only the one on top', async () => {
  const below = open('below'), above = open('above');
  press(above.el, below.el);
  await nextKey();
  expect([above.answer, below.answer]).toEqual([CANCEL, null]);
});

it('one that the browser closed all the same is opened again, once', async () => {
  const below = open('below'), above = open('above');
  press(above.el, below.el);
  below.el.open = false;
  await nextKey();
  await below.el.fire('close');
  expect([below.answer, below.el.open]).toEqual([null, true]);
  press(below.el);
  await nextKey();
  expect(below.answer).toBe(CANCEL);
});

it('two presses close two, however fast they come', async () => {
  const below = open('below'), above = open('above');
  press(above.el, below.el);
  await nextKey();
  press(below.el);
  await nextKey();
  expect([above.answer, below.answer]).toEqual([CANCEL, CANCEL]);
});

it('one asked by another dialog whether it may close waits for the answer to that', async () => {
  let question: ReturnType<typeof open> | null = null;
  const steps = open('steps', { mayClose: () => { question = open('keep it?'); return new Promise<boolean>(() => {}); } });
  press(steps.el);
  await nextKey();
  press(question!.el, steps.el);
  await nextKey();
  expect([question!.answer, steps.answer]).toEqual([CANCEL, null]);
});

it('a key that is held down is one press', async () => {
  const { el } = open('a'), stop = vi.fn();
  await el.fire('keydown', { key: 'Escape', repeat: true, preventDefault: stop });
  expect(stop).toHaveBeenCalledOnce();
  await el.fire('keydown', { key: 'Escape', repeat: false, preventDefault: stop });
  await el.fire('keydown', { key: 'a', repeat: true, preventDefault: stop });
  expect(stop).toHaveBeenCalledOnce();
});
