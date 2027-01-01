#!/bin/sh
# Runs inside the emulator step of .github/workflows/android.yml. The pictures go to the folder $OUT.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p "$OUT" /tmp/update
export DEBUG=1 DATABASE_URL=sqlite:////tmp/kalyani-android-test.sqlite3 TEST_KEYS=/tmp/test-keys
rm -f /tmp/kalyani-android-test.sqlite3
mkdir -p "$TEST_KEYS"
for n in 1 2 3; do sh android/build.sh --test "/tmp/app$n.apk" http://localhost:9000/ "$n"; done
echo '{"version": 1, "sha256": ""}' > /tmp/update/newest.json
(cd backend && python manage.py make_tables > /dev/null && python ../android/test/sample.py)
(cd backend && exec python manage.py runserver 127.0.0.1:8000 --noreload > "$OUT/server.log" 2>&1) & SERVER=$!
python3 -m http.server 9000 --bind 127.0.0.1 --directory /tmp/update > "$OUT/update.log" 2>&1 & FILES=$!
trap 'kill $SERVER $FILES 2>/dev/null || true; adb logcat -d > "$OUT/logcat.txt" || true' EXIT
adb reverse tcp:8000 tcp:8000
adb reverse tcp:9000 tcp:9000
adb install /tmp/app1.apk
node android/test/test.cjs
