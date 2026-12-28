// What stands in the files of the family computer, and what the friend says. All of it is made up.
// {pet} is one of the player's pets, {other} another one (or the same).

export interface TextFile { name: string; text: string }
export const README: TextFile = {
  name: 'READ ME!!!.txt',
  text: `READ ME!!!

This computer belongs to THE WHOLE FAMILY.

RULES
1. Homework first. Then Petz.
2. No orange juice near the keyboard. (Again.)
3. If somebody is waiting for a phone call, hang up the computer.
4. Do not change the wallpaper to dolphins every single day.
5. {pet} may walk on the desktop. {pet} may NOT walk on Dad's letters.

Signed, Mum

6. Mum did not write rule 6. Rule 6 is: Petz first, then homework.

`,
};

export const HOMEWORK: readonly TextFile[] = [
  { name: 'Why I love my pet.txt', text: `WHY {PET} IS THE BEST PET
an essay

{pet} is the best pet in the whole world. I have three reasons.

The first reason is that {pet} is always happy to see me. The second reason is that {pet} never says "in a minute". The third reason is {other}.

In conclusion, {pet} is the best pet, and it is not true that I only wrote this because I was playing with {pet} instead of doing the other homework.

Teacher's note: Lovely! But this was meant to be about volcanoes.

` },
  { name: 'Science project.txt', text: `SCIENCE PROJECT
Question: Does {pet} come when I call?

Try 1: I called. {pet} looked at me.
Try 2: I called louder. {pet} looked at the food.
Try 3: I held up the food. {pet} came VERY fast.

Result: {pet} can hear food.

` },
  { name: 'Spelling.txt', text: `SPELLING WORDS FOR FRIDAY

because
neighbour
necessary
neccessary
necesary
rhythm
veterinarian (vet is easier)
Petz (this one is RIGHT, I checked the box)

` },
  { name: 'Excuses.txt', text: `EXCUSES (do not show anybody)

- {pet} ate my homework.
- {pet} sat on my homework.
- {pet} IS my homework.
- The computer was busy. {pet} was on it.

` },
  { name: 'Story, chapter 1.txt', text: `THE GREAT ESCAPE OF {PET}
Chapter 1

It was a dark and stormy night. {pet} was not afraid. {pet} had a plan, a tennis ball and half a biscuit.

"Follow me," whispered {pet}. {other} followed, because of the biscuit.

They came to the edge of the screen. Nobody had ever been behind the edge of the screen.

(to be continued after dinner)

` },
];

export const RUBBISH: readonly (TextFile & { isSock?: true })[] = [
  { name: 'One sock (chewed).txt', isSock: true, text: 'It is the left one. {pet} knows where the right one is, and is not saying.\n\n' },
  { name: 'Letter to the headteacher.txt', text: 'Dear Headteacher,\n\nI think school should start at 11, because that is when {pet} gets up.\n\nYours sinc\n\n' },
  { name: 'Broccoli recipes.txt', text: 'I do not know how these got in here.\n\n' },
  { name: 'New name ideas for {pet}.txt', text: 'Sir Fluffington\nCaptain Paws\nTuesday\nNo. {pet} is the best one.\n\n' },
];

export const FRIEND = 'Moonbeam77', ME = 'you';
export interface Line { says: readonly string[]; answers: readonly (readonly [string, string])[] }
/** What the friend says, and to what each answer leads. */
export const CHAT: Readonly<Record<string, Line>> = {
  start: { says: ['hi!!! r u there??', 'i have been online for 4 whole minutes'], answers: [['hi!!', 'hi'], ['who is this?', 'who']] },
  who: { says: ['its me!! we sit next to each other in maths lol'], answers: [['oh hi!', 'hi'], ['i dont sit next to a moonbeam', 'moon']] },
  moon: { says: ['its a CODE NAME', 'my cousin is Moonbeam76'], answers: [['ok ok hi', 'hi']] },
  hi: { says: ['did u do the volcano homework'], answers: [['yes', 'yes'], ['i wrote about {pet}', 'wrote'], ['what volcano', 'what']] },
  yes: { says: ['wow', 'mine keeps falling asleep', 'the volcano i mean'], answers: [['is {pet} in the way of ur messages too?', 'way'], ['g2g', 'bye']] },
  wrote: { says: ['LOL', 'every time!!', 'last time it was supposed to be about the romans'], answers: [['{pet} would be a good roman', 'roman'], ['g2g', 'bye']] },
  what: { says: ['uh oh', 'its due tomorrow!!!', 'say {pet} ate it'], answers: [['good idea', 'idea'], ['{pet} would never', 'never']] },
  roman: { says: ['julius {pet}', 'emperor of the sofa'], answers: [['lol', 'way']] },
  idea: { says: ['works every time', 'worked 2 times'], answers: [['is {pet} in the way of ur messages too?', 'way']] },
  never: { says: ['{pet} looks like {pet} would'], answers: [['...ok maybe', 'way']] },
  way: { says: ['ur pets walk around on ur DESKTOP??', 'mine only has a paperweight', 'can u teach them to do my homework'], answers: [['they only do walkies', 'walk'], ['only for treats', 'treat']] },
  walk: { says: ['same tbh'], answers: [['wanna see a picture? its in My Drawings', 'pic'], ['g2g', 'bye']] },
  treat: { says: ['i have half a cheese sandwich', 'ask {other}'], answers: [['{other} says yes', 'pic'], ['g2g', 'bye']] },
  pic: { says: ['oooh yes', 'brb my sister needs the phone', 'NO WAIT I AM TALKING TO SOMEB'], answers: [] },
  bye: { says: ['ok say hi to {pet}!!', 'c u in maths'], answers: [] },
};
/** When a pet has walked over the keys: that is sent, and then this comes back. */
export const PET_TYPED = { sent: ['ggggggggghhhh', 'jkjkjkjkkkkk;;;', 'fdsaaaaaaaaa'], says: ['was that {pet}??', 'lol {pet} is typing again', 'hi {pet}!!! good typing'] };

/** `pets`: the names of the player's pets. */
export function fill(text: string, pets: readonly string[]): string {
  const pet = pets[0] ?? 'the cat next door', other = pets[1] ?? pet;
  return text.replaceAll('{pet}', pet).replaceAll('{other}', other).replaceAll('{PET}', pet.toUpperCase());
}
