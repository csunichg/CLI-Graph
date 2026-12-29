#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
exec node graph/core-server.mjs --open --consumer "$@"
