// A page that is being made with the Petz Publisher: the template's questions and the player's answers, and what is still
// missing. It is kept as JSON (the original's sessions are files with a byte for a letter, and only for its own disk).
import { fileOf, folderOf, type Question, type Template } from './template';

export type Answer = string | number | boolean | null | { text: string; address: string };
/** What is kept of a page. The answers go by the numbers of the questions. `file`: the page's name, as the player gave it last. */
export interface KeptDraft { readonly template: string; readonly answers: Readonly<Record<number, Answer>>; readonly file: string }

/** The end of a page's file. */
const HTML = /\.html?$/i;
const NOT_IN_NAMES = /[\\/:*?"<>|]/;
export const isName = (name: string): boolean => name.trim() !== '' && name.length <= 200 && !NOT_IN_NAMES.test(name) && !/^\.+$/.test(name.trim());

/** `<template><n>`, the first that is free. */
export function newName(template: string, taken: Iterable<string>): string {
  const base = fileOf(template).replace(/\.\w+$/, ''), used = new Set(Array.from(taken, (name) => name.toLowerCase()));
  let n = 1;
  while (used.has(`${base}${n}`.toLowerCase())) n++;
  return `${base}${n}`;
}

const TEXT = 'You must enter text to continue.', LINK_TEXT = 'You must enter text for your web link to continue.', LINK_ADDRESS = 'You must enter an address for your web link to continue.';
const PICTURE = 'You must select an image to continue.', PET = 'You must pick a pet to continue.', NO_PET = 'You must pick a featured pet before previewing.';

export class Draft {
  readonly questions: readonly Question[];
  private readonly answers = new Map<number, Answer>();
  /** The page's file. */
  file: string;

  constructor(readonly template: Template, name: string, kept: KeptDraft | null = null) {
    this.questions = template.pages.flat();
    for (const q of this.questions) this.answers.set(q.id, first(template, q));
    this.file = kept?.file ?? `${name}.html`;
    for (const q of this.questions) { const a = kept?.answers[q.id]; if (a !== undefined && fits(q, a)) this.answers.set(q.id, a); }
  }

  answer(q: Question): Answer { return this.answers.get(q.id) ?? null; }
  give(q: Question, answer: Answer): void { this.answers.set(q.id, answer); }
  named(name: string): Question | undefined { return name ? this.questions.find((q) => q.name === name) : undefined; }
  /** A question in a group that is off is not asked, and gives nothing. */
  isAsked(q: Question): boolean { return q.group === null || this.answers.get(q.group) === true; }

  /** Whether it is still one of the template's own pictures, "put yours here". */
  isPlaceholder(q: Question): boolean { return folderOf(String(this.answer(q) ?? '')).endsWith('/_default_'); }

  /** What a step still wants, in the original's words. */
  missing(page: number): { readonly question: Question; readonly text: string } | null {
    for (const question of this.template.pages[page] ?? []) {
      const text = this.isAsked(question) ? this.wants(question) : null;
      if (text) return { question, text };
    }
    return null;
  }
  private wants(q: Question): string | null {
    const a = this.answer(q);
    switch (q.kind) {
      case 'text': return a ? null : TEXT;
      case 'link': { const { text, address } = a as { text: string; address: string }; return !text ? LINK_TEXT : !address ? LINK_ADDRESS : null; }
      case 'picture': return this.isPlaceholder(q) ? PICTURE : null;
      case 'pet': return a === null ? PET : null;
      default: return null;
    }
  }
  /** The pet that comes to life in the page. No template has more than one. */
  get live(): Question & { kind: 'pet' } | null { return this.questions.find((q) => q.kind === 'pet' && q.isLive) as Question & { kind: 'pet' } | undefined ?? null; }
  /** A page can be looked at at any time, once its live pet is chosen. */
  missingForPreview(): string | null { const { live } = this; return live && this.isAsked(live) && this.answer(live) === null ? NO_PET : null; }

  /** The name of the page's file with its end; null: it cannot have that name. */
  get page(): string | null {
    const file = this.file.trim();
    return !isName(file.replace(HTML, '')) ? null : HTML.test(file) ? file : `${file}.html`;
  }
  keep(): KeptDraft { return { template: this.template.path, answers: Object.fromEntries(this.answers), file: this.file }; }
}

function first(template: Template, q: Question): Answer {
  switch (q.kind) {
    case 'text': return q.text;
    case 'link': return { text: q.text, address: q.address };
    case 'choice': return q.chosen;
    case 'picture': return `${folderOf(template.path)}/${q.source}`;
    case 'group': return q.isOn;
    default: return null;
  }
}

function fits(q: Question, a: Answer): boolean {
  switch (q.kind) {
    case 'text': case 'picture': return typeof a === 'string';
    case 'link': return typeof a === 'object' && a !== null && typeof a.text === 'string' && typeof a.address === 'string';
    case 'choice': return typeof a === 'number' && a in q.options;
    case 'group': return typeof a === 'boolean';
    case 'pet': return a === null || typeof a === 'string';
    default: return false;
  }
}

/** What was kept; null: it is not to be read. */
export function readDraft(text: string): KeptDraft | null {
  try {
    const kept = JSON.parse(text) as Partial<KeptDraft> | null;
    return kept && typeof kept.template === 'string' && typeof kept.file === 'string' && typeof kept.answers === 'object' && kept.answers ? kept as KeptDraft : null;
  } catch { return null; }
}
