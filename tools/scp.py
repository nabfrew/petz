#!/usr/bin/env python3
"""SCP behaviour-script parser / disassembler (Petz 4 `ScriptSprite` scripts). See docs/reverse-engineering/scp.md.

  python tools/scp.py FILE.scp                    header + every action + every script
  python tools/scp.py FILE.scp --action N [N..]   one or more actions
  python tools/scp.py FILE.scp --summary          header + action table only (no scripts)
  python tools/scp.py FILE.scp --transitions      the pose->pose transition matrix (as LoadScripts builds it)
  python tools/scp.py FILE.scp --stats            verb histogram, record field value counts
  python tools/scp.py PARENT.scp --child CHILD.scp [...]   merge a breed (child) file like LoadScripts does
  python tools/scp.py --check-all [ROOT]          parse every *.scp under ROOT (default res/) strictly

File layout (VERIFIED, ScriptSprite::LoadScripts 0x004584C0):
  char  magic[]  = "PFM_[V2.001] (c) 1997 PF. Magic, Inc. Lets not talk about me." + NUL (0x3E bytes)
  s32   hdr[4]   = numPoses, startPose, anyPose, numExtPoses      (-> ScriptSprite+0x3016..+0x3025)
  s32   numActions
  Action actions[numActions]   (32 bytes each, see ACTION_FIELDS)
  s32   poolLen                (in longs)
  s32   pool[poolLen]          scripts: [len, 0x40000000, elements..., 0x40000063], len counts itself
  char  magic[] again (trailer, strcmp'd)
"""
import copy
import os
import struct
import sys
from collections import Counter

MAGIC = b"PFM_[V2.001] (c) 1997 PF. Magic, Inc. Lets not talk about me."
VERB_BASE = 0x40000000
RAND_TOKEN = 0x4000002F
END_TOKEN = 0x40000063
EXT_POSE_BASE = 20000          # 0x4E20: poses >= this are "extension" (downloaded) poses
DL_ACTION_BASE = 100000        # 0x186A0: actions >= this live in the downloaded-action array

