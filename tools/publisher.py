#!/usr/bin/env python3
"""The Petz Publisher (Publisher.exe, a program of its own: Web menu, WM_COMMAND 20044 / 11022): template files,
the pages' controls, the session files, the web page it writes and the ".ply" of a live pet.

Twin: faithful/publisher.js.  Findings: docs/reverse-engineering/publisher.md.  Addresses are Publisher.exe's.

  TemplateParser 0x00428110.., Reader 0x00424A80..    Template (its pages of controls)
  *CustomizationControlData 0x00403410..0x0042C150    Instruction, Text, Link, PetPicker, Choice, Image, Group
  Dictionary::LookupSymbol 0x00407F70                 Wizard.lookup
  Writer 0x00433280..0x004337A0                       Wizard.page_text
  WizardController 0x0042DCE0..0x0042FE50             Wizard
  PlayerFileGenerator 0x0041C9A0.., PlyTOCwrite 0x0041E9A0    ply_parts, ply_bytes, read_ply
  npPetz.dll 0x100DF9A0, 0x100DFA80                   toy_place, place_toys (twin: faithful/plyplayer.js)

  publisher.py TEMPLATE.html        its pages and controls
  publisher.py FILE.ply|FILE.wiz    what is in it
  publisher.py --selftest
"""
import hashlib
import os
import re
import struct
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from diary import to_bytes, to_text                    # noqa: E402  (code page 1252)

APP = 'C:\\Petz 4'                                     # PORT: the installed folder's name (s_AppDirectory)
HEADER = '<!-- #PublisherTemplate V1.0 ->'
TAGS = ['PAGE', 'INSTRUCTION', 'TEXT', 'PETZ_PICKER', 'CHOICE', 'IMAGE', 'ENABLE_GROUP', 'DEFINE_FILE', 'LINK',
        'SEPARATOR', '/PAGE', '/INSTRUCTION', '/TEXT', '/PETZ_PICKER', '/CHOICE', '/IMAGE', '/ENABLE_GROUP',
        '/DEFINE_FILE', '/LINK']
(PAGE, INSTRUCTION, TEXT, PETZ_PICKER, CHOICE, IMAGE, ENABLE_GROUP, DEFINE_FILE, LINK, SEPARATOR, END_PAGE) = range(11)
END_ENABLE_GROUP, END_DEFINE_FILE = 16, 17
MY_PET, NO_PET = 'My Pet', '__NONE__'
WS = ' \t\n\r\x0b\x0c'                                 # CString::TrimLeft / TrimRight (isspace)
BAD_NAME = '/\\:*?"<>|'                                # PublisherApp::IsValidFilename 0x00422B70


# ----------------------------------------------------------------------------- PublisherApp's path helpers
def get_directory(p):                                  # 0x00420340: "C:\\x" -> "C:\\"
    k = p.rfind('\\')
    return '' if k < 0 else p[:k + 1] if k >= 1 and p[k - 1] == ':' else p[:k]


def get_filename(p):                                   # 0x00420480
    return p[p.rfind('\\') + 1:]


def get_extension(p):                                  # 0x00420570
    k = p.rfind('.')
    return '' if k < 0 else p[k + 1:]


def all_but_extension(p):                              # 0x00420660
    k = p.rfind('.')
    return p if k < 0 else p[:k]


def set_extension(p, ext):                             # 0x00421EA0
    return all_but_extension(p) + '.' + ext


def to_underscores(s):                                 # 0x00422440
    return s.replace(' ', '_')


def is_absolute(p):                                    # 0x00420850
    return p[:1] == '\\' or p[1:3] == ':\\'


def valid_filename(p):                                 # 0x00422B70
    return len(p) < 0x101 and not any(c in BAD_NAME for c in p)


def jpeg_name(p):                                      # ModifyBMPFilenameToJPEG 0x00410D30, on the last part
    return p[:-3] + 'jpg' if get_extension(p).lower() == 'bmp' else p


def atoi(s):
    m = re.match(r'[ \t\n\r\x0b\x0c]*([+-]?\d+)', s)
    return int(m[1]) if m else 0


def write_string(s):                                   # PublisherApp::WriteString: s32 length + the bytes
    b = to_bytes(s)
    return struct.pack('<i', len(b)) + b


# ----------------------------------------------------------------------------- the pages' controls
class Control:
    """CustomizationControlData.  `made`: its window is there (+0x1C): the wizard makes a page's when it is first
    shown; from then on what the window holds counts."""
    kind, end_tag = '', 0

    def __init__(self, w, separators):
        self.w, self.separators = w, separators        # +0x34: 20 pixels each above it
        self.name, self.value, self.enabled, self.made, self.fields = '', '', True, False, {}

    def set_parameter(self, k, v):                     # 0x00406A00
        if k == 'name':
            self.name = v

    def set_enabled(self, on):
        self.enabled = on

    def setup(self):
        self.made = True

    def read_control(self):
        pass

    def default_output(self):
        return ''

    def output(self):                                  # GetOutput 0x00406A40
        self.read_control()
        if not self.enabled:
            return ''
        if not self.value:
            return self.default_output()
        out, k, s = '', 0, self.value
        while k < len(s):
            if s[k] == '{':
                var, end = read_variable(s, k)
                if var:
                    got = self.fields.get(var)
                    if got is None:
                        if var == self.name:           # its own name: what follows is lost
                            return out
                        got = self.w.lookup(var)
                    if got is not None:
                        out += got
                        k = end + 1
                        continue
            out += s[k]
            k += 1
        return out

    def requirement(self):                             # CheckRequirements: a message, or None
        return None

    def preview_requirement(self):
        return None

    def prepublish(self):
        pass

    def publish_files(self):
        return []

    def write(self):
        return b''

    def read(self, r):
        pass


