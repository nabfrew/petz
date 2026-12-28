# Sound: XSound banks and DirectSound effects

Reference: `tools/xsound.py`. Web mirror and player: `faithful/xsound.js`. Test: `tests/xsound.test.mjs`, with fixtures from `python tools/gen_xsound_fixtures.py`.

Every sprite that makes sound is an `XSound`. `AlpoSprite` and `ScriptSprite` derive from it. The sprite owns a **bank**: a sound list loaded by `XSound::XSoundInit(char const *listFile)` 0x00466F60. Scene and toy code play a sound by its index in the bank. The scene ports log every play as an event; `faithful/xsound.js` turns those events into WebAudio.

## Sound lists (`TXT SOUNDS_*`)

```
Sounds root path=Art\Sprites\Area\FamilyRoom\Sounds
env_fireplaceturnon01.wav
env_firehissloop.wav
...
```

`XSound::LoadSoundList` 0x00467220:
- Loads the TXT through the sprite's library list, `XSound+4`. The file is loaded in text mode, so CR is dropped.
- The first line must start with `Sounds root path=`. Otherwise the list stays empty and an exception is raised.
- The root path is the rest of that line. It is copied to `+0x2C`, cut at the newline. With `g_ShlGlobals+0x18` set (a development flag) it is string-reversed twice. The port does not model that.
- The count `+0x1C` is the number of following lines, up to EOF or the first line that starts with `\n` (a blank line).

`XSound::GetSoundName(idx)` 0x00467DA0:
- Reads the header and then idx+1 more lines, so it returns line idx+1, the idx-th name.
- Returns `root + "\" + name` with the newline cut.
- An idx ≥ count raises "Bad sound number?!", and the play does nothing.

The 351 banks in the game data fall into these groups:

| bank | owner | sounds |
|---|---|---|
| `SOUNDS_AREA_<BASE>` | the area (its DLL) | 240 shared surface/footstep sounds (`Ptzfiles\cat\Sharedsnd\...`; the first 240 differ by floor), then the area's own from index 240 (0xF0), which the area code plays |
| `SOUNDS_AREA_<BASE>_<PROP>` | one prop (see below) | the prop's sounds |
| `SOUNDS_<toybase>` | a toy (`InitToyResources`, its DLL) | the toy's own sounds (`PlaySoundIndex`) |
| `SOUNDS_GLOBAL` (Petz 4 Rez) | `AlpoSprite::s_Sound` 0x006430B0 | the foley (`PlayFoleySound`, `PlaySurfaceContactSound`) |
| `SOUNDS_CASE`, `SOUNDS_ADPT`, `SOUNDS_DOOR`, `SOUNDS_CURSOR` (Petz 4 Rez) | the closets' case sprite, the adoption sprite, the pet door, the cursor | |
| `<breed>SND` (breed DLL) | a pet: the list its LNZ `[Sounds]` names (below) | the SCP sound verbs |
| `CATSND` / `DOGSND` / `MOUSESND` / `ROACHSND` (Rez) | lists without extensions ("Sounds root path=sounds"); no pet LNZ names them | |
| `SOUNDS_CLOT_*` | clothes | |

### Which prop has which bank

The scene JSONs (`extract/scenes/*.json`) record a prop's bank as `"sounds": "<module>/<BANK>"`, with the XSoundInit site in `"soundsVa"`. A prop without one uses the area's bank.

| scene | prop | bank | where |
|---|---|---|---|
| Family Room | fire, window | `_FIRE`, `_WINDOW` | 0x100014AB, 0x1000284B |
| Kitchen | cabinetA (the fridge) | `_KITCHEN_FRIDGE` | the cabinet loop reads table 0x1000716C (fridge, cabinet × 4) |
| Kitchen | cabinetB..E, windowA/B, sink | `_CABINET`, `_WINDOW`, `_SINK` | table 0x1000716C, 0x1000147E, 0x10001BA1 |
| Wild West | pumpHandle | `_PUMP` | `Sprite_Pump::Init` 0x10002072 (on the handle) |
| Wild West | pump | `_TROUGH` | the same Init 0x100022B0, its last XSoundInit (on the pump itself) |
| Wild West | door, wantedPoster | `_DOORS`, `_POSTER` | 0x10003D26, 0x10002D14 |
| Gypsy Circus | the seven band instruments | `_CIRCUS_BELL` … `_XYL` | `SetupBand` (`Sprite_CircusArtPart::Init` sound file argument) |
| Adoption Center | adpt | `Petz_4_Rez/SOUNDS_ADPT` | 0x005590D0 |
| Clothes / Toy Closet | closet | `Petz_4_Rez/SOUNDS_CASE` | 0x0055FDAA / 0x005656DA |

