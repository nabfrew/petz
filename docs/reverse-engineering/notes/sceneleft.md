# What the scenes and toys kept as guesses (tools/scenebeh, tools/toybeh = faithful/)

Addresses without a module are `Petz 4.exe`. Cases:
`tools/fixtures_sceneleft.py`. Self-test: `python tools/emu_yarn.py 200 --js`.

## 1. State across visits

| When | Who | What |
|---|---|---|
| start-up, once | `RealInitArea` of every Area DLL | ledges, holes, the draws of the Back Yard: at the session's start, not at the first visit |
| every visit | `InitTempAlpo` (Area vslot +0x110) | the props, the random toys (crab, shell, tortoise, tumbleweed, skull, smoke, the South Seas beach toy, the Circus attraction) with real draws |
| every exit | `KillTempAlpo` (+0x114) | destructor and `delete` of each of them; the host is dismissed |

- Wild West's mood bytes, the Kitchen hum flag +0x92C and the hosts' counters are fields of the Area object: made
  once, kept as long as the program runs, **not saved**.
- Saved by the props' destructors as instance data (`"<name> <id>'s ..."`): the windows' "Open", the Family Room's
  fire, the sink, the trough's level (8 bytes: level, time; a day later 0, more than 20 minutes later one less).
- OB-250: the crab and the tortoise are killed through a raw pointer, wherever they are by then (the carrying case).
- OB-251: the South Seas treasure "Pirate Skull" lacks ".toy" in the table 0x10007190: nothing is buried.
- OB-252: the Kitchen's window B and the Family Room's window share one registry value (the same session id: toysession.md).
- The South Seas beach toys (tables 0x10007150, 0x10007190, 0x1000A144) all have toybeh modules: adj 2 == 0x42 is read
  from the toy itself; no guess list.
- Stand-ins: the trough's SpriteDrinkable slot (0x100018B0, 0x10001910) is not used by pets. SetHostCharacterInfo:
  pets3.md §5. A prop's destructor event 0xB: pets3.md §3.

## 2. s_UserStop (0x00643208, sprite 0x00643214)

`Oberon::Run` empties it once per frame, right after `XStage::DrawSprites` (0x0054A2A4..0x0054A2E8). Every setter is in
a RunClicks pass. So "for the frame of the click" is exact, and the passes after the setter in the same frame see it.
The Family Room's props test s_UserGrab and s_UserStop too (they did not in the port).

## 3. Toy physics

- **+0x3C50 (GetDropped)** is rewritten by every `AlpoSprite::RunClicks` (0x00521253): = +0x3C40 (GetGrabbing) of the
  frame before. It holds for one frame (`toybeh/_grab.run_clicks`).
- **Ledges**: `Ledge::Ledge` 0x00542FC0 is called by `Sprite_Case::InitCase` (the case's own +0x3678, not in the area's
  list), `Sprite_Stol::AddInHostExtraCode` (the stools and tables: tools/ledges.py) and the RealInitArea of the Area
  DLLs (all in the scene JSONs). `Area::AddLedge` 0x00527530 has one caller, Sprite_Stol. No toy DLL imports either. So
  nothing is missing from the list.
- **s_SoundInit** is a static: once per process, on the session here.
- **+0x3BA0 (bounced)** is cleared every frame by RunAlways (below); the port left it set after the first bounce, so a
  ball faster than 3 restarted its roll strip every frame.

## 4. PlayFoleySound (vslot 0x2AC) of a sprite that is no toy

`PetSprite` 0x0054C2B0 and `MouseSprite` 0x00547540 do nothing (`ret 8`); `Sprite_Cabn` 0x0055BCE0 has its own; every
other sprite (cursor, g_EmptySprite, props) has `AlpoSprite`'s 0x00522EC0. `goalmisc.sprite_play_foley_sound`.

## 5. AlpoSprite::RunAlways 0x00521680 and the Yarn Ball's thread

Between RunClicks and RunUpdate, for every sprite, after its Host::RunAlways: +0x3666 = 1, +0x3694 = 1, +0x3BA0 = 0, and
the draw rect is put in front of the log +0x3BA4 (count +0x3BA8; at 8 the last is dropped first). On the shelf too: a
bowl's, seed's or vase's own RunAlways goes on in the case.

Readers of the log:

| Who | Use |
|---|---|
| `PetSprite::GetSpriteDrawRectLog` 0x0051E4E0, `GetSpriteDrawPointLog` 0x0051E530 | the pets' guess where a target will be (pounce, fetch, blend-align); entry i when count > i, else the present rect. The cursor has a log too |
| `Sprite_Bask` 0x00570470, `Sprite_Pres` 0x0057E500, Marble Vase 0x100017D0 | FixRects: the children go where the host went since log[0] (OB-253) |
| `Sprite_Door::FixRects` 0x00562397 | the pets inside move only when the log is not empty |
| Yarn Ball RunUpdate 0x10001470 | trail[0] = log[0]'s centre - the draw point |

Yarn Ball Draw 0x100017A0: `scene.draw_thread`. No thread unless the host is an Area and Draw's clip rect lies inside the
port (edges included). Each trail point gives two walks, start -> knee -> end; a step in x when `s % (rest of both
spans) < rest of the x span`, `s = (s * 32154 + 1) % 12345` from 0 at each Draw; 4 pixels a step, each 0x50 or 0x59 by
a new s; the only other clip is the size of the port's memory. No rand().

## 6. Cleanup Area

- **SetAdjValue(4, 100)**: the spray bottles' mists (Flea, Love Potion, Perfume, Water: 0x100011F5), the Yellow Cat
  Dancer's pom (0x10001226), the Xmas lights and ornaments hung or not physical (0x10001591, 0x10001551) and what
  hangs on the Xmas Tree (0x10001DF4, 0x10001EFC, 0x100020B9; -1 again when it comes off, 0x10001FC5). Nothing else in
  the exe, the Toyz, the Area or the Clothes DLLs. All were ported.
- **Cleanup order** (vslot 0x1C8 / 0x1CC, +0x3B9C): 1 from the ctor; 0 once put in the case (0x0055F140), a Kitchen
  cabinet (0x0055BC90) or the Circus shelves (0x10002000), the only SetCleanUpOrder calls. Not saved.
  Sprite_Bask (0x0056FF90) and Sprite_Pres (0x0057DC80) return 2, Sprite_PLid (0x0057DA30) 3, but without AlpoSprite's
  `const`: new slots at the end of their vtables, 0x1C8 stays AlpoSprite's in the exe's and all 540 DLL vtables, so
  Cleanup never sees them (OB-254). The same three AddAlpoExtraCode turn adj 0xE from
  1 to 0 (read by the pets' MeetFoodFinickinessRequirement).
