#!/bin/bash
# Build only committed sources. Never include the user's data or an existing app.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in ''|--verify) ;; *) echo "Usage: bash scripts/package-macos.sh [--verify]" >&2; exit 2;; esac
mkdir -p build
out="$PWD/build"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
name="CLI-Graph-macOS-arm64-$(git rev-parse --short=12 HEAD)"
mkdir "$stage/$name"
git archive HEAD | tar -xf - -C "$stage/$name"
(
  cd "$stage/$name"
  bash Build-macOS.command
)
cd "$stage"
COPYFILE_DISABLE=1 zip -q -r "$name.zip" "$name" -x '*/build/swift-cache/*' '*/.DS_Store'
unzip -q "$name.zip" -d unpacked
(
  cd "unpacked/$name"
  app=CLI-Graph.app/Contents
  for exe in "$app/MacOS/CLI-Graph" build/macos-process-exporter; do
    test -x "$exe"
    test "$(xcrun lipo -archs "$exe")" = arm64
  done
  plutil -lint "$app/Info.plist"
  icon=$(plutil -extract CFBundleIconFile raw "$app/Info.plist")
  test -s "$app/Resources/$icon"
  codesign --verify --strict CLI-Graph.app
  test -f graph/macos-core-server.mjs
  test -f ui/index.html
  if [[ ${1:-} == --verify ]]; then
    node scripts/verify-public.mjs --native
  fi
)
shasum -a 256 "$name.zip" > "$name.zip.sha256"
mv "$name.zip" "$name.zip.sha256" "$out/"
echo "Verified build/$name.zip"