The play counts confirm these banks: the pump plays 8 sounds and its bank has 8; the handle plays 9 and its bank has 9.

## Name → WAV

`XSoundPlay` 0x00467510 calls `XMemory::XLoadFromFile(name, "rb")` 0x00416A20, which goes through `XReallyLoadFromResource` 0x00416D40 to `XMemory::XFindNamedResource` 0x00417010.

The resource name is the file name without its extension; the resource type is the extension (`WAV`). `FindResourceA` matches without regard to case. The modules are searched in this order:
1. The XMemory's library list, which is the bank's `XSound+4`: the area, toy or clothes DLL that called XSoundInit.
2. `g_ShlGlobals+0x4A0`, the exe's HINSTANCE. The exe has no WAVs.
3. For `.wav` only, `g_ShlGlobals+0x4B0`: the sound DLLs in the order `CShlGlobals::LoadResourcesAndInitMode` 0x004546E0 loads them: `Petz 4 Snd`, `Dogz 4 Snd`, `Catz 4 Snd`.
4. `g_ShlGlobals+0x4A4`: `Petz 4 Rez`, `Dogz 4 Rez`, `Catz 4 Rez`.

In the shipped data:
- 196 names do not resolve. Most are the `NONE` placeholders in toy and clothes lists. The rest are real gaps: Editor `env_birdcalls01..09` and South Seas `env_ocean08`. The original fails the load, so nothing plays.
- Six file names exist in two Area DLLs with different data (`ORGAN01..05` in Circus and CircusTrn, `ENV_SEAGULLS20` in Beach and South Seas). Step 1 picks the bank's own DLL.

### A pet's bank

`PetSprite::LoadLinezFileStuff` 0x0051A940 ends with `XSoundInit(Linez+0x3240)`: the LNZ `[Sounds]`
line (`\ptzfiles\cat\ca\casnd.txt` for the Calico), loaded through the pet's library list, so
from the breed DLL (`Catz/Calico/TXT/CASND`). Its root is `ptzfiles\cat` (or `ptzfiles\dog`); the
names are the breed's own WAVs (`bd\sounds\bd_curious02.WAV` → the Bulldog DLL), the shared ones
(`sharedsnd\all\medcat_aphrodisiac02.WAV` → `Catz 4 Snd`), and the placeholders `toy00`..`toy99`
and `none`, which do not resolve (Calico: 209 of 623 names; Bulldog: 237 of 730).

The SCP sound verbs (scp.md §6) drive the pet's own `XSoundFX` at ScriptSprite +8 volume,
+0xC pan, +0x10 pitch, +0x14 loop. `XSound::XSound` 0x00466E80 starts them at 100, 0, 0, false;
nothing resets them between actions; only `StateWaitBehindPetDoor` writes the volume, 0x56 while the pet is behind the pet door
(0x004A268A) and 100 as it leaves the state (0x004A2674). `soundPlay` calls `XSoundPlay(id, those effects)`.
`soundQueue` and `soundEmptyQueue` do nothing: `XSound::XSoundQueue` 0x00467D70 is `xor al, al;
ret 8` and `XSoundEmptyQueue` 0x00467D80 is `ret` in the shipped exe. `g_SoundPanSet` 0x00640B10
(set by soundSetPan, cleared after a play) has no reader.

## Play request → DirectSound

`XSoundFX` is `{int volume, int pan, int pitch, bool loop}`. Two places build one:
- `AlpoSprite::PlaySoundIndex(idx, loop, vol, pan, pitch)` 0x00522E60.
- A ScriptSprite's own fields `+8/+0xC/+0x10/+0x14`, set by the SCP sound verbs (`HandleSoundVerb` 0x00460650).

`XSoundPlay`:
- Plays only when `XSound+0x18` is set (XSoundInit succeeded) and sound is on: `g_ShlGlobals+0x380`, or `g_SSvGlobals+8` in the screen saver.
- Builds a `CDxSoundFX`:

