#!/bin/sh
# Makes the two files for a Windows laptop: sh laptop/build.sh OUT
set -e
PYTHON=3.13.17
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
cd "$(dirname "$0")/.."
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
(cd frontend && npm ci && npm run build:server)
curl -fsS -o "$T/python.nupkg" "https://api.nuget.org/v3-flatcontainer/python/$PYTHON/python.$PYTHON.nupkg"
mkdir -p "$T/x" "$T/app/frontend"
python3 -m zipfile -e "$T/python.nupkg" "$T/x"
mv "$T/x/tools" "$T/app/python"
rm -rf "$T/app/python/Lib/site-packages" "$T/app/python/Lib/ensurepip" "$T/app/python/include" "$T/app/python/libs"
python3 -m pip install -q --platform win_amd64 --python-version 3.13 --only-binary=:all: --target "$T/app/python/Lib/site-packages" -r laptop/requirements.txt
cp -r backend "$T/app/backend"
rm -f "$T/app/backend/"*.sqlite3
cp -r frontend/dist "$T/app/frontend/dist"
cp laptop/start.py laptop/version.txt "$T/app/"
find "$T/app" -name __pycache__ -type d -prune -exec rm -rf {} +
rm -f "$OUT/kalyani-app.zip"
(cd "$T/app" && python3 -m zipfile -c "$OUT/kalyani-app.zip" *)
sed "s/@VERSION@/$(cat laptop/version.txt)/; s/\$/\r/" laptop/start.bat > "$OUT/Start Kalyani.bat"
