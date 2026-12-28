# What the Petz could do, and never did

Petz 4 (1999) shipped with behaviour, animations, sounds and messages that no player ever saw.
This is the list of what we found, sorted by what could be done with it. It is a record and no plan: what
this version does with a find is in `changes.md` (CH) and `bug-fixes.md` (OB), under the number given here.

**How to read it**

- **Sure:** "certain" means read from the code or data itself; "likely" means the evidence points one way
  but a link is missing; "a guess" is marked as such.
- **Intention:** whether the makers' purpose can be told from what they left. "Clear" means our rule applies:
  where the intention can be inferred, our version fixes it.
- **To do:** what it would take.
- Addresses are in `Petz 4.exe` unless a file is named. The pages and `notes/` in the evidence are in
  `reverse-engineering/`. "UAction" is the game's number for an animation; the number behind it is
  the action in `CAT.scp` or `DOG.scp`.
- "Never" means: nothing in the program or its add-on files was found that starts it. The code was read
  and searched, not played through, but for what section 1 has.
- Descriptions of unused animations come from drawing them with the faithful version's own renderer, with one cat
  (Calico) and one dog (Bulldog), on their own. In the game they would be mixed with others.

---

## 1. Switched on in this version

| What | In the original | Evidence | Sure | Intention |
|---|---|---|---|---|
| Mothers go to a pet bed to nest, and put their babies to bed | the search for a bed looks in an empty list | OB-14, notes/birth.md | certain | clear |
| Pets respond more readily to a toy held out to them | an impossible test | OB-15 | certain | clear |
| Pets go to look at the snowman when a coal or carrot is put into the snow, and may admire it | the toy had to be two kinds at once; with it the animation UAction 461 was lost too | OB-490, Snow Scene.env 0x100048F0, 0x10004B30 | certain | clear |
| Dogs dance to the Music Box | two files carry an old version number and are refused | OB-69 | certain | clear |
| Brothers and sisters know each other | the test compares two copies, so is never true | OB-280, 0x004C7940 | certain | clear |
| The sixth message of each of the three message bottles | the last line of a file was lost | OB-230, 0x0052D5F0 | certain | clear |
| The tip about the Glasses | a missing tab in its line | OB-231 | certain | clear |
| Separate lines for dogs and cats about eight garments | only the first line of a garment's file was ever offered | CH-12, see below | certain | clear |
| A pet remembers that it snubbed food | the snub that notes the time is asked for by nobody | CH-13, see below | certain | clear |
| "Some Catz may do tricks for treatz, and some may not!" | no code asks for the line | CH-14, see below | certain | clear |
| The other lines of the doubloons and the carrots | only the first line of a file was ever offered | CH-15, see below | certain | clear |
| Naughty pets hide the toys behind the carrying case | complete, and chosen by nobody | CH-16, see below | certain | what it does is clear, how often is not |
| A pirate ship off South Seas Island | only the screen saver sends it out; nothing on the island does | CH-17, see below | certain | not clear; by choice |

**The garments with two descriptions.** Blue Baseball Cap, Party Hat and Plaid Pants begin with a line
for Dogz; Crown, Maroon Sweater, Pink Bow, White Fedora and Red Sweater ("Even Catz can get cold.")
with one for Catz. Each has a general line after it, which never showed. Our version uses the
dogs' or cats' line when all of the player's pets that are out are of that kind, else the
general one (CH-12, by choice).

**The snub that is remembered.** A fussy pet that is offered food it does not like snubs it. GoalEat then looks how
long ago the last snub was (+0x4920, at 0x004DA4F0): within 30 seconds it would bat the food away instead. Only
PlanSnubSpriteFinicky (plan 0x58, 0x00506E00) notes that time, at 0x00506F5B and 0x00507031, and no goal uses that plan;
GoalEat asks for the plainer 0x57, so pets only ever snub. Side by side the two plans fit: both ask whether the goal
is eating and the food has become good enough, which makes sense for GoalEat alone, and the one place that reads the time is
GoalEat. So it now asks for 0x58, and the plain one is left to the goal for snubbing other things.

