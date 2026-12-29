// Menus: a list over the page, by mouse, finger or keyboard. A submenu takes the list's place, with
// a way back, so it works on a small screen too.
import type { MenuItem } from '@/engine/menus';
import { h, pictureEl } from './dom';

export interface MenuPlace { x: number; y: number }

/** Shows a menu -> the id picked, or null. */
export function showMenu(root: HTMLElement, items: MenuItem[], place: MenuPlace | null, label = 'Menu'): Promise<number | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog.pz-menu', { 'aria-label': label });
    const trail: { items: MenuItem[]; title: string; at: number }[] = [];
    let current = { items, title: '', at: 0 };
    let done = false;
    const end = (id: number | null): void => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      resolve(id);
    };
    const back = (): void => { const p = trail.pop(); if (p) { current = p; draw(p.at); } else end(null); };
    const rows = (): HTMLButtonElement[] => [...dlg.querySelectorAll<HTMLButtonElement>('button:not([aria-disabled=true])')];
    const pick = (it: MenuItem, i: number): void => {
      if (it.disabled) return;
      if (!it.sub) { end(it.id); return; }
      trail.push({ ...current, at: i });
      current = { items: it.sub, title: it.text, at: 0 };
      draw(0);
    };

    /** `aside`: others in the list have a little picture beside them. */
    const row = (it: MenuItem, i: number, aside: boolean): HTMLElement => {
      if (it.separator) return h('div.pz-menu-line', { role: 'separator' });
      const b = h('button.pz-menu-item', { type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemcheckbox',
        'aria-checked': it.checked === undefined ? null : String(it.checked), 'aria-disabled': it.disabled ? 'true' : null,
        'aria-haspopup': it.sub ? 'menu' : null, 'data-index': i, onclick: () => pick(it, i) });
      if (it.swatch) {
        b.classList.add('swatch');
        b.setAttribute('aria-label', `${i + 1}`);
        b.append(...it.swatch.map((c) => { const s = h('span'); s.style.background = c; return s; }));
        return b;
      }
      if (it.portrait) b.append(pictureEl(it.portrait, 'pz-menu-picture'));
      else if (it.image) b.append(h('img.pz-menu-picture', { src: it.image, alt: '', width: 16, height: 16 }));
      if (it.sex) b.classList.add(it.sex);
      if (it.runaway) b.classList.add('runaway');
      if (aside) b.append(h('span.pz-menu-icon', {}, it.icon && pictureEl(it.icon)));
      b.append(h('span.pz-menu-text', {}, it.text));
      return b;
    };
    const draw = (focus: number): void => {
      const list = h('div.pz-menu-list', { role: 'menu', 'aria-label': current.title || label }, ...current.items.map((it, i) => row(it, i, current.items.some((other) => other.icon))));
      if (current.items.some((i) => i.portrait || i.image)) list.classList.add('pictures');
      dlg.replaceChildren(...(trail.length ? [h('button.pz-menu-item.back', { type: 'button', onclick: back }, current.title)] : []), list);
      position();
      // Nothing is left beside it to tap: then it says how to leave it.
      const r = dlg.getBoundingClientRect(), room = 40;
      if (!trail.length && innerWidth - r.width < room && innerHeight - r.height < room) dlg.prepend(h('button.pz-menu-item.back.cancel', { type: 'button', onclick: () => end(null) }, 'Cancel'));
      const want = dlg.querySelector<HTMLButtonElement>(`[data-index="${focus}"]:not([aria-disabled=true])`) ?? rows().find((r) => !r.classList.contains('back')) ?? rows()[0];
      (want ?? dlg).focus();
    };
    const position = (): void => {
      if (!place) { dlg.classList.add('centred'); return; }
      const r = dlg.getBoundingClientRect(), edge = 6;
      dlg.style.left = `${Math.max(edge, Math.min(place.x, innerWidth - r.width - edge))}px`;
      dlg.style.top = `${Math.max(edge, Math.min(place.y, innerHeight - r.height - edge))}px`;
    };

    let typed = '', typedAt = 0;
    dlg.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const all = rows(), i = all.indexOf(document.activeElement as HTMLButtonElement);
      const go = (n: number): void => { e.preventDefault(); all[(n + all.length) % all.length]?.focus(); };
      if (e.key === 'ArrowDown') go(i + 1);
      else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(-1);
      else if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup')) (document.activeElement as HTMLElement).click();
      else if (e.key === 'ArrowLeft' && trail.length) back();
      else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        typed = e.timeStamp - typedAt < 700 ? typed + e.key.toLowerCase() : e.key.toLowerCase();
        typedAt = e.timeStamp;
        const from = typed.length > 1 ? i : i + 1;
        const n = all.map((_, k) => (from + k) % all.length).find((k) => all[k]!.textContent!.trim().toLowerCase().startsWith(typed));
        if (n !== undefined) go(n);
      }
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); back(); });
    // A click beside the menu closes it; the press that opened it must have come up first.
    dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) { e.preventDefault(); end(null); } });
    dlg.addEventListener('contextmenu', (e) => e.preventDefault());
    root.append(dlg);
    dlg.showModal();
    draw(0);
  });
}
