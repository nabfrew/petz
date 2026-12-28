// What can be opened on the Desktop.
import { h } from '../dom';
import { drawing, type PictureName } from './pictures';
import type { Pane, Win } from './windows';
import { CHAT, FRIEND, HOMEWORK, ME, PET_TYPED, README, RUBBISH, fill, type TextFile } from './words';
import { DRAWN, PHOTOS, SURPRISE, type Place } from './wallpapers';

export interface PetHere { name: string; isCat: boolean; /** Its middle, from 0 to 1 over the screen. */ x: number; y: number }
/** What the programs know of the Desktop. */
export interface Host {
  open(pane: Pane): Win;
  close(id: string): void;
  box(title: string, text: string | Node, picture?: PictureName, buttons?: readonly (readonly [string, (() => void)?])[]): void;
  /** All pets of the player, those that are out first. */
  readonly pets: readonly string[];
  readonly here: readonly PetHere[];
  back(): void;
  turnOff(again: boolean): void;
  emptied(): void;
  wallpaper: { choice: string; shown: string; place: Place };
  hang(choice: string, place: Place): void;
  setting<T>(key: string, fallback: T): T;
  setSetting(key: string, value: unknown): void;
}
export type Program = (d: Host) => void;

const button = (text: string, act: () => void, attrs = {}): HTMLButtonElement => h('button.dt-btn', { type: 'button', onclick: act, ...attrs }, text);
const pick = <T>(all: readonly T[]): T => all[Math.floor(Math.random() * all.length)]!;
/** Mouse: once chooses it, twice opens it. Finger or key: at once. */
export function item(text: string, picture: PictureName, open: () => void): HTMLButtonElement {
  let by = 'mouse';
  return h('button.dt-item', {
    type: 'button', onpointerdown: (e: Event) => { by = (e as PointerEvent).pointerType; }, ondblclick: () => { if (by === 'mouse') open(); },
    onclick: (e: Event) => { if (!(e as MouseEvent).detail || by !== 'mouse') open(); },
  }, drawing(picture), h('span', {}, text));
}
const shelf = (...items: HTMLElement[]): HTMLElement => h('div.dt-shelf', {}, ...items);

// ---------------------------------------------------------------- texts

/** Pets that walk over a text leave something in it, but not without end. */
const MOST_TYPED = 60;
function text(d: Host, file: TextFile): void {
  const name = fill(file.name, d.pets), area = h('textarea.dt-text', { 'aria-label': name, spellcheck: 'false', 'data-first': true }), foot = h('footer.dt-foot', {}, 'Ready');
  area.value = fill(file.text, d.pets);
  let typed = 0, key = 'g', was = '';
  d.open({
    id: `text ${file.name}`, title: `${name} - Notes`, picture: 'page', width: 34, height: 25, body: h('div.dt-fill', {}, area, foot),
    pet: (pet) => {
      if (typed >= MOST_TYPED) { foot.textContent = `${pet} has finished typing.`; return; }
      if (was !== pet || Math.random() < 0.25) key = pick([...'asdfghjkl;zxcvbnm,']);
      was = pet;
      foot.textContent = `${pet} is standing on the keyboard.`;
      area.value += key;
      area.scrollTop = area.scrollHeight;
      typed++;
    },
  });
}
export const readMe: Program = (d) => text(d, README);
export const homework: Program = (d) => {
  d.open({ id: 'homework', title: 'My Homework', picture: 'folder', width: 34, height: 21, body: h('div.dt-fill', {}, shelf(...HOMEWORK.map((f) => item(f.name, 'page', () => text(d, f)))), h('footer.dt-foot', {}, `${HOMEWORK.length} object(s), 0 finished`)) });
};

