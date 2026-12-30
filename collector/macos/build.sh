#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
if [ "$(uname -m)" != arm64 ]; then
  echo "Use a native arm64 terminal on Apple Silicon." >&2
  exit 1
fi
mkdir -p build
xcrun clang++ -arch arm64 -mmacosx-version-min=13.0 -std=c++20 -O2 -Wall -Wextra collector/macos/probe.cpp collector/macos/resources.mm -framework Foundation -o build/macos-process-exporter
