"""Checks that laptop/update/ is made from the code in this commit, so a laptop never gets an old or broken version.

Run it after `npm run build:server` in frontend/: python .github/check_update.py [COMMIT BEFORE THE CHANGE]
With that commit, it also checks that a changed update has a higher number, because a laptop looks only at the number.
"""
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NEWEST = 'laptop/update/newest.json'


def needed(name):
    """Tests are in the update too, but they never run on a laptop. The packed .gz files are made from the others."""
    file = name.rsplit('/', 1)[-1]
    return not (name.endswith(('/', '.gz')) or name.startswith('backend/') and file.startswith('test') and file.endswith('.py'))


def in_code():
    names = subprocess.run(['git', 'ls-files', '-z', 'backend'], cwd=ROOT, check=True, capture_output=True, text=True).stdout.split('\0')
    files = {n: ROOT / n for n in names if n}
    dist = ROOT / 'frontend/dist'
    if not (dist / 'index.html').exists():
        sys.exit('First run `npm run build:server` in frontend/.')
    files |= {f'frontend/dist/{p.relative_to(dist).as_posix()}': p for p in dist.rglob('*') if p.is_file()}
    files |= {n: ROOT / 'laptop' / n for n in ('start.py', 'version.txt')}
    return {n: p.read_bytes() for n, p in files.items() if needed(n)}


def problems(before):
    newest = json.loads((ROOT / NEWEST).read_text())
    version = int((ROOT / 'laptop/version.txt').read_text())
    if newest['version'] != version:
        yield f'laptop/version.txt says {version}, but {NEWEST} says {newest["version"]}.'
    file = ROOT / f'laptop/update/update-{newest["version"]}.zip'
    if not file.exists():
        yield f'{file.name} is missing. A laptop could not get the update.'
        return
    if hashlib.sha256(file.read_bytes()).hexdigest() != newest['sha256']:
        yield f'The sha256 in {NEWEST} is not the one of {file.name}. A laptop would refuse the update.'

    want = in_code()
    with zipfile.ZipFile(file) as z:
        have = {n: z.read(n) for n in z.namelist() if needed(n)}
    wanted_needs = (ROOT / 'laptop/requirements.txt').read_bytes()
    if have.pop('needs.txt', b'').partition(b'\n')[2] != wanted_needs:
        yield 'laptop/requirements.txt is not the one in the update.'
    for name in sorted(want.keys() | have.keys()):
        if want.get(name) != have.get(name):
            yield f'{name} is not the same in the code and in {file.name}.'

    if before:
        old = subprocess.run(['git', 'show', f'{before}:{NEWEST}'], cwd=ROOT, capture_output=True, text=True)
        if old.returncode:
            yield f'Could not read {NEWEST} of the commit before: {old.stderr.strip()}'
            return
        old = json.loads(old.stdout)
        if newest != old and newest['version'] <= old['version']:
            yield f'The update changed, but its number did not go up from {old["version"]}. The laptops would not get it.'


found = list(problems(sys.argv[1] if len(sys.argv) > 1 else ''))
for line in found[:20]:
    print('PROBLEM:', line)
if found:
    sys.exit(f'{len(found)} problem(s). Raise laptop/version.txt, run `sh laptop/build.sh OUT` and commit.')
print('The laptop update fits the code.')
