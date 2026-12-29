# Build from source / 源码构建

For an existing prebuilt desktop package, see [v0.5.4-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview) and the [getting started guide](docs/INSTALL.md). This page is the **process-only developer quick start**. It uses the public source and pinned upstream code, not an earlier private package. No vendor CLI, model invocation, API key, session files, browser automation or package manager dependencies are required for the baseline build and tests.

For a session-capable native release package, the toolchains and checks are more extensive (see [advanced development and release packaging](#advanced-development-and-release-packaging)).

## 1. Prerequisites

| | Linux x64 | Windows x64 |
|---|---|---|
| Git | Required | Required |
| Node.js | 22+ (24 tested) | 22+ (24 tested) |
| Native compiler | C++20-capable g++ | .NET 10.0.405 x64 SDK |
| Python 3 | Required for the Linux verification command | Not required for baseline |
| Desktop | A browser to view the workbench | A browser to view the workbench |

Use a fresh writable checkout on a compatible machine, not a previously installed package. The Linux quick start targets the locally compatible toolchain; it does not promise a binary ABI floor across distributions.

## 2. Clone and pin the upstream

In a terminal (Linux) or PowerShell (Windows):

```sh
git clone https://github.com/csunichg/CLI-Graph.git
cd CLI-Graph
git clone --no-checkout https://github.com/zoefix/agent-speed.git upstream/agent-speed
git -C upstream/agent-speed checkout --detach 7c3a6373a0f688965d553614e3e44c872e9bafeb
git -C upstream/agent-speed rev-parse HEAD
```

The final line must print exactly `7c3a6373a0f688965d553614e3e44c872e9bafeb`. The Windows process-only collector needs no patch; the Linux one needs the scoped-reader patch applied below.

Record `git rev-parse HEAD`, `node --version`, and the native compiler/SDK version with any reproduction report.

## 3. Build and run

### Linux x64

```sh
git -C upstream/agent-speed apply ../../patches/agentspeed/p3-linux-scoped-reader.patch
bash collector/linux/build-modular.sh
./Start-Easy-Linux.sh
```

The build writes the process collector under `build/`. The launcher opens the local workbench; click **Start** to begin observing processes. If there is no local browser opening automatically, launch `node graph/core-server.mjs --consumer` and open its printed local URL yourself.

### Windows x64

```powershell
dotnet build collector/windows/ModularWindowsProbe.csproj -c Release -o build/modular-windows-probe
.\Start-Easy-Windows.cmd
```

Click **Start** in the local workbench. Alternatively, run `node graph/windows-core-server.mjs --consumer` and open the printed local URL.

### Optional developer scope without Codex

The source supports `--without-codex` on both core server entry points (for example, `node graph/core-server.mjs --without-codex --consumer` on Linux, or `node graph/windows-core-server.mjs --without-codex --consumer` on Windows). This omits the bundled Codex adapter from the selected collection scope; it does not uninstall any vendor tool. An empty scope opens the workbench without starting a native process collector or requiring any vendor login. With a locally verified DLC installed, add `--dlc dsh` (or the corresponding module ID) to select only that adapter. Session observation remains a separate opt-in with an installed native session companion; the legacy shared developer session exporters still require their original scope. The default launch behavior is unchanged.

The consumer welcome screen now offers explicit tool selection or a skip into a paused workspace. Only selected, locally verified adapter descriptors can be installed; installing or logging into vendor CLIs remains separate. The selected observation adapter IDs are remembered in the portable core's local data directory. A subsequent consumer launch restores only verified, already-installed adapters and remains paused until the user resumes monitoring. Explicit command-line adapter scopes are session-only. Detailed session consent and history settings are not remembered. Pause monitoring and choose “重新选择观察工具” in the expanded tool panel to change the selection. Unsafe or unreadable preferences do not prevent manual setup. The first-run tool selection and expanded tool details include official account and key setup references. Login status is intentionally unverified: enter credentials only in the official CLI/website, never in CLI Graph. No authentication command or model is executed by this guide. This source work does not change previously released binaries.

The basic mode does not read CLI sessions, call models, or save history. The full URL contains a local access capability; do not paste it into an issue or share it with anyone. Closing a browser tab does not stop the server; press Ctrl+C in its terminal when finished.

## 4. Reproduce the model-free tests

In a freshly cloned development checkout, run the common verification entry point:

```sh
node scripts/verify-public.mjs
```

After compiling your platform's process collector in step 3, also run:

```sh
node scripts/verify-public.mjs --native
```

The verifier isolates a temporary home and uses public/synthetic fixtures, not a developer's real session folders or model credentials. Its checks are:

| Scope | Checks |
|---|---|
| Both platforms | `node --test tests/*.test.mjs`, hosted headless first-run guidance tests |
| Linux baseline | `python3 -B tests/linux-desktop-recovery-smoke.py` |
| Linux native | `node tests/modular-native-smoke.mjs` |
| Windows native | `dotnet build/modular-windows-probe/ModularWindowsProbe.dll --self-test`, `node tests/windows-modular-native-smoke.mjs` |

The [verification workflow](.github/workflows/verify.yml) builds and runs the model-free checks on Ubuntu 24.04 and Windows Server 2025. The separate [clean package verification workflow](.github/workflows/package-verify.yml) attempts full fresh package assembly and Linux public-fixture checks; its Windows runner is build-only and does not substitute for the real desktop acceptance test. Neither workflow automatically publishes binary assets. At the v0.5.4-preview release commit, both [source verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809) and [clean package verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846) completed successfully. Consult the public [Actions run logs](https://github.com/csunichg/CLI-Graph/actions) for other commits, recording the exact commit and run.

These checks exercise the JavaScript tests, controlled timer processes and local native collectors; the Linux recovery check is headless. They do not prove support for every real vendor session format, desktop environment or model task.

## Advanced development and release packaging

### Linux clean package build

For developers building the full local Linux x64 desktop/session-capable preview, start in a fresh checkout (the script handles its pinned upstream checkout and scoped patches). In addition to the baseline tools, install CMake 3.22+, pkg-config, Python 3, and OpenSSL, zstd and SQLite development headers. On Ubuntu these are provided by `build-essential`, `cmake`, `pkg-config`, `python3`, `libssl-dev`, `libzstd-dev` and `libsqlite3-dev`. Node 22+ and Git must also be available.

```sh
bash scripts/build-linux-clean.sh v0.5.4-preview
```

An offline build may set `CLI_GRAPH_UPSTREAM_REPO` to a trusted local Git repository containing exactly the pinned Agent Speed commit.

The command generates `build/clean-linux/CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz`, SHA256 sums and a fresh base ZIP. It does not install system dependencies automatically. A successful local build is not a public Release or cross-distro compatibility claim. Check the actual generated artifact and run runtime/GUI acceptance on the target device before distributing it.

### Windows clean package build

For the full native Windows x64 desktop candidate, use a new checkout with Node 24, Python 3.10+, Git and the .NET 10.0.405 x64 SDK (see [global.json](global.json)). Obtain the exact official runtime/notice archives listed in [windows-portable-runtime-pins.json](scripts/windows-portable-runtime-pins.json), WebView2 SDK 1.0.3650.58 and ZstdSharp.Port 0.8.8 NuGet packages from their official sources. The script verifies the pinned runtime and SDK digests and the ZstdSharp package SHA256 (`f6797192deebf4535f0601c2273e750da0c02062e30a3e4a3c4011b9ac22403a`), independently matched to the official NuGet SHA512 metadata; it also verifies the NuGet signature during the Windows build.

In PowerShell (replace the example inputs):

```powershell
& .\scripts\build-windows-candidate.ps1 `
  -OutputWork C:\path\new-stage `
  -RuntimeDir C:\path\verified-runtime-inputs `
  -WebView2Package C:\path\microsoft.web.webview2.1.0.3650.58.nupkg `
  -ZstdSharpPackage C:\path\zstdsharp.port.0.8.8.nupkg
```

If GitHub is unreachable, supply `-UpstreamRepo` with an independently checked local Git repository containing the exact pinned Agent Speed commit; the build will fetch only that commit from the supplied local repository and verify it before patches.

The Windows portable package contains the Node executable and original notices, but does not redistribute npm/npx/Corepack while known issues in their dependency closure are unresolved. Its tool picker links official installation instructions; ordinary graph observations and bundled DLCs do not need npm.

The target outputs are a candidate ZIP and `build-evidence.json` in the new output directory. The default path exercises the desktop smoke test on a separate extracted copy; `-BuildOnly` deliberately skips final native desktop acceptance. The released v0.5.4-preview ZIP passed separate native Windows acceptance and exact-artifact review. A different build still needs its own native Windows validation and dependency/redistribution review before publication. See [validation scope](RELEASE-CANDIDATE.md).

### Developer reference

- [Archived pinned native build commands, upstream patches, isolated companion builds, packaging and optional developer test steps](docs/archive/v0.5.3-build-history.md). This is engineering reference from the source-preview snapshot, not a single verified fresh release build.
- [Windows native desktop build](collector/windows/desktop/README.md) and [controller receipt integration](scripts/RECEIPT-INTEGRATION.md).
- [Historical validation and current limitations](RELEASE-CANDIDATE.md).

Use a fresh staging directory and regenerate indexes from the exact verified outputs. Never copy existing user data or old private package files into a public release. Artifact-specific dependencies, license notices, checksums, runtime and device tests must be reviewed separately before binary distribution.

**Avoid running every smoke test by glob:** three historical live session tests require explicit opt-in and may read local historical metadata. They are not baseline CI commands. Only `tests/*.test.mjs` and the listed controlled native tests form this quick-start gate.

## 中文说明

先准备 Git、Node.js 22+（已测试 Node 24）、Linux C++20 编译器或 Windows .NET 10 x64 SDK。按第 2 步克隆项目并固定上游代码，再按照第 3 步编译基础进程观察版本。点击“开始使用”才开启进程观察，默认不会读取私人会话或调用模型。第 4 步使用统一验证命令，自动隔离测试环境，均不需要任何付费模型。含高级会话组件及独立桌面安装包的构建仍需额外工具链和验证。

## Separate process DLC release assets

The bundled process rule index is the trust root for optional DSH, Kimi and MiniMax process observation modules. Full offline candidates keep the pinned descriptors beside the core. For an online slim candidate, an explicitly reviewed release preparation commit must set `modules/remote-process-release-v1.json` to the exact intended tag (for example a future `vX.Y.Z-preview`); ordinary source builds leave it null and never attempt remote downloads.

Build the clean full candidate normally, then generate the separate assets **without uploading them**:

```sh
node scripts/export-process-dlc-assets.mjs <candidate-core> <new-output-dir> <linux-x64|win32-x64>
```

The exporter checks every descriptor against its packaged platform/version/size/digest and emits distinct platform-qualified filenames plus checksums. The curated core uses only `csunichg/CLI-Graph` release URLs for that pinned tag, with bounded verification and one allowed official GitHub asset redirect. Specify no URL or key in the UI. In the workbench's tool panel, when a local bundle is absent and a release is pinned, explicitly confirm **下载观测组件**; the downloaded descriptor remains disabled until separately enabled. Failed downloads never overwrite existing modules. To remove an installed module, pause and deselect it, then confirm **移除组件**. This does not uninstall the vendor CLI. The existing verified local import via platform-specific DLC script remains available. Native session companions are separately pinned and may use the same reviewed release tag, with a distinct canonical bounded envelope whose every file is authenticated against the core's native session file inventory. To prepare these assets without uploading them, run `node scripts/export-native-session-assets.mjs <candidate-core> <new-output-dir> <linux-x64|win32-x64>`. In the monitoring scope dialog, explicitly confirm **下载会话组件**. Installation remains disabled; reading sessions still requires independent consent. Removal requires a paused, unselected companion and leaves vendor sessions intact. The original local installation path remains available. No new release assets are published by the source workflow.

## Independent slim desktop candidate

Keep the existing verified full offline package. After a fresh build, create a second candidate from its complete directory and its exact outer manifest SHA-256:

```sh
python3 scripts/build-slim-candidate.py <full-candidate-dir> <new-slim-directory> --platform <linux-x64|win32-x64> --expected-manifest-sha256 <sha256-of-full-outer-manifest>
```

Linux takes `SHA256SUMS.txt`; Windows takes `PORTABLE-SHA256SUMS.txt`. The script verifies the full inventory, every hash, pinned optional files, and unchanged core, then writes a new deterministic archive and independent checksums. The slim edition omits all three optional process rule files and session companions (and Windows all-component launchers); it keeps the native app shell, browser fallback, required runtime, MIT notices, and built-in Codex core. It does not bundle any vendor CLI. Source builds leave the release tag null, so actual remote downloads are unavailable until separately reviewed release assets and an explicitly pinned tag are published. The full offline package and verified local import remain available. Hosted CI starts the exact packaged core paused with a disposable empty home and no CLI, and uses only mocked network responses from the verified full package to test disabled process/native module installation. It does not claim headless runner GUI acceptance or publish an archive.

## Actor-level task receipt relationships

For an explicitly receipt-enabled professional launch, the graph overview includes a compact actor-level **任务回执** section only if the local orchestrator reports tasks. Unmatched dispatch is counted without a directed flow edge; complete matching dispatch/accept sequences are grouped by reporting actors, with recent reception/return animation and a link into the existing task receipt timeline. Pause, replay or disconnect suppress animation. This does not attach a task to any PID, infer task transmission from OS ancestry, authenticate two independent remote actors, or verify model execution. No payload text is retained.

## Observed Token counter coverage

Every aggregate of unique observed response records includes counter coverage: counts that report a positive value versus unreported/indistinguishable zero, and records with both, one or neither input/output number. The folded usage detail view communicates what is missing and never represents absent source data as zero or as a complete account bill; cached/reasoning subcounts are not added to the total. Existing anonymous grouping, time windows and stale-state behavior stay intact. Old captures without coverage show no coverage claim.
