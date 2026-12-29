# Where the faithful version differs from the original

The faithful version is meant to do what release 4.00.01 did, bugs included. This page lists where it knowingly does
not, and why. In the code these places are marked `PORT:`. The short version is in
[Quirks and deviations](quirks-and-deviations.md); the original's bugs, which are kept, are in
[orig_bugs.md](reverse-engineering/orig_bugs.md).

A difference that is neither on this page nor marked in the code is probably a mistake in the port, and worth reporting.

## Not there

| What | In the original | Here |
|---|---|---|
| Speech recognition | IBM ViaVoice | The game's own side is complete, and words can be typed or picked instead, or heard by the browser's recogniser if you switch that on ([voice.md](reverse-engineering/voice.md)) |
| Playscene Editor | makes and changes scenes | Finished `.env` files can be dropped on the page |
| Help | a Windows help file | Help buttons and menu items do nothing |
| Printing photos | the Windows print dialog | nothing |
| Serial number | asked for at the first start | not asked, and the check was not looked into |
| Registration, upload, "Let's Go!" | servers of 1999 | nothing. The Petz Publisher's page is a ZIP to download |
| The Go To menu's little pictures | one beside each place | names only |
| "About Publisher..." | in the Publisher's Help menu | not there |
| Starting with Windows | a shortcut in the Startup folder | nothing |
| Screen saver | Windows starts it when the computer is idle | only the menu starts it |
| Screen saver's password and small preview | belong to Windows' settings | nothing |
| Force feedback mouse | the mouse pushes back | nothing |
| Changing the screen's size during the game | handled, with a mistake (OB-09) | a new window size counts as if the game had been started with it, and not on the Desktop or in the screen saver |

## What the pets do

Pets are run by the original's rules, down to the order of the random numbers. What is left:

| What | Why |
|---|---|
| Where the original reads a missing pet or toy and would crash, nothing happens, or the value is 0 | A crash is no use to anyone. Each place has its number in orig_bugs.md, kind "crash" |
| Where it reads memory that was never set or already given back, a fixed value is used | What was there depended on the computer |
| Sines, cosines and powers can differ in the last digit | The original used the processor's 80-bit arithmetic. Where a whole number depended on it, that arithmetic is imitated |
| Random numbers start from the page's clock | as the original's did from Windows' |
| A pet's unique number is made from the time and its name data | Windows made it. No random number of the game's is used in either case |
| Plans and states that nothing in the original ever starts are not all there | They can't be reached: [dead_goals.md](reverse-engineering/dead_goals.md), [Curiosities](curiosities.md) |

## Pace, picture and sound

| What | In the original | Here |
|---|---|---|
| Pace | a frame every 30 ms; release 4.2 took 50 ms | 30 ms, and the page has a box to change it |
| "Fast Render" and "Very Fast Render" (settings with no menu item) | frames follow each other faster | no effect |
| Redrawing | only what changed; Windows asks for a redraw when a window is uncovered | the same parts are redrawn, but nothing ever uncovers a web page |
| Text | drawn by Windows | drawn by the browser, with widths measured on Windows, so letters look a little different and some lines break elsewhere. Some lines of the first tips page are cut off |
| Windows' own colours and frames (dialogs, menus, tips bar) | the player's Windows theme | those of Windows 98 as it came |
| Mouse pointer | drawn by the game's cursor code | shown by the browser, not scaled with the page. An hourglass shown within one frame is not seen |
| Desktop | the pets walk over your real screen | a plain black background: a page can't see your screen |
| Sound | DirectSound | the browser's sound. Which sounds play, when, how loud and from which side was compared with the original; how they are mixed was not |

## Files and settings

| What | In the original | Here |
|---|---|---|
| Settings | the registry | the browser's storage |
| Pets, photos, clothes, diary | files in the game's folders | the browser's storage; `.pet` files can be brought in and copied out |
| Order of files in a folder | as the disk gives them | by name. It decides, for example, the order of the Music Box's tunes |
| Your own tunes for the Music Box | any `.wav` in the folder `Songz` | only the 17 of the game |
| Pictures you hang up | any `.bmp` | the ones you give to the page |
| Playscenes made with release 4.2 | refused | accepted. **This is on purpose the other way round**: the format is the same but for its number |
| A playscene that can't be read | ends the game | is refused |
| Several copies of the game's files (both CDs) | whatever was installed | with one CD, a pet of the other game is kept and comes back when both are there |
| Files of pets that ran away or were given back | moved to the folders "RunAway Petz" and "Returned Petz", from which a player can copy them back | kept only until the page is closed, and out of reach |
| Adding toys, breeds and clothes made by players | copied into the game's folders | not supported. A pet of such a breed is adopted and has its profile, but can't come out, as in the original when the breed's file is missing |

## The Petz Publisher and the Web Fun Pack

| What | In the original | Here |
|---|---|---|
| The finished page | a folder on the disk | a ZIP to download, so no question about files already there |
| A page with a live pet | needs the Petz Player Plugin of 1999 | also in a second format that today's browsers show |
| Photos on the page | made into JPEG by an included program | made into JPEG by the browser: other bytes, much the same picture |
| Several live pets on a page | possible for the plug-in | one; no template of the game has more |
| Web Fun Pack | today's Windows always says it is not installed (OB-625) | opens, as it did on Windows 98 |
| Links to companies' sites | long gone | lead to the Internet Archive |

## Not certain

These follow the original's code, but could not be compared with it running:

- A baby drinking from a mother that lies on her back while someone tugs at her.
- Leaving a room while the heart of a courtship is still up.
- A pet that carries the Yellow Cat Dancer.
- Pets that court, are put away with quits in between, and mate on their own. Mating itself, births and growing up were
  compared.
- Pets of Dogz 1, Catz 1 and Petz II: only files made for the tests were read, never a real one of those games. What
  happens after the crash OB-459 is made up.
- The sounds have not been compared by ear.

## How it was compared

The original's own code was run piece by piece in an emulator beside this version, and whole sessions were recorded from
the original running on Windows 11 and played again here: the same clicks, the same random numbers, the same pictures.
See [emulation.md](reverse-engineering/emulation.md).