export const basket: Program = (d) => {
  const inside = h('div.dt-fill'), foot = h('footer.dt-foot');
  let left = d.setting('desktop emptied', false) ? RUBBISH.filter((f) => f.isSock) : [...RUBBISH];
  const draw = (): void => {
    foot.textContent = `${left.length} object(s)`;
    inside.replaceChildren(h('div.dt-row', {}, button('Empty Waste Basket', () => {
      if (left.length > 1) {
        left = left.filter((f) => f.isSock);
        d.setSetting('desktop emptied', true);
        d.emptied();
        draw();
        d.box('Waste Basket', fill('Everything is gone, but {pet} took the sock out again.', d.pets), 'sock');
      } else d.box('Waste Basket', fill('The sock cannot be deleted. It is being used by {pet}.', d.pets), 'sock');
    })), shelf(...left.map((f) => item(fill(f.name, d.pets), f.isSock ? 'sock' : 'page', () => text(d, f)))), foot);
  };
  draw();
  d.open({ id: 'basket', title: 'Waste Basket', picture: 'basket', width: 30, height: 20, body: inside });
};

// ---------------------------------------------------------------- the computer

export const computer: Program = (d) => {
  const full = h('div.dt-meter', { role: 'img', 'aria-label': '97 percent full' }, h('i'));
  const drive = (): void => { d.open({ id: 'drive', title: 'Hard Disk (C:)', picture: 'drive', width: 26, body: h('div.dt-pad', {}, full, h('p', {}, '97% full'),
    h('table.dt-list', {}, ...[['Pictures of Petz', '81%'], ['Dolphins', '9%'], ['Dad\'s letters', '6%'], ['Homework', '1%']].map(([a, b]) => h('tr', {}, h('td', {}, a!), h('td', {}, b!)))),
    button('Make room', () => d.box('Hard Disk (C:)', fill('The computer suggests to delete the homework.\n\n{pet} agrees.', d.pets), 'note', [['Delete it'], ['Do it first']])))}); };
  d.open({ id: 'computer', title: 'This Computer', picture: 'computer', width: 30, height: 17, body: shelf(
    item('Floppy Disk (A:)', 'floppy', () => d.box('Floppy Disk (A:)', fill('There is no disk in the drive.\n\nThere is a dog biscuit in the drive.', d.pets), 'oops', [['Try again', () => d.box('Floppy Disk (A:)', 'Now there is half a dog biscuit in the drive.', 'oops')], ['Cancel']])),
    item('Hard Disk (C:)', 'drive', drive),
    item('Petz (D:)', 'disc', () => petz(d)),
    item('Phone Line', 'phone', () => dial(d)),
    item('Display', 'monitor', () => display(d))) });
};
export const petz: Program = (d) => {
  const { here } = d;
  d.box('Petz', here.length ? `${here.map((p) => p.name).join(' and ')} ${here.length > 1 ? 'are' : 'is'} out here already. Go home to your playscenes?` : 'Your Petz are in the carrying case: open its door to let them out onto the Desktop. Or go home to your playscenes?', 'paw', [['Go home', () => d.back()], ['Stay here']]);
};

/** The box that says how far it has come. */
export const dial: Program = (d) => {
  const says = ['Dialling...', 'Dee-dah-dee-dah-dee-dee-dah', 'Bzzzzz... krrrrrrr...', 'Bee-doo-bee-doo', 'Kshhhhhhhhhh', 'Checking name and password...', 'Almost there...'], line = h('p', { role: 'status' }), fills = h('i'), log = h('pre.dt-log');
  let n = 0;
  const next = (): void => {
    if (n < says.length) { line.textContent = says[n]!; log.textContent += `${says[n]}\n`; fills.style.width = `${(n + 1) / says.length * 96}%`; n++; return; }
    clearInterval(timer);
    d.close('dial');
    d.box('Phone Line', pick(['The connection was lost.\n\nReason: Grandma is calling.', 'The connection was lost.\n\nReason: somebody upstairs picked up the phone. "Hello? Hello? Why is it screaming?"', fill('The connection was lost.\n\nReason: {pet} is lying on the cable.', d.pets)]), 'phone', [['Dial again', () => dial(d)], ['Give up']]);
  };
  const timer = setInterval(next, 1300);
  d.open({ id: 'dial', title: 'Connecting...', picture: 'phone', width: 24, isBox: true, closed: () => clearInterval(timer), body: h('div.dt-pad', {}, line, h('div.dt-meter', {}, fills), log, h('div.dt-row.end', {}, button('Cancel', () => d.close('dial'), { 'data-first': true }))) });
  next();
};
export const outside: Program = (d) => {
  d.box('Outside', 'Outside cannot be started.\n\nIt needs: shoes, a coat, and permission.', 'oops', [['Try again', () => d.box('Outside', fill('It is raining Outside. Try again tomorrow, or go to the Beach with {pet}: it is in the Go To menu.', d.pets), 'door')], ['Stay in']]);
};