# theVerbInfo (exported, 0x0061E630): 100 x {u32 nargs; char argTypes[10]; char name[34]}, index = verb.
# Arg type letters: a action, s frame ("sequence"), b ball, f fudger list, o sprite token,
# l callback code, c cue bit, d sound id, # plain number.
VERBS = [
    (0, '', 'startPos'), (0, '', 'actionDone0'), (1, 'a', 'actionStart1'), (0, '', 'alignScripts0'),
    (3, 'b##', 'alignBallToPtSetup3'), (0, '', 'alignBallToPtGo0'), (0, '', 'alignBallToPtStop0'),
    (2, 'f#', 'alignFudgeBallToPtSetup2'), (3, 'ss#', 'blendToFrame3'), (1, 'c', 'cueCode1'),
    (1, '#', 'debugCode1'), (1, 'f', 'disableFudgeAim1'), (0, '', 'disableSwing0'), (0, '', 'doneTalking0'),
    (1, '#', 'doneTalking1'), (1, 'f', 'enableFudgeAim1'), (1, 'o', 'enableSwing1'), (0, '', 'endBlock0'),
    (0, '', 'endBlockAlign0'), (0, '', 'glueScripts0'), (1, 'b', 'glueScriptsBall1'),
    (0, '', 'interruptionsDisable0'), (0, '', 'interruptionsEnable0'), (2, '##', 'lookAtLocation2'),
    (2, '##', 'lookAtLocationEyes2'), (0, '', 'lookAtRandomPt0'), (0, '', 'lookAtRandomPtEyes0'),
    (1, 'o', 'lookAtSprite1'), (1, 'o', 'lookAtSpriteEyes1'), (0, '', 'lookAtUser0'), (0, '', 'lookFoward0'),
    (0, '', 'lookFowardEyes0'), (0, '', 'null0'), (1, '#', 'null1'), (2, '##', 'null2'), (3, '###', 'null3'),
    (4, '####', 'null4'), (5, '#####', 'null5'), (6, '######', 'null6'), (2, 'a#', 'playAction2'),
    (2, 'a#', 'playActionRecall2'), (2, 'a#', 'playActionStore2'), (3, 'a##', 'playLayeredAction3'),
    (4, 'a##s', 'playLayeredAction4'), (5, 'laa##', 'playLayeredActionCallback5'),
    (6, 'laa###', 'playLayeredActionCallback6'), (1, 'a', 'playTransitionToAction1'), (2, '##', 'rand2'),
    (1, 'f', 'resetFudger1'), (1, 'f', 'resumeFudging1'), (1, '#', 'resumeLayerRotation1'),
    (2, 'ss', 'sequence2'), (1, 's', 'sequenceToEnd1'), (1, 's', 'sequenceToStart1'),
    (3, 'ssb', 'setBlendOffset3'), (5, 'f#####', 'setFudgeAimDefaults5'), (2, 'f#', 'setFudgerDrift2'),
    (2, 'f#', 'setFudgerRate2'), (2, 'f#', 'setFudgerTarget2'), (2, 'f#', 'setFudgerNow2'),
    (1, '#', 'setHeadTrackAcuteness1'), (1, '#', 'setHeadTrackMode1'), (2, 's#', 'setLayeredBaseFrame2'),
    (1, '#', 'setMotionScale1'), (2, 's#', 'setMotionScale2'), (1, '#', 'setReverseHeadTrack1'),
    (1, 'b', 'setRotationPivotBall1'), (0, '', 'soundEmptyQueue0'), (1, '#', 'soundLoop1'),
    (1, '#', 'soundSetPan1'), (1, 'd', 'soundPlay1'), (2, 'dd', 'soundPlay2'), (3, 'ddd', 'soundPlay3'),
    (4, 'dddd', 'soundPlay4'), (5, 'ddddd', 'soundPlay5'), (1, 'd', 'soundQueue1'), (2, 'dd', 'soundQueue2'),
    (3, 'ddd', 'soundQueue3'), (4, 'dddd', 'soundQueue4'), (5, 'ddddd', 'soundQueue5'),
    (1, '#', 'soundSetDefltVocPitch1'), (1, '#', 'soundSetPitch1'), (1, '#', 'soundSetVolume1'),
    (0, '', 'soundStop0'), (0, '', 'startListening0'), (1, '#', 'startBlockLoop1'),
    (2, 'l#', 'startBlockCallback2'), (1, '#', 'startBlockChance1'), (0, '', 'startBlockDialogSynch0'),
    (0, '', 'startBlockElse0'), (0, '', 'startBlockListen0'), (1, 'f', 'stopFudging1'),
    (1, 'f', 'suspendFudging1'), (1, '#', 'suspendLayerRotation1'), (1, '#', 'tailSetNeutral1'),
    (1, 's', 'tailSetRestoreNeutral1'), (1, '#', 'tailSetWag1'), (4, 'o###', 'targetSprite4'),
    (0, '', 'throwMe0'), (0, '', 'endPos'),
]
assert len(VERBS) == 100
BLOCK_OPEN = {0x55, 0x56, 0x57, 0x58, 0x59}     # counted by SkipToEndOfLoop (0x5A startBlockListen is NOT)
BLOCK_CLOSE = {0x11, 0x12}

# 32-byte action record (offsets into the record)
ACTION_FIELDS = '<iiiihhhhhhi'   # id, nScripts, fromPose, toPose, glue, w12, isTrans, dialog, nDialog, dl, poolOff


class ScpError(Exception):
    pass


class Action:
    __slots__ = ('index', 'id', 'n_scripts', 'from_pose', 'to_pose', 'glue', 'w12', 'is_transition',
                 'dialog', 'n_dialog', 'downloaded', 'pool_off', 'scripts', 'source')

    def __init__(self, raw):
        (self.id, self.n_scripts, self.from_pose, self.to_pose, self.glue, self.w12, self.is_transition,
         self.dialog, self.n_dialog, self.downloaded, self.pool_off) = struct.unpack(ACTION_FIELDS, raw)
        self.index = None
        self.scripts = []
        self.source = ''


