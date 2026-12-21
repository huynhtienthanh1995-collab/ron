#!/bin/bash
# Build RonBooth thành app Mac và cài vào /Applications (chạy lại mỗi khi có bản sửa mới).
set -euo pipefail
cd "$(dirname "$0")/.."
npx electron-vite build
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir
APP="$(ls -d dist/mac*/RonBooth.app | head -1)"
# Ký tạm (ad-hoc) để macOS cho chạy app tự build.
codesign --force --deep -s - "$APP"
pkill -x RonBooth 2>/dev/null || true
rm -rf /Applications/RonBooth.app
ditto "$APP" /Applications/RonBooth.app
echo "Đã cài /Applications/RonBooth.app"
