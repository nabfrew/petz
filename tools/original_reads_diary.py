"""Gives a diary in the original's format to the original's own code (modern/src/sim/files/diary-out.ts, "Save for Petz 4...").

It runs the machine code of the user's own Petz 4 under emulation (tools/emu_diary.py): the original
loads the file, its dialog shows each pair of pages, it opens every picture that is beside the file by the path in it, and
writes the file again. Windows itself (files, windows, drawing) is made up here, so it does not show that the real program
is content with the diary, only that its reading code is.

Needs game/ (tools/unpack.py) and Python with `unicorn` (tools/requirements.txt). It writes nothing.

    cd modern; PETZ_DIARY=<an empty folder outside the project> npx vitest run tests/sim/diary-out.test.ts; cd ..
    python tools/original_reads_diary.py <that folder>/"Travel Diary.dat"

Ends with 0 when every page was shown as it is in the file, the pictures were opened with all their pixels, and the file
came out the same. No part of `npm test`.
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OPENED, COMMAND, CLOSED_WITH_OK = 0x110, 0x111, 1
OPEN_DIB = 0x00411450


def pages_of(data):
    pairs, at, texts = struct.unpack_from('<i', data)[0], 4, []
    for _ in range(4 * pairs):
        n = struct.unpack_from('<i', data, at)[0]
        texts.append(data[at + 4:at + 4 + n])
        at += 4 + n
    assert at == len(data), 'the file does not end with its last page'
    return list(zip(texts[::2], texts[1::2]))


class Pictures:
    """OpenDIB, with the files of a folder: that is the current one, as the game's own is when it starts."""

    def __init__(self, folder):
        from emu import Emu
        e = self.e = Emu()
        self.folder, self.asked, self.data, self.at = folder, None, b'', 0

        def on(name, count, does, cleans=False):
            slot = e.slot_of[name]
            e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * count) if cleans else b'\xc3')
            e.handlers[slot] = lambda: does(*[e.u32(e.reg('esp') + 4 + 4 * i) for i in range(count)])
        on('fopen', 2, self.fopen)
        on('fread', 4, self.fread)
        on('fseek', 3, self.fseek)
        on('ftell', 1, lambda f: self.at)
        on('fclose', 1, lambda f: 0)
        on('GlobalAlloc', 2, lambda how, n: e.alloc(n), True)
        on('GlobalReAlloc', 3, self.larger, True)
        on('GlobalLock', 1, lambda a: a, True)
        on('GlobalUnlock', 1, lambda a: 1, True)
        on('GlobalFree', 1, lambda a: 0, True)

    def fopen(self, path, how):
        self.asked = self.e.read_cstr(path).decode('cp1252')
        try:
            with open(os.path.join(self.folder, *self.asked.split('\\')), 'rb') as f:
                self.data, self.at = f.read(), 0
        except OSError:
            return 0
        return 0x1234

    def fread(self, to, size, count, _):
        got = self.data[self.at:self.at + size * count]
        self.at += len(got)
        self.e.write(to, got)
        return len(got) // size

    def fseek(self, _, to, whence):
        self.at = (to if to < 1 << 31 else to - (1 << 32)) + (0, self.at, len(self.data))[whence]
        return 0

    def larger(self, was, n, _):
        new = self.e.alloc(n)
        self.e.write(new, self.e.read(was, min(n, 40 + 1024)))
        return new

    def open(self, path):
        """Its head and pixels as they are in memory then; None: "Picture No Longer Available"."""
        dib = self.e.call(OPEN_DIB, self.e.alloc_bytes(path + b'\0'))
        return dib and self.e.read(dib, len(self.data) - 14)


def main(args):
    if len(args) != 1:
        sys.exit(__doc__)
    with open(args[0], 'rb') as f:
        data = f.read()
    sys.dont_write_bytecode = True
    sys.path.insert(0, HERE)
    import diary
    import emu_diary
    em, pages, bad = emu_diary.EmuDiary(), pages_of(data), 0
    book = em.load(data)
    em.msg(OPENED, 0, book)
    for i in range(0, len(pages), 2):
        s = em.state()
        same = list(zip(s['pictures'], s['texts'])) == pages[i:i + 2]
        bad += not same
        print('%-24s %s' % (s['page'].decode(), 'as in the file' if same else 'OTHER: %.200r' % s))
        if i + 2 < len(pages):
            em.msg(COMMAND, diary.NEXT)
    folder = os.path.dirname(os.path.abspath(args[0]))
    pictures = Pictures(folder)
    for path in dict.fromkeys(path for path, _ in pages if path):
        there = os.path.exists(os.path.join(folder, *path.decode('cp1252').split('\\')))
        got = pictures.open(path)
        right = got == pictures.data[14:] if there else not got
        bad += not right
        print('%-40s %s' % (path.decode('cp1252'), 'WRONG' if not right else 'opened, with all its pixels' if there else 'not there, and not opened'))
    em.msg(COMMAND, CLOSED_WITH_OK)
    out = em.save(book)
    print('written again: %s' % ('the same file' if out == data else 'ANOTHER FILE'))
    return 1 if bad or out != data else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
