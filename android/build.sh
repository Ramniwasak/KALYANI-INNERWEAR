#!/bin/sh
# Makes the Android app: sh android/build.sh KEY_FOLDER   (gives android/download/Kalyani.apk and newest.json)
#        or a test app:  sh android/build.sh --test OUT.apk [UPDATE_ADDRESS] [VERSION]
# Needs (Ubuntu 24.04): a JDK, and apt-get install aapt apksigner zipalign dalvik-exchange
# KEY_FOLDER has kalyani.p12 and password.txt. It is never in this repository. Without the same key no phone takes an update.
set -eu
[ $# -ge 1 ] || { sed -n 2,6p "$0"; exit 1; }
cd "$(dirname "$0")"
HERE=$PWD
VERSION=$(cat version.txt)
UPDATES=https://ramniwasak.github.io/KALYANI-INNERWEAR/android/download/
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
MORE=
if [ "$1" = --test ]; then
  OUT=$2; UPDATES=${3-}; VERSION=${4-$VERSION}; MORE=--debug-mode
  KEYS=${TEST_KEYS:-$T}
  [ -f "$KEYS/kalyani.p12" ] || { echo only-for-tests > "$KEYS/password.txt"; keytool -genkeypair -storetype PKCS12 -keystore "$KEYS/kalyani.p12" -storepass:file "$KEYS/password.txt" -alias kalyani -keyalg RSA -keysize 2048 -validity 100 -dname CN=Test 2>/dev/null; }
else
  KEYS=$(cd "$OLDPWD" 2>/dev/null; cd "$1" && pwd); OUT=$HERE/download/Kalyani.apk
fi

# Android itself, from Maven Central (320 MB, once): the classes of 15, and the themes of 10 because aapt reads no newer ones
CACHE=${XDG_CACHE_HOME:-$HOME/.cache}/kalyani-android
mkdir -p "$CACHE"
android() {
  FILE=$CACHE/android-all-$1.jar
  [ -f "$FILE" ] || { curl -fsS --retry 3 -o "$FILE.part" "https://repo1.maven.org/maven2/org/robolectric/android-all/$1/android-all-$1.jar"; mv "$FILE.part" "$FILE"; }
  echo "$2  $FILE" | sha256sum -c --quiet
}
android 10-robolectric-5803371 a0ad701eedd47bdaefbac1c2cc80dd400c0adea3cccd8a3ad286f79da1ca294c; THEMES=$FILE
android 15-robolectric-12650502 6c0670454f6fcee9f1b17aa393e81d71bf26e7e6ae7c5777ed3924b062191d5b; CLASSES=$FILE

mkdir -p "$T/gen/com/kalyani/production" "$T/classes" "$T/assets"
cp src/assets/* "$T/assets/"
python3 check.py --code > "$T/assets/code.txt"
cat > "$T/gen/com/kalyani/production/App.java" <<X
package com.kalyani.production;
final class App { static final int VERSION = $VERSION; static final String UPDATES = "$UPDATES"; }
X
aapt package -f -M src/AndroidManifest.xml -S src/res -A "$T/assets" -I "$THEMES" -J "$T/gen/com/kalyani/production" -F "$T/app.apk" \
  --min-sdk-version 26 --target-sdk-version 35 --version-code "$VERSION" --version-name "$VERSION" $MORE
javac -nowarn -Xlint:-options --release 8 -encoding UTF-8 -classpath "$CLASSES" -d "$T/classes" "$T"/gen/com/kalyani/production/*.java src/java/com/kalyani/production/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$T/classes.dex" "$T/classes"
(cd "$T" && aapt add app.apk classes.dex > /dev/null)
zipalign -f 4 "$T/app.apk" "$T/aligned.apk"
apksigner sign --ks "$KEYS/kalyani.p12" --ks-type PKCS12 --ks-key-alias kalyani --ks-pass "file:$KEYS/password.txt" --out "$T/signed.apk" "$T/aligned.apk"
apksigner verify "$T/signed.apk"
mv "$T/signed.apk" "$OUT"
[ -n "$MORE" ] || printf '{"version": %s, "sha256": "%s"}\n' "$VERSION" "$(sha256sum "$OUT" | cut -d' ' -f1)" > download/newest.json
echo "$OUT, version $VERSION"
