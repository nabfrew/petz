#!/usr/bin/env python3
"""Win32 DIALOG resources (DLGTEMPLATE / DLGTEMPLATEEX) of Petz 4.exe (res/Petz_4/DIALOG/<id>.bin),
mirrored by faithful/dialogs.js parseDialog.  The faithful version builds its HTML dialogs from these templates
(the texts, the control ids and the layout in dialog units), so no dialog text lives in the repo.

  python tools/dlgres.py 163 164 177      -> the templates, one control per line

A template -> {'ex', 'style', 'x', 'y', 'cx', 'cy', 'menu', 'cls', 'title', 'font': (pt, weight,
italic, face) or None, 'items': [{'id', 'style', 'x', 'y', 'cx', 'cy', 'cls', 'text'}]}.  A class
or text given by ordinal is an int (0x80 button, 0x81 edit, 0x82 static, 0x83 list box, 0x84
scroll bar, 0x85 combo box; a text ordinal is a resource id, e.g. a bitmap for SS_BITMAP).
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DIALOG_DIR = os.path.join(ROOT, 'res', 'Petz_4', 'DIALOG')
STRING_DIR = os.path.join(ROOT, 'res', 'Petz_4', 'STRING')

CLASSES = {0x80: 'button', 0x81: 'edit', 0x82: 'static', 0x83: 'listbox', 0x84: 'scrollbar',
           0x85: 'combobox'}


def _sz_or_ord(b, o):
    """A sz_Or_Ord field: 0 -> ('', o+2); 0xFFFF n -> (n, o+4); else a UTF-16 string."""
    w = struct.unpack_from('<H', b, o)[0]
    if w == 0:
        return '', o + 2
    if w == 0xFFFF:
        return struct.unpack_from('<H', b, o + 2)[0], o + 4
    return _wstr(b, o)


def _wstr(b, o):
    s = []
    while True:
        w = struct.unpack_from('<H', b, o)[0]
        o += 2
        if w == 0:
            return ''.join(s), o
        s.append(chr(w))


def _align4(o):
    return (o + 3) & ~3


def parse_dialog(b):
    """bytes of a DIALOG resource -> the template dict (see the module docstring)."""
    ver, sig = struct.unpack_from('<HH', b, 0)
    ex = ver == 1 and sig == 0xFFFF
    if ex:
        _help, _exstyle, style, n, x, y, cx, cy = struct.unpack_from('<IIIHhhhh', b, 4)
        o = 26
    else:
        style, _exstyle, n, x, y, cx, cy = struct.unpack_from('<IIHhhhh', b, 0)
        o = 18
    menu, o = _sz_or_ord(b, o)
    cls, o = _sz_or_ord(b, o)
    title, o = _wstr(b, o)
    font = None
    if style & 0x40:                                  # DS_SETFONT (DS_SHELLFONT includes it)
        if ex:
            pt, weight, italic, _cs = struct.unpack_from('<HHBB', b, o)
            o += 6
        else:
            pt = struct.unpack_from('<H', b, o)[0]
            weight, italic = 400, 0
            o += 2
        face, o = _wstr(b, o)
        font = (pt, weight, italic, face)
    items = []
    for _ in range(n):
        o = _align4(o)
        if ex:
            _hid, _exs, st, ix, iy, icx, icy, iid = struct.unpack_from('<IIIhhhhI', b, o)
            o += 24
        else:
            st, _exs, ix, iy, icx, icy, iid = struct.unpack_from('<IIhhhhH', b, o)
            o += 18
        icls, o = _sz_or_ord(b, o)
        text, o = _sz_or_ord(b, o)
        extra = struct.unpack_from('<H', b, o)[0]
        o += 2 + extra
        if isinstance(icls, int):
            icls = CLASSES.get(icls, icls)
        items.append({'id': iid if iid != 0xFFFF and iid != 0xFFFFFFFF else -1, 'style': st,
                      'x': ix, 'y': iy, 'cx': icx, 'cy': icy, 'cls': icls.lower() if isinstance(icls, str) else icls,
                      'text': text})
    return {'ex': ex, 'style': style, 'x': x, 'y': y, 'cx': cx, 'cy': cy, 'menu': menu, 'cls': cls,
            'title': title, 'font': font, 'items': items}


def load_dialog(rid):
    with open(os.path.join(DIALOG_DIR, '%d.bin' % rid), 'rb') as f:
        return parse_dialog(f.read())


_STRINGS = None


def petz_string(sid):
    """GetPetzString 0x004166B0 for the exe's own table: STRING <sid> of Petz 4.exe (res/Petz_4/
    STRING/<block>.txt lines 'id<TAB>text', '\\n' escaped)."""
    global _STRINGS
    if _STRINGS is None:
        _STRINGS = {}
        for fn in os.listdir(STRING_DIR):
            with open(os.path.join(STRING_DIR, fn), encoding='utf-8') as f:
                for ln in f.read().split('\n'):
                    k, _, v = ln.partition('\t')
                    if k.strip().isdigit():
                        _STRINGS[int(k)] = v.replace('\\n', '\n')
    return _STRINGS.get(sid, '')


def main(argv):
    for a in argv or ['163', '164', '177', '170', '180']:
        d = load_dialog(int(a))
        print('DIALOG %s %r (%d,%d %dx%d) style %08X font %r' % (a, d['title'], d['x'], d['y'], d['cx'],
                                                                 d['cy'], d['style'], d['font']))
        for it in d['items']:
            print('  %5d %-9s %08X (%d,%d %dx%d) %r' % (it['id'], it['cls'], it['style'], it['x'], it['y'],
                                                       it['cx'], it['cy'], it['text']))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