| field | value | DirectSound |
|---|---|---|
| volume | `(vol - 100) * 100` | `SetVolume` (buffer vslot +0x3C): hundredths of a dB, 0 = full, -10000 = silent |
| pan | `pan³ / 100` (C division) | `SetPan` (+0x40): hundredths of a dB taken off the other channel (positive = right) |
| frequency | `pitch * 10` | `SetFrequency` (+0x44), Hz; 0 = `DSBFREQUENCY_ORIGINAL` |
| loop | `loop != 0` | `Play(0, 0, DSBPLAY_LOOPING)` |

`CDxSound::SetEffects` 0x0040D4C0 applies them. Then:
- `CDxSound::PlayCachedSound` 0x0040B1C0 reuses a cached buffer for the same name, group and effects if one is not playing.
- Otherwise `CacheAndPlaySound` 0x0040B3F0 / 0x0040B4E0 loads the sound into a free buffer. There are 80 buffers (`FindBufferToUse` 0x0040E160). When all 80 are busy, the oldest one is stopped and reused.
- `XSoundStopAll` → `CDxSound::StopAll` 0x0040D3D0 stops every buffer, whoever plays it: also as an area is left (0x005299B9).
- An owner that is deleted takes its sounds along: `~XSound` 0x00466EE0 → `CDxSound::Free` 0x0040AA20.
- `XSoundStop(handle)` stops one sound.

`DownloadArea::PlaySoundIndexMaybe` 0x00529A30 (the area's ambient sounds) also requires `g_ShlGlobals+0x381` (ambient sounds on).

## The port

The scene code logs these events (`tools/sceneanim.py`, `faithful/sceneanim.js`):

| event | meaning |
|---|---|
| `run.sound(p, idx, loop, vol, pan, pitch)` | `PlaySoundIndex` on p's bank (p = None for the area's); for a pet, its SCP `soundPlay` with the sprite's effects (`PetSprite.forward_events`) |
| `event(t, 'sound_global', idx)` | `s_Sound` |
| `event(t, 'sound_stop', idx)` | a toy's `XSoundStop` on its handle |
| `event(t, 'sound_stop_all')`, `'XSoundStopAll'` | `XSoundStopAll` (a toy's, the area's) |
| `event(t, 'freed')` | `~XSound` of a deleted sprite |
| `event(t, 'sound_file', path, loop, vol, pan, pitch)` | `XSoundPlay(char const *, ..)` 0x00467AF0: a loose WAV file (the Music Box's `Songz/<name>.wav`, exported to `data/Songz/`) |
| `event(t, 'sound_stop_mine')` | `XSoundStopMine` 0x00467D60: every sound t started |

`SoundPlayer.handle(run, events)` (`faithful/xsound.js`) plays those events:
- `bankFor` picks the bank: the area's, a prop's JSON `sounds`, a toy's `SOUNDS_<base>` in its DLL (its DLL's other classes: `CLASS_SOUNDS`; no such list, as for the Green Carpet and the Clown Hat: silent), `SOUNDS_DOOR` for the Adoption Center's door, a pet's LNZ `[Sounds]` list, or `SOUNDS_GLOBAL`.
- The effects become a per-channel gain, `10^(mB/2000)`, and `playbackRate = freq / the WAV's own rate`.
- Loops use `loop`.
- At most 80 voices; the oldest is stopped.

The AudioContext starts on the first Play, Step or click, because the browser requires a user gesture. Pause suspends it.

PORT:
- The ambient-sound switch `+0x381` is taken as on.
- A cached buffer's restart (the same sound played again while an identical cached buffer is idle) is a new voice.
- The original's sound starts when DirectSound gets the buffer; the port's starts once the WAV is fetched and decoded, a few ms later on first use.

## The WAVs' codecs
3123 of the 3685 WAV files are ADPCM (2703 IMA, tag 0x11; 420 Microsoft, tag 2), all mono, 22050 Hz. `CWave::ConvertToPCM` 0x00410EC0 has
Windows' ACM make 16-bit PCM of them. Browsers need not know these codecs: Chromium's `decodeAudioData` refuses both. `faithful/wav.js` decodes them itself, equal to
the ACM of Windows 11 in every sample of all files (`tools/gen_wav_fixtures.py`, `tests/wav.test.mjs`): the wave is as long as acmStreamSize
says, and an IMA file's last block, when cut short, stays silent (up to 46 ms). Windows 98's codec was not at hand.

## TBD
- What the Rez `CATSND` / `DOGSND` lists (no extensions, root `sounds`) are for: no pet LNZ names them.
- `XSoundQueue` (SCP `soundQueue`) timing.
