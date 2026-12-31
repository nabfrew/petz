# Quirks and deviations

The reference is release 4.00.01 of Catz 4 and Dogz 4 for Windows.

## In full

| | |
|---|---|
| [Original bugs](reverse-engineering/orig_bugs.md) | all that were found: 183 with a number (`OB-…`), and a few without |
| [Bug fixes](bug-fixes.md) | what the modern version does about each of them, and why some are kept |
| [Changes](changes.md) | what else the modern version does differently (`CH-…`) |
| [Deviations of the faithful version](faithful-deviations.md) | where it is known to differ from the original |
| [Curiosities](curiosities.md) | what the makers prepared and the game never shows |

This page is the short version.

## Quirks of the original

The faithful version keeps the original's bugs; the place in the code is marked `[ORIG-BUG OB-…]`. The modern version fixes
more than a hundred of them, and has none of those below. Many of the 183 are never seen by a player, and a few turned out
not to be bugs. Those a player may notice:

**Behaviour**

- Dogs never dance to the Music Box: the file with their movements says that it is too old. (OB-69)
- Mothers never go to a pet bed to nest on their own: they look for one in an empty list. (OB-14)
- Pets heed a toy that is held out to them less than was meant. (OB-15)
- Brothers and sisters don't know each other, and may fall in love. (OB-280)
- Between ages 12 and 30, a pet acts grown-up less often the older it gets. (OB-59)
- "Get the ball" and the like ignore which toy was named. (OB-57)
- A pet that was praised just stands there for a moment, where it was to show delight. (OB-630)
- Dogs can go on circling a toy without end. (OB-320)
- Pets take no interest when coal or a carrot is put into the snow, though it was prepared. (OB-490)

**Looks and growing up**

- A birthday takes off the clothes put on since the pet came out, and paint that was not saved yet. (OB-184, OB-185)
- Some grown Bulldogs and Labradors keep parts of their puppy shape. (OB-182)
- Puppies born in the game get cats' tricks. (OB-411)
- In a portrait with a baby, the mother lacks her leftmost column. (OB-210)

**Toys and places**

- The Beach Ball does not roll the way it goes. (OB-51)
- The pom-pom of the cat dancer does not swing when the stick is moved. (OB-173)
- A new light or ornament on the Christmas tree can get the colour of an old one, and with two trees the bare one can get
  the other's decorations. (OB-175, OB-176)
- A treasure chest left open stands somewhere else when the game starts again. (OB-160)
- Toys buried in a hole are gone after a quit. (OB-301)
- What is put on the wagon's shelves in the Gypsy Circus is lost when a pet is adopted or leaves. (OB-178)
- A pet that comes out of the case by itself while you are on the way to a far place stays behind there, unseen, until the
  game is started again. (OB-640)

**Dialogs and controls**

- Cancel in the birth dialog still changes the baby's name. (OB-25)
- "Warn About No Breed" and the warning about a damaged pet file share one setting. (OB-08)
- Each of the three message bottles has a sixth message that never comes up. (OB-230)
- An "&" in a pet's name is not drawn as such. (OB-200)
- A very quick click, shorter than a frame, is not noticed. (OB-260)
- A button of the carrying case that you hold as you set off for a far place, and let go of on the way, stays held: the next
  time it acts as soon as it is pressed, and then it keeps looking pressed. (OB-642)

Where the original would crash, or never come back, both versions carry on.

## Both versions

- With one CD, only that game's breeds, toys and clothes are there. A pet of the other game is kept and comes back when
  both are installed; its toys are left out of the closets until then.
- The links in the Web Fun Pack to the companies' sites, long gone, lead to the Internet Archive.

## Faithful version: known deviations

The main ones; [all of them](faithful-deviations.md) have a page of their own.

**Left out**

- making playscenes with the Playscene Editor (finished `.env` files can be dropped on the page)
- talking to the pets with IBM ViaVoice; words can be typed or picked, or heard by the browser if you switch that on
- the Windows help file; the Help buttons do nothing
- printing photos
- registration, and sending the Petz Publisher's pages to a web space: the finished page is a file to download

**Different**

- It runs at the pace of release 4.0, a frame every 30 ms. The later 4.2 took 50 ms, so if you remember 4.2 this looks
  fast.
- The Desktop, where pets walked over your own windows, is a plain black background.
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
- Petz that ran away or were given back are kept, and "Bring Back Petz..." in the Petz menu brings them back. One that
  ran away still feels neglected, and leaves again if nobody looks after it.
- The game says so when it makes a picture fit its frame. The original has the text for it, but never shows it.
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
- a Playpen larger than 1024 x 768
- the page to practise voice commands; "What You Can Say" has the words
- searching the whole disk for pets of older games, which a web page can't do; you choose the files yourself
- setting all options back by holding Ctrl and Shift at the start

Playscenes made here are laid out as the original's editor does it, but have not been tried in the original game.
