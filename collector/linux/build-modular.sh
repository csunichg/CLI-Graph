#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD/upstream/agent-speed"
mkdir -p build
# Function section GC drops unused upstream traffic and vendor classifiers.
c++ -std=c++20 -O2 -Wall -Wextra -ffunction-sections -fdata-sections -Wl,--gc-sections -I"$repo/linux/core/include" collector/linux/modular_process_exporter.cpp "$repo/linux/core/src/traffic_linux.cpp" "$repo/linux/core/src/traffic.cpp" "$repo/linux/core/src/fs_util.cpp" "$repo/linux/core/src/model.cpp" -o build/modular-linux-process-exporter