- With the food already before it the pet turns up its nose at once, and need not walk up to it first.
- Dogs do so with an animation that exists for nothing else (UAction 305, dog 1379: a sniff, the head goes up and
  away, a sigh). Cats have none under that number. The original would have fallen back on a cat just standing there, so our cats
  use their animation for a refusal (UAction 306, cat 1404), the next one in the same plan. That is our choice.

**The tip about cats.** Cats can be taught tricks, with animations of their own (UActions 564 to 574), and nothing in the
game says so. Training asks for trait 16 ("dogginess") to be 100 (EventTreat 0x0049F740). Every dog has it. A cat has it by
chance (0x0053AEA0); the faithful version's model of a new pet, 150 tries a breed, gives about 53 % for a Tabby, 25 % for a Calico, 3 % for a
Maine Coon, 8 % for the others. The tip is line 13 of `BEVENT_GLOBAL.txt`, among those about training, marked for Catz.
We show it when the player holds out a training treat and the cat is one that learns nothing, unless another pet is out that
does learn. A cat that can learn was taught a trick by playing: it does learn.

**Doubloons and carrots.** All three doubloons have "Look! An old Spanish Gold Coin!" and "Pirate Treasure!  It's a Spanish
Doubloon!" after "You've found a Gold Doubloon!". What comes out of the Carrot Seeds has "Use a Carrot for the Snowman's nose!"
after "Grow some Carrots!". One of them is picked at random each time the thing is taken.

**Hiding the toys.** A naughty pet collects the toys one after the other. It leaps on one, takes it in its mouth, carries it to a
corner away from the carrying case, slips behind the case, drops it there, comes out and fetches the next. When it is done it is pleased with
itself. If a toy is put into the case meanwhile, it knocks it out first. PlanNaughtyHideAllToys (plan 0x39), 0x0050D520, 1804 bytes, is
complete; GoalNaughty 0x004E1CC0 chooses only between plan 0x3A (four naughty animations) and 0x3B (making a mess). The makers left no
number for how often, and may have dropped it because it annoyed players. It cannot have been tried much, for played as written it goes wrong:

- It gives up at the first toy it cannot get to. In the Family Room that is a brush on the mantelpiece.
- As the pet lets go of a toy, the toy loses its place behind the case and drops out in front of it.
- It stops as soon as its nose is near the case, so half of the toys would lie beside it.
- It never gives up on a toy that it keeps missing.

We put these right. A mouse may still push a hidden toy out again, as mice do. It happens now and then, by choice: only when at least three toys that it can carry lie about and the case is open.
The figures are in `changes.md`.

**The pirate ship.** It is among the pictures of South Seas Island, with a complete way in and out: it comes in from the left
on the horizon, lies there for a while, turns and sails away. Only the screen saver starts it (South Seas Island.env 0x100014A0,
Launch). It may have been meant for the screen saver alone, yet it is drawn for this scene. Now it passes about as often as the
Beach's aeroplane. Its pictures have a stripe of purple along the water line that somebody forgot to take out. We leave that out,
and keep the ship behind everything else in the scene.

**Being switched on, by choice** (still absent from the code when this was written):

- **The greeting between cats and dogs** (GreetNewSpecies, goal 0x24, 0x004DCF60; UAction 399, cat 1564,
  dog 1521). A complete behaviour with an animation of its own for each species: the dog stares wide-eyed
  and pants, the cat lifts its head and then ducks it. Nothing says when it should start; "the first
  time a cat and a dog meet" is the obvious reading. Certain that it is unused, likely as to purpose.
- **Fetching on command** (VoiceBringSprite, goal 0x69, 0x004EE300). Complete. The spoken toy words now only
  look for shells, doubloons and gems (voice.md). Certain; the intention is clear.

---

## 2. Could be switched on: everything needed is there

### Sniffing another pet, the first version
One pet walks to another and puts its nose to it; the other stands still. The game uses a later
version, in which both take part face to face.

- **Evidence:** PlanSniffPet (plan 0x55) 0x00506190 and state 0x46, 0x004964D0; GoalSniffPet 0x004E9C00 does not use them.
- **Sure:** certain. **Intention:** clear that it was replaced.
- **To do:** nothing, unless as variety.

### Pets that notice a new background
Pets have a reaction to the background changing, but nobody tells them.

