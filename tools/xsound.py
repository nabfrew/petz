#!/usr/bin/env python3
"""XSound: sound banks (sound lists), name -> WAV resource resolution and the DirectSound
effects a play request turns into (mirror: faithful/xsound.js; see docs/reverse-engineering/sound.md).

A bank is a TXT resource "Sounds root path=<dir>" followed by one WAV path per line; the
sound index is the line number after the header.

  XSound::LoadSoundList 0x00467220: the TXT is loaded text-mode (CR dropped) through the
    sprite's library list (XSound+4); the first line must start with "Sounds root path="
    (else the list is empty and an exception is raised); the root path is the rest of
    that line; the count (+0x1C) is the number of following lines up to the first one
    that starts with '\\n' (a blank line) or EOF.
  XSound::GetSoundName 0x00467DA0: root + "\\" + line idx+1, newline cut.  idx >= count
    raises "Bad sound number?!" (the play does nothing).
  XMemory::XLoadFromFile 0x00416A20 -> XReallyLoadFromResource 0x00416D40 ->
    XFindNamedResource 0x00417010: resource name = the file name without extension,
    type = the extension ("WAV"), FindResourceA (case-insensitive) in
      1. the bank's library list (the area / toy / clothes DLL that called XSoundInit),
      2. g_ShlGlobals+0x4A0, the exe (no WAVs),
      3. for ".wav" only, the sound DLLs g_ShlGlobals+0x4B0 in load order
         (CShlGlobals::LoadResourcesAndInitMode 0x004546E0): Petz 4 Snd, Dogz 4 Snd,
         Catz 4 Snd,
      4. the resource DLLs g_ShlGlobals+0x4A4: Petz 4 Rez, Dogz 4 Rez, Catz 4 Rez.
  XSound::XSoundPlay(idx, XSoundFX const &, group) 0x00467510 -> CDxSound::PlayCachedSound
    0x0040B1C0 / CacheAndPlaySound; XSoundFX = {int volume, int pan, int pitch, bool loop}
    becomes CDxSoundFX {volume (v-100)*100, pan p^3/100 (C division), frequency pitch*10,
    loop}, applied by CDxSound::SetEffects 0x0040D4C0 as IDirectSoundBuffer SetVolume
    (+0x3C, hundredths of a dB, 0 = full), SetPan (+0x40, hundredths of a dB taken off the
    other side), SetFrequency (+0x44, Hz; 0 = DSBFREQUENCY_ORIGINAL) and Play(0, 0, loop)
    (DSBPLAY_LOOPING = 1).

  python tools/xsound.py --check-all     every bank in res/: parse and resolve
  python tools/xsound.py MODULE BANK      list one bank (e.g. Area/Kitchen SOUNDS_AREA_KITCHEN)
"""
import glob
import os
import sys

import fdlibm  # PORT: fdlibm (= V8 Math.pow) instead of the CRT pow

ROOT =os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, 'res')
HEADER = 'Sounds root path='
# g_ShlGlobals+0x4B0 then +0x4A4 (load order of LoadResourcesAndInitMode); the exe has no WAV.
SND_DLLS = ('Petz_4_Snd', 'Dogz_4_Snd', 'Catz_4_Snd')
REZ_DLLS = ('Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez')
MAX_BUFFERS = 0x50          # CDxSound::FindBufferToUse 0x0040E160: 80 DirectSound buffers


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def parse_sound_list(text):
    """LoadSoundList: (root, [line, ...]) or None when the header is missing."""
    text = text.replace('\r', '')
    lines = text.split('\n')
    if not lines[0].startswith(HEADER):
        return None
    root = lines[0][lines[0].index('=') + 1:]
    names = []
    rest = lines[1:]
    # fgets: a trailing '\n' leaves an empty final piece, which is EOF, not a line.
    if text.endswith('\n'):
        rest = rest[:-1]
    for ln in rest:
        if ln == '':                    # the line starts with '\n'
            break
        names.append(ln)
    return root, names


def resource_key(path):
    """XFindNamedResource: (NAME, EXT) of the last path element, both upper case."""
    base = path.replace('/', '\\').split('\\')[-1]
    stem, _, ext = base.rpartition('.')
    if not _:
        stem, ext = base, ''
    return stem.upper(), ext.upper()


def search_order(module):
    """The module list a bank owned by `module` (its library) searches."""
    out = [module] if module else []
    out += [m for m in SND_DLLS + REZ_DLLS if m != module]
    return out


def wav_index(files_of):
    """files_of(module) -> iterable of WAV file names in <module>/WAV."""
    cache = {}

    def names(module):
        if module not in cache:
            cache[module] = {os.path.splitext(f)[0].upper(): f for f in files_of(module)}
        return cache[module]
    return names


def resolve(name, module, names):
    """GetSoundName's path -> '<module>/WAV/<file>' or None (XLoadFromFile fails)."""
    stem, ext = resource_key(name)
    for i, m in enumerate(search_order(module)):
        # Snd DLLs are only searched for ".wav" (step 3); the library and Rez DLLs always.
        if m in SND_DLLS and m != module and ext != 'WAV':
            continue
        f = names(m).get(stem) if ext == 'WAV' else None
        if f:
            return '%s/WAV/%s' % (m, f)
    return None


