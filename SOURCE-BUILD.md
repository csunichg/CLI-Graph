# Source build and acceptance

> This is the pinned engineering build guide, containing historical milestone context. Current release gates, actual supported package paths and private preview limitations are in [README.md](README.md), [docs/INSTALL.md](docs/INSTALL.md) and [ROADMAP.md](ROADMAP.md). Older statements that a module or feature was pending describe its historical checkpoint, not the current status. Do not use these commands to publish artifacts or call real models without explicit authorization. Use a fresh isolated build workspace and only public/synthetic fixtures.

Requires a compatible Node runtime (Node 22+, tested Node 24), git and a C++20 compiler. Obtain the fixed upstream:
```sh
git clone https://github.com/zoefix/agent-speed.git upstream/agent-speed
git -C upstream/agent-speed checkout --detach 7c3a6373a0f688965d553614e3e44c872e9bafeb
git -C upstream/agent-speed apply "$PWD/patches/agentspeed/p3-linux-scoped-reader.patch"
git -C upstream/agent-speed apply "$PWD/patches/agentspeed/p5-linux-task-metadata.patch"
git -C upstream/agent-speed apply --include="linux/**" "$PWD/patches/agentspeed/p7-explicit-dsh-response-turn.patch"
bash collector/linux/build-modular.sh
node scripts/build-dlc-packages.mjs
node scripts/build-core-preview.mjs
```

Linux developer session build also needs CMake >= 3.22, pkg-config, SQLite/zstd/Brotli/OpenSSL development headers, zlib and the pinned source. It is optional, default process-only.
```sh
cmake -S collector/linux -B build/modular-session-cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build/modular-session-cmake --target modular-linux-session-exporter -j2
node graph/server.mjs --modular --dlc dsh --dlc kimi-code --dlc minimax-code --linux-sessions
```
The separate Windows modular developer process collector uses .NET 10 SDK, no external NuGet dependencies; link only the pinned upstream ProcessReader and native interop files (no upstream patch required for this collector). In the new standalone checkout:
```powershell
dotnet build collector/windows/ModularWindowsProbe.csproj -c Release -o build/modular-windows-probe
dotnet build/modular-windows-probe/ModularWindowsProbe.dll --self-test
node tests/windows-modular-native-smoke.mjs
node graph/server.mjs --modular --dlc dsh --open
```

The old developer launcher `Start-Graph.cmd` now defaults to process-only observation, just like the modern core. Legacy Windows session metadata requires explicit `node graph/server.mjs --sessions --open`; use the scoped modular/consumer paths for ordinary use. The historical live session developer tests `p1-live-smoke.mjs`, `p2-live-http-smoke.mjs`, and `p3-reconnect-smoke.mjs` refuse to run without `--confirm-legacy-session-metadata`; that option may read selected local historical session metadata, so use an isolated synthetic environment and only opt in after understanding this scope. Do not use them as default CI tests.

C# compiled on Linux and Windows; controlled Windows native process fixture, actual Edge layout and process-only pause/resume passed. This separate experimental provider starts process-only (not legacy Windows default). An optional scoped source build enables sessions below. DLC compatibility index remains Linux x64 only until verified Windows release tests.

Windows optional C# session collector (developer build, not physical distribution): apply the reviewed p6 patch on pinned upstream before building the separate session collector:
```powershell
git -C upstream/agent-speed apply "$PWD/patches/agentspeed/p6-windows-scoped-task-metadata.patch"
git -C upstream/agent-speed apply --include="windows/**" "$PWD/patches/agentspeed/p7-explicit-dsh-response-turn.patch"
dotnet build collector/windows/session/ModularWindowsSessionProbe.csproj -c Release -o build/modular-windows-session
node tests/windows-session-fixture-smoke.mjs
node graph/server.mjs --modular --dlc dsh --windows-sessions
```
C# session reader compiled and parsed isolated public fixtures on both Linux and actual Windows, including DSH and MiniMax SQLite. Actual Edge task/Token/alias/history/pause-resume combination passed on Windows using public fixtures. Explicitly enable session collection; disabled roots are not resolved. Tests do not use actual model calls, user sessions, or raw prompt output. Linux-only extra kernel access test: `python tests/windows-session-fixture-scope.py` (expects isolated SDK in build/dotnet-sdk). First run bounded seed before 1s snapshots/periodic rediscovery.

