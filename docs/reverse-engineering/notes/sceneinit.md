# How the playscenes set themselves up: start-up, entry, exit

Read again in full for Arabia, Back Yard, Beach, Gypsy Circus, Snow Scene, South Seas Island, Wild West and the five
`*Trn` DLLs. The port was split this way (48e5238, sceneleft.md 1); this pass found no
difference in the draws, their order or what is kept, so no case moved. Addresses without a module are `Petz 4.exe`.

## 1. Who calls what

| When | Exe | DLL part (area vslot) |
|---|---|---|
| start-up, once | `Oberon::LoadArea` 0x0054AD90 -> DLLNew (an area whose name is in the table already is skipped) | ctor; RealInitArea (+0xC4), which calls `DownloadArea::RealInitArea` 0x00528E40 (toys filled and loaded) first |
| every entry | `Area::RealGoToArea` 0x005280D0 | RealGoToArea (+0x100, only the Beach's), then InitTempAlpo (+0x110), then the case, the pets, the mice |
| every exit | `DownloadArea::RealExitArea` 0x005299B0 -> `Area::RealExitArea` 0x005282D0 | RealExitArea (+0x104): DismissHost (+0x138) first; KillTempAlpo (+0x114) before the pets are hidden |

No area counts its visits. Only the Circus (its attraction exists already) and a Trn (+0x90C) do less on a later one.
LoadArea's other caller is the DirSpy (0x0048BDD6: a new file in the Area folder), which makes only the new area.

## 2. Per scene

| Scene | Once | Every entry | Every exit |
|---|---|---|---|
| Arabia | 0x10001780: 5 ledges; host pointer, +0x924 = 0; no rand() | InitTempAlpo 0x10001A60 empty | 0x10001A40: DismissHost 0x10001FC0; KillTempAlpo 0x10001A70 empty |
| Back Yard | 0x100023C0: 2 lairs, 10 rand() + 4 rand2 (0x1000264F..0x100027A9: the ambient state), the DistantDog | 0x100029F0: blinds, leaves A, B, C; no rand() | 0x10002C60: the four deleted |
| Beach | ctor 0x100026B0: birds +0x90C, 1 rand(); no RealInitArea of its own | RealGoToArea 0x10002CB0: 4 rand() (wave, direction, cloud, plane); 0x10002DB0: 3 clouds, plane, wave, crab 30 %, shell 30 % (toy, then x, y) | 0x10003440: the props, the crab wherever it is (OB-250), every toy in the area with adj 2 == 0x1A |
| Gypsy Circus | 0x100032F0: host pointer, +0x924 = 0 | 0x10003360: the wagon shelves; only while neither exists: 50 % band (2 more rand()) or balloon machine | 0x10003340: DismissHost 0x100043C0; 0x10003E70: the shelves only, so the attraction and its balloon stay |
| Snow Scene | 0x10002FF0: 2 lairs, 7 draws from 0x100031DE, ActCold / RunAndSlide | 0x10003A20: snow field, 4 trees, geese, then 1 rand(): smoke or none | 0x10002790: DismissHost 0x10004390 (the host saved, not made to drop anything); 0x10003DA0: all deleted |
| South Seas Island | 0x10001BA0: host pointer, +0x924 = 0 | 0x10001C10: the ship, a beach toy, the treasure 0x10001E80 | 0x10001BF0: DismissHost 0x10002810; 0x100021F0: the ship, the toy if this area is its host. Holes and treasure stay |
| Wild West | 0x10003760: 6 ledges, host pointer, +0x924 = 0 | 0x10003A90: pump, door, western toy 5 %, poster, tortoise 10 %, tumbleweed 10 % | 0x10003040: DismissHost 0x100044F0; 0x10003FC0: pump, door, the western toy if this area is its host, poster, tortoise wherever it is (OB-250). Tumbleweeds stay |

- DismissHost does nothing without a host. Then +0x924 ("a host has appeared") stays as it was, so after a host that
  left by itself the next visit's tries still have the 80 % skip; after one that was dismissed they do not.
- The host's DetachSprites(5, 0x29A) draws one rand() if it holds something: the only draw of these exits.
- South Seas KillTempAlpo also asks `dynamic_cast<AlpoSprite *>` of the toy's host (0x10007858): never true for an Area.
- Trn (all five: the same code): RealGoToArea 0x0052A2A0, 56 updates on the first visit of the program run, 28 after
  (the switch comes one update later); RealExitArea 0x100012A0 clears the sound flag +0x920. Nothing to dismiss.

## 3. Where the port's order differs and cannot be seen

Wild West makes its western toy before the poster, the port after it. Both are in the area when FixZOrder(true)
sorts the whole list on rect bottom + z; the poster's z is -55000, so they never tie, and the numbers
(+0x3B98) are given anew at the start of every Oberon::Run.

## 4. Cases

Each travel scene is entered twice through its Trn and left the first time with its host there (`expect`: DismissHost
reaches DetachSprites, in the Snow Scene SetHostCharacterInfo). The host's own detachSprites event is not in the
fixture: a brain's events are written at the pet's next update, and it is freed first (event `freed`).
"started at the Beach": "Oberon's Area" = Beach, so InitOberon itself enters it. "Wild West eight times": all
three random toys.
