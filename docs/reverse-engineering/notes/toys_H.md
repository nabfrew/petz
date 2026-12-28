# Toys, eighth batch

Python `tools/toybeh/*.py`, JS twins in `faithful/toybeh/*.js`; labels in `labels.csv`
(merged). One original bug: OB-160. Everything was read in the disassembly (`tools/dlldis.py`).

## Ported

- **Goldfish Bowl** (`Goldfish_Bowl.py`: classes 0 the bowl, Sprite_Fish_G1, and 1 the fish,
  Sprite_FshX_G1; toys_G.md had the two names swapped). The first tick makes the fish at the
  swim rect's centre (or takes the restored one). The fish swims to random points of that rect and
  runs scripts picked by weight from three tables (idle, turned, eating; the weight column depends
  on feeding / the bowl being held); `*0` flips its direction strip, `*1` splashes the bowl. Fish
  Food's Sprite_FishInterface call reaches it. A carried bowl moves its fish by the draw-point
  delta. PORT: the swim rect of an empty comment has t = b = 0 (uninitialised stack in 0x10002850).
- **Treasure Chest** (`Treasure_Chest.py`). A press in "LatchLoc" with the stack empty opens /
  closes it (EOpen 2 after 3 ticks / 0 near the end of CloseA); closed it can be carried, open it
  cannot. Open it takes up to 4 toys with adj 8 < 100, lower than "ContainArea" and centred in it,
  drawn between the chest and its "FrontA" frame, and they can be taken out again. FixRects moves
  them with it. PORT: the PostMessage(0x85D) to the dialog window is not modelled.
- **Contents kept across a quit** (`_toy_host.py` save_hosted / load_hosted): neither class
  overrides Host::SaveToyz 0x0053DE60 / LoadToyz 0x0053DB60, so Host::~Host writes "Host <name>
  <sid>'s ListSize / AlpoInfo" and the host loading the toy calls its LoadToyz. JS loads the nested
  toys' kits ahead (`caseshelf.js toysToLoad`). OB-160: a chest quit open comes back with its toys
  behind its front.
- **Gypsy Circus wagon shelves' first fill** (`scenebeh/Gypsy_Circus.py fill_shelves`). Order: Init
  0x10001380's 8 slot draws, InitHost(2, 1, 8) at 0x10001677 -> InitFillOnce -> RealFillOnce
  0x10001FA0, then the circus attraction's draw 0x1000341B. RealFillOnce makes Gold Hoop, Short
  Stool, Red And Yellow Circus Ball, Confetti Ball x2 with InitToy(1, 0): 2 + 2 + 9 + 5 + 5 = 23
  rand(). In a session "Host Circus_Shelves A <sid>'s OnceOnly" makes it once per registry.
  ../areas.md corrected.
- **Host SetDirty**: Add / RemAlpoExtraCode 0x00521F90 / 0x00522000 dirty the host; a child's
  SetDirty goes to the host (0x00521E90); a child's DrawStacked 0x00468690 clips by its own rect.
  PORT: a child's +0x13C is taken as clear when its SetDirty is forwarded.
- **Port fix in the dirty-rect stage** (`xstage.py` / `.js` draw_sprites): a sprite whose rect
  changed was not marked +0x13C (drawn whole) if SetDirty(rect / region) had already set +0x137, so
  a carried bowl, and the carried Cuckoo Clock, were cut off at the smaller region. Every writer of
  +0x140 calls SetDirty(bool) 0x0045D300, which sets +0x13C whatever its argument.
- **Port fix, the Ringmaster's gift**: the DLL's gift table (0x10009150) spells "Red and Yellow Circus
  Ball.toy", the file is "Red And Yellow ...": Windows opens it whatever the case, the Python twin
  fell back to a generic toy (and the JS would off Windows). Both twins now use the file's spelling;
  no other toy name in the port differs in case.

## Fixtures (sceneanim)

New: Goldfish Bowl x2 (400 ticks with all three tables, both directions and the splash; carried and
put down), Treasure Chest x2 (a shell in, closed, opened; a shell in, carried closed, taken out),
Fish Food fed to the goldfish, and two sessions with a quit and reload (the shelves filled once;
the fish and the shell kept).

Changed:
- The 8 Gypsy_Circus cases that existed: the 23 draws move the stream from the first tick. Re-seeded
  only where the case's subject no longer happened: `balloon inflated` 4 -> 5, `balloon grabbed`
  4 -> 11, `blue balloon` 8 -> 1 (seed 8 made a Green one, before and after), `host brings a circus ball`
  31 -> 766. The others keep their seeds. The CircusTrn cases do not change.
- `Cuckoo_Clock: clock hung elsewhere` and the session `shelf toys: ... the clock moved on the
  wall`: 8 screens each, only while the clock is dragged, nothing else in the case (the stage fix;
  `tools/xstage.py --fixtures --only Cuckoo_Clock`: 8 frames differed from the whole composition,
  now none).

## Open

- The wagon shelves' toys are drawn from a slot table, not real sprites; their GetDropTest
  0x10001790 is not transcribed.
- The other toy hosts at a quit: quit.md.
- Confetti Ball in the cannon: a few frames' screens differ from the whole composition (they did
  before this batch); not looked into.
- Left: Jack O'Lantern, Yellow Cat Dancer, Surprise, Marble Vase, Xmas Light Box / Ornament Box /
  Tree, Red Toy Car, Propeller Plane (surveyed in toys_G.md), the Genie Lamp's wish.
