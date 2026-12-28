# Petz 4 version 4.2 against 4.00.01

What Ubi Soft's 4.2 patch changes in `Petz 4.exe`, from a static comparison of the two files.
Neither was run. The port stays on 4.00.01.

| | 4.00.01 | 4.2 |
|---|---|---|
| Source | the CDs | `petz4.2patch.zip`, archive.org item `petz442patch` (the zip holds only the exe) |
| Size, md5 | 5,582,096, 217a2c09d54e5d8b7ba5a9c60f85fffe | 4,243,456, 5fbb8b4ce25fe917d53776d3e64b014a |
| Built (PE header, UTC) | 1999-09-09 22:47:40 | 2002-06-15 01:34:25 |
| Version resource | 1998, PF. Magic, Inc. | 4.2; 2002, Ubi Soft, Inc. |

**Result:** the same game rebuilt. No change was found in pet behaviour, genetics, rendering or file
formats, and none of the changes below corresponds to a bug listed in `../orig_bugs.md` before
OB-470.

## Changes

1. **Frame timer 30 -> 50 ms.** `SetTimer(hwnd, 0x3EB, ...)` in `_WinMain@16` 0x00471AA0
   (4.2: 0x00404080) and in the unreferenced `PetzApp::Run` 0x00472810 (0x00404DB0). There is one
   frame per tick and no catch-up, so at most 20 frames a second instead of about 33. Windows 95's
   timer has a 55 ms granularity (../architecture_exe.md). That the aim was to give 2000/XP the
   old speed back is a guess.
2. **The sound lock is released** (`CDxSound::s_CS` 0x00639F18). `doStream` 0x0040C020 (0x0042F300)
   returned while holding it: OB-470. The same fault is fixed in `GPlay`, `GPause`, `GStop` and
   `GSetEffects`, which only the `XSound::XSound...Group` methods call; those have no caller in the
   exe, and none of the 657 game modules that import from the exe imports any of them. Whether this
   is the 2000/XP crash that the patch is known for is not proven.
3. **Two scene names**: "Gypsy Circus" -> "Circus", "South Seas Island" -> "South Seas", in
   `PetzApp_DoWM_COMMAND`. In 4.00.01 these are the names behind Ctrl+G and Ctrl+O
   (../shell.md, ids 11017 and 11015), and an unknown name goes nowhere. So with the 1999
   `Gypsy Circus.env` and `South Seas Island.env` the two shortcuts should do nothing in 4.2; the
   menu takes its names from the areas. Read from the code, not tried.
4. **Bitmaps 513 and 514** ("Picture No Longer Available", "Right Click to Select Image") are in
   Spanish. The other 395 resources are the same, but for the version block.
5. `verbassert.dll!InitStackTraceLibrary` is no longer called at startup or imported; `_lread` and
   `_lwrite` are not imported either. No COFF symbols. Unreferenced functions are gone.
6. The settings version constant is 0x4000004, was 0x4000007. Both print as `4.00.00`, so the
   registry key is the same. In memory (`g_ShlGlobals+0x34`) it has 0x40000000 more, and there it is also the first dword of a
   Playscene Editor scene: 4.2 writes 0x44000004 (seen in real files), 4.00.01 writes 0x44000007, and 4.00.01 refuses any scene without
   its own number (0x00536E90, 0x00537048; that 4.2 does the same is likely, not checked). The rest of the file is the same. The port
   takes both (../shell.md 3.5). These two checks and the version text of 0x0047B616 are all that reads the number in 4.00.01: `.pet`
   files (LoadInfo+0x318 = 0x0ACB0002 in real pets), `.ply`, `Travel Diary.dat` and the Publisher's sessions do not have it.

The rest of what differs is assert line numbers, `C:\Petz\` -> `C:\Petz_4\` in paths, and compiler
output (register choice, inlining, some signed instead of unsigned compares).

`XSecure::ValidRetailSerialNumber` 0x004615C0 differs slightly too. It was not looked into.

## Addresses

The 5719 exports have the same names **and ordinals**, so breed, toy and area DLLs link with
either exe. Nearly every address moved.
 that listing was cut short.
