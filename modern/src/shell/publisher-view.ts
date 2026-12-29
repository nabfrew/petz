// The Petz Publisher (Web menu): makes a web page about the player's Petz from a template, in steps. In the original it is a
// program of its own; its words are here where they still fit. The page comes out as a ZIP file: nothing is sent anywhere.
import { Draft, isName, newName, readDraft, type Answer } from '@/core/publisher/draft';
import { finishPage, fullAddress, withPetzLinks } from '@/core/publisher/page';
import { folderOf, type Group, type Question } from '@/core/publisher/template';
import type { PetToPublish, Session } from '@/engine/session';
import { NoRoomError, type PublisherFolder } from '@/platform/storage';
import { openDialog } from './dialog-view';
import { h, pictureEl } from './dom';
import { BadPicture, lookAt, pageFiles, withLivePet, zipOf, type Form, type Page } from './publisher-files';
import { choosePublisherPicture } from './publisher-pictures';
import { PublisherShelf, type TemplateChoice } from './publisher-shelf';
import { PETZ } from './web-site';

const OK = 1, CANCEL = 2, BACK = 3, PREVIEW = 4, NO = 5, ABOUT = 6;
const TITLE = 'Petz Publisher';
/** The original has it in the Help menu of its window. */
const ABOUT_IT = 'About Publisher...';
const NO_TEMPLATES = 'The Petz Publisher was not able to find any website templates.';
const BAD_NAME = 'Invalid filename. The filename specified is either too long, or contains special characters: / \\ : * ? " < > |';
const LIVE = 'With a live pet';
/** In the templates' first words. Today a page needs none, and the last step says when it does. */
const OF_1999 = /\s+using the Petz Player\s+Plugin(?=\.)/;

/** How wide a page is for a phone when it says nothing of phones, as these do: all of it is made smaller until it fits. */
const PHONES_PAGE = 980;
function asOnPhones(frame: HTMLElement, { clientWidth, clientHeight }: HTMLElement): void {
  const scale = clientWidth / PHONES_PAGE;
  Object.assign(frame.style, { width: `${PHONES_PAGE}px`, height: `${clientHeight / scale}px`, transform: `scale(${scale})`, transformOrigin: '0 0' });
}

export interface PublisherNeeds {
  readonly session: Session;
  readonly folder: PublisherFolder;
  readonly photos: ReadonlyMap<string, Uint8Array>;
  download(name: string, file: Blob): void;
}

export async function showPublisher(root: HTMLElement, needs: PublisherNeeds): Promise<void> {
  const publisher = new Publisher(root, needs, await PublisherShelf.open(needs.folder, needs.session.petsToPublish().map((p) => p.name)), await needs.folder.open());
  await publisher.run();
}

class Publisher {
  constructor(private readonly root: HTMLElement, private readonly needs: PublisherNeeds, private readonly shelf: PublisherShelf, /** By their names. */ private readonly pages: Map<string, string>) {}

  async run(): Promise<void> {
    if (!this.shelf.templates.length) { await this.tell(NO_TEMPLATES); return; }
    for (let next = await this.welcome(); next !== null; next = await this.welcome()) {
      try {
        if (next !== '') { await this.open(next); continue; }
        const chosen = await this.chooseTemplate();
        if (chosen) await this.steps(new Draft(await this.shelf.template(chosen.path), chosen.name), chosen.name);
      } catch (e) {
        console.error(e);
        await this.tell('The Petz Publisher encountered an error, and could not go on with this page.');
      }
    }
  }

  private async tell(text: string): Promise<void> { await openDialog(this.root, { title: TITLE, cancel: OK, buttons: [{ id: OK, label: 'OK', primary: true }] }, [h('p.pz-text', {}, text)]).result; }
  private async ask(text: string): Promise<boolean> {
    return await openDialog(this.root, { title: TITLE, cancel: NO, buttons: [{ id: OK, label: 'Yes', primary: true }, { id: NO, label: 'No' }] }, [h('p.pz-text', {}, text)]).result === OK;
  }
  private taken(name: string): string | null { return [...this.pages.keys()].find((n) => n.toLowerCase() === name.toLowerCase()) ?? null; }

