#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
if [ -x /usr/bin/python3 ]; then
    exec /usr/bin/python3 -B collector/linux/desktop/desktop.py "$@"
fi
if command -v python3 >/dev/null 2>&1; then\n    exec python3 -B collector/linux/desktop/desktop.py "$@"\nfi\nprintf "%s\\n" "缺少 Python 3：请安装发行版自带的 python3，或在 Node.js 可用时运行 Start-Easy-Linux.sh。" >&2\nexit 2
