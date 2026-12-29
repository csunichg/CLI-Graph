#!/usr/bin/env bash
# Build a local Linux x64 candidate from this checkout and a pinned upstream.
# No sudo, package-manager install, CLI account access, or actual model call.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(pwd -P)"
version="${1:-v0.5.3}"
if [[ $# -gt 1 || ! "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-z0-9.-]+)?$ ]]; then
  echo "Usage: bash scripts/build-linux-clean.sh [vX.Y.Z[-suffix]]" >&2; exit 2
fi
if [[ "$(uname -s):$(uname -m)" != Linux:x86_64 ]]; then
  echo 'This build currently supports Linux x64 only.' >&2; exit 2
fi
for command in git node c++ cmake pkg-config python3 sha256sum; do
  command -v "$command" >/dev/null || { echo "Missing build command: $command" >&2; exit 2; }
done
node -e 'if(+process.versions.node.split(".")[0]<22) process.exit(1)' || { echo 'Node.js 22+ required.' >&2; exit 2; }
for library in libzstd openssl sqlite3; do
  pkg-config --exists "$library" || { echo "Missing development dependency: $library" >&2; exit 2; }
done
jobs="${CLI_GRAPH_BUILD_JOBS:-2}"
[[ "$jobs" =~ ^[1-9][0-9]*$ ]] || { echo 'CLI_GRAPH_BUILD_JOBS must be a positive integer.' >&2; exit 2; }
# Deliberately refuse stale artifacts rather than delete or trust generated files.
for p in build upstream dist/core-linux-x64-session-preview dist/dsh-linux-x64-session-preview \
  dist/kimi-code-linux-x64-session-preview dist/minimax-code-linux-x64-session-preview; do
  if [[ -e "$p" || -L "$p" ]]; then
    echo "Clean checkout required: $p already exists. Use a new source checkout." >&2; exit 2
  fi
done
# The source tree itself is the trust input; regenerated indexes are local outputs.
export LC_ALL=C TZ=UTC GIT_TERMINAL_PROMPT=0
upstream=7c3a6373a0f688965d553614e3e44c872e9bafeb
source_head=source-archive
source_state=unknown
if [[ -e .git ]]; then
  source_head="$(git rev-parse --verify HEAD)"
  source_state=clean
  [[ -z "$(git status --porcelain --untracked-files=normal)" ]] || source_state=locally-modified
fi
mkdir -p upstream
git init -q upstream/agent-speed
upstream_source="https://github.com/zoefix/agent-speed.git"
if [[ -n "${CLI_GRAPH_UPSTREAM_REPO:-}" ]]; then
  upstream_source="$(cd "$CLI_GRAPH_UPSTREAM_REPO" && pwd -P)"
  git -C "$upstream_source" rev-parse --git-dir >/dev/null
fi
git -C upstream/agent-speed -c credential.helper= fetch --no-tags --depth=1 "$upstream_source" "$upstream"
git -C upstream/agent-speed checkout --detach FETCH_HEAD
[[ "$(git -C upstream/agent-speed rev-parse HEAD)" == "$upstream" ]] || exit 1
for patch in p3-linux-scoped-reader p5-linux-task-metadata; do
  git -C upstream/agent-speed apply "$root/patches/agentspeed/$patch.patch"
done
git -C upstream/agent-speed apply --include='linux/**' "$root/patches/agentspeed/p7-explicit-dsh-response-turn.patch"
for patch in p8-kimi-isolated-no-implicit-metadata p9-minimax-isolated-metadata; do
  git -C upstream/agent-speed apply "$root/patches/agentspeed/$patch.patch"
done
bash collector/linux/build-modular.sh
cmake -S collector/linux/independent -B build/independent-cmake \
  -DCMAKE_BUILD_TYPE=Release -DCLI_GRAPH_BUILD_MINIMAX=ON -DCMAKE_SKIP_RPATH=ON
cmake --build build/independent-cmake --parallel "$jobs"
node scripts/build-dlc-packages.mjs
node scripts/build-dsh-session-preview.mjs
node scripts/build-kimi-session-preview.mjs
node scripts/build-minimax-session-preview.mjs
node scripts/build-native-session-index.mjs
node scripts/build-core-preview.mjs --with-sessions
output="build/clean-linux"
mkdir "$output"
python3 scripts/build-linux-desktop-candidate.py --prepare-base "$output/base.zip"
base_hash="$(sha256sum "$output/base.zip" | cut -d' ' -f1)"
candidate="$output/CLI-Graph-Linux-x64-$version"
python3 scripts/build-linux-desktop-candidate.py "$output/base.zip" "$candidate" \
  --expected-base-sha256 "$base_hash" --version "$version"
(cd "$candidate" && sha256sum -c SHA256SUMS.txt)
(cd "$output" && sha256sum "CLI-Graph-Linux-x64-$version.tar.gz" > SHA256SUMS.txt)
# Record toolchain/ABI context without leaking environment variables or host paths.
{
  printf 'source_commit=%s\nsource_state=%s\nupstream_commit=%s\nversion=%s\narchitecture=%s\n' \
    "$source_head" "$source_state" "$upstream" "$version" "$(uname -m)"
  printf 'node=%s\npython=%s\n' "$(node --version)" "$(python3 --version)"
  c++ --version | sed -n '1p'
  cmake --version | sed -n '1p'
  for library in libzstd openssl sqlite3; do printf '%s=%s\n' "$library" "$(pkg-config --modversion "$library")"; done
  printf 'base_sha256=%s\n' "$base_hash"
  cat "$output/SHA256SUMS.txt"
} > "$output/BUILD-INFO.txt"
printf '\nLocal Linux x64 candidate: %s.tar.gz\nArchive checksum: %s/SHA256SUMS.txt\n' "$candidate" "$output"
printf 'This is a fresh build, not a public binary release. Verify the actual runtime and platform separately.\n'
