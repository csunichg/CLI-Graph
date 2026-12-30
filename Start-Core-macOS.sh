#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ collector/macos/resources.mm -nt build/macos-process-exporter ] || [ ! -x build/macos-process-exporter ] || [ collector/macos/probe.cpp -nt build/macos-process-exporter ]; then
  sh collector/macos/build.sh
fi
exec node graph/macos-core-server.mjs --open "$@"
