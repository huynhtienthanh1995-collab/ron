#!/usr/bin/env bash
# Đóng gói app Android bằng công cụ có sẵn của Ubuntu, không cần Android Studio:
#   apt-get install aapt apksigner zipalign dalvik-exchange
# Dùng: ANDROID_JAR=android.jar KEYSTORE=khoa.jks KEYPASS=... ./build.sh ra.apk
# ANDROID_JAR: android.jar của Android 14 (platforms/android-34), hoặc org.robolectric:android-all:14 trên Maven Central.
# Khoá ký không được đưa lên kho này. Mất khoá thì bản mới không cài đè lên bản cũ được.
set -euo pipefail
cd "$(dirname "$0")"
out=$(realpath "${1:?thiếu tên file ra}")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/gen" "$tmp/classes"
aapt package -f -M AndroidManifest.xml -S res -I "$ANDROID_JAR" -J "$tmp/gen" -F "$tmp/app.apk"
# dalvik-exchange chỉ đọc Java 8 không có lambda.
javac -nowarn -Xlint:-options -encoding UTF-8 --release 8 -cp "$ANDROID_JAR" -d "$tmp/classes" $(find src "$tmp/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$tmp/classes.dex" "$tmp/classes"
(cd "$tmp" && aapt add app.apk classes.dex > /dev/null)
zipalign -f 4 "$tmp/app.apk" "$tmp/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out "$out" "$tmp/aligned.apk"
apksigner verify --min-sdk-version 26 "$out"
