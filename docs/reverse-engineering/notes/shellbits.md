# The shell's leftovers: portraits, wallpaper, custom scenes, picture frames

## Portraits (tools/headshot.py = faithful/headshot.js)

`PetSprite::CreateHeadShot(0xF3)` 0x0054F0E0 (vslot 0x450):
- The `[Head Shot]` BallState of the pet's LNZ at the default scales, measured, then scaled to 108 x 80
  (a carried baby: 72 x 53); `XBallz::Snapshot` 0x004300A0 on ground 0xFD. Tick 0, the pet's own XBallz.
- **It is not free of side effects**: whiskers and line fuzz call rand(), and the XBallz' cache and z order
  change, as in the original.
- A baby is drawn beside the mother, whose picture is moved for it: OB-210 (her left column is lost), OB-211
  (her old right edge stays).
- The picture is an 8-bit DIB, bottom-up, 13704 bytes with 4000 zero bytes at its end. The file keeps 0xFD;
  `XDib::Init` 0x004350E0 shows it as 0xF3.
- Kept at PetzInfo+0x1404 (`entry['thumb']` / `entry.thumb`), written after the .pet's magic (`XDib::Write`
  0x00435270), read by `XDib::Load` 0x00435140; a mother's file has the baby's second. The original refuses to
  save or load without one; PORT: the port accepts it (files saved by earlier versions).
- Made: adoption, birth and growing up, a pet put away or freed, clothes on or off, paint, Restore Colors.
- Shown: DIALOG 164 (pledge), 177 (Care Alert), 183 (Profile), 186 / 187 (Growing Up), 188 (Birth) and the case's
  Pick A Pet menu (`DoWMMeasureItem` 0x00476B10 / `DoWMDrawItem` 0x00476DE0: only the selected row grows and shows it).
  Also DIALOG 184 (Spay), the Family Tree and the Profile's own pet menu: petdialogs.md.

Checked: the baby's column code 0x0054F53A..0x0054F6DD under Unicorn (40 cases). The rest of CreateHeadShot
(the pose, the measuring) was only read, and the JS compared with the Python.

## Playpen wallpaper, custom scenes

../shell.md 4.3 (Playpen) and 3.5 (Custom scenes).

## Picture frames and clocks (tools/sprite_pict.py = faithful/sprite_pict.js)

- A **right** click on a frame, a left one on the Wild West's wanted poster: ShellRequest 0xC ->
  `DoLoadPictureDialog` 0x00486180 -> `LoadPicture` 0x0057C9A0. Only uncompressed 8-bit BMPs; else the box "Error
  loading BMP" (errors 0x3F depth, 0x40 compressed, 0x41 no BMP or no file) and the picture stays.
- The decompile of LoadPicture is misleading: every path runs its tail 0x0057CB53 (nothing loaded -> Picture.bmp
  and an empty name; FixRects; CreateScaled). So a file that is gone at the next start gives the default picture silently.
- `~Sprite_Pict` 0x0057C340, `~Sprite_Cloc` 0x00572BF0: "<name> <session id>'s Physical" (0 on the wall, 1 off it) and
  "... PictFile", set at shutdown, deleted when the toy is freed in play. OB-212: PictFile is written even when empty.
- The poster is a TEMP sprite with session id -1: "WantedA -1's PictFile" survives only a quit in the Wild West;
  leaving the area deletes it. PORT: that scene is not split into its InitArea / InitTempAlpo, so its one poster is reset instead.
- To key those values the frames and clocks now get their real session id (FixSessionID), which other toys
  then no longer take.
- PORT: a browser has no file paths. The interface is `Oberon.pictures` {name: BMP bytes}, filled by the page
  before it answers the 'openfile' request with the name; faithful/index.html keeps them in IndexedDB ("Pictures").