- **Evidence:** event 0x3B, EventBackgroundChange; no sender found (notes/goalsolo2.md).
- **Sure:** likely. **Intention:** probably for the Desktop, when the wallpaper changes (a guess).
- **To do:** possible since the Desktop is here, when its wallpaper is changed; it would be a behaviour nobody has seen.

### Older versions of things you do see
| What | Evidence | Seen instead |
|---|---|---|
| Sleepwalking | plan 0x53 0x00505DC0, state 0x0C 0x004C52E0 | dogs do sleepwalk, by another road (goal 0x59) |
| Drinking from the sink | plan 0x50 0x00504FE0 | the ordinary "be on a ledge" plan |
| Taking a better hold of a toy in the mouth | state 0x1B 0x00499050 (UAction 89); no caller found | nothing |
| Putting a pet into its basket by force | 0x00494B50, no caller | it climbs in |
| Going to an open place on the screen | goal 0x20, plan 0x22 0x004F9390 | belongs to the Desktop; nothing asks for it there either |
| A baby answering its fierce parent | the second half of plan 0x1D 0x004F7670 | fierce tug games never start in the original (OB-360); left so by choice |

All certain, except that a missing caller is always "none found". They add nothing a player would miss.

---

## 3. Something is missing

- **Dogs that answer the distant dog** in the Back Yard. Dogs do choose to, but the file with their
  answer, `_dog_backyard.scp`, is on neither CD (OB-491, Back Yard.env 0x10001520). Certain. The intention is clear, but
  the animation would have to be chosen by us. Left out by choice.
- **Hosts who remember you.** Something about the hosts of the far places is saved ("DogHostInfo Key", "CatHostInfo Key"): not
  what is known of them, only where in memory it was, and it is never read back (OB-281). Certain. Meant to bring back the
  same host; the reading half was never written. In our version they come back and remember.
- **The Adoption Kit.** A dialog (179) and its messages (7120 to 7127) for making a floppy disk with Petz to give to a friend.
  No code opens it, and it speaks of files that are not on the CDs (shell.md). Certain that it is unused.
- **Leaning up to a ledge.** A dog that stretches up to take a toy off a ledge (state 0x1D 0x00499830) is called
  for when a toy lies on a ledge of its own. In the faithful version no toy ever has one. Not settled for the original.
- **Sounds asked for that are on no disc:** nine bird calls in the scene editor, one ocean sound on South Seas
  Island (sound.md), and about thirty in the Pig's list. Certain.

---

## 4. Only a name

- **Playing with the waves** (ExploreOceanWaves, goal 0x1B, plan 0x1C). Both are empty: three bytes that
  return at once (0x004DA990, 0x004F7620). No animation belongs to it. Certain. Stays out by choice.
- **PlanLeanOnLedge** (0x2E, 0x004FBC00) and **PlanPostMating** (0x44, 0x00501E80): empty in the same way.
- **Forty-nine spare words.** The speech vocabulary has places named future01 to future49. "Get my attention", "be quiet",
  "fetch", the player's own name and the Chew Man are real words that are recognised and then do nothing (voice.md). Certain.

**Kept as a curiosity though complete: mounting.** Dogs have a finished mounting behaviour (goal 0x3D, plan 0x38
0x004FE120, state 0x45, UActions 372 to 376). Nothing starts it, probably on purpose. Stays out by choice.

**Not missing, only hardware:** a force-feedback mouse would tremble while you held, stroked or tugged at a pet. The code is
live (0x004CB9F0, called from five states), so anyone with such a mouse felt it.

---

## 5. Animations, sounds and pictures nobody ever saw

### Animations with a number that nothing plays
All certain for the main program. For breed and toy files a few of the numbers do occur, but look like coordinates;
those were not all followed. For none of them do the data say when it should play, so the intention is
unclear unless noted.