def read_variable(s, k):                               # TemplateParser::ReadVariable 0x00429070 -> name, the '}'
    end = s.find('}', k + 1)
    return (s[k + 1:], len(s)) if end < 0 else (s[k + 1:end], end)


class Instruction(Control):
    kind, params = 'instruction', ('style', 'text', 'indent')

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.bold, self.indent, self.text = False, True, ''

    def set_parameter(self, k, v):                     # 0x00414E00
        if k == 'style':
            self.bold = {'BOLD': True, 'PLAIN': False}.get(v, self.bold)
        elif k == 'text':
            self.text = v
        elif k == 'indent':
            self.indent = {'TRUE': True, 'FALSE': False}.get(v, self.indent)
        else:
            super().set_parameter(k, v)


class Text(Control):
    kind, params, end_tag = 'text', ('name', 'text', 'numLines'), 12
    DEFAULT = 'Your custom text here'

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.text, self.lines, self.fields = '', -1, {'text': self.DEFAULT}
        self.edit = None                               # the edit window's text ("\r\n" for a new line)

    def set_parameter(self, k, v):                     # 0x0042BE80
        if k == 'text':
            v = v.replace('<br>', '\n')
            self.text = self.fields['text'] = v
            if self.made:
                self.edit = v
        elif k == 'numLines':
            self.lines = atoi(v)
        else:
            super().set_parameter(k, v)

    def setup(self):
        super().setup()
        self.edit = self.text

    def get_text(self):                                # TextControl::GetText 0x0042B210: the "\r" stays
        return self.edit.replace('\n', '<br>')

    def read_control(self):
        if self.made:
            self.fields['text'] = self.get_text()

    def default_output(self):                          # 0x0042BB70
        return (self.get_text() if self.made else self.text) or self.DEFAULT

    def requirement(self):
        if self.enabled and not self.edit:
            return 'You must enter text to continue.'

    def write(self):                                   # 0x0042C090: a page never shown: nothing
        return write_string(self.get_text() if self.made else '')

    def read(self, r):
        self.set_parameter('text', r.string())


class Link(Control):
    kind, params, end_tag = 'link', ('name', 'text', 'address'), 18
    TEXT, ADDRESS = 'Your custom link text here', 'Your custom link address here'

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.text = self.address = ''
        self.fields = {'address': self.ADDRESS, 'text': self.TEXT}

    def set_parameter(self, k, v):                     # 0x00416890
        if k == 'text':
            self.text = self.fields['text'] = v
        elif k == 'address':
            self.address = self.fields['address'] = v
        else:
            super().set_parameter(k, v)

    def read_control(self):                            # LinkControl::GetLinkAddress 0x00415940
        if self.made and self.address and self.address[:7] != 'http://':
            self.address = 'http://' + self.address    # "https://", "mailto:" as well [ORIG-BUG OB-627]
        self.fields['text'], self.fields['address'] = self.text, self.address

    def default_output(self):                          # 0x00416410
        self.read_control()
        return '<a href="%s">%s</a>' % (self.address or self.ADDRESS, self.text or self.TEXT)

    def requirement(self):
        if self.enabled and not self.text:
            return 'You must enter text for your web link to continue.'
        if self.enabled and not self.address:
            return 'You must enter an address for your web link to continue.'

    def write(self):
        self.read_control()
        return write_string(self.text) + write_string(self.address)

    def read(self, r):
        self.set_parameter('text', r.string())
        self.set_parameter('address', r.string())


class Choice(Control):
    kind, params, end_tag = 'choice', ('name', 'label', 'choices'), 14

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.label, self.index = '', 0                 # (+0x40 is not set by the constructor)
        self.labels, self.values = [], []

    def set_parameter(self, k, v):                     # 0x00403B60
        if k == 'label':
            self.label = self.fields['label'] = v
        elif k == 'choices':
            self.parse(v)
        else:
            super().set_parameter(k, v)

    def parse(self, s):
        """ParseChoiceData 0x004035C0: "Small|400,Medium|500,Large|600:1", :n" the default, from 1.  Three
        entries at least; without the ":n" the last one stays without its value (no template's is)"""
        labels, values, n, colon = [''] * 3, [''] * 3, 0, 0

        def put(a, v):
            a.extend([''] * (n + 1 - len(a)))
            a[n] = v
        while True:
            bar = s.find('|') if s else -1
            if bar < 0:
                d = atoi(s) if s and colon != -1 else 0
                self.index = 0 if not s or colon == -1 or n < d else d - 1
                break
            put(labels, s[:bar])
            s = s[bar + 1:]
            end = s.find(',')
            if end < 0:
                end = colon = s.find(':')
            if end < 0:
                break
            put(values, s[:end])
            s = s[end + 1:]
            n += 1
        self.labels, self.values = labels, values

    def chosen(self):
        return self.values[self.index] if 0 <= self.index < len(self.values) else ''

    def read_control(self):
        self.fields['choice'] = self.chosen()

    def default_output(self):
        return self.chosen()

    def write(self):
        return struct.pack('<i', self.index)

    def read(self, r):
        self.index = r.i32()


