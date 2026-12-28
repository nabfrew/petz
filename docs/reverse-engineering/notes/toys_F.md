# Toys, sixth batch (the 37 toy DLLs left without a toybeh module)  Every ported toy is a Python module in
tools/toybeh/ with its JS twin in faithful/toybeh/ and one sceneanim FIXTURES entry (new harness key
`'place': [[toy name, [x, y]], ...]`: the toy is made with `run.make_toy` / `run.makeToy` after the
scene, tools/gen_sceneanim_fixtures.py + tests/sceneanim_cases.mjs).

## Triage

Code-section byte compare (scratch tool) and the per-DLL overridden vtable slots against ToySprite
0x005A3388 (188 slots) and its Host sub-object.

| Toy | Kind | State |
|---|---|---|
| Hair Ball | Sprite_Ball DLL (own adj, foley 0x10001290) | ported (`_ball_dll.py`) |
| Red And Yellow Circus Ball | Sprite_Ball DLL, foley forwarder 0x10001270 | ported |
| Striped Circus Ball | byte twin of Red And Yellow but adj 6 = 2 | ported |
| Soccer Ball | Sprite_Ball DLL, foley jump table 0x10001334 | ported |
| Tennis Ball | Sprite_Ball DLL | ported |
| Chewy Sneaker | Sprite_Chew DLL (subclass of Wool_Chew_Doll), foley 0x10001250 | ported |
| Mosquito | Sprite_FBug DLL (subclass of Red_Butterfly), vslot 0x2F0 0x10001180 | ported |
| Art Deco Clock | Sprite_Cloc DLL, minute chime RunUpdate 0x100012E0, foley 0x10001370 | ported |
| School Clock | byte twin of Art Deco but adj 6 = 8 | ported |
| Brown / Clear / Green Message Bottle | Sprite_Bttl DLLs, twins but adj 6 | ported (`_sprite_bttl.py`) |
| Stars / Striped / Hearts Mug | Sprite_HotC DLLs (Stars = Striped but adj 6) | ported (`_sprite_hotc.py`) |
| Perfume Spray Bottle | Sprite_Spra + Sprite_Mist DLL | ported |
| Love Potion Bottle | Sprite_Spra + its own mist pet hit | ported |
| Bug Barn | own code (ToySprite) | ported (PORT: no mice) |
| Flea Circus | own code | ported |
| Medicine Bottle | own code | ported (PORT: GetHoldPoint) |
| Cheese | Sprite_Food + Sprite_Crum | ported (GetNewCrum caller TBD) |
| Fish Food | own code, Medicine Bottle's shape + a kept bowl pointer | not ported (below) |
| Confetti Ball | own code: cursor-shake detection | not ported (below) |
| Blue / Green Carpet | Sprite_Crpt DLLs, identical code | not ported (below) |
| Yellow Cat Dancer | Sprite_PPom + Sprite_Danc | not ported |
| Surprise | Sprite_Pres + Sprite_PLid | not ported |
| Goldfish Bowl, Marble Vase, Xmas Light Box, Red Toy Car, Jack O'Lantern, Propeller Plane, Treasure Chest, Xmas Ornament Box, Xmas Tree, Flute | own code, large | not ported |

## Ported: details

- Sprite_Ball DLLs (`toybeh/_ball_dll.py`, `BallDLL(SpriteBall)`: ADJ + FOLEY `{kind: (on table?,
  base, n)}`): the kind's sound is base + (rand()>>2) % n (n 0: base) on that surface, else
  Sprite_Ball's.