class ScpFile:
    def __init__(self, data, name='?'):
        self.name = name
        self.data = data
        if not data.startswith(MAGIC + b'\0'):
            raise ScpError('%s: bad magic' % name)
        off = len(MAGIC) + 1
        self.header = list(struct.unpack_from('<4i', data, off))
        off += 16
        (n,) = struct.unpack_from('<i', data, off)
        off += 4
        if n < 0 or off + 32 * n > len(data):
            raise ScpError('%s: bad action count %d' % (name, n))
        self.actions = []
        for i in range(n):
            a = Action(data[off:off + 32])
            a.index = i
            self.actions.append(a)
            off += 32
        (plen,) = struct.unpack_from('<i', data, off)
        off += 4
        if plen < 0 or off + 4 * plen > len(data):
            raise ScpError('%s: bad pool length %d' % (name, plen))
        self.pool = list(struct.unpack_from('<%di' % plen, data, off))
        off += 4 * plen
        trailer = data[off:off + len(MAGIC) + 1]
        self.trailer_ok = trailer == MAGIC + b'\0'
        self.extra = len(data) - (off + len(MAGIC) + 1)
        for a in self.actions:
            a.scripts = self.split_scripts(a)

    @property
    def num_poses(self):
        return self.header[0]

    def split_scripts(self, a):
        """The scripts of action `a` as lists of longs (without the length word), like
        ScriptSprite::PushStoredAction 0x0045B400 walks them (p += p[0])."""
        out = []
        p = a.pool_off
        for k in range(a.n_scripts):
            if p < 0 or p >= len(self.pool):
                raise ScpError('%s: action %d script %d outside pool' % (self.name, a.index, k))
            ln = self.pool[p]
            if ln < 2 or p + ln > len(self.pool):
                raise ScpError('%s: action %d script %d bad length %d' % (self.name, a.index, k, ln))
            body = self.pool[p + 1:p + ln]
            if body[0] != VERB_BASE:   # LoadScripts' "###WARNING corruption" check
                raise ScpError('%s: action %d script %d: no 0x40000000 marker' % (self.name, a.index, k))
            out.append(body)
            p += ln
        return out


def is_verb(v):
    return v >= VERB_BASE          # signed compare (cmp ebx,0x40000000 / jl): negatives are frames


def fmt_val(tok):
    if tok[0] == 'rand':
        return 'rand(%d,%d)' % (tok[1], tok[2])
    return str(tok[1])


def decode(body, strict=True):
    """Decode one script body into (pos, kind, verb, args) items.
    kind: 'verb' | 'frame' | 'end' | 'bad'.  args are ('num', v) / ('rand', lo, hi) tuples."""
    items = []
    i = 0
    n = len(body)

    def read_arg():
        nonlocal i
        if i >= n:
            raise ScpError('argument runs past end of script')
        v = body[i]
        if v == RAND_TOKEN:
            if i + 2 >= n:
                raise ScpError('rand2 runs past end of script')
            t = ('rand', body[i + 1], body[i + 2])
            i += 3
            return t
        i += 1
        return ('num', v)

    while i < n:
        pos = i
        v = body[i]
        if v == RAND_TOKEN:              # a random frame number
            t = read_arg()
            items.append((pos, 'frame', None, [t]))
            continue
        i += 1
        if not is_verb(v):
            items.append((pos, 'frame', None, [('num', v)]))
            continue
        code = v - VERB_BASE
        if code == 0x63:
            items.append((pos, 'end', code, []))
            if i != n and strict:
                raise ScpError('data after endPos at %d' % i)
            break
        if code >= len(VERBS):
            items.append((pos, 'bad', code, []))
            if strict:
                raise ScpError('unknown verb 0x%X at %d' % (v, pos))
            continue
        nargs = VERBS[code][0]
        args = [read_arg() for _ in range(nargs)]
        items.append((pos, 'verb', code, args))
    else:
        if strict:
            raise ScpError('script not terminated by endPos')
    return items