class Image(Control):
    kind, params, end_tag = 'image', ('name', 'source', 'petzPickerLink'), 15

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.path = self.link = self.shown = ''        # +0x44, +0x4C, the window's own (ImageControl+0x68)

    def set_parameter(self, k, v):                     # 0x00410BE0
        if k == 'source':
            self.path = v if is_absolute(v) else self.w.directory + '\\' + v
            self.fields['source'] = v
        elif k == 'petzPickerLink':
            self.link = v
        else:
            super().set_parameter(k, v)

    def setup(self):
        super().setup()
        self.shown = self.path

    def read_control(self):                            # 0x004109C0
        if self.made:
            self.path = self.shown
        self.fields['source'] = get_filename(jpeg_name(self.path))

    def default_output(self):
        self.read_control()
        return self.fields['source']

    def filepath(self):                                # GetImageFilepath 0x00410B10
        return self.shown if self.made else self.fields.get('source', '')

    def requirement(self):                             # 0x00410FB0
        if self.enabled and get_directory(self.shown).endswith('_default_'):
            return 'You must select an image to continue.'

    def prepublish(self):                              # 0x00410590
        if self.link or not self.enabled:
            return
        self.read_control()
        if get_extension(self.path).lower() == 'bmp':
            to = APP + '\\temp\\' + get_filename(jpeg_name(self.path))
            self.w.temp[to] = ('jpeg', self.path)      # "cjpeg -quality 95"
            self.path = to

    def publish_files(self):                           # 0x00410AC0
        if not self.enabled or self.link:
            return []
        self.path = jpeg_name(self.path)
        return [self.path]

    def write(self):
        self.read_control()
        return write_string(self.path)

    def read(self, r):                                 # 0x00410EA0
        v = r.string()
        if self.w.exists(v):
            self.set_parameter('source', v)
            self.shown = self.path


class PetPicker(Control):
    kind, params, end_tag = 'picker', ('name', 'publish', 'imageLink'), 13

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.publish, self.image_link, self.saved, self.ply = False, '', '', ''
        self.pet, self.picked = MY_PET, False          # the window's (PetzPickerControl+0x60, +0x107C)
        self.parts = []                                # PlayerFileGenerator: never emptied [ORIG-BUG OB-626]
        self.fields = {'numPets': '0', 'petName': MY_PET, 'filename': 'My_Pet'}

    def set_parameter(self, k, v):                     # 0x0041B880
        if k == 'publish':
            self.publish = self.publish or v.upper() == 'TRUE'
        elif k == 'imageLink':
            self.image_link = v
        else:
            super().set_parameter(k, v)

    def setup(self):                                   # 0x0041B590
        super().setup()
        self.fields['numPets'] = str(len(self.w.pets()))
        self.select(self.saved)

    def select(self, name):                            # PetzPickerControl::SelectPet 0x0041A1E0
        if name in self.w.pets():
            self.pet, self.picked = name, True

    def read_control(self):
        if self.made:
            self.fields['petName'], self.fields['filename'] = self.pet, to_underscores(self.pet)

    def default_output(self):
        return self.pet if self.made else self.fields['petName']

    def requirement(self):
        if self.enabled and not self.picked:
            return 'You must pick a pet to continue.'

    def chosen(self):
        name = self.pet if self.made else self.saved
        return '' if name == MY_PET else name

    def preview_requirement(self):                     # 0x0041B9A0
        if self.publish and self.enabled and not self.chosen():
            return 'You must pick a featured pet before previewing.'

    def prepublish(self):                              # 0x0041BAF0, PlayerFileGenerator::Generate 0x0041CC00
        if not self.enabled or not self.publish or not self.chosen():
            return
        name = self.chosen()
        self.ply = APP + '\\temp\\' + to_underscores(name) + '.ply'
        pet, wall = APP + '\\Adopted Petz\\' + name + '.pet', ''
        img = self.w.control(self.image_link) if self.image_link else None
        if isinstance(img, Image) and img.enabled:
            wall = img.filepath()
        for kind, path in (('pet', pet), ('wallpaper', wall)):
            if not path:
                continue
            if not self.w.exists(path):
                self.w.messages.append(0x3A)
                return                                 # (the .ply of before stays, if there is one)
            self.parts.append((kind, path))
        self.w.temp[self.ply] = ('ply', list(self.parts))

    def publish_files(self):                           # 0x0041BAB0: the last one made, also when switched off since
        return [self.ply] if self.ply else []

    def write(self):                                   # 0x0041BE60
        if self.made and self.picked:
            self.read_control()
            return write_string(self.default_output())
        return write_string(NO_PET)

    def read(self, r):                                 # 0x0041BF40
        name = r.string()
        if name == NO_PET:
            return
        if self.made:
            self.select(name)
        else:
            self.saved = self.fields['petName'] = name
            self.fields['filename'] = to_underscores(name)