Windows legacy source path can apply the reviewed role-aware p1 Windows v4 patch (included) at the pinned commit and build AgentSpeed.Probe with a .NET 10 SDK into tools/probe-role-build. The legacy P0 adapter preserves validated role metadata. Existing real-device legacy role-aware process/HTTP/Edge checks passed. This is not a validated Windows release installer; do not overwrite existing local probes.

Run `node --test tests/*.test.mjs`, `node tests/modular-native-smoke.mjs`, `python tests/modular-session-scope.py`, `node tests/modular-session-http.mjs`, `node tests/pause-native-smoke.mjs`, `node tests/dlc-installed-smoke.mjs`, `node tests/core-preview-smoke.mjs`. Browser: `node tests/layout-browser-smoke.mjs` with trusted installed Edge/Chromium; optional CLI_GRAPH_TEST_BROWSER path. Public fixture tests use isolated HOME; no user-private session data or model requests. Test evidence for controlled samples does not mean full cross-platform user acceptance.


### Optional remembered workspaces
For the developer session build only, explicitly append `--remember-workspaces` to the matching modular session command. By default workspace IDs rotate with each service instance. This option creates a private device-local random workspace-only key and user-defined aliases under ignored `data/workspace-preferences/local.json`. No raw paths, prompts, session IDs, usage or diagnostics are persisted. Select an observed workspace in the task filter to assign or clear its alias. The same workspace ID/alias survives service restart and pause/resume, while all session/task/response/model keys rotate. Keep this file private; stop using the option to stop persistent correlation. To reset remembered labels and keys, stop the graph service and delete only this local preference file. Native C# and C++ producer/consumer fixture tests verify these properties.

DSH explicitly records a numeric response turn; source patch p7 binds it to an exact observed lifecycle task. Other providers without verified response turn IDs remain unattributed. The usage details group by tool, confirmed task, anonymous session/model, and current-session workspace (not historical project attribution). `node tests/project-native-fixture-smoke.mjs` checks C++ and Windows C# public fixtures on Linux plus the actual local alias API and pause/resume.

### Standalone DSH native session adapter (Linux x64 developer proof)
After applying p5 and Linux p7 and configuring the native build:
```sh
cmake --build build/modular-session-cmake --target dsh-linux-session-adapter -j2
node scripts/build-dsh-session-preview.mjs
python tests/dsh-independent-session-smoke.py --package
python tests/dsh-independent-session-incremental.py
node tests/dsh-partitioned-session-smoke.mjs
node graph/server.mjs --modular --dlc dsh --linux-sessions --independent-dsh-session
```
DSH-only adapter searches just its explicit root and restricted session filename patterns; no symlink reads, bounded file count/size/read budget, partial flags when limited. The independent process only outputs anonymous verified lifecycle/usage metadata. The local graph validates each partition independently, suppresses notifications on partial connections, and keeps healthy collection active if the DSH child exits. The standalone adapter also has a separate pinned native companion package below; the developer flag itself is not a public release. The process-only core continues shipping no optional vendor rules or session executables.

### Independent session-capable core and native companions
After pinned upstream + matching Linux p5/p7, apply p8 (Kimi disables implicit metadata reads in the standalone target only):

`git -C upstream/agent-speed apply ../../patches/agentspeed/p8-kimi-isolated-no-implicit-metadata.patch`

