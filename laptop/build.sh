#!/bin/sh
# Makes the two files for a Windows laptop: sh laptop/build.sh OUT
set -e
PYTHON=3.13.17
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
cd "$(dirname "$0")/.."
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
(cd frontend && npm ci && npm run build:server)
ROOT=$PWD
curl -fsS -o "$T/python.nupkg" "https://api.nuget.org/v3-flatcontainer/python/$PYTHON/python.$PYTHON.nupkg"
mkdir -p "$T/x" "$T/app/frontend"
python3 -m zipfile -e "$T/python.nupkg" "$T/x"
mv "$T/x/tools" "$T/app/python"
rm -rf "$T/app/python/Lib/site-packages" "$T/app/python/Lib/ensurepip" "$T/app/python/include" "$T/app/python/libs"
python3 -m pip install -q --platform win_amd64 --python-version 3.13 --only-binary=:all: --target "$T/app/python/Lib/site-packages" -r laptop/requirements.txt
cp -r backend "$T/app/backend"
rm -f "$T/app/backend/"*.sqlite3
cp -r frontend/dist "$T/app/frontend/dist"
# Packed copies beside the files, which WhiteNoise gives to the browsers: a third of the size
PYTHONPATH="$T/app/python/Lib/site-packages" python3 -m whitenoise.compress --no-brotli -q "$T/app/frontend/dist"
cp laptop/start.py laptop/version.txt "$T/app/"
(echo "$PYTHON"; cat laptop/requirements.txt) > "$T/app/needs.txt"
find "$T/app" -name __pycache__ -type d -prune -exec rm -rf {} +
rm -f "$OUT/kalyani-app.zip"
(cd "$T/app" && python3 -m zipfile -c "$OUT/kalyani-app.zip" *)
# The small part that a laptop gets by itself. It goes to the web page with the next commit.
rm -rf laptop/update && mkdir laptop/update
V=$(cat laptop/version.txt)
(cd "$T/app" && python3 -m zipfile -c "$ROOT/laptop/update/update-$V.zip" backend frontend start.py version.txt needs.txt)
echo "{\"version\": $V, \"sha256\": \"$(sha256sum "laptop/update/update-$V.zip" | cut -d' ' -f1)\"}" > laptop/update/newest.json
sed "s/@VERSION@/$(cat laptop/version.txt)/; s/\$/\r/" laptop/start.bat > "$OUT/Start Kalyani.bat"