class Group(Control):
    """ControlEnabler: the check box over the controls up to </ENABLE_GROUP>."""
    kind, params = 'group', ('text', 'enabled')

    def __init__(self, w, sep):
        super().__init__(w, sep)
        self.on, self.text, self.members = False, '', []

    def set_parameter(self, k, v):                     # 0x00405100
        if k == 'text':
            self.text = v
        elif k == 'enabled':
            if v in ('TRUE', 'FALSE'):
                self.set_enabled(v == 'TRUE')
        else:
            super().set_parameter(k, v)

    def set_enabled(self, on):                         # 0x00404F00: its members only
        self.on = on
        for c in self.members:
            c.set_enabled(on)

    def add(self, c):
        self.members.append(c)
        c.set_enabled(self.on)

    def write(self):
        return struct.pack('<i', int(self.on))

    def read(self, r):
        self.set_enabled(r.i32() != 0)


KINDS = {INSTRUCTION: Instruction, TEXT: Text, PETZ_PICKER: PetPicker, CHOICE: Choice, IMAGE: Image, LINK: Link}


# ----------------------------------------------------------------------------- the template file
class Parser:
    """TemplateParser: `s` is the line being read, cut from the left as it goes."""

    def __init__(self, text):
        t = text.replace('\r\n', '\n')
        self.rows = t.split('\n')
        if self.rows[-1] == '':
            self.rows.pop()
        self.at, self.s = 0, ''

    def line(self):                                    # CStdioFile::ReadString
        if self.at >= len(self.rows):
            self.s = ''
            return False
        self.s = self.rows[self.at]
        self.at += 1
        return True

    def tag_type(self, k):                             # ParseTagType 0x00428610
        s, n = self.s, len(self.s)
        for t, tag in enumerate(TAGS):
            j = 0
            while j < len(tag):
                if k + 1 + j >= n:
                    return -1
                if s[k + 1 + j] != tag[j]:
                    break
                j += 1
            if j == len(tag) and k + 1 + j < n and s[k + 1 + j] in ' \t>':
                return t
        return -1

    def any_tag(self, k=0):                            # FindAnyTag 0x00428580 -> type, place
        while True:
            k = self.s.find('<', k)
            if k < 0:
                return -1, -1
            t = self.tag_type(k)
            if t != -1:
                return t, k
            k += 1

    def next_tag(self):                                # FindNextTag 0x00428510
        while True:
            t, k = self.any_tag()
            if t != -1:
                return t, k
            if not self.line():
                return -1, -1

    def find_tag(self, want):                          # FindATag 0x004283D0 -> place
        k = 0
        while True:
            t, at = self.any_tag(k)
            if t == -1:
                if not self.line():
                    return -1
                k = 0
            elif t == want:
                return at
            else:
                k = at + 1 + len(TAGS[t])

    def trim_to_end(self, k):                          # TrimLeftToEndOfTag 0x00428750
        while True:
            e = self.s.find('>', k)
            if e >= 0:
                self.s = self.s[e + 1:]
                return
            if not self.line():
                return
            k = 0

    def quoted(self, k):                               # ReadQuotedString 0x00428AE0 -> text, the end, the '>'
        q = self.s.find('"', k)
        while q < 0:
            if not self.line():
                break
            q = self.s.find('"')
        k = q + 1
        gt = self.s.find('>')
        if k == len(self.s):
            if not self.line():
                return '', -1, gt
            gt, k = self.s.find('>'), 0
        out, q = '', self.s.find('"', k)
        while q < 0:
            out = (out + self.s[k:]).rstrip(WS) + ' '
            if not self.line():
                return out, q, gt
            self.s = self.s.lstrip(WS)
            gt, k, q = self.s.find('>'), 0, self.s.find('"')
            if gt != -1 and gt < q:
                return out, q, gt
        while self.s[k] in ' \t':
            k += 1
        return out + self.s[k:q], q, gt

    def parameters(self, names):                       # ReadParameters 0x00428CD0 -> [(name, value)]
        out, gt, k = [], self.s.find('>'), 0
        while True:
            while True:
                best = min(((at, i) for i, n in enumerate(names) for at in [self.s.find(n, max(k, 0))] if at >= 0),
                           default=None)
                if best:
                    break
                if gt != -1:
                    self.trim_to_end(max(k, 0))
                    return out
                if not self.line():
                    return None
                gt, k = self.s.find('>'), 0
            at, i = best
            if gt != -1 and gt < at:
                self.trim_to_end(max(k, 0))
                return out
            eq = self.s.find('=', at + len(names[i]))
            if eq < 0:
                return None
            v, k, gt = self.quoted(eq)
            out.append((names[i], v))

    def value(self, end):                              # ReadValue 0x00428ED0: up to the closing tag
        out = ''
        while True:
            t, k = self.any_tag()
            while t == -1:
                part = self.s.strip(WS)
                if part:
                    out += part + '\n\t\t'
                if not self.line():
                    return None
                t, k = self.any_tag()
            if t == end:
                out = (out + self.s[:k].strip(WS)).rstrip(WS)
                self.trim_to_end(k)
                return out
            raise ValueError('Invalid tag found')      # PORT: the original's box comes for ever