Build Codex, DSH and Kimi isolated adapters directly using only generic parser dependencies and the selected vendor source (no shared monitor, SQLite/Brotli):
```sh
cmake -S collector/linux/independent -B build/independent-cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build/independent-cmake -j2
# MiniMax is an optional native build target; requires verified SQLite headers/runtime.
git -C upstream/agent-speed apply ../../patches/agentspeed/p9-minimax-isolated-metadata.patch
cmake -S collector/linux/independent -B build/independent-cmake -DCMAKE_BUILD_TYPE=Release -DCLI_GRAPH_BUILD_MINIMAX=ON
cmake --build build/independent-cmake -j2
node scripts/build-dsh-session-preview.mjs
node scripts/build-kimi-session-preview.mjs
node scripts/build-minimax-session-preview.mjs
node scripts/build-native-session-index.mjs
bash collector/linux/build-modular.sh
node scripts/build-dlc-packages.mjs
node scripts/build-core-preview.mjs --with-sessions
node tests/core-native-session-preview-smoke.mjs
python tests/kimi-independent-session-smoke.py --package
node tests/kimi-core-native-session-preview-smoke.mjs
python tests/minimax-independent-session-smoke.py --package
node tests/minimax-core-native-session-preview-smoke.mjs
```
Build the pinned release index only from locally compiled/reviewed adapters; the installer never regenerates it from a supplied package. The session-capable core contains the Codex-only parser and trusted native index; it does not include the DSH binary or other optional parser code. Process-only core remains available separately using build-core-preview.mjs with no argument. In session core, install local extracted DSH, Kimi Code or MiniMax Code companions only using exact pinned bytes and fixed file inventory; no script or executable runs at install. The user explicitly selects session collection and optional DSH, Kimi and/or MiniMax session collectors at startup. `--remember-workspaces` is optional. Kimi reads only exact `<workspace>/<session>/agents/<agent>/wire.jsonl` paths underneath its configured session root, never state/config files or symlinks/hardlinks. Duplicate response keys across copies are excluded and partial flagged; clean public fixtures contain five records, full copied fixture two unambiguous records. Workspace grouping uses explicit wire cwd; no parent or task attribution. Tested only on compatible Linux x64 in isolated public fixture copies, no actual model calls or private profile reads in testing.

Actual Windows verification: after both modular probes are built, run `node tests/windows-modular-native-smoke.mjs`, `node tests/windows-session-fixture-smoke.mjs`, and `node tests/windows-modular-public-http-ui-smoke.mjs` with installed Edge and .NET 10 SDK/RUNTIME on PATH or portable tools/dotnet10. The last test rewrites only the copied public fixture cwd to a synthetic native Windows path; real private sessions never read.

MiniMax standalone source reuses the pinned upstream State and Message normalization with p9 disabling tool-input digest computation and unused discovery code. Its custom single-connection SQLite VFS uses only a stable bounded DB+WAL snapshot in RAM; SQLite handles committed WAL recovery itself, with no source database/WAL/SHM/journal write or filesystem temp copy. The reader rejects symlink and hardlink sources, unsafe or nonempty rollback journals, wrong layouts and changed snapshot identities. Exact source path `v2/sqlite/runtime-state.sqlite` in an explicit MINIMAX_DATA_DIR/MAVIS_DATA_DIR or default HOME/.minimax and valid HOME/.minimax-profile folders. Only anonymous numeric response/session/workspace metadata is emitted. Snapshot limits and duplicate cross-profile ownership are marked partial; no MiniMax task/parent attribution. Tests check copied public fixtures, live synthetic committed/uncommitted WAL and byte-identical source files, no real model use. SQLite format reference: https://sqlite.org/fileformat2.html#the_write_ahead_log

### Physical Windows text-session preview
Apply p6 and Windows p7 in the pinned upstream checkout, then p10 (only the standalone compilation disables quota/tool-log/remote dependencies and implicit Kimi state reads). Build the individual .NET 10 framework-dependent assemblies:
```sh
git -C upstream/agent-speed apply ../../patches/agentspeed/p10-windows-isolated-text-parsers.patch
dotnet build collector/windows/ModularWindowsProbe.csproj -p:UseAppHost=false -o build/modular-windows-probe
dotnet build collector/windows/isolated/IsolatedTextSession.csproj -p:Vendor=codex -p:BaseIntermediateOutputPath=../../../build/isolated-obj/codex/ -o build/isolated-windows/codex
dotnet build collector/windows/isolated/IsolatedTextSession.csproj -p:Vendor=dsh -p:BaseIntermediateOutputPath=../../../build/isolated-obj/dsh/ -o build/isolated-windows/dsh
dotnet build collector/windows/isolated/IsolatedTextSession.csproj -p:Vendor=kimi-code -p:BaseIntermediateOutputPath=../../../build/isolated-obj/kimi-code/ -o build/isolated-windows/kimi-code
node scripts/build-windows-preview.mjs
```
Windows session assemblies contain their selected parser only; no upstream Monitor, quota collector or other vendor parser assembly. Codex/DSH include pinned managed ZstdSharp.Port 0.8.8, Kimi does not. Windows handles open without following the final reparse point, validate ancestry and final path plus link count and file identity/length/write stamp before and after read. Bounded snapshots only, compressed stream cap; raw paths/prompt data never exported. Fixture mode is explicitly limited to build subdirectories; no Linux live fallback. The preview core includes only Codex process and text session support; optional DSH and Kimi native session companions require exact pinned local package digest and explicit opt-in. MiniMax process DLC and its independently verified Windows session companion are available in current private preview packaging. The broader shared Windows developer session mode from prior versions is separate and unchanged. Test actual preview from unpacked core using tests/windows-isolated-package-smoke.mjs with the public fixture root and companion package root.
Actual Windows x64 package acceptance passed with the existing .NET 10 runtime and Node.js 24. Public fixtures only: Codex 14 usage -> Codex/DSH/Kimi 19, 7 explicit tasks, DSH 23840 and Kimi 185 known Tokens; tampered Kimi refused while Codex/DSH remain healthy at 17, uninstall after child exit, hardlink rejected, pause actually ends the four own collector children and resume rebuilds generation 2. The process test uses a harmless timer in a CLI-shaped path, no model request. Stop the graph before uninstalling a companion on Windows, because mapped DLLs can remain locked until the child exits.

