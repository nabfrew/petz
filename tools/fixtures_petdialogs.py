"""Session cases of tools/gen_sceneanim_fixtures.py for tools/petdialogs.py (docs/reverse-engineering/notes/petdialogs.md): the
Spay/Neuter dialogs, the Profile with its Pick A Pet menu and Family Tree, and LoadAdoptedPets'
FixUpGuids.  The stores are built here (tools/fixtures_born.py STORES)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_born as FB  # noqa: E402

NOW = FB.NOW
DAY = FB.DAY


def _pet(now, module, name, seed, female, days=10):
    """An adult of `module` (petinit.new_stub), adopted `days` ago."""
    import petinit
    dl = FB._dl(module)
    b = petinit.new_stub(seed, module, 100 if female else 0, bool(dl['dog']))
    FB._looks(b, module, seed)
    pi = b.petzinfo
    t0 = now - days * DAY
    pi.f30 = pi.f34 = pi.f38 = pi.f3C = pi.f40 = pi.f44 = pi.f48 = t0
    pi.saved = petinit.default_saved(b)
    pi.saved['ancestry'] = FB._ancestry(name, dl['breed'], 'Me', t0, female)
    pi.saved['text'] = b'Me'
    b.bio[8].val = 30
    return dl, b


def _file(dl, sid, name, b, **kw):
    import petinit
    return FB._pet_bytes(dl, sid, name, petinit.to_petzinfo(b), **kw)


def _child(anc, mother, father, purebred):
    """The record `anc` as the child of the two others."""
    import breeding as BR
    k = BR.offspring_ancestry(mother, father, anc['flags'] >> 1 & 1, purebred, anc['breed'])
    k.update({x: anc[x] for x in ('guid', 'name', 'adopter')}, i14=anc['i18'])
    return k


def family_tree_store(now):
    """3000 Minou, a mixed Calico of three generations: her mother Old Mum (not here any more, mixed herself,
    of two unnamed parents), her father Tom; 3001 Tom, a Siamese who has run away; 3002 Bella, a pregnant
    Bulldog."""
    import breeding as BR
    import petinit
    import personality as PE
    tdl, tom = _pet(now, 'Catz/Siamese', 'Tom', 21, False, 400)
    tom.bio[7].val = 100                                 # over PetzInfo+0x28: GetIsRunaway
    mdl, minou = _pet(now, 'Catz/Calico', 'Minou', 22, True, 40)
    none = [FB._ancestry('nobody %d' % k, b, '', now - 900 * DAY, k == 0) for k, b in enumerate(('Persian', 'Tabby'))]
    for q in none:
        q['name'] = b''
    mum = _child(FB._ancestry('Old Mum', 'Persian', 'You', now - 500 * DAY, True), *none, False)
    sv = minou.petzinfo.saved
    sv['ancestry'] = _child(sv['ancestry'], mum, tom.petzinfo.saved['ancestry'], False)
    sv['comment'] = dict(sv['comment'], text=b'a mixed one')
    bdl, bella = _pet(now, 'Dogz/Bulldog', 'Bella', 23, True)
    rng = PE.MsvcRand(24)
    pi = bella.petzinfo
    pi.f5BB8C = BR.make_zygote(rng, bella.personality.genome, bella.personality.genome)
    pi.f5BB98, pi.f5BB94, pi.f5BB9C = 1, now - DAY, {'u5a75c': 77}
    a = pi.saved['ancestry']
    pi.f5BB90 = BR.offspring_ancestry(a, a, 1, True)
    return {'Minou.pet': _file(mdl, 3000, 'Minou', minou), 'Tom.pet': _file(tdl, 3001, 'Tom', tom),
            'Bella.pet': _file(bdl, 3002, 'Bella', bella)}


def guid_store(now):
    """Two copies of one pet (the same id and GUID, the first loaded the later file: it gets the new ones) and
    a file of an older port (zero GUID, no generations, no purebred flag)."""
    import petinit
    dl, b = _pet(now, 'Catz/Calico', 'Ada', 31, True)
    b.petzinfo.f9BC, b.petzinfo.f48 = 2000, now - 1000
    out = {'Ada.pet': _file(dl, 3000, 'Ada', b)}
    b.petzinfo.f48 = now - 2000
    out['Copy of Ada.pet'] = _file(dl, 3000, 'Copy of Ada', b)
    dl, b = _pet(now, 'Dogz/Pig', 'Old', 32, False)
    b.petzinfo.f9BC = 3000
    b.petzinfo.saved['ancestry'].update(guid=b'\0' * 16, i2c=0, flags=0, breed=b'')
    out['Old.pet'] = _file(dl, 3002, 'Old', b)
    assert petinit.ident_hash('fixture:Ada') in out['Ada.pet']
    return out


FB.STORES['petdlg_tree'] = family_tree_store
FB.STORES['petdlg_guid'] = guid_store
_REG = {'First Time Run': 0}
FIXTURES = [
    # the files load in name order: 0 Bella (pregnant: WarnErr 0x3B), 1 Minou (Yes, then No), 2 Tom (Yes, Yes;
    # again: 0x3C); quit saves the flag, the Profile of the next session shows it
    {'name': 'petdialogs: Spay and Neuter, refused, cancelled and done, quit and reload',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 60, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'commands': {'5': [29500], '9': [29501], '16': [29502], '23': [29502], '28': [29503], '50': [28002]},
     'answers': {'7': True, '11': True, '13': None, '18': True, '20': True, '25': True, '52': None},
     'quit_reload': {'frame': 40, 'seed': 2, 'now': NOW + 3600}},
    # Minou's Profile: Pick A Pet closed with no pick, Family Tree: 2 of her 3 generations, the window
    # moved, the tree closed; 3 generations; Pick A Pet (the tree goes): Tom, the first comment changed
    # and kept in the dialog, his own changed; back to Minou, OK writes both
    {'name': 'petdialogs: the Profile, Pick A Pet, Family Tree, comments of two pets',
     'seed': 3, 'now': NOW, 'timer': True, 'frames': 70, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'commands': {'5': [28001]},
     'answers': {'7': {'cmd': 1186}, '9': None, '11': {'cmd': 1187}, '13': 22001, '15': {'cmd': 1187},
                 '17': {'cmd': 'treeClose', 'rect': [30, 40, 630, 540]}, '19': {'cmd': 1187}, '21': 22002,
                 '23': {'cmd': 1186, 'comment': 'changed', 'rect': [50, 60, 650, 560]}, '25': 3001,
                 '27': {'cmd': 1187}, '29': None, '31': {'cmd': 1186, 'comment': 'he ran away'}, '33': 3000,
                 '35': {'id': 1, 'comment': None}},
     'quit_reload': {'frame': 50, 'seed': 4, 'now': NOW + 3600}},
    # Cancel drops the comments
    {'name': 'petdialogs: the Profile cancelled with a changed comment and the tree open',
     'seed': 5, 'now': NOW, 'timer': True, 'frames': 30, 'store': ['petdlg_tree', {'now': NOW}], 'registry': _REG,
     'commands': {'5': [28002]},
     'answers': {'7': {'cmd': 1186, 'comment': 'gone'}, '9': 3000, '11': {'cmd': 1187}, '13': 22001,
                 '15': {'id': 2, 'comment': 'gone too', 'rect': [1, 2, 303, 404]}}},
    # FixUpGuids: Ada (the later file) gets a new GUID, her copy keeps the old one
    {'name': 'petdialogs: two pets with one GUID, a file of an older port',
     'seed': 6, 'now': NOW, 'timer': True, 'frames': 40, 'store': ['petdlg_guid', {'now': NOW}], 'registry': _REG,
     'commands': {'5': [28002]}, 'answers': {'7': {'cmd': 1187}, '9': None, '11': {'cmd': 1186}, '13': 3001,
                                              '15': 'copied'},
     'quit_reload': {'frame': 25, 'seed': 7, 'now': NOW + 3600}},
]