// ---------------------------------------------------------------- the friend

export const chat: Program = (d) => {
  const log = h('div.dt-chat', { role: 'log', 'aria-live': 'polite' }), answers = h('div.dt-answers'), timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, act: () => void): void => { const t = setTimeout(() => { timers.delete(t); act(); }, ms); timers.add(t); };
  const say = (who: string, what: string): void => { log.append(h('p', {}, h('b', { class: who === ME ? 'me' : '' }, `${who}: `), fill(what, d.pets))); log.scrollTop = log.scrollHeight; };
  const typing = h('p.dt-typing', {}, `${FRIEND} is typing...`);
  let typed = 0, talks = true;
  const go = (to: string): void => {
    const { says, answers: next } = CHAT[to]!;
    talks = true;
    answers.replaceChildren(typing);
    says.forEach((s, i) => later(900 + i * 1400, () => {
      say(FRIEND, s);
      if (i < says.length - 1) return;
      talks = false;
      answers.replaceChildren(...next.length ? next.map(([what, leads]) => button(fill(what, d.pets), () => { say(ME, what); go(leads); })) : [h('p.dt-typing', {}, `${FRIEND} has signed off.`), button('Close', () => d.close('chat'))]);
    }));
  };
  d.open({
    id: 'chat', title: `Chat with ${FRIEND}`, picture: 'chat', width: 27, height: 26, body: h('div.dt-fill', {}, log, answers), closed: () => timers.forEach(clearTimeout),
    pet: (pet) => {
      if (talks || typed >= PET_TYPED.says.length || !answers.querySelector('button') || Math.random() > 0.12) return;
      const n = typed++, names = [pet, ...d.pets.filter((p) => p !== pet)];
      say(ME, PET_TYPED.sent[n]!);
      later(1500, () => { log.append(h('p', {}, h('b', {}, `${FRIEND}: `), fill(PET_TYPED.says[n]!, names))); log.scrollTop = log.scrollHeight; });
    },
  });
  go('start');
};

// ---------------------------------------------------------------- bones

/** How many squares from (x, y) to the bone, going straight or across. */
export const stepsTo = (x: number, y: number, bone: readonly [number, number]): number => Math.max(Math.abs(x - bone[0]), Math.abs(y - bone[1]));
const LAWN_W = 8, LAWN_H = 7;
export const bones: Program = (d) => {
  const lawn = h('div.dt-lawn'), says = h('p', { role: 'status' });
  const again = (): void => {
    const bone = [Math.floor(Math.random() * LAWN_W), Math.floor(Math.random() * LAWN_H)] as const;
    let digs = 0, found = false;
    const best = d.setting<number>('desktop bones', 0);
    says.textContent = `Dig! A number says how many squares away the bone is.${best ? ` Best: ${best}.` : ''}`;
    lawn.replaceChildren(...Array.from({ length: LAWN_W * LAWN_H }, (_, i) => {
      const x = i % LAWN_W, y = Math.floor(i / LAWN_W), b = button('', () => {
        if (found || b.classList.contains('dug')) return;
        const far = stepsTo(x, y, bone);
        digs++;
        b.classList.add('dug');
        if (far) { b.textContent = String(far); b.setAttribute('aria-label', `${far} away`); return; }
        found = true;
        b.append(drawing('bone'));
        b.setAttribute('aria-label', 'The bone');
        if (!best || digs < best) d.setSetting('desktop bones', digs);
        says.textContent = fill(digs === 1 ? 'At the first dig! {pet} is amazed.' : digs < 5 ? `${digs} digs! You have a good nose.` : `${digs} digs. {pet} would have smelled it.`, d.pets);
      }, { 'aria-label': `Row ${y + 1}, ${x + 1}` });
      return b;
    }));
  };
  again();
  d.open({ id: 'bones', title: 'Bone Finder', picture: 'bone', width: 24, body: h('div.dt-pad', {}, says, lawn, h('div.dt-row.end', {}, button('New bone', again))) });
};