### Independent Windows MiniMax session adapter
Windows x64, .NET 10 runtime/SDK and system winsqlite3.dll. Reuse the fixed upstream Agent Speed commit; this project compiles only MinimaxCodeSessions.cs, MinimaxCodeData.cs, MinimaxCodeAdvisor.cs, TokenCounts.cs, Deduper.cs, JsonScan.cs, PathText.cs, Rfc3339.cs plus narrow local contracts from collector/windows/minimax. No other parser or package dependency.

```powershell
dotnet build collector/windows/minimax/IsolatedMinimaxSession.csproj -p:NuGetAudit=false -o build/isolated-windows/minimax-code
python tests/windows-minimax-independent-smoke.py <pinned-public-fixtures> <dotnet.exe>
node scripts/build-windows-preview.mjs
```
Validated stable double snapshots through SafeTranscript, SQLite WAL checksums/committed frames per https://sqlite.org/fileformat2.html#the_write_ahead_log and read-only memory deserialization per https://sqlite.org/c3ref/deserialize.html. No SHM read, no disk copy, no uncommitted frames; reject unsupported or unstable source rather than claiming exact coverage. System SQLite version must support deserialize and defensive/trusted-schema settings. Actual Windows test compares DB/WAL bytes; locked SHM identity/size/write stamp. Install MiniMax companion via `node scripts/windows-dlc.mjs install-session minimax-code <extracted-package>`, then explicit `--dlc minimax-code --sessions --session-dlc minimax-code`. Stop graph before uninstall. Windows store atomically removes the active directory name before file cleanup; locked cleanup reports pending, not an active module.

### Windows tray build
Requires .NET 10 Windows Desktop SDK for building, .NET 10 Windows Desktop Runtime for running the native tray.
```powershell
dotnet build collector/windows/tray/GraphTray.csproj -p:NuGetAudit=false -o build/windows-tray
dotnet build/windows-tray/CLI-Graph-Tray.dll --self-test
node tests/windows-tray-parent-smoke.mjs
node scripts/build-windows-preview.mjs
```
The tray is a framework-dependent Windows x64 GUI-subsystem apphost, not part of the process observation engine. Start-Tray-Windows.cmd passes explicit flags to the tray. Launching ordinary Start-Core-Windows.cmd needs no Desktop Runtime. Tray opens the browser only when selected, never auto-starts or runs a model. Its controlled Node child is shut down over local authenticated API or dedicated parent pipe EOF.

### Linux desktop tray
Optional `./Start-Tray-Linux.sh`, system Python 3 with PyGObject Gio/GLib and a registered StatusNotifierItem host. Ordinary browser launcher needs no Python tray dependencies. `./Start-Tray-Linux.sh --self-test` runs owned process-only controller pause/resume/shutdown + parent EOF, no GUI or sessions. `dbus-run-session -- /usr/bin/python3 -B tests/linux-tray-dbus-smoke.py` runs the private-bus controlled watcher test (in environments without Unix sockets a private loopback DBus-cookie test bus can be used). Never run this test against a real session bus. `python3 -B tests/linux-resource-smoke.py` uses copied public fixtures and only graph-owned process counters. Real shell icon rendering still requires device test. StatusNotifierItem protocol reference https://specifications.freedesktop.org/status-notifier-item/latest-single/ ; KDE interface https://github.com/KDE/kstatusnotifieritem/blob/master/src/org.kde.StatusNotifierItem.xml . No implementation code from those sources copied; system PyGObject is not bundled.