def fx(vol, pan, pitch, loop):
    """XSoundPlay: XSoundFX -> CDxSoundFX (volume mB, pan mB, frequency Hz, loop)."""
    return ((vol - 100) * 100, cdiv(pan * pan * pan, 100), pitch * 10, bool(loop))


def gains(volume_mb, pan_mb):
    """DirectSound attenuation -> linear (left, right) gains: volume in hundredths of a dB on
    both channels, a positive pan takes pan/100 dB off the left, a negative one off the right."""
    g = fdlibm.pow(10.0, volume_mb / 2000.0)
    left = g * (fdlibm.pow(10.0, -pan_mb / 2000.0) if pan_mb > 0 else 1.0)
    right = g * (fdlibm.pow(10.0, pan_mb / 2000.0) if pan_mb < 0 else 1.0)
    return left, right


PLAYS = ('sound', 'sound_global', 'sound_file', 'user_sound', 'cursor.playSoundIndex', 'cursor.sound')


def audible(shl, evs, ssv_play=1):
    """The events XSoundPlay 0x00467510 / 0x00467AF0 lets through: "Play Sound Effects" (g_ShlGlobals+0x380), and
    with "Only Sound in Front" (+0x382) the game active (+0x28) and not in mode 5 (+0x274); an area's own sounds by
    "Play Area Sounds" (+0x381, DownloadArea::PlaySoundIndexMaybe 0x00529A30).  In the screen saver (+0x2B)
    "SSV Play Sound" (`ssv_play`, g_SSvGlobals+8) is asked instead of +0x380."""
    if not (ssv_play if shl.get('f2B') else shl['f380']) or (shl['f382'] and (not shl['f28'] or shl['f274'] == 5)):
        return [e for e in evs if e[2] not in PLAYS]
    if not shl['f381']:
        return [e for e in evs if not (e[2] == 'sound' and e[1] is None)]
    return list(evs)


def mute_volume(on):
    """CDxSound::MuteAll 0x0040CF20 (XSound::XSoundMuteAll 0x00467C70, from WM_ACTIVATEAPP 0x00473D7B with +0x382):
    every buffer's volume in hundredths of a dB: DSBVOLUME_MIN, and when they are let sound again 0, the full
    volume, whatever it was before [ORIG-BUG OB-350].  The pans and the loops go on."""
    return -10000 if on else 0


# ------------------------------------------------------------------------------ res/ access
# The banks of a toy DLL's other classes (faithful/xsound.js CLASS_SOUNDS): those not here never sound
CLASS_SOUNDS = {
    'Surprise': {1: 'PLID_W1', 2: 'BUBL_B1', 3: 'BUBL_B2'},      # 0x100022A4, 0x10001E84, 0x100013D8
    'Xmas Light Box': {1: 'XMAS_L1'}, 'Xmas Ornament Box': {1: 'XMAS_B1'},
    'Paint Can': {1: 'PCAN_X1'},                                 # the brush: the can's (0x1000154C)
}


def res_files(module):
    d = os.path.join(RES, *module.split('/'), 'WAV')
    return os.listdir(d) if os.path.isdir(d) else []


def load_bank(module, bank):
    """res/<module>/TXT/<bank>.txt -> (root, names) or None."""
    p = os.path.join(RES, *module.split('/'), 'TXT', bank + '.txt')
    if not os.path.exists(p):
        return None
    with open(p, 'rb') as f:
        return parse_sound_list(f.read().decode('latin1'))


def all_banks():
    """Every sound list: the SOUNDS_* banks and the pets' *SND lists (an LNZ [Sounds] names one;
    CATSND / DOGSND / MOUSESND / ROACHSND in the Rez DLLs)."""
    pats = [os.path.join(RES, '**', 'TXT', 'SOUNDS*.txt'), os.path.join(RES, '**', 'TXT', '*SND.txt')]
    for p in sorted(set(q for pat in pats for q in glob.glob(pat, recursive=True))):
        rel = os.path.relpath(p, RES).replace(os.sep, '/')
        module = rel.rsplit('/TXT/', 1)[0]
        yield module, os.path.basename(p)[:-4]


def main(argv):
    names = wav_index(res_files)
    if argv and argv[0] == '--check-all':
        nb = ns = miss = 0
        for module, bank in all_banks():
            b = load_bank(module, bank)
            nb += 1
            if b is None:
                print('no header:', module, bank)
                continue
            for n in b[1]:
                ns += 1
                if resolve(n, module, names) is None:
                    miss += 1
                    print('unresolved: %s %s %r' % (module, bank, n))
        print('%d banks, %d sounds, %d unresolved' % (nb, ns, miss))
        return 0
    if len(argv) == 2:
        b = load_bank(argv[0], argv[1])
        if b is None:
            print('no such bank')
            return 1
        print('root %r, %d sounds' % (b[0], len(b[1])))
        for i, n in enumerate(b[1]):
            print('%4d %-50s %s' % (i, n, resolve(n, argv[0], names)))
        return 0
    print(__doc__)
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