def listing(body, indent='    '):
    lines = []
    depth = 0
    run = []        # consecutive plain frames, printed as a range

    def flush():
        if not run:
            return
        if len(run) == 1:
            lines.append('%s%sframe %d' % (indent, '  ' * depth, run[0]))
        else:
            lines.append('%s%sframes %d..%d (%d)' % (indent, '  ' * depth, run[0], run[-1], len(run)))
        run.clear()

    for pos, kind, code, args in decode(body, strict=False):
        if kind == 'frame' and args[0][0] == 'num' and (not run or args[0][1] == run[-1] + 1):
            run.append(args[0][1])
            continue
        flush()
        if kind == 'frame':
            if args[0][0] == 'num':
                run.append(args[0][1])
            else:
                lines.append('%s%sframe %s' % (indent, '  ' * depth, fmt_val(args[0])))
            continue
        if kind == 'end':
            lines.append('%s%s' % (indent, 'endPos'))
            continue
        if kind == 'bad':
            lines.append('%s%s?? verb 0x%X' % (indent, '  ' * depth, code))
            continue
        name = VERBS[code][2]
        types = VERBS[code][1]
        if code in BLOCK_CLOSE and depth:
            depth -= 1
        sargs = ', '.join('%s:%s' % (types[k], fmt_val(a)) if types[k] != '#' else fmt_val(a)
                          for k, a in enumerate(args))
        if code == 0:
            lines.append('%sstartPos' % indent)
        else:
            lines.append('%s%s%s(%s)' % (indent, '  ' * depth, name, sargs))
        if code in BLOCK_OPEN or code == 0x5A:
            depth += 1
    flush()
    return lines


def action_line(a):
    s = ('action %4d (id %d): scripts=%d pose %d -> %d  glue=%d w12=%d trans=%d dialog=%d nDialog=%d pool=%d'
         % (a.index, a.id, a.n_scripts, a.from_pose, a.to_pose, a.glue, a.w12, a.is_transition, a.dialog,
            a.n_dialog, a.pool_off))
    if a.downloaded:
        s += ' dl=%d' % a.downloaded
    if a.source:
        s += '  [%s]' % a.source
    return s


def merge(parent, child):
    """Merged action table + pool as LoadScripts builds it for (parent, child) (0x004587D6..0x00458ADE):
    child header replaces the parent's, child records with id < parent count replace that action,
    others are appended in order; child pool offsets are rebased after the parent pool."""
    acts = []
    for a in parent.actions:
        a.source = parent.name
        acts.append(a)
    base = len(parent.pool)
    for c0 in child.actions:
        c = copy.copy(c0)          # don't rebase the child file's own records (a second merge doubled it)
        c.pool_off += base
        c.source = child.name
        if c.id < len(parent.actions):
            c.index = c.id
            acts[c.id] = c
        else:
            c.index = len(acts)
            acts.append(c)
    m = ScpFile.__new__(ScpFile)
    m.name = '%s+%s' % (parent.name, child.name)
    m.header = list(child.header)
    m.pool = parent.pool + child.pool
    m.actions = acts
    m.trailer_ok = parent.trailer_ok and child.trailer_ok
    m.extra = 0
    for a in acts:
        a.scripts = m.split_scripts(a)
    return m


def transitions(f):
    """matrix[(from,to)] = action index, first one wins (later duplicates logged by the game)."""
    mat, dups = {}, []
    for a in f.actions:
        if a.from_pose != a.to_pose and a.is_transition != 0:
            k = (a.from_pose, a.to_pose)
            if k in mat:
                dups.append((a.index, k, mat[k]))
            else:
                mat[k] = a.index
    return mat, dups