### Official CLI installer validation
Optional npm 11+ with allow-directory/allow-file/allow-git/allow-remote definitions. Run node scripts/cli-download.mjs download <id> <exact-version> --confirm, node scripts/cli-install.mjs preflight <id> <exact-version>, then separately confirmed install and verify commands as documented in README. The test-only installation isn't bundled. Inspect an actual package lock and inventory before vendor version execution. The installer disables all lifecycle scripts, checks public registry SHA512 dependencies and local root archive, and does not modify global runtime or PATH. In Model-free verification only --version is requested with a fresh local home. Primary npm reference https://docs.npmjs.com/cli/v11/using-npm/config/ and https://docs.npmjs.com/cli/v11/commands/npm-ci/ .

### Participating command adapter test
`node --test tests/receipt-command.test.mjs` exercises explicit permission denial/no start, actual dispatch/spawn/delivery, failure, monitor loss and incomplete return. `node tests/receipt-vendor-version-smoke.mjs <absolute-local-Codex-CLI> <absolute-official-DSH-JS-entry>` uses a test graph and isolated home, running **--version only**. Do not pass arbitrary real task prompts into this smoke test. Full integration usage in scripts/RECEIPT-INTEGRATION.md. The Graph default is still passive; optional --receipts now permits an explicitly named local controller. No independent vendor model-task attestation claimed.

### Optional Windows x64 portable runtime candidate
The release assembler `scripts/build-portable-windows.py` takes an already checked Windows Graph ZIP + exact SHA256 and a directory containing official runtime archives from `scripts/windows-portable-runtime-pins.json`. It verifies Node v24.24.0 SHA256 and .NET base/desktop 10.0.16 SHA512, combines without duplicate paths, includes runtime and available desktop license/notice files, preserves all Graph module packages and emits a complete per-file digest inventory. It makes no network calls, installs nothing globally, and defaults portable launchers to process-only. Optional all-DLC installation, all-process and all-session entries require deliberate selection. The portable package is much larger than core (~110 MiB compressed), not the default core download. v0.3.2 exact portable artifact passed actual Windows device tests (bundled Node/npm/.NET, verified file manifests, native tray, receipt and notification browser smoke, all four public-fixture modules, pause/recovery and corrupt companion isolation). New project source is MIT; further binary redistribution review and public publication authorization remain pending.

### Local anonymous retention and diagnosis tests
Run `node --test tests/local-history.test.mjs tests/diagnostic-view.test.mjs tests/usage-snapshot.test.mjs`. The memory-only default does not access the history directory. `tests/local-history.test.mjs` uses temporary owned fixture folders, confirms authorization and actual disk write/clear, validates malformed archives, expiry, bounded metadata and timer capture. `node tests/history-browser-smoke.mjs` requires actual Chromium/Edge and its fresh temporary profile; it uses synthetic metadata and a blob test double, no model calls. Also run `node tests/linux-http-discovery-latency.mjs` in a Linux native-build checkout to measure controlled observed PID-to-local-HTTP latency; it reports samples, p95 and scope, not model or browser end-to-end latency.

## v0.5.3 monitoring and reliability candidate

Build from the merged source using the existing fixed Windows/Linux core allowlists and verified native collectors/runtime pins. The scope controller uses existing runtime source paths; no new vendor dependency is required. The desktop shell remains independent. The three new monitor-mode tests are included in the private Windows portable integration; Linux packaging supports the explicit test allowlist via `--extra-runtime`. Test using only synthetic fixture homes; never run the native scope fixture against a real user home.

Windows: `tests/windows-desktop-smoke.py <independent-pkg>` covers four hidden native test modes; `node tests/monitor-mode-windows-native-smoke.mjs <independent-pkg/core>` verifies a synthetic Kimi-only session and exact Token counts, then switches back to basic. Use the portable scoped Node/.NET runtime. The full integrated local ZIP was made from the freshly hash-verified native-reliability manifest, patched with the reviewed shared runtime/test paths from this merged source, and both core and portable SHA256 manifests regenerated. Never copy `core/data`, browser profiles, or generated test output. Do not claim a byte-identical ZIP from a rebuild without verifying the exact archive digest and every immutable member.

