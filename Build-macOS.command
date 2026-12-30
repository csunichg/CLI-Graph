#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
node -e 'if(+process.versions.node.split(".")[0]<22)throw Error("Node.js 22+ required")'
sh collector/macos/build.sh
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/CLI-Graph.app"
resources="$app/Contents/Resources"
icons="$stage/CLI-Graph.iconset"
mkdir -p "$app/Contents/MacOS" "$resources" "$icons"
cp ui/logo.svg "$resources/Status.svg"
sips -s format png collector/windows/desktop/CLI-Graph.ico --out "$stage/base.png" >/dev/null
for size in 16 32 128 256 512; do
  name="$icons/icon_${size}x${size}"
  sips -z "$size" "$size" "$stage/base.png" --out "$name.png" >/dev/null
  retina=$((size * 2))
  sips -z "$retina" "$retina" "$stage/base.png" --out "$name@2x.png" >/dev/null
done
# Pack modern PNG-backed ICNS entries without depending on a GUI session.
node --input-type=module - "$icons" "$resources/CLI-Graph.icns" <<'NODE'
import {readFileSync, writeFileSync} from 'node:fs';
const [, , input, output] = process.argv;
function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.write(type);
  header.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([header, data]);
}
const sizes = [16, 32, 128, 256, 512];
const entries = ['icp4','icp5','ic07','ic08','ic09','ic11','ic12','ic13','ic14','ic10'];
const images = entries.map((type, i) => {
  const size = sizes[i % sizes.length];
  const suffix = i >= sizes.length ? '@2x' : '';
  return chunk(type, readFileSync(`${input}/icon_${size}x${size}${suffix}.png`));
});
writeFileSync(output, chunk('icns', Buffer.concat(images)));
NODE
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.cligraph.menu</string>
<key>CFBundleName</key><string>CLI Graph</string>
<key>CFBundleExecutable</key><string>CLI-Graph</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>10</string>
<key>CFBundleIconFile</key><string>CLI-Graph.icns</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>
PLIST
xcrun swiftc -target arm64-apple-macosx13.0 -O -module-cache-path "$PWD/build/swift-cache" collector/macos/Menu.swift -o "$app/Contents/MacOS/CLI-Graph"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
ditto --norsrc "$app" CLI-Graph.app
codesign --verify CLI-Graph.app
echo '构建完成。双击项目文件夹内的 CLI-Graph.app 启动。'