// ---------------------------------------------------------------- the task bar's

export const where = (p: PetHere): string => {
  const across = p.x < 1 / 3 ? 'left' : p.x > 2 / 3 ? 'right' : '', down = p.y < 1 / 3 ? 'top' : p.y > 2 / 3 ? 'bottom' : '';
  return p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 ? 'Just behind the edge of the screen' : `On the Desktop, ${across || down ? `at the ${[down, across].filter(Boolean).join(' ')}` : 'in the middle'}`;
};
export const find: Program = (d) => {
  const name = h('input', { type: 'text', 'aria-label': 'What to look for', 'data-first': true, maxlength: '40', autocomplete: 'off' }), list = h('table.dt-list', { 'aria-live': 'polite' });
  const look = (): void => {
    const all: [string, string][] = [...d.pets.map((p): [string, string] => { const h = d.here.find((q) => q.name === p); return [p, h ? where(h) : 'In the carrying case']; }),
      ...HOMEWORK.map((f): [string, string] => [fill(f.name, d.pets), 'My Homework']), ['Bone', 'Bone Finder. No more will be said.'], ['Sock (left)', 'Waste Basket'], ['Sock (right)', 'Not found. It is never found.'], ['Dad\'s glasses', 'On Dad\'s head']];
    const found = all.filter(([n]) => n.toLowerCase().includes(name.value.trim().toLowerCase()));
    list.replaceChildren(...found.length ? found.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))) : [h('tr', {}, h('td', {}, 'Nothing found. Have you looked under the sofa?'))]);
  };
  const form = h('form.dt-row', { onsubmit: (e: Event) => { e.preventDefault(); look(); } }, name, h('button.dt-btn', { type: 'submit' }, 'Find Now'));
  d.open({ id: 'find', title: 'Find: Files or Petz', picture: 'find', width: 30, body: h('div.dt-pad', {}, form, list) });
  look();
};
export const run: Program = (d) => {
  const line = h('input', { type: 'text', 'aria-label': 'Open', 'data-first': true, maxlength: '60', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const go = (): void => {
    const what = line.value.trim().toLowerCase().replace(/\.exe$/, '');
    if (!what) return;
    d.close('run');
    const program = ({ petz: petz, paint: paint, drawing: paint, notes: readMe, readme: readMe, chat, bones, bone: bones, find, outside, homework, display, computer, phone: dial, internet: dial } as Record<string, Program | undefined>)[what];
    if (program) { program(d); return; }
    const pet = d.pets.find((p) => p.toLowerCase() === what);
    d.box('Run', pet ? `${pet} is running already. Mostly in circles.` : what === 'sit' || what === 'stay' ? fill('{pet} heard that, and will think about it.', d.pets) : what === 'treat' || what === 'walkies' ? 'Shh! Do not type that word so loud.'
      : what === 'cat' || what === 'dog' ? 'You do not run a pet. A pet runs you.' : fill(`Cannot find "${line.value.trim()}".\n\n{pet} may have buried it.`, d.pets), pet ? 'paw' : 'oops');
  };
  d.open({ id: 'run', title: 'Run', picture: 'run', width: 25, isBox: true, body: h('form.dt-pad', { onsubmit: (e: Event) => { e.preventDefault(); go(); } }, h('p', {}, 'Type the name of a program, and it will be opened. Or a word, and see.'), line, h('div.dt-row.end', {}, h('button.dt-btn', { type: 'submit' }, 'OK'), button('Cancel', () => d.close('run')))) });
};
/** (Near enough.) */
const isHoliday = (d: Date): boolean => { const day = (d.getMonth() + 1) * 100 + d.getDate(); return day >= 1222 || day <= 103 || day >= 715 && day <= 831; };
export const calendar: Program = (d) => {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), 1), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), before = (first.getDay() + 6) % 7;
  const cells = [...Array<string>(before).fill(''), ...Array.from({ length: days }, (_, i) => String(i + 1))], rows: string[][] = [];
  while (cells.length) rows.push(Array.from({ length: 7 }, () => cells.shift() ?? ''));
  d.open({ id: 'calendar', title: 'Calendar', picture: 'page', width: 21, body: h('div.dt-pad', {}, h('h2', {}, now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })),
    h('table.dt-month', {}, h('tr', {}, ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((t) => h('th', {}, t))), ...rows.map((r) => h('tr', {}, ...r.map((t) => h('td', { class: t === String(now.getDate()) ? 'now' : '', 'aria-current': t === String(now.getDate()) ? 'date' : null }, t))))),
    h('p', {}, fill([0, 6].includes(now.getDay()) || isHoliday(now) ? 'Today: no school! Play with {pet}. Then play with {other}.' : 'Today: school. Homework. Play with {pet} (important).', d.pets))) });
};
export const shutDown: Program = (d) => {
  const kinds = [['off', 'Shut down'], ['again', 'Restart'], ['petz', 'Go back to the game']] as const;
  const form = h('form.dt-pad', { onsubmit: (e: Event) => { e.preventDefault(); const what = new FormData(form).get('what'); d.close('off'); if (what === 'petz') d.back(); else d.turnOff(what === 'again'); } }, h('p', {}, 'What should the computer do?'),
    ...kinds.map(([value, label], i) => h('label.dt-radio', {}, h('input', { type: 'radio', name: 'what', value, checked: i === 2, 'data-first': i === 2 }), label)), h('div.dt-row.end', {}, h('button.dt-btn', { type: 'submit' }, 'OK'), button('Cancel', () => d.close('off'))));
  d.open({ id: 'off', title: 'Shut Down', picture: 'off', width: 22, isBox: true, body: form });
};

