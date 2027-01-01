"""Checks that android/download/ is made from the code in this commit, so a phone never gets an old or broken app.

python android/check.py [COMMIT BEFORE THE CHANGE]. With --code it prints the SHA-256 of the code, which build.sh puts into the app.
"""
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def code():
    total = hashlib.sha256()
    files = [HERE / 'version.txt', *(p for p in (HERE / 'src').rglob('*') if p.is_file())]
    for p in sorted(files, key=lambda p: p.relative_to(HERE).as_posix()):
        total.update(f'{p.relative_to(HERE).as_posix()} {hashlib.sha256(p.read_bytes()).hexdigest()}\n'.encode())
    return total.hexdigest()


def problems(before):
    newest, version = json.loads((HERE / 'download/newest.json').read_text()), int((HERE / 'version.txt').read_text())
    app = HERE / 'download/Kalyani.apk'
    if newest['version'] != version:
        yield f'version.txt says {version}, but newest.json says {newest["version"]}.'
    if hashlib.sha256(app.read_bytes()).hexdigest() != newest['sha256']:
        yield 'The sha256 in newest.json is not the one of Kalyani.apk. A phone would refuse the update.'
    if zipfile.ZipFile(app).read('assets/code.txt').decode().strip() != code():
        yield 'Kalyani.apk was not made from this code.'
    if before:
        old = subprocess.run(['git', 'show', f'{before}:android/download/newest.json'], cwd=HERE, capture_output=True, text=True)
        if old.returncode == 0 and (old := json.loads(old.stdout)) != newest and version <= old['version']:
            yield f'The app changed, but its number did not go up from {old["version"]}. The phones would not get it.'


if sys.argv[1:] == ['--code']:
    print(code())
else:
    found = list(problems(sys.argv[1] if len(sys.argv) > 1 else ''))
    for line in found:
        print('PROBLEM:', line)
    if found:
        sys.exit('Raise android/version.txt, run `sh android/build.sh KEY_FOLDER` and commit.')
    print('The Android app fits the code.')
