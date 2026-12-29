#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
./Start-Desktop-Linux.sh --check
exec python3 -B collector/linux/desktop/install_shortcut.py
