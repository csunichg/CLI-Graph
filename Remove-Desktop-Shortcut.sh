#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
exec python3 -B collector/linux/desktop/install_shortcut.py --remove
