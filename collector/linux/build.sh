#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD/upstream/agent-speed"
mkdir -p build
c++ -std=c++20 -O2 -Wall -Wextra -I"$repo/linux/core/include" collector/linux/p1_process_exporter.cpp "$repo/linux/core/src/traffic_linux.cpp" "$repo/linux/core/src/traffic.cpp" "$repo/linux/core/src/fs_util.cpp" "$repo/linux/core/src/model.cpp" -o build/p1-linux-process-exporter