  // ---------------------------------------------------------------- the beginning

  /** '' for a new page, the name of an earlier one, or null: that is all. */
  private async welcome(): Promise<string | null> {
    let chosen: string | null = null;
    const list = h('ul.pz-publisher-pages'), said = h('p.pz-text', { role: 'status' }), earlier = h('section.pz-field', {}, h('span', {}, 'Your web pages'), list);
    const small = (words: string, about: string, act: () => void): HTMLElement => h('button.pz-button.small', { type: 'button', 'aria-label': `${words} ${about}`, onclick: act }, words);
    const draw = (): void => {
      const names = [...this.pages.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
      earlier.hidden = !names.length;
      list.replaceChildren(...names.map((name) => h('li', {}, h('b', {}, name), h('span', {}, small('Open', name, () => { chosen = name; shown.close(OK); }),
        small('Rename', name, () => void this.rename(name).then((to) => { said.textContent = to ? `"${name}" is "${to}" now.` : ''; if (to) again(`Rename ${to}`); })),
        small('Delete', name, () => void this.remove(name).then((gone) => { said.textContent = gone ? `"${name}" is deleted.` : ''; if (gone) again(); }))))));
    };
    /** (The button that was pressed is gone with the old list: whoever uses the keyboard goes on from a new one.) */
    const again = (about?: string): void => {
      draw();
      const buttons = [...shown.el.querySelectorAll('button')];
      (buttons.find((b) => b.getAttribute('aria-label') === about) ?? buttons[0])?.focus();
    };
    draw();
    const about = await this.shelf.about().catch(() => null), mayClose = async (id: number): Promise<boolean> => { if (id === ABOUT) await this.about(about!); return id !== ABOUT; };
    const shown = openDialog(this.root, { title: TITLE, look: 'wide', cancel: CANCEL, mayClose, buttons: [{ id: CANCEL, label: 'Exit' }, ...(about ? [{ id: ABOUT, label: ABOUT_IT }] : []), { id: OK, label: 'Create a new web page', primary: true }] }, [
      h('p.pz-text', {}, 'Make a web page about your Petz: choose a template, answer its questions, and you get a ZIP file with the finished page. Nothing is put on the internet by the game.'), earlier, said]);
    return await shown.result === OK ? chosen ?? '' : null;
  }

  private async about({ title, lines }: { readonly title: string; readonly lines: readonly string[] }): Promise<void> {
    await openDialog(this.root, { title, cancel: OK, buttons: [{ id: OK, label: 'OK', primary: true }] }, lines.map((line) => h('p.pz-text', {}, line))).result;
  }

  private async rename(name: string): Promise<string | null> {
    const to = await this.askName('Rename Web Page', name, (n) => (n.toLowerCase() !== name.toLowerCase() && this.taken(n) !== null ? 'Cannot rename website, file already exists.' : null));
    if (to === null || to === name) return null;
    const page = this.pages.get(name)!;
    if (!await this.kept(() => this.needs.folder.rename(name, to, page))) return null;
    this.pages.delete(name);
    this.pages.set(to, page);
    return to;
  }
  private async remove(name: string): Promise<boolean> {
    if (!await this.ask(`Are you sure you want to delete the following website files? ${name}`)) return false;
    if (!await this.kept(() => this.needs.folder.remove([name]))) return false;
    return this.pages.delete(name);
  }
  private async askName(title: string, now: string, wrong: (name: string) => string | null): Promise<string | null> {
    const field = h('input', { type: 'text', value: now, maxlength: 200 }), said = h('p.pz-text.pz-wrong', { role: 'alert' });
    const mayClose = (id: number): Promise<boolean> => {
      const name = field.value.trim();
      said.textContent = id === CANCEL ? '' : name === '' ? 'You cannot rename this file to an empty filename.' : !isName(name) ? BAD_NAME : wrong(name) ?? '';
      return Promise.resolve(!said.textContent);
    };
    const shown = openDialog(this.root, { title, cancel: CANCEL, mayClose, buttons: [{ id: CANCEL, label: 'Cancel' }, { id: OK, label: 'OK', primary: true }] }, [h('label.pz-field', {}, h('span', {}, 'Name'), field), said]);
    return await shown.result === OK ? field.value.trim() : null;
  }

  /** Whether it was written down. */
  private async kept(write: () => Promise<void>): Promise<boolean> {
    try { await write(); return true; } catch (e) {
      if (!(e instanceof NoRoomError)) console.error(e);
      await this.tell(e instanceof NoRoomError ? 'It could not be saved: there is no room left in this browser.' : 'It could not be saved.');
      return false;
    }
  }
  private async keep(name: string, draft: Draft): Promise<boolean> {
    const page = JSON.stringify(draft.keep());
    if (!await this.kept(() => this.needs.folder.keep(name, page))) return false;
    this.pages.set(name, page);
    return true;
  }

  private async open(name: string): Promise<void> {
    const kept = readDraft(this.pages.get(name)!);
    if (!kept || !this.shelf.exists(kept.template)) { await this.tell(`Could not read "${name}".`); return; }
    const draft = new Draft(await this.shelf.template(kept.template), name, kept);
    // (a pet that is not there any more, or has another name now, is to be picked again)
    for (const q of draft.questions) if (q.kind === 'pet' && !this.shelf.pets.includes(String(draft.answer(q)))) draft.give(q, null);
    await this.steps(draft, name);
  }

  // ---------------------------------------------------------------- the templates

  private async chooseTemplate(): Promise<{ readonly path: string; readonly name: string } | null> {
    const { templates } = this.shelf, name = h('input', { type: 'text', maxlength: 200 }), said = h('p.pz-text.pz-wrong', { role: 'alert' });
    let chosen: TemplateChoice = templates[0]!, isTyped = false;
    const pick = (t: TemplateChoice): void => { chosen = t; if (!isTyped) name.value = newName(t.path, this.pages.keys()); };
    name.addEventListener('input', () => { isTyped = name.value !== ''; });
    const card = (t: TemplateChoice): HTMLElement => {
      const radio = h('input', { type: 'radio', name: 'pz-template', checked: t === chosen, onchange: () => pick(t) });
      return h('label.pz-template', {}, radio, h('img', { src: this.shelf.urlHere(t.picture), alt: '', loading: 'lazy' }), h('span', {}, t.name));
    };
    const group = (title: string, isLive: boolean): HTMLElement => h('section.pz-field', { role: 'radiogroup', 'aria-label': title }, h('span', {}, title), h('div.pz-templates', {}, ...templates.filter((t) => t.isLive === isLive).map(card)));
    pick(chosen);
    const mayClose = async (id: number): Promise<boolean> => {
      said.textContent = '';
      if (id === PREVIEW) { await this.sample(chosen, said); return false; }
      if (id !== OK) return true;
      const wanted = name.value.trim();
      if (!wanted) said.textContent = 'Please enter a name for your new web page.';
      else if (!isName(wanted)) said.textContent = BAD_NAME;
      else { const there = this.taken(wanted); return there === null || this.ask(`"${there}" already exists. Replace the existing web page?`); }
      name.focus();
      return false;
    };
    const shown = openDialog(this.root, { title: 'Choose a Template', look: 'publisher', cancel: CANCEL, mayClose,
      buttons: [{ id: CANCEL, label: 'Back' }, { id: PREVIEW, label: 'See a sample page' }, { id: OK, label: 'Next', primary: true }] },
    [group('With pictures', false), group(LIVE, true), h('p.pz-text', {}, 'On a page with a live pet the pet itself walks about and can be played with, in any browser of today. The last step also offers the original format of 1999.'),
      h('label.pz-field', {}, h('span', {}, 'A name for your new web page'), name), said]);
    // (what the list begins with, not the field at its end)
    shown.body.scrollTop = 0;
    shown.body.querySelector<HTMLElement>('input:checked')?.focus({ preventScroll: true });
    if (await shown.result !== OK) return null;
    const wanted = name.value.trim();
    return { path: chosen.path, name: this.taken(wanted) ?? wanted };
  }

  /** The finished page that comes with a template, with its pet. */
  private async sample(t: TemplateChoice, said: HTMLElement): Promise<void> {
    said.textContent = 'The sample page is being fetched...';
    try {
      const { shelf, needs: { session } } = this, folder = folderOf(t.sample), files = new Map<string, Uint8Array>();
      let html = new TextDecoder('windows-1252').decode(await shelf.bytes(t.sample));
      // (most pictures are the template's, "../images/..."; some that these pages name never were on the CD)
      const refers = /\s(?:src|background)\s*=\s*"([^"]*)"/gi, there = (name: string): string => new URL(name, `http://x/${folder}/`).pathname.slice(1);
      for (const [, name] of html.matchAll(refers)) if (!/\.ply$/i.test(name!) && !files.has(name!) && shelf.exists(there(name!))) files.set(name!, await shelf.bytes(there(name!)));
      html = html.replace(/<img\s[^>]*?src\s*=\s*"([^"]*)"[^>]*>/gi, (all, name: string) => (files.has(name) ? all : ''));
      const ply = /<EMBED\s+src="([^"]*\.ply)"/i.exec(html)?.[1], its = ply && shelf.exists(`${folder}/${ply}`) ? session.readPly(await shelf.bytes(`${folder}/${ply}`)) : null;
      if (its) html = await withLivePet(html, { ...its, pace: session.pace }, files);
      // (of the other sites that it names none is known to be kept anywhere: their names stay, without a way there)
      html = withPetzLinks(html, PETZ.page).replace(/<a\s[^>]*href\s*=\s*"(?:mailto:|http:\/\/(?!web\.archive\.org))[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, '$1');
      files.set('index.html', new TextEncoder().encode(html.replace(/[^\x00-\x7f]/gu, (c) => `&#${c.codePointAt(0)};`)));
      said.textContent = '';
      await this.look({ name: 'index.html', files }, `${t.name}: a sample page`);
    } catch (e) { console.error(e); said.textContent = 'The sample page could not be shown.'; }
  }

  private async look(page: Page, title: string): Promise<void> {
    const { url, letGo } = lookAt(page), frame = h('iframe', { src: url, title }), box = h('div.pz-publisher-frame', {}, frame);
    const isPhone = matchMedia('(pointer: coarse)').matches && innerWidth < PHONES_PAGE, seen = isPhone ? new ResizeObserver(() => asOnPhones(frame, box)) : null;
    seen?.observe(box);
    await openDialog(this.root, { title, look: 'publisher-page', cancel: OK, buttons: [{ id: OK, label: 'Close', primary: true }] }, [box]).result;
    seen?.disconnect();
    letGo();
  }

  // ---------------------------------------------------------------- the steps

  private async steps(draft: Draft, name: string): Promise<void> {
    const { root } = this, { template } = draft, last = template.pages.length, asOpened = JSON.stringify(draft.keep());
    const title = this.shelf.templates.find((t) => t.path === template.path)?.name ?? name;
    let step = 0, form: Form = 'today', done: Page | null = null;
    const hasChanged = (): boolean => JSON.stringify(draft.keep()) !== asOpened;
    const progress = h('progress', { max: last + 1, 'aria-hidden': 'true' }), where = h('p.pz-publisher-where', { tabindex: -1 }), page = h('div.pz-publisher-step'), said = h('p.pz-text.pz-wrong', { role: 'alert' });
    // (a new step begins with the focus there, for who is read to: Enter goes on as anywhere)
    where.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (!e.repeat) buttons.get(OK)?.click(); });
    const say = (text: string): void => { said.textContent = text; if (text) said.scrollIntoView({ block: 'nearest' }); };
    let view = new StepView(this.root, this.needs, this.shelf, draft, say);

    const draw = (): void => {
      view.letGo();
      view = new StepView(root, this.needs, this.shelf, draft, say);
      say('');
      where.textContent = `Step ${step + 1} of ${last + 1}`;
      progress.value = step + 1;
      page.replaceChildren(...(step === last ? this.lastStep(draft, form, (f) => { form = f; }) : view.elements(template.pages[step]!)));
      const [back, next] = [BACK, OK].map((id) => buttons.get(id)!);
      back!.disabled = step === 0;
      next!.textContent = step === last ? 'Finish' : 'Next';
      shown.body.scrollTop = 0;
      where.focus({ preventScroll: true });
    };
    const make = async (as: Form): Promise<Page | null> => {
      const made = finishPage(draft, this.shelf);
      if (made.missing.length && !await this.ask(`These pictures are not there any more: ${made.missing.join(', ')}. Do you want to go on without them?`)) return null;
      say(draft.live && draft.isAsked(draft.live) && as === 'today' ? 'Your webpage is being made. The live pet takes a moment...' : 'Your webpage is being made...');
      try {
        const page = await pageFiles(this.needs.session, this.shelf, { ...made, html: withPetzLinks(made.html, PETZ.page) }, draft.page ?? `${name}.html`, as);
        say('');
        return page;
      } catch (e) {
        console.error(e);
        say(e instanceof BadPicture ? `"${e.picture}" cannot be used. Please choose a different image.` : 'The page could not be made. Please try again.');
        return null;
      }
    };
    const mayClose = async (id: number): Promise<boolean> => {
      if (id === BACK) { step--; draw(); return false; }
      if (id === PREVIEW) {
        const missing = draft.missingForPreview(), made = missing ? null : await make('today');
        if (missing) say(missing); else if (made) await this.look(made, 'Preview');
        return false;
      }
      if (id === CANCEL) return this.leave(draft, name, hasChanged());
      if (step < last) {
        const missing = draft.missing(step);
        if (missing) { say(missing.text); view.focusOn(missing.question); return false; }
        step++;
        draw();
        return false;
      }
      if (draft.page === null) { say(BAD_NAME); return false; }
      if (!await this.keep(name, draft)) return false;
      done = await make(form);
      return done !== null;
    };
    const leaving = (e: BeforeUnloadEvent): void => { if (hasChanged() && !done) e.preventDefault(); };
    addEventListener('beforeunload', leaving);
    const ids = [CANCEL, PREVIEW, BACK, OK];
    const shown = openDialog(root, { title: `${title}: ${name}`, look: 'publisher', cancel: CANCEL, mayClose,
      buttons: [{ id: CANCEL, label: 'Cancel' }, { id: PREVIEW, label: 'Preview' }, { id: BACK, label: 'Back' }, { id: OK, label: 'Next', primary: true }] }, [progress, where, page, said]);
    const buttons = new Map([...shown.el.querySelectorAll<HTMLButtonElement>('.pz-dialog-buttons > button')].map((b, i) => [ids[i]!, b]));
    draw();
    try { await shown.result; } finally { removeEventListener('beforeunload', leaving); view.letGo(); }
    if (done) await this.finished(done, form);
  }

  /** Whether the steps may be left. */
  private async leave(draft: Draft, name: string, hasChanged: boolean): Promise<boolean> {
    if (!hasChanged) return true;
    const answer = await openDialog(this.root, { title: TITLE, cancel: BACK, buttons: [{ id: OK, label: 'Yes', primary: true }, { id: NO, label: 'No' }, { id: BACK, label: 'Go on with the page' }] },
      [h('p.pz-text', {}, `Do you want to keep what you have made of "${name}" so far?`)]).result;
    return answer === NO || (answer === OK && this.keep(name, draft));
  }

  private lastStep(draft: Draft, form: Form, choose: (form: Form) => void): HTMLElement[] {
    const { live } = draft, hasLive = live !== null && draft.isAsked(live), file = h('input', { type: 'text', value: draft.file, maxlength: 200 });
    file.addEventListener('input', () => { draft.file = file.value; });
    const out = [h('p.pz-text', {}, 'Press Finish to get a ZIP file with everything that the page needs. Unzip it and open the page in it, or put all of its files on a web space of yours.'),
      h('label.pz-field', {}, h('span', {}, 'The file name of your web page'), file)];
    if (!hasLive) return out;
    const notice = h('p.pz-text', { hidden: form !== 'today' }, 'A page with a live pet has files of the game in it (its sounds, animations and breeds), which are under copyright: whoever puts the page online publishes them.');
    const option = (value: Form, title: string, text: string): HTMLElement => h('label.pz-publisher-form', {}, h('input', { type: 'radio', name: 'pz-form', checked: value === form, onchange: () => { choose(value); notice.hidden = value !== 'today'; } }), h('span', {}, h('b', {}, title), ` ${text}`));
    // (petForPage)
    const without = h('p.pz-text', {}, 'Your name, your comments, its family tree and its unborn or newborn young are not published with the pet.');
    return [...out, h('fieldset.pz-field', {}, h('legend', {}, 'The live pet'),
      option('today', 'For the browsers of today.', 'The pet plays in the page itself. The ZIP file has about 10 megabytes.'),
      option('original', 'In the original format.', 'The page and the .ply file of 1999, for the Petz Player Plugin. No browser of today can show the pet.')),
    without, notice];
  }

  private async finished(page: Page, form: Form): Promise<void> {
    const file = `${page.name.replace(/\.html?$/i, '')}.zip`, zip = await zipOf(page), save = (): void => this.needs.download(file, zip);
    save();
    const size = zip.size < 1e6 ? `${Math.ceil(zip.size / 1000)} KB` : `${(zip.size / 1e6).toFixed(1)} MB`;
    await openDialog(this.root, { title: 'Congratulations!', cancel: OK, buttons: [{ id: OK, label: 'Done', primary: true }] }, [
      h('p.pz-text', {}, `Your web page is ready. "${file}" (${size}) is in your downloads.`), h('p.pz-text', {}, `Unzip it, and open "${page.name}" in it.`),
      h('div.pz-publisher-row', {}, h('button.pz-button.small', { type: 'button', onclick: () => void this.look(page, page.name) }, 'Look at the page'), h('button.pz-button.small', { type: 'button', onclick: save }, 'Download again')),
      form === 'original' ? h('p.pz-text', {}, 'The pet only shows where the Petz Player Plugin is.') : null].filter((e) => e !== null)).result;
  }
}

