"""Run every fixture generator, then the self-tests, then npm test, in the cwd (a repo tree).
Logs to <log dir>/<name>.log; prints a summary; JOBS at once (4).  usage (from a repo tree): python tools/runall.py LOGDIR [gen|self|npm ...]"""
import os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
logdir = os.path.abspath(sys.argv[1]); os.makedirs(logdir, exist_ok=True)
parts = sys.argv[2:] or ['gen', 'self', 'npm']
PY, JOBS = sys.executable, int(os.environ.get('JOBS', 4))
GEN = [[PY, 'tools/' + f] for f in sorted(os.listdir('tools')) if f.startswith('gen_') and f.endswith('_fixtures.py')]
ALONE = [[PY, 'tools/gen_sceneanim_fixtures.py']]             # (starts processes of its own)
GEN += [[PY, 'tools/petfile.py', '--fixtures'], [PY, 'tools/shell.py', '--fixture']]
for d in ('xregion', 'goalmanager'): os.makedirs('fixtures/' + d, exist_ok=True)
GEN += [[PY, 'tools/xregion.py', '--json', 'fixtures/xregion/cases.json'],
        [PY, 'tools/goalmanager.py', '--json', 'fixtures/goalmanager/selftest.json']]
SELF = [[PY, 'tools/' + f] for f in sorted(os.listdir('tools'))
        if f.startswith('goal') and f.endswith('.py')]
SELF += [[PY, 'tools/' + f] for f in ('locomote.py', 'pethand.py', 'petcase.py', 'born.py', 'cursorsprite.py',
                                     'restorecolors.py', 'paint.py', 'mice.py', 'headshot.py',
                                     'userscene.py', 'petsensors.py', 'petbrain.py')]
SELF += [[PY, 'tools/diary.py', '--selftest'], [PY, 'tools/publisher.py', '--selftest']]
if os.path.exists('disc/catz4/PetzPlayer/npPetz.dll'): SELF.append([PY, 'tools/emu_plyplayer.py'])       # (see there)

def run(cmd, tag):
    name = tag + '_' + os.path.basename(cmd[1]).replace('.py', '') + ('_' + cmd[2].strip('-') if len(cmd) > 2 else '')
    t = time.time()
    with open(os.path.join(logdir, name + '.log'), 'w', encoding='utf-8', errors='replace') as f:
        rc = subprocess.run(cmd, stdout=f, stderr=subprocess.STDOUT,
                            env=dict(os.environ, PYTHONIOENCODING='utf-8')).returncode
    return name, rc, time.time() - t

res = []
with ThreadPoolExecutor(JOBS) as ex:
    if 'gen' in parts:
        res += list(ex.map(lambda c: run(c, 'gen'), [c for c in GEN if c not in ALONE]))
        res += [run(c + ['--jobs', str(JOBS)], 'gen') for c in ALONE]
    if 'self' in parts:
        res += list(ex.map(lambda c: run(c, 'self'), SELF))
if 'npm' in parts:
    t = time.time()
    with open(os.path.join(logdir, 'npm.log'), 'w', encoding='utf-8', errors='replace') as f:
        rc = subprocess.run('npm test', shell=True, stdout=f, stderr=subprocess.STDOUT).returncode
    res.append(('npm', rc, time.time() - t))
for n, rc, dt in res:
    print('%-40s rc=%d %6.0fs' % (n, rc, dt))
print('FAILED:', [n for n, rc, _ in res if rc])
