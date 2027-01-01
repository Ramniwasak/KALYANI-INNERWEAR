"""Redis on a Windows laptop. Redis itself is not made for Windows, so this is Garnet: Microsoft's free server (MIT licence) that
speaks the language of Redis. Nothing has to be installed. The files come once, from where Microsoft (Garnet and the .NET it
needs) and Python publish them, and are used only when they are exactly the ones that were checked. It runs in the window of
Start Kalyani, so it stops with it.

Only this laptop can reach it, and only with a password that is made new at each start. It keeps nothing on the disk.
"""
import hashlib
import io
import logging
import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import zipfile

from django.conf import settings

from .fast import redis

log = logging.getLogger(__name__)
GARNET, NET = '2.2.14', '10.0.16'
NUGET = 'https://api.nuget.org/v3-flatcontainer'
NET_FILE = f'{NUGET}/microsoft.netcore.app.runtime.win-x64/{NET}/microsoft.netcore.app.runtime.win-x64.{NET}.nupkg'
NET_SHA256 = 'e5ecd16b22cc7e7268a7974845e343f893749e17d60a0c5af3913401c534bcfc'
LIBRARY = 'https://files.pythonhosted.org/packages/e4/ac/32e3a507056214c5432fd1912784d1ba69330b0eef434873531c5b467994/redis-8.2.1-py3-none-any.whl'
LIBRARY_SHA256 = '950fa56fe0e16d12f82ab793875f7516dcb3d0d42151accbdfed5a8775c971b1'
#: The package of Garnet has the program for all kinds of computers. Only these files of it are read
GARNET_FILE = f'{NUGET}/garnet-server/{GARNET}/garnet-server.{GARNET}.nupkg'
GARNET_SHA256 = {
    'GarnetServer.exe': '32309a48485f06efaf085c08cca5fe2e21634f12505ff62249a45d41b65c8876',
    'bftree_garnet.dll': '8520b577ccfb0a1205956cca791e5cfa7ff397f13fc60263249baf134918f85e',
    'diskann_garnet.dll': '9e06ee48dac65b7ac3c569eef59f91a19fed662055817980a79ea9fa36e6e6a0',
    'lua54.dll': '2d563db79f53acca0164fa0c0d53f99e2d1bd0d50b427b85c7cc2b2158657833',
    'native_device.dll': '350f9fb902593da2190a1d8df3ece4b6b645f8126f8faaeee882751e9a99b415',
}
SYSTEM = 'win-x64'
PORT = 8771
MEMORY = '64m'  # for what is kept. With the program itself it takes about 150 MB
TRIES = 5  # starts in a row that did not last
LASTS = 60  # seconds after which a start counts as good


def folder():
    return settings.MAIL_FILE.parent / 'redis'


class Far(io.RawIOBase):
    """A file on the internet of which only the parts are read that are needed."""

    def __init__(self, url):
        self.url, self.at = url, 0
        with urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60) as page:
            self.size = int(page.headers['Content-Length'])

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, at, whence=0):
        self.at = at + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, room):
        end = min(self.at + len(room), self.size)
        if end <= self.at:
            return 0
        with urllib.request.urlopen(urllib.request.Request(self.url, headers={'Range': f'bytes={self.at}-{end - 1}'}), timeout=60) as page:
            if page.status != 206:
                raise OSError('the program could not be read in parts')
            data = page.read()
        room[:len(data)] = data
        self.at += len(data)
        return len(data)


def checked(data, sha256):
    if hashlib.sha256(data).hexdigest() != sha256:
        raise OSError('a file of Redis did not come complete')
    return data


def whole(url, sha256):
    with urllib.request.urlopen(url, timeout=60) as page:
        return zipfile.ZipFile(io.BytesIO(checked(page.read(), sha256)))


def download(there):
    """About 57 MB, in the layout that Garnet and .NET expect."""
    whole(LIBRARY, LIBRARY_SHA256).extractall(there / 'python')
    net = whole(NET_FILE, NET_SHA256)
    for name in net.namelist():
        file = name.rsplit('/', 1)[-1]
        if file and name.startswith((f'runtimes/{SYSTEM}/native/', f'runtimes/{SYSTEM}/lib/')):
            to = there / 'dotnet' / (f'host/fxr/{NET}' if 'hostfxr' in file else f'shared/Microsoft.NETCore.App/{NET}')
            to.mkdir(parents=True, exist_ok=True)
            (to / file).write_bytes(net.read(name))
    garnet = zipfile.ZipFile(io.BufferedReader(Far(GARNET_FILE), 4 * 1024 * 1024))
    (there / 'garnet').mkdir(exist_ok=True)
    for name, sha256 in GARNET_SHA256.items():
        (there / 'garnet' / name).write_bytes(checked(garnet.read(f'tools/net10.0/any/{SYSTEM}/{name}'), sha256))


def files():
    """Where the program is. The first time it is downloaded."""
    there = folder() / f'garnet-{GARNET}-{NET}'
    if not (there / 'ready.txt').exists():
        print('\nGetting Redis (fast memory), only this one time, about 57 MB. You can work meanwhile.')
        shutil.rmtree(there, ignore_errors=True)
        there.mkdir(parents=True)
        download(there)
        (there / 'ready.txt').write_text('ok')
        print('Redis is there.')
        for old in folder().glob('garnet-*'):
            if old != there:
                shutil.rmtree(old, ignore_errors=True)
    if str(there / 'python') not in sys.path:
        sys.path.append(str(there / 'python'))  # the library that talks to it
    return there


def command(program, port, password):
    return [str(program), '--bind', '127.0.0.1', '--port', str(port), '--auth', 'Password', '--password', password, '-m', MEMORY, '-p', '4m', '-i', '1m', '--logger-level', 'Error']


def free(port):
    """This port, or another one when something else has it."""
    for wanted in (port, 0):
        with socket.socket() as s:
            try:
                s.bind(('127.0.0.1', wanted))
                return s.getsockname()[1]
            except OSError:
                continue
    raise OSError('no free port')


def run():
    """Starts it, and starts it again when it stops."""
    bad = 0
    while bad < TRIES:
        started = time.monotonic()
        try:
            there = files()
            port, password = free(PORT), secrets.token_hex(24)
            more = {'DOTNET_ROOT': str(there / 'dotnet'), 'DOTNET_gcServer': '0', 'DOTNET_GCHeapHardLimit': '8000000', 'DOTNET_CLI_TELEMETRY_OPTOUT': '1'}
            with (folder() / 'log.txt').open('wb') as out:
                program = subprocess.Popen(command(there / 'garnet' / ('GarnetServer.exe' if os.name == 'nt' else 'GarnetServer'), port, password), env=os.environ | more,
                                           cwd=there / 'garnet', stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT)
                redis.use(f'redis://:{password}@127.0.0.1:{port}/0')
                program.wait()
            log.warning('Redis stopped (%s)', program.returncode)
        except Exception as error:  # such as no internet, or an antivirus. The software goes on without it
            log.warning('Redis did not start: %s', error)
        bad = 0 if time.monotonic() - started > LASTS else bad + 1
        time.sleep(min(60, 5 * 2 ** bad))
    print('\nRedis does not start on this laptop. The software works without it.')


def begin():
    threading.Thread(target=run, daemon=True).start()