// ---------------------------------------------------------------- a step

/** The questions of a step, as a form. */
class StepView {
  private readonly urls: string[] = [];
  private readonly fields = new Map<number, HTMLElement>();
  private serial = 0;
  constructor(private readonly root: HTMLElement, private readonly needs: PublisherNeeds, private readonly shelf: PublisherShelf, private readonly draft: Draft, private readonly say: (text: string) => void) {}

  letGo(): void { for (const url of this.urls.splice(0)) URL.revokeObjectURL(url); }
  focusOn(q: Question): void { this.fields.get(q.id)?.focus(); }

  elements(questions: readonly Question[]): HTMLElement[] {
    const out: HTMLElement[] = [], groups = new Map<number, HTMLFieldSetElement>();
    let about: string | null = null;
    for (const q of questions) {
      let el: HTMLElement;
      if (q.kind === 'group') {
        const set = h('fieldset.pz-publisher-group', { 'aria-label': q.text });
        set.disabled = this.draft.answer(q) !== true;
        groups.set(q.id, set);
        el = h('div.pz-publisher-optional', {}, this.switchFor(q, set), set);
      } else if (q.kind === 'instruction') {
        about = `pz-about-${q.id}-${++this.serial}`;
        el = h(q.isBold ? 'p.pz-publisher-bold' : 'p.pz-text', { id: about }, q.text.replace(OF_1999, ''));
      } else el = this.field(q, about);
      if (q.gap) el.classList.add('gap');
      const set = q.group === null ? null : groups.get(q.group);
      if (set) set.append(el); else out.push(el);
    }
    return out;
  }
  private switchFor(q: Group, set: HTMLFieldSetElement): HTMLElement {
    const box = h('input', { type: 'checkbox', checked: this.draft.answer(q) === true, onchange: () => { this.draft.give(q, box.checked); set.disabled = !box.checked; } });
    this.fields.set(q.id, box);
    return h('label.pz-check', {}, box, h('span', {}, q.text));
  }

