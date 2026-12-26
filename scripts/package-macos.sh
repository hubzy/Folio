#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE_BIN="${NODE_BINARY:-$(command -v node)}"
NODE_ROOT="$(cd "$(dirname "$NODE_BIN")/.." && pwd)"
OUT="$ROOT/build/release"
STAGE="$ROOT/build/macos-stage"
APP="$STAGE/Folio.app"
RES="$APP/Contents/Resources"
APP_DIR="$RES/app"

if [[ ! -x "$NODE_BIN" ]]; then
  print -u2 "Node runtime not found. Set NODE_BINARY to a macOS Node 22.13+ executable."
  exit 1
fi
if [[ ! -f "$ROOT/web/dist/index.html" ]]; then
  print -u2 "Missing web/dist. Run npm run build first."
  exit 1
fi

mkdir -p "$OUT"
rm -rf "$STAGE"
mkdir -p "$APP/Contents/MacOS" "$APP_DIR"
export CLANG_MODULE_CACHE_PATH="$ROOT/build/swift-clang-module-cache"
export SWIFT_MODULECACHE_PATH="$ROOT/build/swift-module-cache"
mkdir -p "$CLANG_MODULE_CACHE_PATH" "$SWIFT_MODULECACHE_PATH"
"$ROOT/scripts/generate-folio-assets.sh"
cp "$NODE_BIN" "$RES/node"
cp "$NODE_ROOT/LICENSE" "$RES/Node-LICENSE.txt"
cp "$ROOT/server.mjs" "$ROOT/package.json" "$APP_DIR/"
cp -R "$ROOT/server" "$ROOT/assets" "$ROOT/skills" "$APP_DIR/"
mkdir -p "$APP_DIR/web"
cp -R "$ROOT/web/dist" "$APP_DIR/web/"

swiftc "$ROOT/packaging/macos/FolioLauncher.swift" -framework AppKit -O -o "$APP/Contents/MacOS/FolioLauncher"
cp "$ROOT/assets/branding/folio.icns" "$RES/AppIcon.icns"
cp "$ROOT/assets/branding/folio.icns" "$APP_DIR/assets/branding/folio.icns"
cp "$ROOT/assets/branding/folio.ico" "$APP_DIR/assets/branding/folio.ico"

VERSION="$(node -p "require('$ROOT/package.json').version")"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Folio</string>
  <key>CFBundleDisplayName</key><string>Folio</string>
  <key>CFBundleIdentifier</key><string>com.folio.productworkbench</string>
  <key>CFBundleExecutable</key><string>FolioLauncher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

chmod 755 "$RES/node" "$APP/Contents/MacOS/FolioLauncher"
codesign --force --deep --sign - "$APP"
DMG_ROOT="$STAGE/dmg-root"
mkdir -p "$DMG_ROOT"
cp -R "$APP" "$DMG_ROOT/"
ln -s /Applications "$DMG_ROOT/Applications"
ARCH="$(uname -m)"
DMG="$OUT/Folio-macOS-$ARCH.dmg"
rm -f "$DMG"
hdiutil create -volname "Folio" -srcfolder "$DMG_ROOT" -ov -format UDZO "$DMG" >/dev/null
print "Created $DMG"
