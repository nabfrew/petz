// A pet's profile: what the game knows about it, what the player has written down about it, and its family.
import { adoptedIndex, getBreedText, live } from '../files/household-files';
import { draws } from '../context';
import { portraitOf } from '../draw/portrait';
import { cstr } from '../family/identity';
import { letters } from '../family/letters';
import { Age, Need } from '../mind/words';
import { defaultSaved } from '../pet/pet-record';
import type { Task } from './asking';
import { Known, dateOf, familyTree, generations, type Tree } from './family-tree';
import type { Game } from './game';
import { recordOf } from './pet-dialogs';
import { petsToPick } from './pet-pictures';
import type { Entry } from './pets';
import { filled, nameAndBreed, textOf } from './words';

const DIALOG = 183, CANCEL = 2;
/** Its buttons that open a menu. */
const PICK = 1186, TREE = 1187;

// ---------------------------------------------------------------- what it says

const Text = { info: 7133, adopted: 7135, born: 7136, spayed: 7137, neutered: 7138, mixed: 7139, female: 7140, male: 7141, yes: 7142, no: 7143, pregnant: 7144, tooMuch: 7145, dogAges: 7157, catAges: 7158 } as const;
/** In `flags` of a breed: it has words of its own for the ages (a bunny, a pig). */
const OTHER_KIND = 8, ALSO = 0x11;
/** Longer it cannot get. */
const LONGEST = 0x7fff;

/** "Kitten": newborn, infant, young or grown up, in the words of its breed. */
function ageWord(game: Game, { loadinfo, species }: Entry, age: number): string {
  const flags: number = loadinfo.flags, isOther = flags & OTHER_KIND || (flags & ALSO) === ALSO, breed = cstr(loadinfo.breed);
  const own: string | undefined = isOther ? game.downloads.petz.find((d: { breed: string }) => d.breed === breed)?.ages : undefined;
  const words = (own || textOf(game, species ? Text.dogAges : Text.catAges)).split(/\s+/).filter(Boolean);
  return words[age >= 0 && age < Age.infant ? 0 : age >= Age.infant && age < Age.juvenile ? 1 : age >= Age.juvenile && age < Age.adult ? 2 : 3] ?? '';
}

const LETTERS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** The number that says who a pet is made for (its courtship), as a code that looks different every time. */
export function matchStatus(chance: { int(below: number): number }, number: number): string {
  const all = LETTERS.length, d = [...String(number).padStart(10, '0')].slice(-10).map(Number) as number[], r = [0, 1, 2, 3].map(() => chance.int(all)) as [number, number, number, number];
  if (d[1]! > 0) d[3]! += 2;
  if (d[0]! > 0) d[2]! += 2;
  const [r0, r1, r2, r3] = r, FIRST = 2;
  d[2] = (d[2]! + r0 + r3) % all;
  d[3] = (d[3]! + r1 + r2) % all;
  d[6] = (d[6]! + r0 + r2) % all;
  d[8] = (d[8]! + r1 + r3) % all;
  // the eight digits, from one of them on and round; between them the four numbers that say how to read them
  const start = r3 % 8, digit = (i: number): string => LETTERS[d[FIRST + (start + i) % 8]!]!, key = r.map((n) => LETTERS[n]!);
  return `${digit(0)}${key[0]}${digit(1)}${digit(2)}-${key[1]}${digit(3)}${digit(4)}${key[2]}-${digit(5)}${digit(6)}${key[3]}${digit(7)}`;
}

function profileOf(game: Game, e: Entry): { title: string; info: string } {
  const p = recordOf(game, e), { ancestry } = p, female = !!p.female, say = (id: number): string => textOf(game, id), yesNo = (is: unknown): string => say(is ? Text.yes : Text.no);
  const canExpect = female && !(e.loadinfo.flags & OTHER_KIND);
  let info = filled(say(Text.info), cstr(p.text), ancestry.flags & Known.pureBreed ? e.display : say(Text.mixed), say(female ? Text.female : Text.male),
    say(ancestry.parent0 ? Text.born : Text.adopted), dateOf(game, ancestry), ageWord(game, e, p.pod.biorhythms[Need.age]), say(female ? Text.spayed : Text.neutered), yesNo(p.neutered),
    matchStatus(draws({ session: game }, 'profile'), p.i5bbf0 ?? 0), canExpect ? say(Text.pregnant) : '', canExpect ? yesNo(p.pregnancy) : '');
  // (what the vet has written down)
  for (const { text } of p.comments ?? []) { const more = cstr(text); info += info.length + more.length + say(Text.tooMuch).length < LONGEST ? more : say(Text.tooMuch); }
  return { title: nameAndBreed(game, e.name, getBreedText(game, e)), info };
}

function writeComment(game: Game, e: Entry, text: string): void {
  const comment = { ...recordOf(game, e).comment, text: letters(text) }, b = live(e);
  e.petzinfo.comment = comment;
  if (b) (b.petzinfo.saved ??= defaultSaved(b)).comment = comment;
}

// ---------------------------------------------------------------- the dialog

/** What the player answers: a button that opens a menu (or that the tree is closed), or the end; with the comment as it is now, and where the tree is. */
type Answer = { readonly id?: number; readonly cmd?: number | 'treeClose' | null; readonly comment?: string | null; readonly rect?: readonly number[] } | string | null;

export function* showProfile(game: Game, index: number): Task {
  const { shl, dlg } = game, comments = new Map<number, string>();
  if (!game.adopted[index] || shl.dialogsOpen) return;
  shl.dialogsOpen++;
  dlg.skipFrames++;
  let answer: Answer = null;
  for (let at: number | null = index, seq = 1; at !== null; seq++) {
    const e: Entry = game.adopted[at], shown = { ...profileOf(game, e), seq, portrait: portraitOf(e) };
    let comment = comments.get(at) ?? cstr(recordOf(game, e).comment.text), tree: Tree | null = null, next: number | null = null, goesOn = true;
    while (goesOn && next === null) {
      answer = (yield { kind: 'dialog', id: DIALOG, comment, tree, ...shown }) ?? null;
      const { cmd = null, comment: text = null, rect }: Exclude<Answer, string | null> = typeof answer === 'string' ? { comment: answer } : answer ?? {};
      if (text !== null && text !== comment) comments.set(at, comment = text);
      if (tree && rect) dlg.familyTreeRect = [...rect];
      if (tree && cmd !== TREE) { game.reg.set('Family Tree Position', [...dlg.familyTreeRect]); tree = null; }
      if (cmd === null) goesOn = false;
      else if (cmd === PICK) {
        const id: number | null = (yield { kind: 'menu', items: petsToPick(game), anchor: [DIALOG, PICK] }) ?? null, place: number = id === null ? -1 : adoptedIndex(game, id);
        if (place >= 0) next = place;
      } else if (cmd === TREE && !tree) {
        const item: number | null = (yield { kind: 'menu', items: generations(game, e), anchor: [DIALOG, TREE] }) ?? null;
        if (item !== null) tree = familyTree(game, e, item);
      }
    }
    at = next;
  }
  if (answer !== null && !(typeof answer === 'object' && answer.id === CANCEL)) for (const [at, text] of [...comments].sort(([a], [b]) => a - b)) writeComment(game, game.adopted[at], text);
  shl.dialogsOpen--;
}