def read_template(w, text):
    """Reader::Read 0x00424E50 -> pages (lists of controls), defined files; ValueError: not a template"""
    p, pages, files = Parser(text), [], []
    if not p.line() or p.s.rstrip(WS) != HEADER:
        raise ValueError('Corrupt Template File')
    if not p.line():
        raise ValueError('Corrupt Template File')
    while True:
        t, k = p.next_tag()
        if t == -1:
            return pages, files
        if t == PAGE:
            pages.append(read_page(w, p))
        elif t == DEFINE_FILE:
            v = p.parameters(('name',))
            if v and v[0][1] != 'MAIN':
                files.append(v[0][1])
            if v:
                p.find_tag(END_DEFINE_FILE)
                p.trim_to_end(0)
        else:
            p.trim_to_end(k)                           # PORT: the original finds the same tag for ever


def read_page(w, p):                                   # ReadPage 0x00425920, ProcessPageTag 0x004250D0
    page, group, sep = [], None, 0
    p.trim_to_end(p.find_tag(PAGE))
    while True:
        t, k = p.next_tag()
        if t == -1:
            raise ValueError('Corrupt Template File')  # PORT: the original never comes back
        if t == END_PAGE:
            p.trim_to_end(k)
            return page
        if t == SEPARATOR:
            sep += 1
            p.trim_to_end(k)
            continue
        if t == END_ENABLE_GROUP:
            group = None
            p.trim_to_end(k)
        elif t in KINDS or (t == ENABLE_GROUP and group is None):
            c = Group(w, sep) if t == ENABLE_GROUP else KINDS[t](w, sep)
            for n, v in p.parameters(c.params) or ():
                c.set_parameter(n, v)
            if c.end_tag:
                c.value = p.value(c.end_tag) or ''
            page.append(c)
            if t == ENABLE_GROUP:
                group = c
            elif group:
                group.add(c)
        else:
            p.trim_to_end(k)                           # PORT: as above
        sep = 0


# ----------------------------------------------------------------------------- the wizard
class SessionReader:
    def __init__(self, data):
        self.d, self.p = bytes(data), 0

    def i32(self):
        if self.p + 4 > len(self.d):
            raise ValueError('short session file')
        v = struct.unpack_from('<i', self.d, self.p)[0]
        self.p += 4
        return v

    def string(self):
        n = self.i32()
        if n < 0 or self.p + n > len(self.d):
            raise ValueError('short session file')
        self.p += n
        return to_text(self.d[self.p - n:self.p])