| UAction | Cat / dog | What it shows |
|---|---|---|
| 581 to 596 | 1180 to 1195 / 1143 to 1158 | sixteen in a row, most a short movement repeated while the pet looks about at random: head down as if sniffing, looking around, running and crouching on the spot, sitting up. They look like a set of ways to pass the time (a guess). Only the dog's were all looked at |
| 365, 367, 369 | 1543, 1547, 1544 / - | cats "talking" with another pet, both taking turns: angry with hissing, friendly with purring, plaintive with whimpers |
| 366, 368, 370 | - / 1489, 1486, 907 | the same for dogs: happy barks; angry barks; growls. The cat has 370 too (876), with hisses. 368 is seen under another number, 364 |
| 338 | - / 1437 | a long dog "talk": stands, sits, scratches, lifts its head, happy barks and sighs |
| 388 | 1137 / 760 | curious and a little worried: looking closely, head to one side, soft whimpers |
| 391, 392 | 868, 869 / - | a cat sits, looks up and around, sharpens its claws; the same standing |
| 415 | 1468 / - | a cat swallows, then growls or whimpers |
| 416 | 1467 / - | a cat gets up slowly from lying down, with a sigh. The Alley Cat even has its own version |
| 422 | 540 / - | a cat sits and grooms: licking, scratching, yawning |
| 423 | 1319 / 1257 | looks down sadly and goes on standing |
| 447 | 1506 / 1468 | asleep or nearly: purring; a dreaming dog |
| 453 | - / 1407 | a dog rolls onto its back and wriggles, legs in the air |
| 475 | 498 / 267 | a cat looks round and starts away; a dog shakes itself |
| 513 | 1217 / 1223 | the head follows something moving quickly to and fro |
| 579 | 1157 / 1000 | sits down and yowls or howls, lonely |
| 191 | 209 / 289 | looks at something, then away |
| 199, 278 | - / 1066, 412 | a few frames each, not looked at |
| 373, 374 | 1320, 1321 / 1256, 1254 | a scuffle with a scratch, and a loud one with yelps |
| 619 | 1682 / 1633 | empty for cats; four short variants with sound for some dogs |

### Animations with no number at all
Not counting empty ones, about 112 of the 1682 cat actions and 71 of the 1633 dog actions are reached by nothing: no number, no
other animation, no change of pose. These totals include those in the table above. A few of the rest:

- **Cats:** a handstand (805); standing on the hind legs and boxing (819) or holding the paws together (821); a crawl
  with legs spread (801); a leap through the air (927); rolling about (990).
- **Dogs:** panting, sitting up, creeping and turning on the spot; one drops flat with its paws over its head (981).
- Many are single stages of longer movements or older versions of ones that are used. One cat action (841) falls
  apart when drawn alone.
- **Breeds:** the Pig has eight such animations of its own, the Sheepdog three, the Poodle four, Dalmatian and Labrador two each, the
  Scottie one; most cats two or three.

Sure: likely, not certain. Numbers that occur in the code were counted as used, so there may be a few more; and
one could be reached in a way we did not see.

### Sounds
- **Every sound file but six is named in some list.** The six: two jewels dropping (Arabia), two steps on wood (Wild
  West), one playful Pig sound, and the Love Potion's spray. Certain.
- **Pet sounds that are listed but that no animation plays:** a cat's hiccup, a cat struggling (five), cat steps (five), fur being
  brushed (both species), a dog chewing a bone (thirteen) and plastic (five), and skidding. Also single yawns, burps, howls and
  voices of some breeds. Likely; a toy may play some of them another way.

### Pictures, words and items
- **"Should Never Appear."** That is the description of 35 garments, all of them worn only by the hosts of the
  far places. The makers were right: they are never on the shelf. Certain.
- **A "Dogz 4" logo**, bitmap 2010, for which no reference was found in the program. Likely unused.
- **No toy was found that cannot be had.** Every toy that is not on the shelf is named by a scene, another toy or
  the game itself. Likely.
- **Messages for a trial version and a test version** ("You cannot adopt a Petz until you purchase Dogz 4 or Catz 4.",
  "This Beta version of Petz 4 ... has expired."). The trial's parts are switched off in the shop version.

---

## What was not settled

- Whether any of this ever worked. None of it was run in the original.
- The breed animations with numbers 620 to 727: most are used as voices, a few (719, 721, 722, 727) were not followed.
- Whether a toy can lie on a ledge of its own in the original (section 3).
- The scenes' own pictures were not searched frame by frame.
