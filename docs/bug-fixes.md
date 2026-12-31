# Fixes to the original's bugs

The faithful version has Petz 4's bugs as they are, and [orig_bugs.md](reverse-engineering/orig_bugs.md) lists them (id
`OB-NN`, what it does, where, a sketch of a fix). This is the modern version's side of that list: one row per id.
`modern/tests/parity/orig-bugs.test.ts` fails when a bug is listed there and not here.

A fix is a flag in `modern/src/core/fixes.ts` named after its id, off in `PORT_RULES` (the faithful version's behaviour) and
on in `APP_FIXES` (the game), with a test of both settings.

- **fix**: confidently not intended, and what was intended is known well enough to build. The note says what a player will
  see change.
- **safe**: a crash in the original that the faithful version already avoids.
- **keep**: invisible to a player, so not worth the change; or not a bug after all; or kept by choice.
- **moot**: the code is replaced in the modern version anyway (the speech recogniser, window handling, pet files).

"Large" in a note: it could shift how pets behave overall, so compare before and after over many hours of play.

| Id | Kind | Decision | Note | Status |
|---|---|---|---|---|
| OB-01 | visible | keep | the faithful version has the modes the wrong way round: mode 1 aligns correctly, 0 and 2 move away, and nothing shipped uses those for an align | open |
| OB-02 | crash | safe | | open |
| OB-03 | visible | keep | not a bug: the five limits are roll, tilt, head rotation, head tilt and head cock, in that order; a limit on rotation would stop pets turning round | open |
| OB-04 | visible | keep | a real slip, but the values it leaves behind are the normal ones: nothing to see | open |
| OB-05 | crash | safe | | open |
| OB-06 | visible | fix | dry run advances layer frames: a visible hitch (`OB-06`, `modern/src/sim/body/align.ts`) | **fixed** |
| OB-07 | latent | keep | | open |
| OB-08 | visible | fix | settings: the warnings about a damaged pet file and about a missing breed were kept under one name, so that turning off either decided about both at the next start; the first has a name of its own now, and what was kept under the old one counts until then (`OB-08`, `modern/src/sim/session/options.ts`) | **fixed** |
| OB-09 | visible | moot | window handling is ours | open |
| OB-10 | visible | keep | by choice: Bunnies and Pigs stay able to have babies | open |
| OB-11 | latent | moot | our own pet format | open |
| OB-12 | visible | fix | a pet's likes that are sets keep their second number when it is loaded. Without a switch: our files and our reader of the original's have it as it is (`modern/tests/sim/bring-pets.test.ts` has the faithful version's side) | **fixed** |
| OB-13 | visible | keep | a pass never has more than one goal to delete, so the wrong loop never shows | open |
| OB-14 | visible | fix | by choice: mothers go to a pet bed on their own to nest. Putting babies to bed comes after its other repairs (its partner value, the slip of OB-340, docking on the bed). Starts goals the original never ran. Large (`OB-14`, `modern/src/sim/mind/goal-filters.ts` and `goals/put-to-bed.ts`; besides the above, the baby leaves its wriggling for it, and a mother who cannot dock at the bed puts the baby down where she stands) | **fixed** |
| OB-15 | dead | fix | pets respond more readily to a toy held out to them with the cursor. Large (`OB-15`, `modern/src/sim/mind/goal-filters.ts`) | **fixed** |
| OB-16 | crash | safe | | open |
| OB-17 | visible | fix | newborns and mothers with a baby stop breaking off to watch things, as the goal's own unused settings say (`OB-17`, `modern/src/sim/mind/goal-filters.ts`) | **fixed** |
| OB-18 | visible | keep | not a bug: the same search elsewhere has the same form, so keeping the favourite most of the time is meant | open |
| OB-19 | visible | keep | not a bug: the test asks whether the pet likes the taste of milk, as the food goals do | open |
| OB-20 | visible | keep | RNG order only | open |
| OB-21 | visible | fix | a dog asked to slide on the right wall that stands beside it already jumps at once when it faces the wall, not when it has its back to it (`OB-21`, `modern/src/sim/mind/goals/perform-trick.ts`) | **fixed** |
| OB-22 | crash | safe | | open |
| OB-23 | crash | safe | | open |
| OB-24 | visible | fix | newborn dock retried for ever (`OB-24`, `modern/src/sim/mind/goals/carry-pet.ts`) | **fixed** |
| OB-25 | visible | fix | closing the birth dialog without an answer leaves the baby the name it was given, instead of the one typed last for another pet; the growing-up dialog that asks for another name (it has the same slip) then gives the next free one, or two pets would share a file (`OB-25`, `modern/src/sim/family/family-dialogs.ts`) | **fixed** |
| OB-26 | visible | fix | after it breaks off to look at another pet, a pet looks back at what it was doing instead of staring on (`OB-26`, `modern/src/sim/mind/noticing.ts`) | **fixed** |
| OB-27 | dead | keep | | open |
| OB-28 | visible | fix | when one of two in love looks at the other, the movement is about what the goal is about and the other, as in the rest of their flirting, not twice about the other (`OB-28`, `modern/src/sim/mind/goals/flirting.ts`) | **fixed** |
| OB-29 | visible | fix | some points that pets walk or turn towards are no longer mirrored to the wrong side (`OB-29`, `modern/src/sim/mind/directions.ts`, for what a pet kicks as it walks, how it rolls and how it runs into the case) | **fixed** |
| OB-30 | visible | fix | a new mark takes the place of the older of two, not nearly always of the second (`OB-30`, `modern/src/sim/mind/territory.ts`) | **fixed** |
| OB-31 | visible | fix | a pet on its way to a ledge looks at the middle of it, not at a place too far to the left (`OB-31`, `modern/src/sim/mind/goals/be-on-ledge.ts`) | **fixed** |
| OB-32 | visible | fix | a newborn crawls to the right spot on its mother (`OB-32`, `modern/src/sim/mind/goals/newborn-crawl.ts`) | **fixed** |
| OB-33 | visible | keep | only matters when carrier and carried are of different species; mothers carry only their own babies | open |
| OB-34 | visible | fix | a cat thrown to the left at medium speed lands like one thrown to the right (the size of the speed counts, not its sign; `OB-34`, `modern/src/sim/mind/pick-up.ts`) | **fixed** |
| OB-35 | visible | fix | a happy pet that looks at the player while it is stroked goes on looking (`OB-35`, `modern/src/sim/mind/petting.ts`) | **fixed** |
| OB-36 | data | fix | the case door shows its opening picture (the group is called "ForwA"); tiny (`OB-36`, `modern/src/sim/keeping/door.ts`) | **fixed** |
| OB-37 | visible | keep | replaced by the right place the first time the case moves or enters an area | open |
| OB-38 | crash | safe | a baby that is gone counts as none (`modern/src/sim/mind/coming-out.ts`) | **fixed** |
| OB-39 | visible | keep | by choice: cats' stance stays; the breeds' leg settings were made with the slip on screen | open |
| OB-40 | latent | keep | | open |
| OB-41 | visible | fix | by choice: tail, ear and face movements carry on while a pet glides from one pose to the next. Both were looked at side by side (`OB-41`, `modern/src/sim/body/ballz-body.ts`) | **fixed** |
| OB-42 | visible | keep | pets are not affected: the spots follow the ball as drawn, and the extra rotation is only for toys; one toy has spots, and it is not noticeable there | open |
| OB-43 | visible | keep | every shipped breed with textured spots has the newer file version, so nothing reaches it | open |
| OB-44 | latent | keep | | open |
| OB-45 | visible | keep | no shipped script uses it, and the only use in the code gives the right argument | open |
| OB-46 | latent | keep | | open |
| OB-47 | visible | moot | shortcut keys are ours to design; today they still go straight to the area, which can stay as the fast way | open |
| OB-48 | visible | fix | a message bottle on the South Sea island lies at the front of the beach, on the left, not up near its back (`OB-48`, `modern/src/sim/rooms/far-places.ts`) | **fixed** |
| OB-49 | latent | moot | a word has one number, its place in the list of all (`modern/src/sim/hearing/vocabulary.ts`) | **not in ours** |
| OB-50 | latent | fix | out-of-range plan (`OB-50`, `modern/src/sim/mind/goals/react-to-sound.ts`) | **fixed** |
| OB-51 | visible | fix | the Beach Ball rolls in every direction instead of two. Its pictures were looked at for this: the way it goes picks them, since with the original's table made to work (`min` for `max`) the two ways down would be swapped (`OB-51`, `modern/src/sim/toys/ball.ts`) | **fixed** |
| OB-52 | data | fix | the Pirate Flag comes to rest, and its large flapping uses the right pictures (`OB-52`, `modern/src/sim/toys/flag.ts`) | **fixed** |
| OB-53 | data | keep | not a bug: the snake does come out of its basket when the Flute is held over it. The number the faithful version's note misses is set by the Flute (Snake Basket.toy 0x10001390: half of the time, 24 to 33 frames), and the faithful version plays it too (`modern/tests/sim/toy-play.test.ts`) | open |
| OB-54 | data | fix | the tortoise has pictures for coming to a stand also when it walks to the right, where the group is called "ToStand" (`OB-54`, `modern/src/sim/toys/crawlers.ts`) | **fixed** |
| OB-55 | data | fix | a flower of the first kind in its packet shows its first two stages also after it was watered, touched or put away (`OB-55`, `modern/src/sim/toys/plant.ts`) | **fixed** |
| OB-56 | visible | keep | not a bug: 11 is the property meant, set in order after 8, 9 and 10 | open |
| OB-57 | visible | fix | toy words ignore the toy named (`OB-57`, `modern/src/sim/mind/commands.ts`) | **fixed** |
| OB-58 | dead | keep | an impossible test for a pet that already holds the toy; an earlier step deals with that, so nothing to see | open |
| OB-59 | visible | fix | between ages 12 and 30, pets act adult more often as they get older, not less. Large (`OB-59`, `modern/src/sim/mind/needs.ts`) | **fixed** |
| OB-60 | visible | fix | with a visitor about, Restore Original Colors is for the pet that was picked, not another one (`OB-60`, `modern/src/sim/session/original-colours.ts`) | **fixed** |
| OB-61 | crash | safe | | open |
| OB-62 | visible | fix | a second CarryPet redocks for ever (same root as OB-24) (`OB-62`, `modern/src/sim/mind/goals/carry-pet.ts`) | **fixed** |
| OB-63 | visible | keep | not a bug: the original too puts the ledges of a stool that is carried or falls into one pixel in the corner (0x005818FC takes one off the right edge, not the left), and so does the faithful version | open |
| OB-64 | latent | keep | removing an unknown ledge shifts the list | open |
| OB-65 | crash | safe | stool ledges deleted under what stands on them; the faithful version reads the last place | open |
| OB-66 | visible | fix | a carrot that is the snowman's nose sticks in it the same way the next time, whichever way that was (`OB-66`, `modern/src/sim/toys/plant.ts`) | **fixed** |
| OB-67 | data | fix | ... also when it was taken off and put back since: a nose that is back is taken off the list, and written down anew when the game ends (`OB-67`, `modern/src/sim/toys/plant.ts`) | **fixed** |
| OB-68 | data | fix | a carrot let go of beside the snowman falls instead of looking held for a moment (`OB-68`, `modern/src/sim/toys/plant.ts`) | **fixed** |
| OB-69 | data | fix | dogs dance to the Music Box. The goal is live and only the version number in the file stops it; the frames read correctly when that is ignored (`OB-69`, `modern/src/sim/toys/pet-goals.ts`) | **fixed** |
| OB-90 | latent | keep | coat mixing: a fur trait without a base ball | open |
| OB-92 | latent | keep | coat mixing: an ancestor without a tongue ball | open |
| OB-93 | data | keep | not a bug: the note says which of the coat's colours a marked ball is a mark upon, the file reads it back as that, and the ball's new colour area is stored beside it. With the area in its place, as orig_bugs.md suggests, the note could not be written and nothing would look different (test in `modern/tests/sim/breeding.test.ts`) | open |
| OB-140 | latent | keep | a dangling mouse's holder is read before it is tested | open |
| OB-150 | latent | keep | number reading: an "e" without an exponent | open |
| OB-151 | latent | keep | number reading: a 28-character number | open |
| OB-160 | visible | fix | a Treasure Chest saved while open stands where it stood (`OB-160`, `modern/src/sim/toys/chest.ts`); it is closed then, as in the original | **fixed** |
| OB-170 | visible | fix | a pet that takes a big lump of coal out of the bag holds a big one (`OB-170`, `modern/src/sim/toys/coal.ts`) | **fixed** |
| OB-171 | visible | fix | the Red Toy Car keeps its beep after a quit (`OB-171`, `modern/src/sim/toys/car.ts`; the faithful version's kind is "no") | **fixed** |
| OB-172 | latent | keep | Surprise bubbles: wind angle never wrapped, no visible effect (the faithful version's kind is "no") | open |
| OB-173 | visible | fix | moving the stick of the Yellow Cat Dancer swings the pom-pom (`OB-173`, `modern/src/sim/toys/cat-dancer.ts`) | **fixed** |
| OB-174 | visible | fix | Xmas lights stay on and off for a while, each at its own pace (`OB-174`, `modern/src/sim/toys/xmas.ts`) | **fixed** |
| OB-175 | visible | fix | Xmas lights and ornaments do not inherit an old colour (`OB-175`, `modern/src/sim/toys/xmas.ts`) | **fixed** |
| OB-176 | visible | fix | each of two Xmas Trees has its own decorations again, and a bare one none; they are kept by the tree's number, and what older games kept is read once the old way (`OB-176`, `modern/src/sim/toys/xmas-tree.ts`) | **fixed** |
| OB-177 | visible | fix | what hangs on an Xmas Tree takes no number of a toy that is loaded after it, which would lose what is kept of it. Wider than orig_bugs.md has it: the same happened to toys in any other room, through whatever is made while the game starts. The mist of the case's Water Spray Bottle alone took the number of the Paint Can when that was left in a room: the can lost its colour and had a second brush, a basket what was in it (`OB-177`, `modern/src/sim/keeping/records.ts`) | **fixed** |
| OB-178 | visible | fix | the wagon's shelves in the Gypsy Circus are saved under one name; games saved before keep what is on them (`OB-178`, `modern/src/sim/rooms/gypsy-circus.ts`) | **fixed** |
| OB-179 | visible | fix | the Treasure Chest, boxes and the Paint Can on the wagon's shelves (and in the Kitchen's cupboards) keep their contents and colour when the room is left (`OB-179`, `modern/src/sim/rooms/shelf.ts`) | **fixed** |
| OB-180 | latent | keep | spot factor overwritten in a copy that breeding does not read | open |
| OB-181 | visible | keep | by choice: markings that only one of a mixed pet's looks has stay there from birth | open |
| OB-182 | visible | fix | growing pets change shape gradually, and grown ones lose leftover puppy shapes (Bulldog, Labrador). Changes the look of existing pets (`OB-182`, `modern/src/sim/looks/growing.ts`) | **fixed** |
| OB-183 | visible | fix | growing pets are shaped by the right body parts; slight, seen in Bunnies (`OB-183`, `modern/src/sim/looks/growing.ts`) | **fixed** |
| OB-184 | visible | fix | a birthday no longer takes a pet's clothes off or resets how fat it is. Together with OB-185 (`OB-184`, `modern/src/sim/mind/needs.ts`) | **fixed** |
| OB-185 | visible | fix | a birthday no longer removes paint. Together with OB-184 (`OB-185`, `modern/src/sim/mind/needs.ts`) | **fixed** |
| OB-200 | visible | fix | "&" in a pet's name is not drawn (`OB-200`, `modern/src/sim/draw/text.ts`) | **fixed** |
| OB-210 | visible | fix | portrait with a baby: the mother loses her leftmost column (`OB-210`, `modern/src/sim/draw/portrait.ts`) | **fixed** |
| OB-211 | visible | fix | portrait with a baby: the mother's old right edge stays (`OB-211`, `modern/src/sim/draw/portrait.ts`) | **fixed** |
| OB-212 | latent | keep | empty picture value written for each frame and poster | open |
| OB-220 | visible | fix | a clumsy pet bumps into the case with the right part of its body (`OB-220`, `modern/src/sim/mind/walking.ts`) | **fixed** |
| OB-221 | visible | keep | toy spurting from the shelf: wrong angle unit, but the direction is random either way | open |
| OB-222 | withdrawn | keep | withdrawn by the faithful version: not a bug | open |
| OB-223 | visible | fix | when a pet leaves the Adoption Center, the others keep their proper feelings about things (`OB-223`, `modern/src/sim/mind/memory.ts`) | **fixed** |
| OB-230 | visible | fix | tips: the last line of a file counts without a newline too: each of the three message bottles has its sixth message (`OB-230`, `modern/src/sim/session/tips.ts`) | **fixed** |
| OB-231 | visible | fix | tips: the one about the Glasses is shown, though a tab is missing in its line (`OB-231`, `modern/src/sim/session/tips.ts`) | **fixed** |
| OB-241 | visible | moot | Family Tree scrolling after a resize; the window is ours | open |
| OB-242 | visible | fix | Family Tree: a mixed-breed ancestor no longer adopted is shown as "unknown/mixed", as its profile says, not as one of its breeds (`OB-242`, `modern/src/sim/session/family-tree.ts`) | **fixed** |
| OB-243 | visible | moot | width of the selected pet menu item; the menu is ours | open |
| OB-250 | visible | fix | the hermit crab and the tortoise go when their room is left only if they lie in it; in the case they are the player's (`OB-250`, `modern/src/sim/rooms/beach.ts`) | **fixed** |
| OB-251 | visible | fix | the hole meant for the Pirate Skull has it (`OB-251`, `modern/src/sim/rooms/far-places.ts`) | **fixed** |
| OB-252 | visible | fix | the Kitchen's second window and the Family Room's have a value of their own; the old one counts until they are saved (`OB-252`, `modern/src/sim/rooms/window.ts`) | **fixed** |
| OB-253 | latent | keep | basket contents could shift twice on two moves in one frame | open |
| OB-254 | visible | fix | Cleanup Area puts the other toys into the case before the baskets and the Surprise, which come last if there is room (`OB-254`, `modern/src/sim/toys/basket.ts`; the Surprise's lid goes along with the others, and is on it again either way) | **fixed** |
| OB-260 | visible | moot | a click shorter than a frame is lost; the page keeps every press and gives the game one change of a button a frame (`modern/src/shell/pointer.ts`) | **not in ours** |
| OB-261 | visible | moot | a button released during a dialog stays down; the page tells the game of it after the dialog (`modern/src/shell/pointer.ts`) | **not in ours** |
| OB-262 | visible | moot | the second press of a double click does nothing; here it whistles and is a press like any other (`press` in `modern/src/engine/session.ts`) | **not in ours** |
| OB-270 | visible | fix | a pet that needs to make a mess beside the case gives up instead of walking and docking for ever. A walk that goes round and round the case counts as given up too. Together with OB-351 (`OB-270`, `modern/src/sim/mind/goals/naughty.ts`) | **fixed** |
| OB-280 | visible | fix | brothers and sisters know each other, so they mostly stop falling in love, as parents and children already do. Affects existing pets (`OB-280`, `modern/src/sim/mind/courtship.ts`) | **fixed** |
| OB-281 | latent | fix | the dog and the cat that live in each far place are the same ones at every visit: they keep their character, what they have learnt and what they think of the player and of the pets, and the pets know them again. Look, costume, age and needs are those of every visit, so that neglect and hunger do them no harm. Kept when they leave, when the player leaves and whenever the game saves; what cannot be read means a new resident (`OB-281`, `modern/src/sim/files/host-file.ts`) | **fixed** |
| OB-290 | visible | moot | copying over another pet's file; we have no pet files | open |
| OB-291 | visible | moot | mother's file copied in by hand; we have no pet files | open |
| OB-292 | visible | fix | a scene of the player's own: an outline that was not closed takes clicks, and changes the ground, beside it (`OB-292`, `modern/src/sim/rooms/outlines.ts`) | **fixed** |
| OB-293 | visible | fix | a scene of the player's own: where the line of the horizon does not reach, or was drawn from right to left, the floor began at the top of the window; now it goes on as high as it ends (`OB-293`, `modern/src/sim/rooms/outlines.ts`) | **fixed** |
| OB-294 | visible | fix | a scene of the player's own: a mouse that is at home in one of its holes when the player leaves was gone until the next start; it stays (`OB-294`, `modern/src/sim/rooms/own-scene.ts`) | **fixed** |
| OB-300 | visible | moot | rooms stay empty after a crash before the first clean quit; saving is ours | open |
| OB-301 | visible | fix | toys buried in a hole are kept with it when the game is left, with what is in them, and the hole is as deep as it was; what older games saved loads (`OB-301`, `modern/src/sim/keeping/records.ts`) | **fixed** |
| OB-310 | visible | fix | Yarn Ball's thread vanishes when redrawn at the left or top edge (`OB-310`, `modern/src/sim/stage/strings.ts`) | **fixed** |
| OB-311 | visible | fix | a neck, limb or tail reaching far outside the window stays straight (rare) (`OB-311`, `modern/src/sim/draw/limbs.ts`) | **fixed** |
| OB-320 | visible | fix | dogs stop circling a toy after about 7 seconds, by the timer the sibling plan has (`OB-320`, `modern/src/sim/mind/goals/sniff-sprite.ts`) | **fixed** |
| OB-321 | visible | fix | a turning hop counts when it has ended, so what it was part of goes on, such as nursing. One long turn of a dog in five ends a little short, by up to 25 of 256 parts of a circle (`OB-321`, `modern/src/sim/mind/docking.ts`) | **fixed** |
| OB-330 | latent | keep | spot factor lost in parsing; no shipped file has one | open |
| OB-340 | visible | fix | parents carry their babies to the place they chose. PutToBed (OB-14) has the same slip. Large, for families (`OB-340`, `modern/src/sim/mind/goals/carry-pet.ts`) | **fixed** |
| OB-350 | visible | fix | with "Only Sound in Front" on, what goes on playing while the game is not in front is as loud afterwards as before, instead of at full volume (`OB-350`, `modern/src/platform/audio.ts`) | **fixed** |
| OB-351 | visible | fix | a pet digging beside the case gives up at once instead of fidgeting first. Together with OB-270 (`OB-351`, `modern/src/sim/mind/goals/digging.ts`) | **fixed** |
| OB-360 | visible | keep | by choice: no fierce tug games between parents and babies | open |
| OB-361 | withdrawn | keep | withdrawn by the faithful version: not a bug | open |
| OB-370 | visible | fix | with three or more pets out, all of them are considered, not only the first (rare; `OB-370`, `modern/src/sim/mind/needs.ts` and `pick-up.ts`) | **fixed** |
| OB-390 | visible | fix | pets do not go for a toy in an open hole when something draws them to it: it has to be dug up. Seldom matters, not large after all: in 12 sessions played both ways, with 15 toys buried by dogs told to, no pet did anything differently (`OB-390`, `modern/src/sim/mind/sprites.ts`) | **fixed** |
| OB-391 | visible | fix | a cat waits beside the mouse hole it has just chosen, not the previous one (`OB-391`, `modern/src/sim/mind/goals/lure-mouse.ts`) | **fixed** |
| OB-400 | crash | safe | a nursling without its mother is stroked or picked up | open |
| OB-410 | visible | keep | breeding: only draws extra random numbers | open |
| OB-411 | visible | fix | puppies born in the game get dogs' tricks; new puppies only (`OB-411`, `modern/src/sim/pet/petinit.ts`) | **fixed** |
| OB-412 | visible | fix | the markings of Alley Cat and the colours and shagginess of Poodle ancestors come through on ears and cheeks too, as with any other breed, in purebred litters as well; new litters only (`OB-412`, `modern/src/sim/family/heredity.ts`) | **fixed** |
| OB-450 | visible | fix | a Scottish Terrier of Petz II comes in as a Scottie. Without a switch, as all of OB-450 to OB-459: bringing in pets is ours (`modern/src/sim/session/bring-pets.ts`, `modern/src/sim/files/second-game.ts` and `first-games.ts`), and `modern/tests/sim/bring-pets.test.ts` has the faithful version's side | **fixed** |
| OB-451 | visible | fix | what a Petz II pet had come to think of others is lost. Of each of its 200 entries only two numbers are understood (is it empty; a time), and nothing says what the others mean: the code that could read them is not in Petz 4. It can only be built with Petz II itself at hand | open |
| OB-452 | visible | fix | a pet of Petz II that is brought in while the player is in the Adoption Center keeps its own coat, too | **fixed** |
| OB-453 | visible | fix | a Petz II file may be of any length (the page takes up to 16 MB) | **fixed** |
| OB-454 | visible | fix | the colours of a Dogz 1.0 dog are the nearest ones of Petz 4 (`nearestColour`). Those of cats were right | **fixed** |
| OB-455 | crash | fix | a list of colours ends at a line that has no number, and the game goes on | **fixed** |
| OB-456 | visible | fix | all colours are compared with those of the breed, not the first quarter of them | **fixed** |
| OB-457 | visible | fix | a pet of Dogz 1.0 or Catz 1.0 is seen in the colours it was painted in | **fixed** |
| OB-458 | visible | fix | a pet of Dogz 1.0 or Catz 1.0 is the variant of its breed that looks most as it did there | **fixed** |
| OB-459 | crash | fix | a Petz II pet whose number is below 100 keeps its coat, needs and tricks; it gets a number of its own | **fixed** |
| OB-460 | visible | fix | on the Desktop, what lies at the very back leaves no picture of itself behind when it goes (`OB-460`, `modern/src/sim/stage/stage.ts`) | **fixed** |
| OB-461 | visible | fix | in the screen saver without the wallpaper, what lies at the very back is seen too (`OB-461`, `modern/src/sim/stage/stage.ts`) | **fixed** |
| OB-462 | visible | fix | a photo as large as the screen, or larger, is made smaller for the Slide Show; one that cannot be read is passed over (`OB-462`, `modern/src/sim/session/screen-saver.ts`) | **fixed** |
| OB-470 | crash | moot | a streamed sound keeps the sound lock; a browser has no such threads | open |
| OB-480 | visible | keep | by choice: cats stay off the places marked as not for pets | open |
| OB-490 | dead | fix | by choice: when a piece of coal or a carrot is put into the snow, pets that see it go there, look at it, and half of the time admire it. What they do is the original's own code (0x10004B30), which it never reached (`OB-490`, `modern/src/sim/rooms/goals.ts`) | **fixed** |
| OB-491 | dead | keep | by choice: dogs do not answer the distant dog; the file with their answer is on no CD | open |
| OB-492 | visible | fix | a pet slides the way it was running. (The faithful version's sketch, 2 pi / 256, would have it slide sideways: the angle counts from another direction) (`OB-492`, `modern/src/sim/rooms/slide.ts`) | **fixed** |
| OB-493 | visible | fix | the Siamese host in Arabia sounds and moves like a Siamese (`OB-493`, `modern/src/sim/rooms/visitor-pet.ts`) | **fixed** |
| OB-510 | visible | fix | the case shows the new name after the birth and growing-up dialogs (`OB-510`, `modern/src/sim/family/family-dialogs.ts`) | **fixed** |
| OB-520 | visible | fix | the case shows the old name after a rename (`OB-520`, `modern/src/sim/keeping/carrying-case.ts`) | **fixed** |
| OB-530 | visible | fix | a paint spot no longer shifts by a pixel depending on the last frame (`OB-530`, `modern/src/sim/draw/spots.ts`) | **fixed** |
| OB-540 | visible | fix | when the game ends in a far place where its resident is about, the pet that was out comes out again the next time, not just some pet (`OB-540`, `modern/src/sim/keeping/pets-out.ts`) | **fixed** |
| OB-550 | latent | keep | of two error messages in one frame the second is shown twice; no frame is known to have two | open |
| OB-570 | visible | fix | a key or a click ends the Slide Show also right after a nudge of the mouse (`OB-570`, `modern/src/sim/session/screen-saver.ts`) | **fixed** |
| OB-571 | crash | fix | a pet in the screen saver that picks a garment only hosts wear looks for another toy, and the game goes on (`OB-571`, `modern/src/sim/mind/goals/screen-saver.ts`) | **fixed** |
| OB-580 | visible | fix | pets learn of the new butterfly, and praise about it counts (`OB-580`, `modern/src/sim/toys/flowers.ts`) | **fixed** |
| OB-590 | visible | fix | a damaged file is told of whatever file comes before it. Without a switch: which kind of pet a file has is only asked of a head that could be read (`loadPetFile` in `modern/src/sim/files/household-files.ts`). Only with Catz or Dogz alone installed, which is not so in this version | **fixed** |
| OB-600 | visible | fix | an Alley Cat keeps its own last ball when its clothes come off. Without a switch: ours never took more than the clothes brought (`modern/src/sim/clothes/outfit.ts`; `modern/tests/sim/clothes.test.ts` has the faithful version's side) | **fixed** |
| OB-610 | crash | fix | a pet that is to join in a duet gives up when the other has gone on to something else: there is no movement for it then (`OB-610`, `modern/src/sim/mind/goals/face-to-face.ts`). The faithful version ends a cat's plan; its dogs play an empty movement and carry on, as in the original | **fixed** |
| OB-620 | crash | fix | a `Travel Diary.dat` that is empty or has no pages is refused with a message. Without a switch: the diary is the page's, not the engine's (`modern/src/core/diary-file.ts`), as with all of OB-620 to OB-624; the tests are `modern/tests/unit/diary.test.ts` and `modern/tests/platform/storage.test.ts` | **fixed** |
| OB-621 | crash | fix | the first of two pairs can be deleted when there are three pages: the one that is left has an empty one beside it (`modern/src/core/diary.ts`) | **fixed** |
| OB-622 | visible | fix | Add Pair of Pages at End adds two pages, and a third only to fill the last pair (`modern/src/core/diary.ts`) | **fixed** |
| OB-623 | visible | fix | the diary is read each time it is opened, and OK saves what is shown, however often it was opened before (`DiaryFolder` in `modern/src/platform/storage.ts`) | **fixed** |
| OB-624 | data | fix | the question about unsaved changes has the title "Petz Travel Diary". It is also asked when only the pages shown were changed, which the original drops without a word (not in orig_bugs.md), and Escape goes back to the diary (`modern/src/shell/diary-view.ts`; seen in a browser, no test) | **fixed** |
| OB-625 | latent | moot | the Web Fun Pack is looked for under a registry key that later versions of Windows refuse; there is no registry here | open |
| OB-626 | visible | fix | a page has the pet that was chosen last, with its wallpaper, once. Without a switch: the Publisher is the page's, not the engine's (`modern/src/core/publisher/page.ts`), as with OB-627 and OB-628; the tests are `modern/tests/unit/publisher.test.ts`. A `.ply` that has the pet several times, as files that were put online do, can still be brought in (`modern/src/sim/files/ply-files.ts`, `modern/tests/player/live-pet.test.ts`) | **fixed** |
| OB-627 | visible | fix | an address keeps its `https:` or `mailto:`; `http://` is only put before one that has nothing of the kind (`modern/src/core/publisher/page.ts`) | **fixed** |
| OB-628 | latent | fix | a file that is gone is left out and named, and all others come along (`modern/src/core/publisher/page.ts`) | **fixed** |
| OB-630 | visible | fix | a pet that was praised only stands there: a feeling's number is used as a movement's | **fixed** as CH-23 in `changes.md` |
| OB-640 | visible | fix | nobody comes out of the case by itself while the player is on the way to a far place. There is no case and no door there, so the pet stayed behind in the passage: unseen, out for the game, and not to be called until the game was started again (its file was still written). What the case counts by stands still for that second or two: the time until the next pet comes, and that of the pets that come back after a start, who come that much later (`OB-640`, `modern/src/sim/keeping/calling-pets.ts`; `modern/tests/sim/passage.test.ts`) | **fixed** |
| OB-641 | crash | fix | a spray bottle still sprays when the game was tidied up (or a closet) while its mist was in the air: the mist is over, and not thrown away while the bottle has it. The original reads memory that it gave back, and crashes; in the faithful version the bottle sprays no more; the modern one, before this, ended with an error when the bottle was let go of, which it does not do any more without the fix either (`OB-641`, `modern/src/sim/toys/spray.ts`; `modern/tests/sim/toy-fixes.test.ts`) | **fixed** |
| OB-642 | visible | fix | a button of the case that the player held on setting off for a far place, and let go of on the way, is up again on arrival, does nothing by that, and works as before. There is no case on the way to see it, so the button counted as held for good: the next press acted at once, before it was let go of, and left it one picture too deep. A pet's button has no picture that deep, and there the modern version, before this, went down (`OB-642`, `modern/src/sim/keeping/carrying-case.ts`; `modern/tests/sim/case-button.test.ts`) | **fixed** |
