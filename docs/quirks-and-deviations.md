# Quirks and deviations

The reference is release 4.00.01 of Catz 4 and Dogz 4 for Windows.

## Quirks of the original

The game has many small bugs, about 180 of which were found on the way. The faithful version keeps them; each has
a number, `OB-…`, and the place in the code is marked `[ORIG-BUG OB-…]`. Those the modern version fixes are listed in
[`modern/src/core/fixes.ts`](../modern/src/core/fixes.ts), with a line on each. All of them are in
[orig_bugs.md](reverse-engineering/orig_bugs.md), what the modern version does about each in [bug-fixes.md](bug-fixes.md),
and what else it changes in [changes.md](changes.md). What the makers prepared and the game never shows is in
[curiosities.md](curiosities.md). Some a player may notice:

- Dogs never dance to the Music Box: the file with their movements says that it is too old. (OB-69)
- The Beach Ball does not roll the way it goes. (OB-51)
- The pom-pom of the cat dancer does not swing when the stick is moved. (OB-173)
- A new light or ornament on the Christmas tree can get the colour of an old one. (OB-175)
- Pets heed a toy that is held out to them less than was meant. (OB-15)
- A treasure chest left open stands somewhere else when the game starts again. (OB-160)

Where the original would crash, or never come back, both versions carry on.

## Both versions

- With one CD, only that game's breeds, toys and clothes are there. A pet of the other game is kept and comes back when
  both are installed; its toys are left out of the closets until then.
- The links in the Web Fun Pack to the companies' sites, long gone, lead to the Internet Archive.

## Faithful version: known deviations

**Left out**

- making playscenes with the Playscene Editor (finished `.env` files can be dropped on the page)
- talking to the pets, which needed IBM ViaVoice
- the Windows help file; the Help buttons do nothing
- printing photos
- registration, and sending the Petz Publisher's pages to a web space: the finished page is a file to download

**Different**

- It runs at the pace of release 4.0, a frame every 30 ms. The later 4.2 took 50 ms, so if you remember 4.2 this looks
  fast.
- The Desktop, where pets walked over your own windows, is a plain picture.
- Text is drawn by the browser, so lines can break elsewhere. On the first tips page, some lines are cut off.
- Pets, photos and settings are kept in the browser, not in files.
- The warning that there is no speech recognition is turned off.

## Modern version: deliberate changes

The pets' looks, minds and behaviour are the original's, with the fixes above. Changes that are more than a fix have a
number too, `CH-…`, in the same [list](../modern/src/core/fixes.ts).

**Playing**

- The pace of 4.2 by default; 4.0 can be chosen.
- Neglect can be made easy, or turned off.
- You can talk to the pets in whole sentences, where the browser recognises speech on the computer itself. Elsewhere
  you tap the words.
- Some things the makers had ready but never switched on: a pirate ship passes the South Seas Island, a naughty pet
  hides the toys, a dog and a cat greet each other.
- Photos show the scene behind the pets, unless you turn that off.

**Screen and controls**

- Scales to any window, with full screen, touch and pen.
- The Desktop is a make-believe computer of about 1999.

**Around the game**

- A Playscene Editor inside the game, the Travel Diary and the Petz Publisher, all with new windows.
- Your own tunes in the Music Box.
- The whole game can be saved to a file and loaded on another computer.
- Links to www.petz.com and the like lead to the Internet Archive, after a question.

**Left out**

- the Windows help file, How to Order, and the pages at the start that advertise the game
- printing photos (save them and print them with another program)
- starting with Windows, and starting on the Desktop
- the screen saver's password and small preview, which belonged to Windows' settings
- speech recognition on phones
- registration, sending pages to a web space, and opening pages begun in the original Publisher (`.wiz`)
- the Playscene Editor's own room; the editor is a page over the game

Playscenes made here are laid out as the original's editor does it, but have not been tried in the original game.