- Sprite_Cloc DLLs: the Sprite_Cloc base (ctor fields, InitToyExtraCode's HangingA push, FixRects,
  RunUpdate, Draw = frame + the cuckoo clock's hands) is in Art_Deco_Clock.py as the clocks' base.
  PORT: the local time's seconds are the run clock's third value (0 without one).
- Sprite_Bttl (`_sprite_bttl.py`): ctor flags, InitToyResources' banner pick (rand()>>2) % 6.
- Sprite_HotC (`_sprite_hotc.py`): SetUsed 0x00579C80, Add/RemInHostExtraCode 0x00579D80 /
  0x00579DE0, GetEatOffset, DoDrink 0x00579CE0, IsMoreToDrink 0x00579D10; goalsolo's drink step
  now calls them (`drinkable_drink`).
- Sprays: `_sprite_spra.py` gained `ADJ7_4_TEST` (the Love Potion mist has no adj 7 != 4 plant
  test; no behavioural effect seen) and a `pet_hit` hook after the 0xE event.  Love Potion's
  `pet_hit`: each other pet, 40 % -> unknown: SetFreshPetAffinity; GetAffinity fails ->
  SetFreshPetAffinity; 35 % -> ModifyCourtshipStage(+1).  goalevent self-test case
  `aphrodisiac-potion` added.
  Note: the Love Potion DLL's mist path is "\Art\NewDownloads\Toyz\Spra_L1\Mist_L1.flm" (the port
  loads MIST_L1 from the toy's own resources, as for the other sprays).
- Bug Barn: PORT: g_MouseSprite has no mice in the port, so the 15-frame mouse nudge does nothing.
- Flea Circus: PORT: g_ShlGlobals+0x360 is `run.shl.f360`, else the run's tick (a lone scene run).
- Medicine Bottle: PORT: the bowl search needs AlpoSprite::GetHoldPoint 0x00522300 (the grab code's
  slot): without a behaviour `get_hold_point` it logs `unported` / GetHoldPoint and finds no bowl.
  The RunUpdate's second UpdateFilmstripAndRect (vslot 0x1FC) every tick is kept.
- Cheese: TBD: who calls Sprite_Food::GetNewCrum (vslot 0x2F0) was not found; the crumb is made
  and placed by the method only.

## Not ported (analysis for the next pass)

- Fish Food: RunUpdate 0x10001660 is the Medicine Bottle's with groups Feed / FeedStart / FeedStop,
  sound (rand()>>2)%3+2, and the found bowl kept at +0x3C74 (the old one released through its
  vslot 0, a smart pointer); ctor and the bowl function (0x100013D0 area) not read; RunClicksDropped
  0x100015F0 area.
- Confetti Ball: ctor 0x10001120 (fields +0x3C74..+0x3C94 = 0; 365D 366A 3667 = 1, 366C = 5);
  InitToyResources 0x100014D0 (Explode strip at +0x3C84); 0x10001590 the shake tracker reads the
  shell's cursor history g_ShlGlobals+0x2F8..+0x30C (not in the port) and the velocity
  +0x3BD8..+0x3BE4; RunUpdate 0x100018B0 explodes on state +0x3C80 == 3, whose writer was not found
  in the DLL (an exe slot?).  GetHoldPoint 0x100012B0 = (0x9A, 0x5A).
- Carpets: Sprite_Crpt InitToyExtraCode 0x005754E0 ("rolled" GetInstData), AddInHost 0x00575570,
  RemInHost 0x005755B0 (RestingB), RunUpdate 0x00575C90 (state +0x3C74, FUN_00575A20),
  DoFloatCarpet 0x00575D60; DLL InitToyExtraCode 0x10001120, GetHoldPoint 0x10001320.
- The large own-code toys and the Dancer / Surprise pairs: not started.

## TBD

- Gypsy Circus: `strips['Toyz/<name>']` in sceneanim holds the shelf's away Strip from scene.py,
  so a toy made with `make_toy` there fails in `dll_new` (a key collision in the port); the circus
  ball fixtures use the Back Yard instead.
- The Love Potion pet hit is reached only with two pets (no fixture yet; the goalevent case covers
  EventAphrodisiac).

## Click-slot overrides

(Done since: Sprite_HotC and Sprite_Crum, in `_sprite_hotc.py` and `Cheese.py`.)

Sprite_Bttl::RunClicksGrabbed 0x00572670 (banner copy); Sprite_HotC RunClicksGrabbed 0x00579C40 /
RunClicksDropped 0x00579C60; Sprite_Cloc::RunClicksDropped 0x00572E20; Sprite_Spra
RunClicksDropped; Medicine Bottle RunClicksDropped 0x100015A0; Cheese Sprite_Crum 0x00578510 /
0x00578530; Confetti Ball GetHoldPoint 0x100012B0; carpets 0x1A0 / 0x208 (0x10001320) / RunClicks
0x005755E0 / RunClicksDropped 0x00575620; Fish Food 0x1A0; Flute 0x19C 0x10001380; Propeller Plane
0x19C / 0x1A0; Red Toy Car 0x19C / 0x1A0; Xmas boxes 0x1A0 / 0x1A8; Xmas Tree 0x19C / 0x1A0 /
0x1A8; Treasure Chest 0x1A8; Marble Vase 0x1A8 / 0x1AC; Surprise (Sprite_Pres); Yellow Cat Dancer
(Sprite_PPom RunClicksGrabbed 0x00576220 / Dropped 0x00576230, Sprite_Danc 0x00576B70 / 0x00576BA0).
