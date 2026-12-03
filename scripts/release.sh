#!/bin/sh
# Builds the release downloads in dist/: one zip per platform with the app
# (Node.js included, made with pkg), a default config.json, the user guide and the license.
# A zip keeps the executable bit, which a plain downloaded file on macOS/Linux would lose.
#
#   npm run release            # version from package.json
#   sh scripts/release.sh v1.2.0
set -eu
cd "$(dirname "$0")/.."
VERSION="${1:-v$(node -p "require('./package.json').version")}"

rm -rf dist
# Targets and assets: "pkg" in package.json. Without bytecode (--no-bytecode): compiling
# bytecode runs a Node.js of the target architecture, which fails for cross builds
# (arm64 on Intel and vice versa). The sources are public (MIT) anyway.
npm run build

cd dist
for bin in ochecast-*; do
  platform="${bin#ochecast-}"
  platform="${platform%.exe}"
  dir="ochecast-$VERSION-$platform"
  mkdir "$dir"
  case "$bin" in
    *.exe) cp "$bin" "$dir/ochecast.exe" ;;
    *) cp "$bin" "$dir/ochecast" && chmod +x "$dir/ochecast" ;;
  esac
  cp ../config.default.json "$dir/config.json"
  cp ../USER-GUIDE.md "$dir/READ ME FIRST.txt"
  cp ../LICENSE "$dir/LICENSE.txt"
  zip -qry "$dir.zip" "$dir"
  rm -rf "$dir"
done
ls -l ./*.zip
