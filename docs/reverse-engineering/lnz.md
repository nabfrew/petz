# LNZ ("Linez") format, as read by Petz 4.exe

Reference parser: `tools/lnz.py` (`--check-all` parses all 78 `res/**/*.lnz` with no errors).
All addresses are VAs in `Petz 4.exe` unless they are prefixed MSVCIRT (game/catz4/MSVCIRT.DLL).
Offsets like `+0x3220` are fields of the `Linez` object (which derives from `XSpeciesInfo`).
"TBD" marks anything not proven from code.

## 1. Loading pipeline

| Step | Function | What happens |
|---|---|---|
| entry | `Linez::LoadLinezFile` 0x0044AF10 | `SetDefaults` 0x004494B0, then `ReallyLoadLinezFile(name, seed, XBallz*, cache)` |
| sex/raw variant | `Linez::LoadSexLinezFile` 0x0044B0B0 → `LoadSexLinezFileIfExists` 0x0044AF40 | first tries `<dir of name>\raw_<basename>` (string `"raw_"` 0x0061D998), using `XMemory::TestLoadFromFile` 0x00416980 (returns 0 = exists, file or resource). If it exists it is loaded instead of `name`. Used by `XPhenotype` (bred pets) and `LnzInfo::LoadAdultSexLinez`. |
| | `Linez::ReallyLoadLinezFile` 0x0044B0F0 | `numBallz (+0x08)` = `XBallz+0x150` (BHD `numBallz`) or -1. Seed 0 → `max(rand(),1)`. Calls `LinezCache::SetupCache(name, seed, libList(+0x8B8), memText(+0x8B4))`, then decodes sections (section 4) |
| cache | `LinezCache::SetupCache` 0x0040F820 | `strcpy(cache.name, name)`; `cache.seed (+0x104) = seed`; `srand(seed+1)`; `letterSeed[i] = rand()>>2` for i = 25 down to 0 (so 'z' takes the first rand). If text was given in memory, parse it once; otherwise loop `text = _readFile(name)`; `name = _parseFile(text)` until it returns NULL. Then `Randomize` 0x0046BA90, qsort the section dictionary. |
| read | `LinezCache::_readFile` 0x0040EDC0 → `XMemory::XLoadFromFile(name, "rt", 4, 1)` 0x00416A20 | text mode: `XReallyLoadFromResource` 0x00416D40 drops **every** `\r` byte and appends NUL |
| lookup | `XMemory::XFindNamedResource` 0x00417010 | resource type = extension (`GetExtension` 0x0046B7F0), resource name = file name without directory and extension (`GetFilenameWOExtension` 0x0046B840: after the last `\`, cut at the last `.`). Searched in the pet's library list, the exe, the WAV list (`.wav` only), then all `*_Rez` modules. The external file is tried before or after the resource according to `g_ShlGlobals+0x18`. **The directory part of `\ptzfiles\cat\catmaster.lnz` is ignored** in resource mode. |
| kitten | `Linez::GetKittenLnzFileName` 0x00448A20 | `<directory of cache.name>` + `[Little one]` |

`tools/lnz.py` emulates lookup with: same directory first, then `*_Rez` directories, then any other match under `res/`.

## 2. Text layer: `LinezCache::_parseFile` 0x0040F0F0

At the start of **each** file: `srand(cache.seed)`, the per-file random list (+0x198) is emptied, the sequential counter (+0x194) = 0. All state below (`inSection`, `isDefault`, `skip`, `varCount`, `chosen`) is local to one file.

For each line (split on `\n`; CRs are already gone):

1. Skip leading `isspace` characters, but do not pass the `\n`. End of text → stop.
2. Line starts with `;` or `//` → ignored completely (**does not** end a section).
3. If `inSection` and (line is empty **or** starts with `[`): if not `skip`, append an empty line (section terminator). Clear `inSection/isDefault/skip`. **A blank (or white-space-only) line ends the section.**
4. Line starts with `[`: truncated after the first `]` (text after `]` is dropped; no `]` → the game writes through a NULL pointer). The name keeps its brackets and is **case-sensitive**. `inSection = 1`; `skip = name already in the dictionary` (**first file in the chain that defines a section wins, wholesale; master files cannot add lines to it**). `[Default Linez File]` (0x0061AC50) sets `isDefault = skip = 1`. Otherwise a new section entry is created.
5. Empty line (outside a section): ignored.
6. Not in a section: logged `#### WARNING: line in lnz file not inside section: %s` and dropped (this also applies to `#` lines; real case: `CH-WESTHOST.lnz` line 395 `##`).
7. `#` line (variation header), in a section:
   * skip white space after `#`; `##` → `varCount = chosen = 0` (end of block).
   * else `n = atoi(...)`; skip one character and then digits.
   * if `varCount > 0` (a block is open): `varCount = n` — this is the label of the variant whose lines follow.
   * else (first header of a block): pick `chosen` (1..n), then `varCount = n`:
     * suffix `.<digit...>` k: `chosen = randlist[k] % n + 1` (list grown on demand with `rand()>>2`; sequential counter not advanced)
     * suffix `.<letter>`: `chosen = letterSeed[tolower(c)-'a'] % n + 1` (non-letter → out-of-bounds read)
     * no suffix: `chosen = randlist[counter++] % n + 1`
     * `n == 0` → integer division by zero (crash).
   * So `#3 ... #2 ... #1 ... ##` = 3 variants; the first header both sizes the block and labels variant 3.
   * Because `srand(seed)` is called per file, `randlist[i]` is simply the i-th `rand()>>2` after `srand(seed)`: a given seed always picks the same variants. Letter seeds come from `srand(seed+1)` and are shared by all files in the chain, so `#n.A` blocks with the same letter and size choose the same variant everywhere (used for matching coat variants across sections/files).
   * Variation state is **not** reset at section boundaries; `#` lines inside skipped (duplicate) sections still consume random numbers.
8. Other lines: if `varCount > 0 && varCount != chosen` → dropped. If `isDefault`: the first such line, **raw (not comment-stripped)**, becomes the name of the next file. Else if `skip` → dropped. Else appended after `_stripComments` 0x0040F6B0: cut at the first `//` or `;` (whichever is first); if something was cut, trailing white space is trimmed; **if there was no comment, trailing white space is kept** (e.g. `[Breed Name]` of Calico is `"Calico "`).
9. End of file: if `inSection && !skip`, append the terminator.

`_pickVariationSection` 0x0040EF70 is a standalone copy of the same pick logic.

Dictionary access (`LinezDict`): `SetFilePosition` 0x0040EC40 (bsearch when sorted, else strcmp scan), `GetNextLine` 0x0040ECF0 (NULL at the terminator), `LinezGetz` 0x0040F9B0 (first line, copied with size limit; false if none), `GetAOneIntLine` 0x0040FA20 (`atoi` of the next line; value **unchanged** if no line), `GetATwoIntLine` 0x0040FA70 (`istrstream >> a; SkipComma; >> b`).

## 3. Number parsing (must be emulated exactly)

* `atoi` (MSVCRT): leading white space, sign, decimal digits, stops at anything else. Used by every "one value per line" section.
* `istrstream >> int` (MSVCIRT 0x780A51FF, `getint` 0x780A503B, `ipfx` 0x780A46FD, `eatwhite` 0x780A49A2), flags = skipws, basefield 0:
  * `ipfx`: if the stream state is not good → set fail, **value unchanged**. Skip white space; reaching the end sets eof → fail, **value unchanged**.
  * `getint`: optional `+`/`-`; `0x`/`0X` → hex; a leading `0` → **octal** (`"08"` reads `0`, the `8` is left for the next read; `"010"` = 8); max 15 characters. Reaching the end of the line sets **eof** even on success. If no digit was accepted: fail, the characters are put back and the value is set to **0** (`strtol("")`); each put-back clears eof again (0x780A5115), so a line ending in a lone `-` or `0x` has fail without eof. Every later read on that line fails and leaves its target unchanged.
  * A failed read never consumes text, so loops of the form `while(!eof)` hang on garbage (see section 6).
* `>> double` (0x780A44C0): `ipfx(0)`; `n = getdouble(buf, 28)` into an uninitialised 28-byte stack buffer; **if n > 0 the value becomes `strtod(buf, NULL)`** (MSVCRT import 0x780A901C) even when getdouble set fail, so a lone `-` or `.` reads **0.0**; if n == 0 (nothing accepted) it is unchanged. `getdouble` 0x780A4D46 (VERIFIED: tools/lnz.py `read_double` / `strtod` = faithful/lnz.js equal the game's own MSVCIRT / MSVCRT code under Unicorn, `python tools/emu_tests.py istream`; tests/lnz_istream.test.mjs), one char at a time with `sgetc` / `snextc`, up to 28 chars:
  * end of text → eof, stop;
  * `+`/`-` only as the first char or right after the `e`;
  * `.` once and only before the `e`;
  * `e`/`E` once (it also closes the `.`);
  * a digit counts as mantissa (before the `e`) or exponent;
  * anything else stops and is not consumed (`1.2.3` reads 1.2 and leaves `.3`; `1e5e6` reads 1e5).
  * Afterwards an `e` with no exponent digit (also `e+`) is put back: `sputbackc(buffer[i])` 0x780A1E90 steps the stream back one char **and stores `buffer[i]` there**, `i−1`, eof cleared. `buffer[i]` is the byte after the last one read: stale stack (OB-150; the port keeps the stream's own char). So `1e,2` reads 1.0 and the next read starts at the (overwritten) `e`; `1e+` reads `1e` → 1.0.
  * fail if no mantissa digit was read or 28 chars were (then `buffer[28] = 0` writes one byte past the buffer, OB-151).
  * If the stale byte put back is 0xFF, sputbackc's result reads as EOF and fail is set too.
  * `strtod` 0x78015DA4 is not correctly rounded: `_ld12tod` 0x78001D23 rounds up only if the round bit is set and `_ZeroTail` 0x78027F64 finds a bit below it, and that test starts one bit late, so a remainder of exactly 1/2 or 3/4 of a unit is dropped (`27934835143175743` reads as 27934835143175740). It takes more than 15 digits or a positive exponent. An underflow gives +0.0. The port does both; PORT: its powers of ten are exact, the original's are 80-bit products, so about 1 in 30000 random numbers of 18+ digits is 1 ulp off. The numbers `>> double` reads in the shipped LNZ / CLZ files have at most 4 characters.
* `SkipComma` 0x004063A0: `ws`; if not eof: `>> char c`; if `c != ','` putback. So separators may be commas, white space, or both.
* `FixColor` 0x0044F720 (also inlined in many places): `0→244, 255→245, 8→248, 9→7`.

## 4. Sections, in the order `ReallyLoadLinezFile` processes them

Defaults are from `Linez::SetDefaults` 0x004494B0, `XSpeciesInfo::SetDefaults` 0x004662F0, `Linez::SetBallInfoDefaults` 0x00449440. A section is only applied if present; reads of missing lines leave the default.

### 4.1 `[Texture List]` — `Linez::ParseTexture` 0x00448B30
Per line: `>> char[256] file`; if `strnicmp(file,"end",3)==0` stop the section (0x00618EC0). `>> int flag` (local, not reset between lines). If not eof: `>> p1` (default 256), SkipComma, `>> p2` (default 256). `solid = flag > 0`; `level = flag > 1 ? (10 <= flag < 150 ? (flag-10)/10 : 0) : -1`. `XTexture(libList, file, p1, p2, solid, level)` 0x0046D770; a load failure logs `texture '%s' did not load` and stores NULL. Index = line number. List at +0x8CC. The XTexture keeps a clone of the library list (`libList->vslot 8`, +0x124) and gets its pixels from `XTiled::FindTiled` 0x0046D490: the process-wide `s_XTiledTextures` 0x00641710 is searched (last to first) for a live XTiled with the same name (`_stricmp`), bounds, remap flag and ramp, **not** the same library, so the first load of a name decides its pixels for every later texture of that name and spec; otherwise a new XTiled (`new(0x184)`, its XMemory on the cloned list) is made and `InitAndTile` 0x0046D180 loads the BMP through a Filmstrip on that list: `XFindNamedResource`'s order, the pet's own list first (its breed DLL(s), then the area's), then the exe and the Rez modules. No BMP name is in two modules, so the shared cache is invisible in shipped data.

### 4.2 Scalar sections
| Section | Reader | Field | Default |
|---|---|---|---|
| `[Num Ballz]` | atoi (`GetOneIntVal` 0x00449880) | +0x08 | BHD numBallz or -1 |
| `[Lnz Version]` | atoi | +0x14 | 1 |
| `[Species]` | atoi | +0x18 (0 toy/critter, 1 cat, 2 dog) | 0 |
| `[Draw Linez Before Ballz]` | atoi | +0x3220 | 1 |
| `[Circle Render Mode]` | atoi | +0x3224 | 0 |
| `[Line Render Mode]` | atoi | +0x3228 | 0 |
| `[Default Glue Ball]` | atoi | +0x322C | -1; after key balls: if <0 → `max(chest,0)` |
| `[Z Shade Slope]` | atoi | +0x3230 | 0 |
| `[Force To Female]` / `[Force To Male]` | atoi | +0x3234 / +0x3238 | 0 |
| `[Draw Small Balls]` | atoi | +0x323C | 1 |
| `[Body Extension]` / `[Face Extension]` / `[Ear Extension]` | atoi | +0x118D8 / +0x118DC / +0x118E0 | 0 / 0 / 100 |
| `[Sounds]` | first line (`GetOneStrVal` 0x00449A40) | +0x3240, 260 bytes | "" |
| `[Breed Name]` | first line | +0x3344, 100 bytes | "" |
| `[Little one]` | first line; `"X"` → "" | +0x33A8, 260 bytes | "" |
| `[Additional Frames]` | first line | +0x34AC, 260 bytes | "" |
| `[Leg Extension]` | 2 lines, atoi each (`GetTwoIntVal` 0x00449B50) | +0x118E4, +0x118E8 | 0, 0 |
| `[Head Enlargement]` | 2 lines | +0x118EC, +0x118F0 | 100, 0 |
| `[Feet Enlargement]` | 2 lines | +0x118F4, +0x118F8 | 100, 0 |
| `[Default Scales]` | 2 lines: pet scale, ball scale | +0x118FC, +0x11900 | 100, 130 |
| `[Head Rotation Limits]` | one line `a, b` (`GetTwoIntOneLineVal` 0x00449CB0) | +0x35B0, +0x35B4 | -80, 80 |
| `[Head Tilt Limits]` | one line `a, b` | +0x35B8, +0x35BC | -75, 75 |
| `[Default Linez Thickness]` | atoi | local, used by `[Linez]` | 100 |

String values are the comment-stripped line (trailing blanks kept if there was no comment).

### 4.3 `[No Texture Rotate]`
If present: all 512 `rotate` bytes (+0x8E0 + ball*20) = 1, then each line `v = atoi`: the first line `-1` → all 0 (logged); else `rotate[v] = 0`.

### 4.4 `[Head Shot]` (BallState at +0x30DC)
`+0x30F0 = petScale`. Lines in order (atoi): frame (+0x30DC), rotation (+0x311C), roll (+0x3124), tilt (+0x3120) — these four go through one temporary that is stored even when the line is missing (stale value; initial value TBD); head rotation (+0x3130), head tilt (+0x3134), head cock (+0x3138) — unchanged if missing; line 8 `R, L` eyelid height (+0x314C, +0x3150); line 9 eyelid tilt `a, b` (a → +0x3140, b → +0x313C); line 10 eye target `x, y`: if either is non-zero, +0x315C = x, +0x3160 = y, +0x3164 = 1.

### 4.5 `[Key Balls]`, `[Eyes]` — `XSpeciesInfo::ParseKeyBalls` 0x004663B0
`[Key Balls]`: 10 ints at +0x874 reset to -1, then up to 10 atoi lines: head, chest, neck, jaw, tongue1, tongue2, chin, nose, butt, belly. Always computed: `hasTongue (+0x89C) = tongue1>=0 && tongue2>=0`, `+0x89D = hasTongue && chin>=0`, `+0x89E = hasTongue && jaw>=0`. `[Eyes]`: line 1 `rightEye, leftEye` (+0x8A0, +0x8A4), line 2 `rightIris, leftIris` (+0x8A8, +0x8AC). Defaults -1.

### 4.6 `[256 Eyelid Color]` (EyelidInfo +0x35C0)
`GetATwoIntLine(+0x35C0, +0x35C8)`; `FixColor(+0x35C0)`; copy to +0x35C4. Defaults 244, 244, -1. The second value (+0x35C8) is the eyelid's **colour group**: `XBallz::SetGroupIndex` 0x0042CAED, `SetGroupColor` 0x0042CBDE and `SetGroupBallIndex` 0x0042CC8E recolour the eyelid (+0x35C0 = the new colour, or the LNZ copy +0x35C4 when it is < 0) when their group equals it, so painting that group paints the lids too (tools/paint.py SetGroupColor). `XSex::MixEyeLidColor` 0x00463E44 sets it to −1. -1 (the default) = the lids follow no group.

### 4.7 `[Add Ball]` (records 0x38 bytes at +0x15110, count +0x0C, copied to +0x10)
Per line, each value followed by SkipComma: `base, x, y, z, color(+0x10), outlineColor(+0x14), speckle (discarded), fuzz(+0x18), group(+0x1C), outline(+0x20), ballSize(+0x24), bodyArea(+0x28), addGroup(+0x2C)`; if !eof `texture(+0x30)`; if !eof `sizeBaseBall(+0x34)` (>=0 sets +0x15108). Per-line defaults: base -1, xyz 0, color 248, outlineColor -1, fuzz 0, group -1, outline -1, ballSize 0, bodyArea 0, addGroup 0, texture -1, sizeBaseBall -1. FixColor on color and outlineColor.
**Chaining:** if `base >= numBallz`, `base` is replaced by the parent add ball's (already resolved) base and the parent's offset is added to x/y/z. Add ball *i* has ball index `numBallz + i` (67 for the first cat/dog add ball).

### 4.8 `[Thin/Fat]`
Arrays thin[512] (+0x11904) and fat[512] (+0x12104) zeroed. Per line: `ball, thin, fat` (SkipComma between). No bounds check on `ball`.

### 4.9 `[Omissions]`
bool[512] at +0x35CC cleared; each atoi line sets `omit[v]`.

### 4.10 `[Move]` (count +0x12904, records 20 bytes at +0x12908)
Per line: `ball, x, y, z` (int, long, long, long, SkipComma after each); if !eof (after `ws`, 0x0044BB9B: a trailing blank is no 5th field) a 5th int (+0x10), else +0x10 = ball. The 5th field is the **reference ball** whose orientation the offset is given in: `XBallzData::MoveBallz` 0x00426520 (species 0 only) rotates `(x, y, z)` by the reference ball's rotation bytes (`sRotatePoint(v, b7, b8, b6, 0)` of `ball[ref]` in each raw frame) before adding it to `ball` (tools/ballz_pose.py `_move_ballz` = faithful/pose.js, key `key2`). `Linez::GetBallMove(ball, ref)` 0x00449250 finds the record with both (ref < 0 means ball itself); its callers are XSex's ear / extra / base offsets (CheckForExtraOffset 0x004624C0 passes −1).

### 4.11 `[Project Ball]` (count +0x1B26C, records 12 bytes at +0x1B270)
Per line: `stationary, projected, amount`. Afterwards +0x1B268 = 1 if any index >= numBallz.

### 4.12 `[Linez]` — `Linez::ParseALineSpec` 0x0044D600, `AddLineSpec` 0x0044D930
Specs 40 bytes at +0x37D4 (counts +0x37CC/+0x37D0), per-ball lists at +0x87D4 + ball*40 (count + byte indices). Per line: `start, end, fuzz(+8), color(+0x14), leftColor(+0x18), rightColor(+0x1C), startThick(+0xC), endThick(+0x10), A, B`, SkipComma after each, no eof checks. Defaults: fuzz 0, color -1, left/right 244, thickness = `[Default Linez Thickness]`, A -2, B -1. `+0x20 = A`, but A == -2 → `(left == -1 && right == -1) ? -1 : 0`. `+0x24 = (B == -1) ? (DrawLinezBeforeBallz == 0) : (B != 0)`. FixColor on the three colours. If `omit[start] || omit[end]`: log `#### WARNING: drawing line to omited ball` and drop (58 such lines in the shipped data). Per-ball lists store the spec index as a **byte**.

### 4.13 `[Ballz Info]`
Resets color[512] +0xD7D4 = 248, outlineColor +0xE7D4 = 244, outlineType +0xEFD4 = 2, baseColor +0xDFD4 = color, group +0xF7D4 = -1 (fuzz/sizeDiff/texture are **not** reset). Line *i* describes ball *i*: `color, outlineColor, speckle (discarded), fuzz(+0x1CA70), outlineType, sizeDiff(+0x1D270), group, texture(+0x8DC + i*20)`, SkipComma after each; values missing at the end of a line keep their previous value. FixColor on color and outlineColor. Then `CleanupTextureInfo` 0x00449160 (texture whose list entry is NULL → -1; **no bounds check** against the texture count). Fuzz default before this section is **1** (SetDefaults fills +0x1CA70 with 1).

### 4.14 `[Color Info Override]`
Per line: `ball`, SkipComma, `color` (variable **not reset between lines**), SkipComma, FixColor; if !eof `group` (default INT_MIN); if !eof `texture` (default INT_MIN). Base ball: `color[ball] = color`; group/texture only if `>= -1`. Add ball: record color/group/texture. Then CleanupTextureInfo.

### 4.15 `[Ball Size Override]`, `[Fuzz Override]`, `[Outline Color Override]` — `Linez::DoGenOverride` 0x0044DA10
Per line `ball, value`. Base ball → array (sizeDiff +0x1D270 / fuzz +0x1CA70 / outlineColor +0xE7D4). Add ball → record field through `BallAddRef` vtables 0x005992D4 (+0x24 ballSize), 0x005992CC (+0x18 fuzz), 0x005992C4 (+0x14 outlineColor). **No FixColor** here.

### 4.16 `[Add Ball Override]`
Per line `ball, x, y, z`: replaces the add ball's (already chained/accumulated) offset; base is not changed.

### 4.17 `[Whiskers]` (16 records of 12 bytes at +0x10014, per-ball lists +0x100D4)
Line *i*: `start, end`; colour = colour of `end` (base array or add record). If the section is absent, existing whiskers with start != end only get their colour recomputed.

### 4.18 Body areas
`Linez::SetBodyAreaDefaults` 0x004492A0:
1. `XSpeciesInfo::InitBodyAreaDefaults` 0x00466370: species 1 copies 67 areas from 0x0059994C, species 2 from 0x00599B64 (8-byte entries, area in the first dword). Other species: all 0.
2. Each add ball: `area = rec.bodyArea ? rec.bodyArea : bodyArea[rec.base]`; omitted add balls get 0; written to both array and record.
3. Each add ball whose area is 8 (head): walk its line list from last to first; for every line whose other end has an area other than 8 or 1, take that area (so the **first** such line wins).
4. `Linez::FixupBodyAreas` 0x004493A0: for whiskers in order, **stopping at the first whisker with start == end**, `bodyArea[end] = 14` (also in the add record). Then `XSpeciesInfo::FixupBodyAreas` 0x00466540 counts balls per area (+0x1C, 21 ints) and the head-area total (+0x70 = areas 8, 11, 12, 14, 15, 16, 17, 18, 20).

`XSpeciesInfo::ParseBodyAreas` 0x004664C0 — **only if species == 0 or lnzVersion > 1**: table 0x005998A0 (8-byte `{name, isHead}`), area index = table index:
1 `[Body Balls]`, 2 `[Right Leg Balls]`, 3 `[Left Leg Balls]`, 4 `[Right Hand Balls]`, 5 `[Left Hand Balls]`, 6 `[Right Foot Balls]`, 7 `[Left Foot Balls]`, 8 `[Head Balls]`*, 9 `[Right Arm Balls]`, 10 `[Left Arm Balls]`, 11 `[Right Ear Balls]`*, 12 `[Left Ear Balls]`*, 13 `[Tail Balls]`, 14 `[Whisker Balls]`*, 15 `[Jowlz Balls]`*, 16 (no name)*, 17 `[Right Brow Balls]`*, 18 `[Left Brow Balls]`*, 19 `[Extra Balls]`, 20 `[Extra Head Balls]`* (* = head area). Each atoi line sets `bodyArea[v] = index` (no bounds check), then the counts are recomputed. The add-ball **records are not updated**.

### 4.19 `[Paint Ballz]` — `PaintBallInfo::Parse` 0x0044EDB0 (0x90-byte records)
Per line: `ball`, SkipComma, then `diameter (int, % of base ball, +0x18), dirX, dirY, dirZ (doubles +0,+8,+0x10), color(+0x38), outlineColor(+0x54), fuzz(+0x58), outline(+0x68), group(+0x48, default -1), texture(+0x34, default -1)`, SkipComma after each; if !eof an int flag (+0x44, default 1, meaning TBD). FixColor color/outlineColor; +0x50 = color; outline ∈ {-1, -4, -3} → outlineColor = -1. Direction normalised to length 1.0 (constant 0x005982C8); a zero vector divides by zero. Appended to the vector of `ball` (+0x8E4 + ball*20); all vectors are shrunk to fit afterwards.
**Bug (lnzVersion <= 1 with texture >= 0):** the code looks up `ballTexture[pb.texture]` (indexed by the *texture number*, not by the ball), warns if it differs, and replaces `pb.texture` with it.

### 4.20 Clothing — `Clothing::Clothing` 0x00404FA0 (+0x3218)
`[Flat Clothing]` then `[Add Clothing]`, per line `ClothingInfo::InitFromLnz` 0x004010E0: `ws`, `>> word kind`, `ws`, `>> char d1`, `get(dll, 64, d1)`, `ws`, `>> char d2`, `get(clz, 128, d2)` (any delimiter character works; `"` in practice). Slot = 1 + index in table 0x00618C54 (`Shirt, Pant, Sock_FrontL, Sock_FrontR, Sock_BackL, Sock_BackR, Tail, Hat, Hat2, NoseThing, NoseThing2, Glasses, EarringL, EarringR, EarringL2, EarringR2`); an unknown kind gives 17. dll `none` (0x00618E14) → `Clothing::RemoveSlot(slot)`. Otherwise the .clo DLL is loaded and the `.clz` opened through another LinezCache (seed from table 0x00597730 by species).

### 4.21 `[Adjust Clothing]` — `ClothingAdjustment::ClothingAdjustment` 0x00405F50 (+0x3210)
17 entries of 0x18 bytes. Per line: `ws`, `>> word name`, ws/optional comma, `x`, SkipComma, `y`, ws/optional comma, `z`, ws/optional comma, `>> double scale`; entry `[slot]` gets valid=1, x(+4), y(+8), z(+0xC), scale(+0x10). **Unknown name → index 17, one past the 17-entry array (out-of-bounds write).**

### 4.22 Fur — `XFurInfo::DoParse` 0x00444C20 / `XFurInfo::Parse` 0x004450C0 (+0x3214, allocated only if `[Fur Color Areas]` or `[Fur Pattern Balls]` has a line: Parse's result; the other three sections alone leave it NULL, as in PG.lnz)
* `[Fur Color Areas]` (0x005991B8): `>> trait >> baseBall` (no commas), ws; `idx = trait-1` (5 traits, 8 bytes each at +4); `traits[idx].baseBall`; if next char is `r`: read a word (`rampbase:` 0x00599214), ws, `>> int` → `rampBase = value-1`; then until eof: next char `-` → `>> v`, SkipComma, append `(idx, -v)` to the exclusion vector (+0x68); else `>> area`, SkipComma, `colorAreaTrait[area] = idx` (15 entries at +0x2C, default -1).
* `[Fur Pattern Balls]` (0x005991CC): per line ws, word; if `addballs:` (0x00599220) read ints (SkipComma) until eof: `patternAddBall[v - numBallz] = 1` (+0x74).
* `[Fur Markings]` (0x005991E0): per line `>> groupType`, ws, then until eof: `>> ball`; if next char is `:` → `get`, `>> paint` → paint-ball reference `{ball, paintIndex}`; else plain ball; SkipComma. One marking group per line (vector +0x80, 0x38 bytes). Group types per data comments: 0 normal, 1 body area, 2 primary, 3 paw.
* `[Marking Factor]` (0x005991F0) / `[Spot Factor]` (0x00599204): `GetAOneIntLine` (atoi; a missing line keeps the default), clamped to `XPhenotype::GetStaticInfo(0x13 / 0x14)` 0x004516E0 = (min 0, max 100, default 100) → +0x8C / +0x90 (`v < 0 → 0; v > 100 → 100`, 0x0044595B.. / 0x004459E8..). Both start at that default 100 (0x004451C0 / 0x004451E6) when the section is missing (tools/xsex.py: `mf` / `sf`). DoParse then copies +0x8C into both fields of the kept object (0x00444E70..0x00444E9A): the spot factor read is lost [ORIG-BUG OB-330].

### 4.23 Finalisation
`Linez::InitAddedBallz(0, numAdd)` 0x0044D400 copies every add record into the per-ball arrays at `numBallz+i`: color (+0xD7D4 and +0xDFD4), outlineColor, fuzz, group, outline → outlineType, texture, **bodyArea** (overwriting whatever `[... Balls]` sections set for add balls); then CleanupTextureInfo; `+0x1510C = max(addGroup)+1`. `CalcUnusedColorAreas` 0x0044D4F0: list of groups 0..14 used by no ball and no paint ball (+0xFFD4 count, +0xFFD8 list; all 15 if numBallz <= 0). baseColor (+0xDFD4) = color; valid flag +4 = 1; `XFurInfo::Init`.

### 4.24 Not read through the cache
`sub_00540560` reads an LNZ **directly with an ifstream** (no inheritance, no variations), matching lines with `strncmp` against `[256 Eyelid Color]` (0x0061D950) and `[256 Ball Color]` (0x0062EB2C) and reading the next int(s); warns `failed to load color info from %s`. Callers `sub_00540100`, `sub_00540B60`; purpose TBD. No shipped LNZ has `[256 Ball Color]`.
`Linez::LoadVariableBallList` 0x0044DC00 (section → bool[512] of atoi lines, returns count or -1) has no callers.

## 5. Sections present in the shipped data
All 48 section names found in `res/**/*.lnz` are decoded above. Names are matched exactly (brackets, spaces, case).

## 6. Quirks the port must reproduce
1. A blank line ends a section; comment lines do not. Lines after a blank line and before the next header are dropped with a warning (a `##` there is lost, so a variation block would stay open).
2. First definition wins per **whole section** across the `[Default Linez File]` chain.
3. Variant selection is deterministic per seed: `randlist[i]` = i-th `rand()>>2` after `srand(seed)` (restarted per file), letters from `srand(seed+1)`.
4. `>> int` octal/hex auto-detection (`08` → 0 then 8, `010` → 8), first failed read stores 0, later reads on the line keep old values.
5. Trailing blanks of uncommented string values are kept (`"Calico "`).
6. Fuzz defaults to 1 for balls not listed in `[Ballz Info]`.
7. `[Color Info Override]` colour carries over to the next line if a line omits it.
8. Body-area sections are ignored for cats/dogs with `[Lnz Version]` 1, and add balls always end up with their record's area (InitAddedBallz runs last).
9. Whisker fix-up stops at the first unused whisker.
10. `[Paint Ballz]` v1 texture lookup bug (4.19); zero direction vector → NaN.
11. Line indices in per-ball lists are bytes (>255 lines wrap).
12. Crashes/hangs on malformed input: header without `]`, `#0`, `#n.` + non-letter, non-numeric junk in `[Fur ...]` lines (infinite `while(!eof)` loop), unknown `[Adjust Clothing]` slot (array overrun). None occur in the shipped files.