// ---------------------------------------------------------------- what is behind it all

export const display: Program = (d) => {
  const { choice, place } = d.wallpaper, credit = h('p.dt-credit', { 'aria-live': 'polite' });
  const list = h('select', { size: '8', 'aria-label': 'Wallpaper', 'data-first': true }, h('option', { value: SURPRISE }, '(A surprise every time)'), ...[...DRAWN, ...PHOTOS].map((p) => h('option', { value: p.id }, p.name)));
  const places = h('select', { 'aria-label': 'Where' }, ...([['centre', 'Centre'], ['tile', 'Tile'], ['stretch', 'Stretch']] as const).map(([v, t]) => h('option', { value: v }, t)));
  list.value = choice;
  places.value = place;
  const show = (): void => {
    d.hang(list.value, places.value as Place);
    const photo = PHOTOS.find((p) => p.id === d.wallpaper.shown);
    places.disabled = !photo;
    credit.replaceChildren(...photo ? [`Photo: ${photo.by} (${photo.terms}), from `, h('a', { href: photo.page, target: '_blank', rel: 'noopener noreferrer' }, 'Wikimedia Commons'), '.'] : ['Drawn for this Desktop.']);
  };
  list.addEventListener('change', show);
  places.addEventListener('change', show);
  d.open({ id: 'display', title: 'Display Properties', picture: 'monitor', width: 25, body: h('div.dt-pad', {}, h('p', {}, 'Wallpaper'), list, h('label.dt-row', {}, 'Where: ', places), credit,
    h('div.dt-row.end', {}, button('OK', () => d.close('display')), button('Cancel', () => { d.hang(choice, place); d.close('display'); }))) });
  if (choice !== SURPRISE) show(); else { const p = PHOTOS.find((q) => q.id === d.wallpaper.shown); if (p) credit.replaceChildren(`Now: ${p.name}. Photo: ${p.by} (${p.terms}), from `, h('a', { href: p.page, target: '_blank', rel: 'noopener noreferrer' }, 'Wikimedia Commons'), '.'); }
};

