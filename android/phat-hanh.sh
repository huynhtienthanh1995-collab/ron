#!/usr/bin/env bash
# Đóng gói bản chính thức rồi đặt vào server/ để app đã cài tự thấy bản mới, sau khi máy chủ được cập nhật.
# Tăng versionCode và versionName trong AndroidManifest.xml trước. Dùng: ANDROID_JAR=... KEYSTORE=... KEYPASS=... ./phat-hanh.sh "Có gì mới"
set -euo pipefail
cd "$(dirname "$0")"
notes=${1:?thiếu ghi chú có gì mới}
./build.sh ../server/app-android.apk
rm -f ../server/app-android.apk.idsig
python3 -I - "$notes" <<'PY'
import hashlib, json, re, sys
m = open('AndroidManifest.xml', encoding='utf8').read()
apk = open('../server/app-android.apk', 'rb').read()
j = {'version': re.search(r'versionName="([^"]+)', m)[1], 'code': int(re.search(r'versionCode="(\d+)', m)[1]), 'size': len(apk), 'sha256': hashlib.sha256(apk).hexdigest(), 'notes': sys.argv[1]}
open('../server/app-android.json', 'w', encoding='utf8').write(json.dumps(j, ensure_ascii=False, indent=1) + '\n')
print(j['version'], j['code'], j['sha256'])
PY