Linux: use `python3 scripts/build-linux-desktop-candidate.py <pinned prior Linux framework zip> <new-output-dir> --version v0.5.3` and the explicit monitor-mode test allowlist if packaging those tests. Run `--check-json`, `--self-test`, `tests/linux-desktop-recovery-smoke.py`, and the actual isolated native scope smoke on a fresh package. Real native GUI/host acceptance is separate from the controller self-test.


### v0.5.3 source-only publication and packaging boundary

The source candidate supplies the local implementation, pinned upstream references/patches, source icons, native app shells, package builders and tests. It does not embed the upstream checkout, vendor CLI executables or private portable runtime archives. This engineering build guide contains historical commands; exact clean public-release assembly must be repeated from reviewed inputs in a fresh workspace. The final private RC2 device and packaged tests are documented in [RELEASE-CANDIDATE.md](RELEASE-CANDIDATE.md), not a claim that arbitrary new builds are identical or all distros supported.

Windows native app packaging: see [desktop build](collector/windows/desktop/README.md). Build the reviewed core/framework package with the correct native collectors, use `scripts/build-portable-windows.py` with verified framework archive and pinned official runtime archives, then use `scripts/package-windows-desktop.py` with the freshly verified package and locked SDK. The manifest hash supplied to the desktop package builder must refer to the verified current base, not an old private delivery. Rebuild MIT-labeled package indexes/manifest digests from these approved source generators and reviewed artifacts in fresh staging. Keep the pre-license installed/private RC2 package bytes and indexes unchanged.

Linux native app assembly (fresh verified build, no historical private base needed). After performing the pinned native source build and applying the approved project MIT license, regenerate the three process descriptors, three Linux native companion packages, trusted native-session index, and session-capable core:

    node scripts/build-dlc-packages.mjs
    node scripts/build-dsh-session-preview.mjs
    node scripts/build-kimi-session-preview.mjs
    node scripts/build-minimax-session-preview.mjs
    node scripts/build-native-session-index.mjs
    node scripts/build-core-preview.mjs --with-sessions

Then prepare a fresh archive from those exact source-derived outputs:

    python3 scripts/build-linux-desktop-candidate.py --prepare-base /path/to/fresh-verified-base.zip
    # Independently check the emitted archive hash against the reviewed build output.
    sha256sum /path/to/fresh-verified-base.zip
    python3 scripts/build-linux-desktop-candidate.py /path/to/fresh-verified-base.zip /path/to/new-candidate --expected-base-sha256 <trusted-sha256> --version v0.5.3-rc3

The builder rejects unknown paths, nonregular inputs, symlinks/hardlinked local files, duplicates, ZIP traversal and unexpected inventory; exact archive hash, nested manifests, source identity and trusted process/native indexes are all independently checked, including existing runtime validators. The new package includes the full first-party LICENSE, source-derived native icon, and fixed package SHA256SUMS; it does not copy user data/runtime installations. Run the local adversarial smoke test:

    python3 tests/linux-fresh-packager-smoke.py /path/to/fresh-verified-base.zip <trusted-sha256>

The previous v0.5.0 framework ZIP SHA-256 1dee6c20083619143bb2a73389f30940bb4b9c49053a3d39f89832c575ab7880 (98 entries) is retained as an optional historical evidence path only via --verify-legacy-base <pinned-old-zip>. It cannot be used to assemble a new MIT package. Its old core manifest omits 17 historical public test files, permitted only for this exact legacy evidence digest. Preserve historical package bytes and do not mix old artifacts with newly generated trusted indexes.

Fresh assembly is byte-reproducible for identical generated build inputs, version and archive-root basename; native compilation itself is separate. The candidate in this QA reused previously verified native binaries, not a newly compiled toolchain. For an actual release, perform a clean pinned upstream build and verify generated binaries/ABI, actual GTK/WebKit window, Web fallback and tray on compatible hosts; no arbitrary distro or native reproducibility promise.

A public-source publication must exclude generated data, personal runtime home folders, raw prompts or sessions, upstream clones, runtime binaries, unreviewed package outputs and credentials. The ignore policy excludes generated distribution outputs and PNG files except the three reviewed `dist/dlc/*-0.1.0.dlc.json` source descriptors and `collector/linux/desktop/icon.png` source asset. Stage only the exact reviewed source inventory. Never force-add a whole build or user working folder.