// ---------------------------------------------------------------- drawing

const COLOURS = ['#000000', '#7d7d7d', '#ffffff', '#c81e1e', '#ff8a1e', '#ffd91e', '#2f9e3a', '#1f7fd6', '#1d2f8f', '#8a3fb0', '#ff8ac0', '#8a5a2c'];
const NAMES = ['black', 'grey', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'dark blue', 'purple', 'pink', 'brown'];
const PIC_W = 400, PIC_H = 260;
/** What was drawn, until the page is closed. */
let kept: HTMLCanvasElement | null = null;
export const paint: Program = (d) => {
  const canvas = kept ?? h('canvas.dt-canvas', { width: PIC_W, height: PIC_H, role: 'img', 'aria-label': 'The drawing' }), g = canvas.getContext('2d')!, foot = h('footer.dt-foot', {}, 'For Mum');
  const clear = (): void => { g.fillStyle = '#fff'; g.fillRect(0, 0, PIC_W, PIC_H); };
  if (!kept) { clear(); firstDrawing(g); }
  kept = canvas;
  let colour = COLOURS[7]!, wide = 5, last: [number, number] | null = null, trod: [number, number] | null = null;
  const at = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * PIC_W / r.width, (e.clientY - r.top) * PIC_H / r.height]; };
  const line = (to: [number, number]): void => { g.strokeStyle = colour; g.lineWidth = wide; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(...last ?? to); g.lineTo(to[0] + 0.01, to[1]); g.stroke(); last = to; };
  canvas.onpointerdown = (e) => { if (e.button) return; try { canvas.setPointerCapture(e.pointerId); } catch { /* gone */ } last = null; line(at(e)); };
  canvas.onpointermove = (e) => { if (last) for (const p of e.getCoalescedEvents?.() ?? [e]) line(at(p)); };
  canvas.onpointerup = canvas.onpointercancel = () => { last = null; };
  const swatches = COLOURS.map((c, i) => { const b = h('button', { type: 'button', class: 'dt-swatch', style: `background:${c}`, 'aria-label': NAMES[i]!, title: NAMES[i]!, 'aria-pressed': String(c === colour), onclick: () => { colour = c; swatches.forEach((s) => s.setAttribute('aria-pressed', String(s === b))); } }); return b; });
  const pens = ([['Thin', 2], ['Thick', 5], ['Very thick', 14]] as const).map(([name, w]) => { const b: HTMLButtonElement = button(name, () => { wide = w; pens.forEach((s) => s.setAttribute('aria-pressed', String(s === b))); }, { 'aria-pressed': String(w === wide) }); return b; });
  d.open({
    id: 'paint', title: 'My Drawings', picture: 'paint', width: 36, body: h('div.dt-fill', {}, h('div.dt-row', {}, ...pens, button('New page', clear)), h('div.dt-paper-area', {}, canvas), h('div.dt-row.tight', {}, ...swatches), foot),
    // they have been in the garden
    pet: (pet) => {
      const p = d.here.find((q) => q.name === pet), r = canvas.getBoundingClientRect(), s = canvas.closest('.dt-desk')!.getBoundingClientRect();
      if (!p) return;
      const x = (s.left + p.x * s.width - r.left) * PIC_W / r.width, y = (s.top + p.y * s.height - r.top) * PIC_H / r.height + 20;
      if (x < 0 || y < 0 || x > PIC_W || y > PIC_H || trod && Math.hypot(x - trod[0], y - trod[1]) < 26) return;
      print(g, x, y, trod ? Math.atan2(y - trod[1], x - trod[0]) + Math.PI / 2 : 0);
      trod = [x, y];
      foot.textContent = `${pet} is helping. Those paws were in the garden.`;
    },
  });
};
function print(g: CanvasRenderingContext2D, x: number, y: number, turn: number): void {
  g.save();
  g.translate(x, y); g.rotate(turn);
  g.fillStyle = '#7a5230cc';
  g.beginPath();
  g.ellipse(0, 4, 6.5, 5, 0, 0, 7);
  for (const [dx, dy] of [[-7.5, -2.5], [-2.8, -7], [2.8, -7], [7.5, -2.5]] as const) { g.moveTo(dx + 2.6, dy); g.arc(dx, dy, 2.6, 0, 7); }
  g.fill();
  g.restore();
}
/** A house, a sun, somebody, and a pet that is larger than the house. */
function firstDrawing(g: CanvasRenderingContext2D): void {
  const stroke = (c: string, w: number, ...lines: readonly (readonly number[])[]): void => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; for (const l of lines) { g.beginPath(); for (let i = 0; i < l.length; i += 2) g.lineTo(l[i]!, l[i + 1]!); g.stroke(); } };
  const ring = (c: string, w: number, x: number, y: number, r: number, fill?: string): void => { g.beginPath(); g.arc(x, y, r, 0, 7); if (fill) { g.fillStyle = fill; g.fill(); } g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  stroke('#2f9e3a', 6, [4, 232, 60, 226, 130, 234, 210, 227, 300, 235, 396, 228]);
  ring('#ff8a1e', 3, 352, 44, 22, '#ffd91e');
  stroke('#ffd91e', 4, [352, 12, 352, 4], [322, 44, 312, 45], [330, 66, 322, 74], [374, 66, 383, 75], [352, 76, 353, 86], [330, 22, 322, 14]);
  stroke('#c81e1e', 4, [30, 150, 74, 104, 120, 148], [30, 150, 32, 228], [120, 148, 118, 228], [30, 150, 120, 148]);
  stroke('#1f7fd6', 3, [44, 164, 62, 164, 62, 182, 44, 182, 44, 164], [53, 164, 53, 182]);
  stroke('#8a5a2c', 4, [82, 228, 82, 186, 104, 186, 104, 228]);
  stroke('#7d7d7d', 3, [98, 112, 98, 92, 108, 92, 108, 128]);
  ring('#000000', 3, 160, 158, 13, '#ffd9b8');
  stroke('#8a3fb0', 5, [160, 172, 160, 204], [160, 182, 144, 194], [160, 182, 186, 176]);
  stroke('#000000', 3, [160, 204, 150, 228], [160, 204, 170, 228], [154, 162, 160, 166, 167, 161]);
  g.fillStyle = '#ff8a1e';
  g.beginPath(); g.ellipse(262, 172, 56, 34, 0, 0, 7); g.fill();
  ring('#8a5a2c', 3, 222, 128, 25, '#ff8a1e');
  stroke('#8a5a2c', 4, [204, 110, 198, 88, 216, 104], [230, 104, 246, 88, 243, 112], [228, 200, 226, 230], [246, 204, 246, 230], [284, 202, 286, 230], [302, 196, 306, 230], [316, 164, 344, 138, 338, 118]);
  stroke('#000000', 4, [214, 122, 214, 124], [230, 122, 230, 124]);
  stroke('#000000', 2, [214, 136, 222, 141, 230, 136], [206, 132, 186, 128], [206, 136, 187, 138], [238, 132, 258, 128], [238, 136, 257, 138]);
  g.fillStyle = '#c81e1e'; g.font = '16px "Comic Sans MS", "Chalkboard SE", cursive';
  g.fillText('my best frend', 168, 60);
}
