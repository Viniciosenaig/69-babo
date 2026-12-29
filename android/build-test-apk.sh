#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[[ -n "$SDK" && -d "$SDK" ]] || { echo "Android SDK não disponível"; exit 1; }
PLATFORM="${ANDROID_PLATFORM:-android-35}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-35.0.0}"
JAR="$SDK/platforms/$PLATFORM/android.jar"
BIN="$SDK/build-tools/$BUILD_TOOLS"
[[ -f "$JAR" && -x "$BIN/aapt2" && -x "$BIN/d8" && -x "$BIN/apksigner" ]] || { echo "SDK $PLATFORM / $BUILD_TOOLS ausente"; exit 1; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/res/drawable" "$TMP/classes" "$TMP/gen" "$TMP/dex" android/build
cp -r android/res/. "$TMP/res/"
cp icon-192.png "$TMP/res/drawable/babo_icon.png"
"$BIN/aapt2" compile --dir "$TMP/res" -o "$TMP/compiled.zip"
"$BIN/aapt2" link -I "$JAR" --manifest android/AndroidManifest.xml --java "$TMP/gen" --min-sdk-version 23 --target-sdk-version 35 --version-code 1 --version-name 0.1.0-qa -o "$TMP/unsigned.apk" "$TMP/compiled.zip"
find android/src "$TMP/gen" -name '*.java' -print0 | xargs -0 javac -source 8 -target 8 -classpath "$JAR" -d "$TMP/classes"
jar cf "$TMP/classes.jar" -C "$TMP/classes" .
"$BIN/d8" --min-api 23 --lib "$JAR" --output "$TMP/dex" "$TMP/classes.jar"
jar uf "$TMP/unsigned.apk" -C "$TMP/dex" classes.dex
"$BIN/zipalign" -f -p 4 "$TMP/unsigned.apk" "$TMP/aligned.apk"
# Unique disposable test key, never the official signing identity. No key exported or cached.
PASS="$(openssl rand -hex 16)"
keytool -genkeypair -keystore "$TMP/test-key.jks" -storepass "$PASS" -keypass "$PASS" -alias qa -dname "CN=69 BABO QA" -keyalg RSA -keysize 2048 -validity 365 -noprompt
"$BIN/apksigner" sign --ks "$TMP/test-key.jks" --ks-key-alias qa --ks-pass "pass:$PASS" --key-pass "pass:$PASS" --out android/build/69-BABO-teste.apk "$TMP/aligned.apk"
unset PASS
"$BIN/apksigner" verify --verbose --print-certs android/build/69-BABO-teste.apk
sha256sum android/build/69-BABO-teste.apk > android/build/69-BABO-teste.apk.sha256
