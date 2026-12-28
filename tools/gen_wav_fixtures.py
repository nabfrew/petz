"""Reference for faithful/wav.js: every ADPCM WAV of the game, decoded by Windows' own ACM the way CWave::ConvertToPCM 0x00410EC0 does it
(acmFormatSuggest / acmStreamOpen to 16-bit PCM, acmStreamSize of the whole 'data' chunk, a zeroed buffer of that size, one
acmStreamConvert; the wave is the whole buffer).  -> fixtures/wav/acm.json {path: [samples, sha1 of the s16le samples]}
usage (Windows): python tools/gen_wav_fixtures.py"""
import ctypes, hashlib, json, os, struct, sys
from ctypes import wintypes as W
A = ctypes.WinDLL('msacm32')
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')


class HDR(ctypes.Structure):
    _fields_ = [('cbStruct', W.DWORD), ('fdwStatus', W.DWORD), ('dwUser', ctypes.c_size_t), ('pbSrc', ctypes.c_void_p), ('cbSrcLength', W.DWORD),
                ('cbSrcLengthUsed', W.DWORD), ('dwSrcUser', ctypes.c_size_t), ('pbDst', ctypes.c_void_p), ('cbDstLength', W.DWORD),
                ('cbDstLengthUsed', W.DWORD), ('dwDstUser', ctypes.c_size_t), ('dwReservedDriver', W.DWORD * (15 if ctypes.sizeof(ctypes.c_void_p) == 8 else 10))]


A.acmStreamOpen.argtypes = [ctypes.c_void_p] * 5 + [ctypes.c_size_t] * 2 + [W.DWORD]
A.acmStreamSize.argtypes = [ctypes.c_void_p, W.DWORD, ctypes.c_void_p, W.DWORD]
for f in (A.acmStreamPrepareHeader, A.acmStreamConvert, A.acmStreamUnprepareHeader):
    f.argtypes = [ctypes.c_void_p, ctypes.c_void_p, W.DWORD]
A.acmStreamClose.argtypes = [ctypes.c_void_p, W.DWORD]


def ok(r, what):
    if r:
        raise OSError('%s: %d' % (what, r))


def chunks(b):
    i, out = 12, {}
    while i + 8 <= len(b):
        n = struct.unpack_from('<I', b, i + 4)[0]
        out.setdefault(b[i:i + 4], b[i + 8:i + 8 + n])
        i += 8 + n + (n & 1)
    return out


def convert(fmt, data):
    ch, rate = struct.unpack_from('<HI', fmt, 2)
    src = ctypes.create_string_buffer(fmt, len(fmt) + 2)
    dst = ctypes.create_string_buffer(struct.pack('<HHIIHHH', 1, ch, rate, rate * ch * 2, ch * 2, 16, 0))
    h = ctypes.c_void_p()
    ok(A.acmStreamOpen(ctypes.byref(h), None, src, dst, None, 0, 0, 0), 'open')
    n = W.DWORD()
    ok(A.acmStreamSize(h, len(data), ctypes.byref(n), 0), 'size')
    inp, out = ctypes.create_string_buffer(data, len(data)), ctypes.create_string_buffer(n.value)
    hd = HDR(cbStruct=ctypes.sizeof(HDR), pbSrc=ctypes.addressof(inp), cbSrcLength=len(data), pbDst=ctypes.addressof(out), cbDstLength=n.value)
    ok(A.acmStreamPrepareHeader(h, ctypes.byref(hd), 0), 'prepare')
    ok(A.acmStreamConvert(h, ctypes.byref(hd), 0), 'convert')
    used = hd.cbDstLengthUsed
    A.acmStreamUnprepareHeader(h, ctypes.byref(hd), 0)
    A.acmStreamClose(h, 0)
    return out.raw, used


def main():
    res, tails = {}, 0
    for d, _, fs in os.walk(ROOT, followlinks=True):
        for f in fs:
            if not f.lower().endswith('.wav'):
                continue
            p = os.path.join(d, f)
            c = chunks(open(p, 'rb').read())
            if struct.unpack_from('<H', c[b'fmt '])[0] not in (2, 0x11):
                continue
            pcm, used = convert(c[b'fmt '], c[b'data'])
            tails += used != len(pcm)
            res[os.path.relpath(p, ROOT).replace(os.sep, '/')] = [len(pcm) // 2, hashlib.sha1(pcm).hexdigest()]
    out = os.path.join(os.path.dirname(ROOT), 'fixtures', 'wav')
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'acm.json'), 'w') as o:
        json.dump(res, o, indent=0, sort_keys=True)
    print(len(res), 'ADPCM files,', tails, 'with a silent tail')


if __name__ == '__main__':
    sys.exit(main())
