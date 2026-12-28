// The game's dialogs as HTML: any DialogSpec (src/engine/dialogs.ts) becomes a form in a native
// <dialog>, which keeps the focus inside and gives it back afterwards.
import type { Block, Button, DialogResult, DialogSpec, Value } from '@/engine/dialogs';
import { h, pictureEl } from './dom';
import { covered } from './view';
import { withLinks } from './web-site';

/** A bare dialog: a title, some content, buttons -> the button's id. */
export interface Shown { el: HTMLDialogElement; body: HTMLElement; result: Promise<number>; close(id: number): void }

export function openDialog(root: HTMLElement, spec: { title: string; buttons: Button[]; cancel: number | null; look?: string; /** Asked before a button, or Escape, closes it. */ mayClose?(id: number): Promise<boolean> }, content: Node[]): Shown {
  const heading = h('h2.pz-dialog-title', { id: `pz-title-${++serial}` }, spec.title);
  const body = h('div.pz-dialog-body', {}, ...content);
  const row = h('div.pz-dialog-buttons');
  const form = h('form', { method: 'dialog', novalidate: true }, spec.title ? heading : null, body, row);
  const el = h('dialog.pz-dialog', { 'aria-labelledby': spec.title ? heading.id : null }, form);
  if (spec.look) el.classList.add(spec.look);
  let settle: (id: number) => void;
  const result = new Promise<number>((r) => { settle = r; });
  let done = false;
  const close = (id: number): void => {
    if (done) return;
    done = true;
    settle(id);
    el.close();
    el.remove();
  };
  let isAsking = false;
  const leave = async (id: number): Promise<void> => {
    if (done || isAsking) return;
    isAsking = true;
    try { if (!spec.mayClose || await spec.mayClose(id)) close(id); } finally { isAsking = false; }
  };
  for (const b of spec.buttons) {
    row.append(h('button.pz-button', { type: b.primary ? 'submit' : 'button', class: `pz-button${b.primary ? ' primary' : ''}`,
      onclick: (e) => { e.preventDefault(); if (spec.mayClose) void leave(b.id); else close(b.id); } }, b.label));
  }
  // Enter in a field presses the main button: the browser clicks the submit button for us.
  form.addEventListener('submit', (e) => e.preventDefault());
  // (an Escape that is held down is one: it does not go on to the dialogs below)
  el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' && e.repeat) e.preventDefault(); });
  // A click beside the controls, or beside the dialog, leaves the focus where it is: Enter goes on working.
  el.addEventListener('mousedown', (e) => {
    if (!(e.target as Element).closest('a, button, input, textarea, select, label, summary, [tabindex], .pz-info')) e.preventDefault();
  });
  let isSpared = false;
  el.addEventListener('cancel', (e) => { e.preventDefault(); isSpared = !isNewEscape(); if (spec.cancel === null || isSpared) return; if (spec.mayClose) void leave(spec.cancel); else close(spec.cancel); });
  // (Chrome closes a dialog on a second Escape whatever the page says)
  el.addEventListener('close', () => { if (done) return; if (isSpared) { isSpared = false; el.showModal(); return; } if (spec.cancel !== null && !spec.mayClose) close(spec.cancel); else { el.showModal(); if (spec.cancel !== null) void leave(spec.cancel); } });
  root.append(el);
  el.showModal();
  const first = body.querySelector<HTMLElement>('input[type=text], textarea:not([readonly])') ?? row.querySelector<HTMLElement>('.primary') ?? row.querySelector('button');
  first?.focus();
  if (first instanceof HTMLInputElement) first.select();
  return { el, body, result, close };
}
let serial = 0;
let isAnswered = false;
/**
 * One Escape is for the dialog on top. Chrome tells those below it as well, in the same breath, when that above came without
 * a click; the next key press comes later, however fast it is.
 */
function isNewEscape(): boolean {
  if (isAnswered) return false;
  isAnswered = true;
  setTimeout(() => { isAnswered = false; });
  return true;
}

/** Keeps dialogs in the part of the page that a keyboard on the screen leaves free: phones only lay it over the page. */
export function mindKeyboard(root: HTMLElement): void {
  const seen = window.visualViewport;
  if (!seen) return;
  const look = (): void => {
    const { top, bottom, low } = covered(document.documentElement.clientHeight, seen);
    root.style.setProperty('--covered-top', `${top}px`);
    root.style.setProperty('--covered-bottom', `${bottom}px`);
    root.classList.toggle('low', low);
    const field = document.activeElement;
    if (bottom && field?.closest('.pz-dialog')) field.scrollIntoView({ block: 'nearest' });
  };
  seen.addEventListener('resize', look);
  seen.addEventListener('scroll', look);
}

