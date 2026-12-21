#!/bin/bash
# Build RonBooth thành app Mac và cài vào /Applications (chạy lại mỗi khi có bản sửa mới).
set -euo pipefail
cd "$(dirname "$0")/.."
npx electron-vite build
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir
APP="$(ls -d dist/mac*/RonBooth.app | head -1)"
# Ký tạm (ad-hoc) để macOS cho chạy app tự build.
codesign --force --deep -s - "$APP"
if [ -z "${BUILD_ONLY:-}" ]; then
  pkill -x RonBooth 2>/dev/null || true
  rm -rf /Applications/RonBooth.app
  ditto "$APP" /Applications/RonBooth.app
  echo "Đã cài /Applications/RonBooth.app"
fi

# File cài đặt cho máy khác: RonBooth-<phiên bản>-mac.dmg trong dist/.
if [ "${1:-}" = "--dmg" ]; then
  VER=$(node -p "require('./package.json').version")
  STAGE=$(mktemp -d)
  ditto "$APP" "$STAGE/RonBooth.app"
  ln -s /Applications "$STAGE/Applications"
  rm -f "dist/RonBooth-$VER-mac.dmg"
  hdiutil create -volname "RonBooth" -srcfolder "$STAGE" -ov -format UDZO "dist/RonBooth-$VER-mac.dmg" >/dev/null
  rm -rf "$STAGE"
  echo "Đã tạo dist/RonBooth-$VER-mac.dmg"
fi
