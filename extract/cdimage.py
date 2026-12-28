"""Read single files off a CD image: raw 2352-byte sectors, or plain 2048-byte ones (.iso)."""
import struct

RAW = 2352
SYNC = b"\x00" + b"\xff" * 10 + b"\x00"


def sector_size(f):
    """RAW or 2048, or None if this is not a CD image."""
    f.seek(0)
    if f.read(12) == SYNC:
        return RAW
    f.seek(16 * 2048 + 1)
    return 2048 if f.read(5) == b"CD001" else None


def read_data(f, size, lba, nbytes):
    f.seek(lba * size)
    if size == 2048:
        out = f.read(nbytes)
    else:
        raw = f.read(-(-nbytes // 2048) * RAW)
        # the data of a sector starts at 16, or in mode 2 at 24
        out = b"".join(raw[i + (24 if raw[i + 15] == 2 else 16):][:2048] for i in range(0, len(raw) - RAW + 1, RAW))[:nbytes]
    if len(out) < nbytes:
        raise ValueError("the CD image is cut short")
    return out


def root_files(f, names):
    """{NAME: bytes} of the files in the CD's top folder that are asked for (names in capitals)."""
    size = sector_size(f)
    d = read_data(f, size, 16, 2048)
    if d[1:6] != b"CD001":
        raise ValueError("no ISO 9660 volume on this image")
    data = read_data(f, size, *struct.unpack_from("<I4xI", d, 158))
    out, i = {}, 0
    while i < len(data):
        if data[i] == 0:                        # the next sector
            i = (i // 2048 + 1) * 2048
            continue
        lba, nbytes = struct.unpack_from("<I4xI", data, i + 2)
        name = data[i + 33:i + 33 + data[i + 32]].decode("latin-1").split(";")[0].upper()
        if name in names:
            out[name] = read_data(f, size, lba, nbytes)
        i += data[i]
    return out