class Wizard:
    """WizardController.  host: exists(path), pets() (the names of "Adopted Petz\\*.pet" in the folder's order),
    text(path) (a template, code page 1252 bytes), files(path) (everything under a template's folder, relative
    to it).  template: "templates\\X\\X.html", or None with the session's bytes."""

    def __init__(self, host, session_path, template=None, session=None):
        self.host, self.temp, self.messages = host, {}, []
        r = SessionReader(session) if session is not None else None
        self.template = r.string() if r else template
        self.directory = APP + '\\' + get_directory(self.template)
        name = get_filename(all_but_extension(session_path))
        self.main = '%s\\Web\\%s\\%s.html' % (APP, name, name)     # 0x0042DE30
        self.pages, self.defined = read_template(self, to_text(host.text(self.template)))
        self.output_path, self.index = self.main, 0
        if r:
            for c in self.controls():
                c.read(r)
            self.output_path = r.string()
        self.show()

    def pets(self):
        return self.host.pets()

    def exists(self, path):
        return path in self.temp or self.host.exists(path)

    def controls(self):
        return [c for p in self.pages for c in p]

    def control(self, name):                           # Dictionary::GetCustomizationControlData 0x004082D0
        return next((c for c in self.controls() if c.name == name), None)

    def lookup(self, sym):                             # Dictionary::LookupSymbol: None = not found
        name, dot, field = sym.partition('.')
        c = self.control(name)
        if c is None:
            return None
        return c.fields.get(field) if field else c.output()

    # the sheet: the template's pages and the publish step (AdvancedPublishPage, DIALOG 256)
    def show(self):                                    # CustomizationPropertyPage::OnInitDialog, a page's first time
        if self.index < len(self.pages):
            for c in self.pages[self.index]:
                if not c.made:
                    c.setup()

    def next(self):                                    # OnButtonNext 0x00431D50 -> a message, or None
        if self.index < len(self.pages):
            for c in self.pages[self.index]:
                m = c.requirement()
                if m:
                    return m
            self.index += 1
            self.show()

    def back(self):
        if self.index > 0:
            self.index -= 1

    def template_name(self):
        return get_filename(all_but_extension(self.template))

    def session(self):                                 # WriteWizardState 0x0042EA20
        return write_string(self.template) + b''.join(c.write() for c in self.controls()) + write_string(self.output_path)

    def preview_requirement(self):
        for c in self.controls():
            m = c.preview_requirement()
            if m:
                return m

    def preview(self):                                 # WriteFilesToTemp 0x0042F770
        self.temp = {}
        return self.write_files(get_filename(self.main))

    def check_output(self):
        """AdvancedPublishPage::ReadAndVerify 0x00401390 -> [(message or STRING id, box type)]: the questions, in
        order (0x24 / 0x124: No stops; the invalid name is only told, with OK and Cancel ending alike)"""
        p, out = self.output_path, []
        if not p:
            return [('You must select an output directory to continue.', 0)]
        if get_extension(p) not in ('html', 'htm'):
            out.append((0x29, 0x24))
        if not valid_filename(get_filename(p)):
            out.append((0x2B, 0x14))
        elif self.host.exists(p):
            out.append((0x30, 0x124))
        return out

    def finish(self):                                  # Finish 0x0042EEF0, after the session was written
        self.main = self.output_path
        return self.write_files(get_filename(self.main))

    def write_files(self, page_name):
        """WriteFiles 0x0042F8A0 / 0x0042FA00 -> {path in the folder: ('copy', path) | ('jpeg', path) |
        ('ply', parts) | ('text', bytes)}, in the order written"""
        for c in self.controls():
            c.prepublish()
        files = [self.directory + '\\' + n for n in self.media_files()]
        for c in self.controls():
            files += c.publish_files()
        out = {}
        for f in files:                                # CopyLocalFiles 0x0042FCA0: it ends at one that is not there
            if not self.exists(f):                     # [ORIG-BUG OB-628]
                break
            rel = f[len(self.directory) + 1:] if f.startswith(self.directory + '\\') and '\\_default_\\' not in f else get_filename(f)
            put(out, rel, self.temp.get(f, ('copy', f)))
        put(out, page_name, ('text', self.page_text(page_name)))
        return out

    def media_files(self):                             # BuildMediaFileList 0x0042FE50, CopyFolder
        return [n for n in self.host.files(get_directory(self.template))
                if not (n.count('\\') == 0 and n[-5:] == '.html') and n.split('\\')[0] not in ('_preview_', '_default_')]

    def page_text(self, page_name):
        """Writer::Write 0x004333C0: the lines from the first DEFINE_FILE on, {name} and {name.field} filled in.
        The others of the template are not written: Write stops after one"""
        p, out = Parser(to_text(self.host.text(self.template))), ''
        p.line()
        p.find_tag(DEFINE_FILE)
        p.parameters(('name',))
        while True:
            t, k = p.any_tag()
            while t not in (-1, END_DEFINE_FILE):
                t, k = p.any_tag(k + 1 + len(TAGS[t]))
            if t == END_DEFINE_FILE:
                break
            out += self.fill_line(p.s) + '\n'
            if not p.line():
                break
        return to_bytes(out.replace('\n', '\r\n'))     # (text mode)

    def fill_line(self, s):                            # WriteLine 0x004337A0
        out, k = '', 0
        while k < len(s):
            if s[k] == '{':
                var, end = read_variable(s, k)
                if var:                                # (no '}': the rest of the line is the name)
                    out += self.lookup(var) or ''
                    k = end
            else:
                out += s[k]
            k += 1
        return out


def put(out, name, spec):                              # CopyFile over a file of the same name (Windows: any case)
    old = next((n for n in out if n.lower() == name.lower()), name)
    out[old] = spec


# ----------------------------------------------------------------------------- the player's file
PLY_HED, PLY_SEP, PLY_EOF = b'\0plyHed\0', b'\0plySep\0', b'\0plyEOF\0'


def ply_bytes(files):
    """[(name, bytes)] -> PlyTOCwrite 0x0041E9A0: "\\0plyHed\\0", s32 the file's size, s32 count, then name NUL s32
    size each; every file followed by "\\0plySep\\0"; "\\0plyEOF\\0" """
    names = [to_bytes(n) for n, _ in files]
    size = 0x18 + sum(len(b) + len(n) + 13 for n, (_, b) in zip(names, files))
    return (PLY_HED + struct.pack('<ii', size, len(files))
            + b''.join(n + b'\0' + struct.pack('<i', len(b)) for n, (_, b) in zip(names, files))
            + b''.join(bytes(b) + PLY_SEP for _, b in files) + PLY_EOF)


def read_ply(d):
    """PlyTOCread 0x0041DFF0 -> [(name, bytes)]"""
    d = bytes(d)
    if d[:8] != PLY_HED or len(d) < 16:
        raise ValueError('not a .ply')
    size, n = struct.unpack_from('<ii', d, 8)
    if size <= 0 or n <= 0:
        raise ValueError('not a .ply')
    p, toc, out = 16, [], []
    for _ in range(n):
        e = d.index(b'\0', p)
        toc.append((to_text(d[p:e]), struct.unpack_from('<i', d, e + 1)[0]))
        p = e + 5
    for name, k in toc:
        if k < 0 or d[p + k:p + k + 8] != PLY_SEP:
            raise ValueError('.ply: no separator after ' + name)
        out.append((name, d[p:p + k]))
        p += k + 8
    if d[p:p + 8] != PLY_EOF:
        raise ValueError('.ply: no end')
    return out


