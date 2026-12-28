# Scene props' EType and the areas' GetWorldBoundary

## 1. Props' EType (adj 0, InitAlpoSprite's second argument)

Every scene prop has its InitAlpoSprite name / EType (scene JSON `alpo`, applied
by `sceneanim.init_alpo` / `initAlpo` after the AlpoSprite ctor).  Checked against the
DLLs: every `call [reg+0x1F8]` (AlpoSprite::InitAlpoSprite 0x00520FA0 = SetLoadInfo +
SetAdjValue(0, EType)) in each Area DLL (`tools/vcallscan.py DLL 0x1F8`), the `push EType` before
`LoadInfo::LoadInfo(short, char const *)` 0x005455A0 (thiscall, pops 8, so the first push is
InitAlpoSprite's), and the exe Init*s the DLLs call through import thunks:

| scene | prop | name | EType | where |
|---|---|---|---|---|
| Family Room | fire / window | Fire / Window | 5 / 5 | 0x10001394 / 0x10002734 |
| Kitchen | windows / sink | Window / Sink | 5 / 5 | 0x10001345 / 0x10001A65 |
| Kitchen | cabinets | Kitchen_Cabinet A..E | 5 | Sprite_Cabn::InitCabn 0x0055ACBE |
| Family Room, Kitchen, Back Yard, Snow Scene | lairs | Lair | 3 | Sprite_Lair::InitLair 0x0057A063 |
| Back Yard | blinds, leaves | Prop | 4 | Sprite_Prop::InitProp 0x00563E33 |
| Back Yard | distant dog | DistantDog | 5 | InitUtil, then SetAdjValue(0, 5) 0x10002885 |
| Beach | clouds / planes | Clouds / Planes | 4 / 4 | 0x10001D13 / 0x100022F3 |
| Beach | wave | Ocean Wave | 4 | InitProp, then the name + SetAdjValue(2, 0x24) |
| Snow Scene | snow field, trees, smoke, geese NS / EW | Snow, Trees, Smoke, GeeseNS, GeeseEW | 4 | 0x10001281, 0x10001895, 0x10001B75, 0x10001E93, 0x10002283 |
| Snow Scene | ActCold / RunAndSlide | (utils) | 5 | InitUtil, SetAdjValue(0, 5) 0x10003368 / 0x10003464 |
| South Seas Island | pirate ship | PirateShip | 4 | 0x10001283 |
| Gypsy Circus | wagon shelves | Circus_Shelves A | 5 | 0x10001399 (the only 0x1F8 call, 0x100013AA) |
| Gypsy Circus | art parts, dials, pump handle | - | -1 | no InitAlpoSprite call (faithful) |
| Wild West | pump, handle, trough, water flow | Pump, PmpH, Trough, Pmp2 | 5 | 0x10001E8E, 0x100013AA / 0x10002024, 0x100019FA, 0x10001B3A / 0x10002243 |
| Wild West | door / wanted poster | Door / WantedA | 4 / 4 | 0x1000271E / 0x10003CE1; 0x10002C03 + SetAdjValue(0, 4) |
| Toy / Clothes Closet | closet | Toy Closet / Clothes Closet | 4 | InitTClo 0x0056558C / InitCClo 0x0055FC5C |
| Adoption Center | adoption board | Adpt | 4 | tools/adoption.py |

(The PmpH and Pmp2 sprites have two InitAlpoSprite sites each, their own Init and the pump's.
Both pass 5.)  Arabia, the Trn scenes and the Editor have no props.  Sprite_Hart is the Adoption
Center's heart (EType 4, hartdirt.md).  The Area DLLs are the
same on both CDs (md5).

## 2. GetWorldBoundary (area vslot 0xA4)

`Area::GetWorldBoundary` 0x00527C50 = the playpen grown by 200 on each side.  These Area DLLs
override it (`tools/dllvtbl.py DLL --find 0x0059CA94 77`): Beach 0x10002C90, South Seas Island
0x10001B80, Arabia 0x10001760, Snow Scene 0x10002FD0, Gypsy Circus 0x100032D0, **Adoption Center
0x10001CC0** (vtable 0x100035A8) and **Back Yard 0x100023A0** (vtable 0x10005F68) all do
`top -= 1000`.  Wild West 0x10003720 does left -= 200, top -= 1000, right += 200.  The first five
and Wild West were already in `WORLD_GROW` (tools/toybeh/_foley.py, faithful/toybeh/_foley.js), where
ClipToPlaypen (`clip_to_playpen`, AlpoSprite 0x00522540) reads them.  The hosts' first
SetDrawPoint clip goes through the same function.  The effect: a toy or pet thrown up to 1000 px above the playpen top is no longer pulled
back to top - 200 in those two scenes.
