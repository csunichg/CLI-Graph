#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
# System Python is normally where distributions install python3-gi.
if [ -x /usr/bin/python3 ]; then
    exec /usr/bin/python3 -B collector/linux/tray/tray.py "$@"
fi
exec python3 -B collector/linux/tray/tray.py "$@"