def ply_files(parts, load, garments):
    """The parts of a ('ply', parts) -> [(name, bytes)].  load(path) -> bytes; garments(pet bytes) -> the files of
    the worn clothes the player has not got (ReadResources 0x0041D0B0)"""
    out = []
    for kind, path in parts:
        b = load(path)
        if kind == 'pet':
            out.append((get_filename(path), b))
            out += garments(b)
        else:
            out.append(('wallpaper', b))
    return out


def toy_place(area, toy, rand):
    """The browser plug-in (npPetz.dll) 0x100DF9A0: where a toy's middle goes in the page's window `area`, so that all
    of it is seen; two draws, x first.  (0, 0) without a draw if the window is too small.  Both are rectangles
    [l, t, r, b]; the window's begins at 0, 0 (SetShlRect 0x100CDEE0).  rand() -> 0..0x7FFF"""
    w, h = toy[2] - toy[0], toy[3] - toy[1]
    l, t, r, b = area[0] + w, area[1] + h, area[2] - w, area[3] - h
    if l >= r or t >= b:
        return [0, 0]
    x = rand() >> 2
    y = rand() >> 2
    return [x % (r - l) + w, y % (b - t) + h]


def place_toys(area, toys, rand):
    """Area_Plugin 0x100DFA80, when the pet has come (0x100DFBD0): the Milk Bottle, the Rubber Star Ball, the Yarn
    Ball, in this order.  The ball that is not for this pet goes back into the case ("Crib") and is placed all the same"""
    return [toy_place(area, t, rand) for t in toys]


def garments(pet, shipped, resources):
    """PlayerFileGenerator::ReadResources 0x0041D0B0: the .pet's 17 ClothingSpecs; a worn garment's DLL that is not in
    STRING 55 (`shipped`: the clothes the player came with) gives "<STRING 1002>.clz", its CLZ, and every BMP
    resource.  resources(DLL name) -> (STRING 1002, CLZ bytes, [(name, BMP bytes)]) or None: no .ply is made"""
    from clothes import decode_specs
    from petfile import read_pet
    out = []
    for s in decode_specs(read_pet(pet)['petzinfo']['lnz']['clothing_specs']):
        name = get_filename(s['dll']) if s else ''
        if not name or name in shipped:
            continue
        r = resources(name)
        if r is None:
            raise ValueError('no ' + name)
        out.append((r[0] + '.clz', r[1]))
        out += [(n + '.BMP', b) for n, b in r[2]]
    return out


# ----------------------------------------------------------------------------- the names (TemplateSelector)
def default_session_name(template, taken):
    """SetDefaultWizardStateFilename 0x0042A000: "<template><n>.wiz", the first n free in "Publisher Sessions"
    (taken: its files), 100 tries"""
    n = 1
    base = all_but_extension(get_filename(template))
    for _ in range(100):
        if '%s%d.wiz' % (base, n) not in taken:
            break
        n += 1
    return '%s%d.wiz' % (base, n)


def session_file(name):                                # AdjustWizardStateFilename 0x0042A680; None: not a name
    return set_extension(name, 'wiz') if valid_filename(name) else None


# ----------------------------------------------------------------------------- command line
class GameHost:
    """The installed game's folder (game/catz4) for the tests."""
    _files = {}

    def __init__(self, root, pets=(), extra=()):
        self.root, self._pets, self.extra = root, list(pets), set(extra)

    def _real(self, p):
        p = p[len(APP) + 1:] if p.startswith(APP + '\\') else p
        return os.path.join(self.root, *p.split('\\'))

    def exists(self, p):
        return p in self.extra or p.startswith(APP + '\\Adopted Petz\\') and get_filename(p)[:-4] in self._pets \
            or os.path.isfile(self._real(p))

    def pets(self):
        return self._pets

    def text(self, p):
        with open(self._real(p), 'rb') as f:
            return f.read()

    def files(self, p):
        if p in self._files:
            return self._files[p]
        top, out = self._real(p), []
        for d, dirs, names in os.walk(top):
            dirs.sort(key=str.lower)
            out += [os.path.relpath(os.path.join(d, n), top).replace(os.sep, '\\') for n in names]
        self._files[p] = sorted(out, key=lambda n: n.lower())
        return self._files[p]


GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game', 'catz4')


def templates(root=GAME):
    """TemplateSelector::OnInitDialog 0x00429670: the first *.html of each folder of "templates" """
    top = os.path.join(root, 'Templates')
    return ['templates\\%s\\%s' % (d, h) for d in sorted(os.listdir(top), key=str.lower)
            for h in sorted(n for n in os.listdir(os.path.join(top, d)) if n.lower().endswith('.html'))[:1]]


