# The Web Fun Pack (Web > Web Fun Pack, WM_COMMAND 20047)

- `PetzApp::DoIDM_WEB_FUNPACK` 0x00474D10 reads the default value of the key `\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Petz 4 Fun Pack`
  (string 0x006225E8) under HKLM and gives it to ShellExecute("open") with its folder as the working directory. No key or value: WarnErr 0x3E
  "The Petz 4 Web Fun Pack does not seem to have been installed .." (STRING 5661), title 5551, prologue 5552. ShellExecute failing: error 6
  (file or path not found, sharing), 1 (out of memory) or 0xB with the number.
- The installer writes `<exe>\Web Fun Pack\intro.htm` there (disc/catz4/setup.ins file+0x1700).
- **The key begins with a backslash.** RegCreateKeyEx on this computer (Windows 11) refuses that for HKLM with error 161 (tried with RegOpenKeyEx);
  Windows 95 / 98 took it, or nobody could have used the menu item (not tried: no such computer). So on Windows of the NT line the original
  always says that the Fun Pack is not installed: OB-625. The running original (Windows 11) shows that box; the run copy has no
  such key anyway, so this alone does not prove the reason. The port does what the game did on Windows 98.
- Both discs have the same folder, file for file (553 files, 4.3 MB: 62 htm, 488 gif, 3 jpg). No scripts, frames or forms.

Port: `tools/shellmenu.py` do_web_fun_pack = `faithful/shellmenu.js` doWebFunPack: the event `shellExecute`, for which the page opens a tab (or shows a link
when the browser stops it). `python extract/extract.py --funpack` puts the pages into `data/Web Fun Pack/` (all of it is also done by the
export without arguments). Without the export the game says WarnErr 0x3E, as without the installation.

PORT, in the exported pages: 21 links written in another case than their file (`../anims/catz/a-chin.gif` for `Anims/..`) get the file's spelling, for
Linux servers; the 44 links to www.petz.com, www.learningco.com and www.mindscapegames.com lose their address (`href` -> `data-href`), as nobody knows
who has those names today. Everything else is byte for byte the disc's. `html/help.htm` links to `sound.htm`, which the discs do not have either.

Checked: `tools/fixtures_diary.py` (opened; not installed), the exporter's links (`tests/diary.test.mjs`), and in the browser.
