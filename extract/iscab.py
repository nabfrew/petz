"""InstallShield 5 cabinet reader (data1.hdr + data1.cab).

Our own implementation of the IS5 layout (as documented by the unshield project):

  common header (20 B, at 0 in both .hdr and .cab)
    +00 'ISc(' signature
    +04 version   (0x01005201 -> major (v>>12)&0xF = 5)
    +08 volume info
    +0C cab descriptor offset (in .hdr)
    +10 cab descriptor size
  cab descriptor (at cdo)
    +0C file table offset (rel. to cdo)
    +1C directory count
    +28 file count
  file table: u32[dir_count + file_count] offsets rel. to file table start;
    the first dir_count entries point at directory names (C strings).
  IS5 file descriptor (0x3A bytes):
    +00 name offset  +04 directory index  +08 flags (u16)
    +0A expanded size  +0E compressed size  +12 (0x14 unknown)
    +26 data offset (in the .cab)  +2A md5[16]
  flags: 1 split, 2 obfuscated, 4 compressed, 8 invalid.
  Compressed data: a run of chunks, each u16 length + raw deflate.
"""
import struct
import zlib


def cstr(buf, off):
    end = buf.index(b'\0', off)
    return buf[off:end].decode('cp1252')


class Cab:
    def __init__(self, hdr, cab):
        self.h = h = hdr
        self.cab = cab
        sig, ver, volinfo, cdo, cds = struct.unpack_from('<4sIIII', h, 0)
        if sig != b'ISc(':
            raise ValueError('not an InstallShield cab header')
        major = (ver >> 12) & 0xF if ver >> 24 == 1 else (ver & 0xFFFF) // 100
        if major != 5:
            raise ValueError('only IS5 handled (got %d, version %08X)' % (major, ver))
        self.cdo = cdo
        fto, = struct.unpack_from('<I', h, cdo + 0x0C)
        self.dir_count, = struct.unpack_from('<I', h, cdo + 0x1C)
        self.file_count, = struct.unpack_from('<I', h, cdo + 0x28)
        self.fts = cdo + fto
        n = self.dir_count + self.file_count
        self.table = struct.unpack_from('<%dI' % n, h, self.fts)
        self.dirs = [cstr(h, self.fts + self.table[i]) for i in range(self.dir_count)]
        self.files = [self._fd(i) for i in range(self.file_count)]

    def _fd(self, i):
        p = self.fts + self.table[self.dir_count + i]
        name_off, dir_i, flags, xsize, csize = struct.unpack_from('<IIHII', self.h, p)
        data_off, = struct.unpack_from('<I', self.h, p + 0x26)
        return {
            'index': i,
            'name': cstr(self.h, self.fts + name_off) if name_off else '',
            'dir': dir_i,
            'flags': flags,
            'size': xsize,
            'csize': csize,
            'data': data_off,
        }

    def path(self, fd):
        d = self.dirs[fd['dir']] if fd['dir'] < len(self.dirs) else ''
        return (d + '\\' + fd['name']) if d else fd['name']

    def read(self, fd):
        if fd['flags'] & 1:
            raise ValueError('split files not handled (single volume expected)')
        raw = self.cab[fd['data']:fd['data'] + fd['csize']]
        if fd['flags'] & 2:
            raw = deobfuscate(raw)
        if not fd['flags'] & 4:
            return raw
        out = bytearray()
        p = 0
        while p < len(raw):
            n, = struct.unpack_from('<H', raw, p)
            p += 2
            d = zlib.decompressobj(-15)
            out += d.decompress(raw[p:p + n]) + d.flush()
            p += n
        if len(out) != fd['size']:
            raise ValueError('%s: size %d != %d' % (fd['name'], len(out), fd['size']))
        return bytes(out)


def deobfuscate(data, seed=0):
    out = bytearray(len(data))
    for i, b in enumerate(data):
        r = ((b >> 2) | (b << 6)) & 0xFF
        out[i] = r ^ 0xD5
        out[i] = (out[i] - (seed % 0x47)) & 0xFF
        seed += 1
    return bytes(out)