def make_case(rng):
    """A random run of the wizard: {template, pets, ops}."""
    t = rng.choice(templates())
    pets = ['Rex', 'Miss Kitty', 'Ra\xefa'][:rng.randint(0, 3)]
    pics = [APP + '\\PetzPix\\' + n for n in ('a.bmp', 'B.BMP', 'c.d.jpg', 'gone.gif')] + ['D:\\x y\\a.jpg']
    texts = ['', 'Hello', 'a\r\nb', 'x {TITLE} y {', '<b>\xe9</b> \u20ac', '{petName}']
    ops = []
    for _ in range(rng.randint(5, 90)):
        ops.append(rng.choice([
            ['next'], ['next'], ['next'], ['fill'], ['fill'], ['back'], ['preview'], ['session'], ['reload'],
            ['set', rng.randint(0, 12), rng.choice(texts), rng.choice(['www.x.com', 'http://a', 'https://b', '']),
             rng.choice(pets + ['Nobody']), rng.choice(pics), rng.randint(0, 2), rng.random() < .6]]))
    ops += [['output', rng.choice(['C:\\out\\My Page.html', 'E:\\p.txt', '', 'C:\\a|b.htm'])], ['finish']]
    return {'template': t, 'pets': pets, 'pics': pics[:3] + pics[4:], 'ops': ops}


def set_control(c, text, address, pet, picture, index, on):
    """What the player does to a control's window."""
    if not c.made or not c.enabled:
        return
    if c.kind == 'text':
        c.edit = text
    elif c.kind == 'link':
        c.text, c.address = text, address
    elif c.kind == 'picker':
        c.select(pet)
    elif c.kind == 'image':
        c.shown = picture
    elif c.kind == 'choice':
        c.index = index
    elif c.kind == 'group':
        c.set_enabled(on)


def run_case(case, host):
    """-> what each op gives (tests/publisher.test.mjs does the same with faithful/publisher.js)"""
    path = APP + '\\Publisher Sessions\\' + default_session_name(case['template'], ())
    w, out = Wizard(host, path, case['template']), []

    def files(d):
        return [[n, s[0], hashlib.md5(s[1]).hexdigest() if s[0] == 'text' else s[1] if s[0] != 'ply' else [list(p) for p in s[1]]]
                for n, s in d.items()]
    for op in case['ops']:
        r = None
        if op[0] == 'next':
            r = w.next()
        elif op[0] == 'back':
            w.back()
        elif op[0] in ('set', 'fill') and w.index < len(w.pages):
            page = w.pages[w.index]
            if op[0] == 'set':
                set_control(page[op[1] % len(page)], *op[2:])
            else:
                for c in page:
                    set_control(c, 'Text of ' + c.name, 'www.petz.com', (case['pets'] or [''])[-1], case['pics'][0], 1, True)
        elif op[0] == 'preview':
            r = w.preview_requirement() or files(w.preview())
        elif op[0] == 'session':
            r = hashlib.md5(w.session()).hexdigest()
        elif op[0] == 'reload':
            w = Wizard(host, path, session=w.session())
        elif op[0] == 'output':
            w.output_path = op[1]
            r = [list(x) for x in w.check_output()]
        elif op[0] == 'finish':
            r = files(w.finish())
        out.append([r, w.index])
    return {'steps': out, 'messages': w.messages}


def selftest():
    n = 0
    for t in templates():
        w = Wizard(GameHost(GAME, ['Rex']), APP + '\\Publisher Sessions\\A.wiz', t)
        assert w.pages, t
        n += len(w.controls())
        again = Wizard(GameHost(GAME, ['Rex']), 'A.wiz', session=w.session())
        assert [len(p) for p in again.pages] == [len(p) for p in w.pages]
        folder = os.path.join(GAME, get_directory(t).replace('\\', os.sep), '_preview_')
        for f in os.listdir(folder):
            if f.endswith('.ply'):
                d = open(os.path.join(folder, f), 'rb').read()
                assert ply_bytes(read_ply(d)) == d, f
    print('publisher.py selftest: %d templates, %d controls, OK' % (len(templates()), n))


def main(argv):
    if argv == ['--selftest']:
        return selftest()
    if len(argv) != 1:
        sys.exit(__doc__)
    d = open(argv[0], 'rb').read()
    if argv[0].lower().endswith('.ply'):
        for name, b in read_ply(d):
            print('%8d  %s' % (len(b), name))
        return
    if argv[0].lower().endswith('.wiz'):
        w = Wizard(GameHost(GAME), argv[0], session=d)
    else:
        f = os.path.abspath(argv[0]).split(os.sep)[-2:]
        w = Wizard(GameHost(GAME), 'x.wiz', 'templates\\' + '\\'.join(f))
    for k, page in enumerate(w.pages):
        print('page %d' % (k + 1))
        for c in page:
            print('  %-11s %s' % (c.kind, {a: v for a, v in vars(c).items() if a not in ('w', 'fields', 'members', 'value') and v not in ('', None, [])}))


if __name__ == '__main__':
    main(sys.argv[1:])
