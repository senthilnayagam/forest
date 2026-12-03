#!/bin/bash
# Build Forest.saver (macOS screensaver) from this repo.
#   bash screensaver/mac/build.sh            # build into screensaver/mac/build/
#   bash screensaver/mac/build.sh --install  # …and install for the current user
# Needs Xcode Command Line Tools (xcode-select --install) and Node.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/build/Forest.saver"

echo "▸ building the web app"
(cd "$ROOT" && npm run build --silent)

echo "▸ assembling $OUT"
rm -rf "$HERE/build"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
clang -bundle -fobjc-arc -O2 -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 \
  -framework Cocoa -framework ScreenSaver -framework WebKit \
  "$HERE/ForestSaverView.m" -o "$OUT/Contents/MacOS/ForestSaver"
cp "$HERE/Info.plist" "$OUT/Contents/Info.plist"
cp -R "$ROOT/dist" "$OUT/Contents/Resources/web"
cp "$HERE/saver.json" "$OUT/Contents/Resources/web/saver.json"
cp "$HERE"/thumbnail*.png "$OUT/Contents/Resources/" 2>/dev/null || true

echo "▸ signing (ad hoc)"
codesign --force --deep --sign - "$OUT"

if [[ "${1:-}" == "--install" ]]; then
  DEST="$HOME/Library/Screen Savers"
  mkdir -p "$DEST"
  rm -rf "$DEST/Forest.saver"
  cp -R "$OUT" "$DEST/"
  echo "▸ installed to $DEST/Forest.saver"
  echo "  System Settings → Screen Saver → (scroll to Other) → Forest"
else
  echo "▸ done: $OUT"
  echo "  double-click it to install, or run: bash screensaver/mac/build.sh --install"
fi