  private field(q: Question, about: string | null): HTMLElement {
    const { draft } = this, answer = draft.answer(q), give = (a: Answer): void => { draft.give(q, a); this.say(''); };
    const known = <E extends HTMLElement>(el: E): E => { this.fields.set(q.id, el); if (about) el.setAttribute('aria-describedby', about); return el; };
    switch (q.kind) {
      case 'text': {
        const area = known(h('textarea', { rows: Math.min(Math.max(q.lines, 1), 8), 'aria-label': 'Your text', oninput: () => give(area.value) }));
        area.value = String(answer);
        return h('div.pz-field', {}, area);
      }
      case 'link': {
        const now = answer as { text: string; address: string }, test = h('a', { target: '_blank', rel: 'noopener noreferrer' });
        const words = known(h('input', { type: 'text', value: now.text, oninput: () => change() })), address = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'none', spellcheck: 'false', value: now.address, oninput: () => change() });
        const show = (): void => { const to = fullAddress(address.value); test.textContent = words.value; if (/^(https?|mailto):./i.test(to)) test.href = to; else test.removeAttribute('href'); };
        const change = (): void => { give({ text: words.value, address: address.value }); show(); };
        show();
        return h('div.pz-publisher-link', {}, h('label.pz-field', {}, h('span', {}, 'The words of the link'), words), h('label.pz-field', {}, h('span', {}, 'Its address (Example: https://www.example.com)'), address), h('p.pz-text', {}, 'Link test: ', test));
      }
      case 'choice': {
        const select = known(h('select', { onchange: () => give(select.selectedIndex) }, ...q.options.map((o) => h('option', {}, o.label))));
        select.selectedIndex = answer as number;
        return h('label.pz-field', {}, h('span', {}, q.label), select);
      }
      case 'picture': {
        const picture = h('img', { alt: '' }), name = h('span'), first = new Draft(draft.template, '').answer(q) as string;
        const show = (): void => {
          const path = String(draft.answer(q));
          name.textContent = draft.isPlaceholder(q) ? 'Select...' : this.shelf.nameOf(path);
          this.shelf.url(path).then((url) => { if (url.startsWith('blob:')) this.urls.push(url); picture.src = url; }, () => { picture.removeAttribute('src'); name.textContent = `${this.shelf.nameOf(path)} is not there any more`; });
        };
        show();
        return known(h('button.pz-publisher-pick', { type: 'button', onclick: async () => {
          const path = await choosePublisherPicture(this.root, { shelf: this.shelf, folder: this.needs.folder, photos: this.needs.photos, isWallpaper: q.picker !== '', first: folderOf(first).endsWith('/_default_') || draft.answer(q) === first ? null : first });
          if (path !== null) { give(path); show(); }
        } }, picture, name));
      }
      case 'pet': {
        const pets = this.needs.session.petsToPublish(), button = known(h('button.pz-publisher-pick', { type: 'button', onclick: async () => {
          const pet = await this.choosePet(pets);
          if (pet) { give(pet.name); show(); }
        } }));
        const show = (): void => {
          const pet = pets.find((p) => p.name === draft.answer(q));
          button.replaceChildren(...(pet?.portrait ? [pictureEl(pet.portrait)] : []), h('span', {}, pet?.name ?? 'Pick A Pet'));
        };
        show();
        return button;
      }
      default: return h('span');
    }
  }

  private async choosePet(pets: readonly PetToPublish[]): Promise<PetToPublish | null> {
    let chosen: PetToPublish | null = null;
    const shown = openDialog(this.root, { title: 'Pick A Pet', look: 'wide', cancel: CANCEL, buttons: [{ id: CANCEL, label: 'Cancel' }] }, [
      pets.length ? h('div.pz-diary-photos', {}, ...pets.map((pet) => h('button', { type: 'button', onclick: () => { chosen = pet; shown.close(OK); } }, pet.portrait ? pictureEl(pet.portrait) : null, h('span', {}, pet.name))))
        : h('p.pz-text', {}, 'You have no Petz yet. Adopt one in the Adoption Center first.')]);
    shown.body.querySelector<HTMLElement>('button')?.focus();
    await shown.result;
    if ((chosen as PetToPublish | null)?.hasYoung) await openDialog(this.root, { title: TITLE, cancel: OK, buttons: [{ id: OK, label: 'OK', primary: true }] }, [h('p.pz-text', {}, 'Warning: The selected Pet will be published without its newborn.')]).result;
    return chosen;
  }
}
