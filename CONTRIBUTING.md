# Contributing

Bug reports, fixes and additions are welcome. This page says how the project is put together and how to test a change.

## Two versions, two rules

- **`faithful/` keeps the original's behaviour, bugs included.** Change it only where it differs from the game of 1999, and
  say how you know: an address in the original's code, or what you saw it do. An original bug gets a number in
  [orig_bugs.md](docs/reverse-engineering/orig_bugs.md) and stays.
- **`modern/` is free in how it looks and is controlled.** How pets, toys and places behave follows the faithful version. A
  deliberate change to that gets a switch in `modern/src/core/fixes.ts`, a test with it on and off, and a row in
  [bug-fixes.md](docs/bug-fixes.md) or [changes.md](docs/changes.md).

Differences from the original that players may notice belong in
[Quirks and deviations](docs/quirks-and-deviations.md).

## Set up

Follow "Extract the game data" in the [README](README.md), then run `npm install` in `modern/`. Without the game data you
can still run part of the tests.

## Test

For the faithful version and the extraction, in the root of the repository (nothing to install for the first):

```sh
npm test
npm run test:extract
```

In `modern/`:

```sh
npm run typecheck
npm run typecheck:tests
npm test
```

The modern tests take a few minutes with the game data. `npx vitest run tests/sim/clothes.test.ts` runs one
file, and `--maxWorkers=2` keeps the computer usable meanwhile.

`npm run play -- run --pets Calico --frames 2000 --seeds 1-4` lets pets live in the game without a screen and reports what
they do; `scripts/play.mjs` says how to compare two versions that way.

`node scripts/long-play.mjs --seeds 1-4 --minutes 60` plays whole sessions at random and says what broke.

`npm run test:release` also runs the long comparisons, which play both versions on the same inputs and compare every result;
`npm test` shows them as skipped. Run it before a release, and when you changed how pets, toys or places behave in either
version. GitHub runs it, without the game data, for every version tag. If a comparison fails after you changed the
faithful version, carry the change over to the modern one; do not adjust the test.

Tests are skipped when what they need is missing:

- **the game data** (`data/`). GitHub runs the tests without it, so run them yourself with your own data before you send a
  change to behaviour. Most tests assume both CDs. `PETZ_NO_DATA=1` skips them in `modern/` as if there were no data.
- **test cases made from the game** (`fixtures/`), for the faithful version. [Tools](tools/README.md) says how to make them.

## Never commit

Anything taken from the original game: its files, pictures, sounds and texts, or long listings of its code. The folders that
the scripts write are ignored by git for that reason. In tests, use made-up data or read it from `data/`. Do not commit
other people's pets either: a pet file has its owner's name in it.

## Find your way

| | |
|---|---|
| [Reverse engineering notes](docs/reverse-engineering/README.md) | how the original works: formats, structure, behaviour, names for addresses |
| [Tools](tools/README.md) | for looking into your own copy of the original |
| [Quirks and deviations](docs/quirks-and-deviations.md) | the original's oddities, and where the two versions differ from it |
| [Original bugs](docs/reverse-engineering/orig_bugs.md) | every one that was found, with its number |
| [Deviations of the faithful version](docs/faithful-deviations.md) | where it is known to differ from the original, and why |
| [Bug fixes](docs/bug-fixes.md), [changes](docs/changes.md) | what the modern version does about each original bug, and what else it changes |
| [Curiosities](docs/curiosities.md) | what the makers prepared and the game never shows |