def check_all(root):
    files = []
    for dp, _, fns in os.walk(root):
        for fn in fns:
            if fn.lower().endswith('.scp'):
                files.append(os.path.join(dp, fn))
    files.sort()
    bad = 0
    tot_a = tot_s = 0
    for path in files:
        try:
            f = ScpFile(open(path, 'rb').read(), os.path.basename(path))
            if not f.trailer_ok:
                raise ScpError('bad trailer')
            if f.extra:
                raise ScpError('%d bytes after trailer' % f.extra)
            ns = 0
            for a in f.actions:
                for k, body in enumerate(a.scripts):
                    try:
                        decode(body, strict=True)
                    except ScpError as e:
                        raise ScpError('action %d script %d: %s' % (a.index, k, e))
                    ns += 1
            # every pool word must belong to exactly one script, in order
            used = sum(len(s) + 1 for a in f.actions for s in a.scripts)
            note = '' if used == len(f.pool) else ' (pool %d longs, scripts cover %d)' % (len(f.pool), used)
            print('OK   %-45s hdr=%s actions=%d scripts=%d pool=%d%s'
                  % (path, f.header, len(f.actions), ns, len(f.pool), note))
            tot_a += len(f.actions)
            tot_s += ns
        except (ScpError, struct.error) as e:
            bad += 1
            print('FAIL %s: %s' % (path, e))
    print('%d files, %d failed, %d actions, %d scripts' % (len(files), bad, tot_a, tot_s))
    return 1 if bad else 0


def stats(f):
    vc = Counter()
    fc = Counter()
    for a in f.actions:
        for body in a.scripts:
            for _, kind, code, _ in decode(body, strict=False):
                if kind == 'verb':
                    vc[code] += 1
                elif kind == 'frame':
                    fc['frame'] += 1
    print('verb histogram:')
    for code, cnt in sorted(vc.items()):
        print('  0x%02X %-28s %d' % (code, VERBS[code][2], cnt))
    print('  frames: %d' % fc['frame'])
    for field in ('n_scripts', 'glue', 'w12', 'is_transition', 'dialog', 'n_dialog', 'downloaded'):
        c = Counter(getattr(a, field) for a in f.actions)
        print('%s: %s' % (field, dict(sorted(c.items())[:40])))
    poses = Counter(a.from_pose for a in f.actions) + Counter(a.to_pose for a in f.actions)
    print('poses used: %d distinct, min %d max %d' % (len(poses), min(poses), max(poses)))


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    if argv[0] == '--check-all':
        return check_all(argv[1] if len(argv) > 1 else 'res')
    path = argv[0]
    f = ScpFile(open(path, 'rb').read(), os.path.basename(path))
    if '--child' in argv:
        for c in argv[argv.index('--child') + 1:]:
            if c.startswith('--'):
                break
            f = merge(f, ScpFile(open(c, 'rb').read(), os.path.basename(c)))
    print('%s: header numPoses=%d startPose=%d anyPose=%d numExtPoses=%d; %d actions; pool %d longs%s'
          % (f.name, f.header[0], f.header[1], f.header[2], f.header[3], len(f.actions), len(f.pool),
             '' if f.trailer_ok else '; BAD TRAILER'))
    if '--stats' in argv:
        stats(f)
        return 0
    if '--transitions' in argv:
        mat, dups = transitions(f)
        for (fr, to), ai in sorted(mat.items()):
            print('  pose %4d -> %4d : action %d' % (fr, to, ai))
        for ai, k, first in dups:
            print('  duplicate: action %d for %s (kept %d)' % (ai, k, first))
        return 0
    sel = None
    if '--action' in argv:
        sel = set()
        for s in argv[argv.index('--action') + 1:]:
            if s.startswith('--'):
                break
            sel.add(int(s, 0))
    for a in f.actions:
        if sel is not None and a.index not in sel:
            continue
        print(action_line(a))
        if '--summary' in argv:
            continue
        for k, body in enumerate(a.scripts):
            print('  script %d (%d longs):' % (k, len(body) + 1))
            for line in listing(body):
                print(line)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