export async function showDialog(root: HTMLElement, spec: DialogSpec): Promise<DialogResult> {
  const read = new Map<number, () => Value>();
  const shown = openDialog(root, spec, spec.blocks.map((b) => blockEl(b, read, (id) => shown.close(id))));
  wireNeeds(shown.body);
  const button = await shown.result;
  return { button, values: Object.fromEntries([...read].map(([id, get]) => [id, get()])) };
}

/** A check box that means nothing while another is off is greyed with it. */
function wireNeeds(body: HTMLElement): void {
  for (const box of body.querySelectorAll<HTMLInputElement>('input[data-needs]')) {
    const other = body.querySelector<HTMLInputElement>(`input[data-id="${box.dataset.needs}"]`);
    if (!other) continue;
    const sync = (): void => { box.disabled = !other.checked; };
    other.addEventListener('change', sync);
    sync();
  }
}

/** The characters a pet's name cannot have: it is also a file's name. */
const NOT_IN_NAMES = /[\\/:*?<>|"&]/g;

function blockEl(b: Block, read: Map<number, () => Value>, finish: (button: number) => void): HTMLElement {
  switch (b.type) {
    case 'text': return h('p.pz-text', {}, ...withLinks(b.text));
    case 'info': return h('section.pz-field', {}, h('span', {}, b.label), h('div.pz-info', { tabindex: 0 }, b.text));
    case 'field': {
      const input = b.lines ? h('textarea', { rows: b.lines }) : h('input', { type: 'text', maxlength: 255, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
      input.value = b.value;
      if (!b.lines) input.addEventListener('input', () => {
        const clean = input.value.replace(NOT_IN_NAMES, '');
        if (clean !== input.value) input.value = clean;
      });
      read.set(b.id, () => input.value);
      return h('label.pz-field', {}, h('span', {}, b.label), input);
    }
    case 'check': {
      const input = h('input', { type: 'checkbox', 'data-id': b.id, 'data-needs': b.needs ?? null });
      input.checked = b.value;
      read.set(b.id, () => input.checked);
      return h('label.pz-check', {}, input, h('span', {}, b.label));
    }
    case 'radio': {
      const input = h('input', { type: 'radio', name: 'pz-radio' });
      read.set(b.id, () => input.checked);
      return h('label.pz-check', {}, input, h('span', {}, b.label));
    }
    case 'once': {
      let pressed = false;
      const btn = h('button.pz-button.small', { type: 'button', onclick: () => { pressed = true; btn.disabled = true; } }, b.label);
      read.set(b.id, () => pressed);
      return h('div.pz-once', {}, btn, h('span', {}, b.note));
    }
    case 'list': {
      if (!b.choose) return h('div.pz-info.tall', { tabindex: 0 }, ...withLinks(b.options.join('\n')));
      const sel = h('select', { size: Math.min(12, Math.max(2, b.options.length)) }, ...b.options.map((o, i) => h('option', { value: i }, o)));
      sel.addEventListener('dblclick', () => { if (sel.selectedIndex >= 0) finish(1); });
      read.set(b.id, () => sel.selectedIndex);
      return h('div.pz-field', {}, sel);
    }
    case 'select': {
      const sel = h('select', {}, ...b.options.map((o, i) => h('option', { value: i }, o)));
      sel.selectedIndex = b.value;
      read.set(b.id, () => sel.selectedIndex);
      const el = h('label.pz-field', {}, h('span', {}, b.label), sel);
      if (b.previews) {
        const tile = h('div.pz-wallpaper', { 'aria-hidden': 'true' });
        const show = (): void => { tile.style.backgroundImage = `url("${b.previews![sel.selectedIndex]}")`; };
        sel.addEventListener('change', show);
        show();
        el.append(tile);
      }
      return el;
    }
    case 'group': return h('fieldset.pz-group', {}, h('legend', {}, b.label), ...b.blocks.map((q) => blockEl(q, read, finish)));
    case 'portrait': return h('div.pz-portrait', {}, b.picture ? pictureEl(b.picture) : null);
    case 'gallery': return h('ul.pz-gallery', {}, ...b.pets.map((p) => h('li', {}, h('div.pz-portrait', {}, p.picture ? pictureEl(p.picture) : null), h('span', {}, p.name))));
    case 'image': {
      if (!b.crop || !b.size) {
        const img = h('img.pz-image', { src: b.src, alt: b.alt });
        img.addEventListener('error', () => img.remove());
        return img;
      }
      // Part of a larger picture of the game's.
      const [x, y, w, k] = b.crop, [W, H] = b.size;
      const el = h('div.pz-crop', { role: 'img', 'aria-label': b.alt });
      Object.assign(el.style, { backgroundImage: `url("${b.src}")`, aspectRatio: `${w} / ${k}`, maxWidth: `${w}px`,
        backgroundSize: `${100 * W / w}% ${100 * H / k}%`, backgroundPosition: `${100 * x / (W - w)}% ${100 * y / (H - k)}%` });
      return el;
    }
  }
}
