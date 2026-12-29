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
mkdir "$tmp/gen" "$tmp/classes" "$tmp/assets" "$tmp/tf"
# Bộ chạy mô hình khuôn mặt (Apache 2.0) lấy từ Maven Central, kiểm mã trước khi dùng. Mô hình lấy từ bản Windows.
cache=${TFLITE_CACHE:-$HOME/.cache/ron-tflite}
mkdir -p "$cache"
get() {
  [ -f "$cache/$1.aar" ] || { curl -sSf -o "$cache/$1.part" "https://repo1.maven.org/maven2/org/tensorflow/$1/2.16.1/$1-2.16.1.aar" && mv "$cache/$1.part" "$cache/$1.aar"; }
  echo "$2  $cache/$1.aar" | sha256sum -c --quiet
  unzip -qo "$cache/$1.aar" -d "$tmp/tf/$1"
}
get tensorflow-lite 34b065817e294e7dd3569504e8b9454938ceae453b6a459da54d5f6e45d3c94e
get tensorflow-lite-api 885b95bc9e47a4aa5cf8e71523aed9b05e397cfef1ea09773f13fea8b649fcee
unzip -qo ../src/renderer/src/assets/face_landmarker.task face_detector.tflite face_landmarks_detector.tflite -d "$tmp/assets"
# Ảnh người mẫu do AI tạo, để xem thử mức chỉnh khi chưa chụp tấm nào.
cp ../server/ai-nguoi-mau.jpg "$tmp/assets/mau.jpg"
jars=$tmp/tf/tensorflow-lite/classes.jar:$tmp/tf/tensorflow-lite-api/classes.jar
aapt package -f -M AndroidManifest.xml -S res -A "$tmp/assets" -I "$ANDROID_JAR" -J "$tmp/gen" -F "$tmp/app.apk"
# dalvik-exchange chỉ đọc Java 8 không có lambda.
javac -nowarn -Xlint:-options -encoding UTF-8 --release 8 -cp "$ANDROID_JAR:$jars" -d "$tmp/classes" $(find src "$tmp/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$tmp/classes.dex" "$tmp/classes" ${jars//:/ }
# ABIS: máy ảo cần thêm x86_64.
for abi in ${ABIS:-arm64-v8a armeabi-v7a}; do
  mkdir -p "$tmp/lib/$abi"
  cp "$tmp/tf/tensorflow-lite/jni/$abi/libtensorflowlite_jni.so" "$tmp/lib/$abi/"
done
(cd "$tmp" && aapt add app.apk classes.dex $(find lib -name '*.so') > /dev/null)
zipalign -f 4 "$tmp/app.apk" "$tmp/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out "$out" "$tmp/aligned.apk"
apksigner verify --min-sdk-version 26 "$out"
