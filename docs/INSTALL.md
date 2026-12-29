# Install and get started / 安装与使用

> Private preview instructions. Use only a matching artifact supplied and verified by the project maintainer. No GitHub public release or public desktop installation file has been published yet. Separate private desktop candidates exist; verify the exact version and its included README. Check the README included with the actual package because distributions differ.

## 1. Choose an edition

### Windows x64

**Portable browser preview (device-tested):** extract the entire ZIP to a writable local folder; double-click `Start-Portable-Easy.cmd`. If the launcher is missing, you may have the framework rather than portable package. Portable Node/.NET files are local to the package; no global runtime replacement is required.

**Framework browser preview:** install the compatible system Node 22+ (tested Node 24; assisted CLI installer may require a higher version and npm 11+) and .NET 10 x64 runtime, then double-click `Start-Easy-Windows.cmd` in the core folder. Use the existing compatible local browser. Tray needs the Windows Desktop Runtime.

Check the package's hash before first use (`Get-FileHash <path-to-archive> -Algorithm SHA256` in PowerShell), compare with the exact accompanying checksum. Do not disable SmartScreen or system protections or run as administrator solely to start Graph.

### Linux x64

Extract the matching version into a writable local folder and open a terminal in the extracted core directory:

```sh
# Compare sha256sum of the ZIP with the exact published/supplied digest first.
./Start-Easy-Linux.sh
```

The existing browser path requires compatible Node (22+, tested Node 24), an available local browser/xdg-open and native library ABI. Optional session adapters may require compatible system OpenSSL, zstd and SQLite. The final private v0.5.3 RC2 Linux collector ELF files are byte-identical to the inspected v0.5.0 binaries: they require glibc 2.38, GLIBCXX_3.4.31 for process observation and GLIBCXX_3.4.32 for session companions, with CXXABI_1.3.9. Older distributions may fail before startup; do not bypass these errors. This is an exact binary ABI observation, not a claim that every distro meeting it is tested. A newly rebuilt desktop/collector package must publish its own measured prerequisites. Inspect the package-specific README; no supported distribution/ABI list is asserted without device tests. If the file has lost executable permission during extraction, run `sh ./Start-Easy-Linux.sh`. The optional tray needs system Python, PyGObject Gio/GLib and a compatible StatusNotifierItem host. The browser itself is sufficient for ordinary use.

### Native desktop candidates (private, separate packages)

**Windows v0.5.3:** double-click `CLI-Graph.exe` in the independent Windows desktop portable folder. It uses WinForms and the system-installed Microsoft Edge WebView2 Runtime, not a browser address bar or bundled browser. The package reuses bundled Node 24.24.0 and .NET 10.0.16; it does not install them globally. The first packaged launch, welcome pause, explicit tray hide/restore and owned service shutdown have been tested on a real Windows device. If WebView2 is missing, the native app shows a direct official runtime help link and browser fallback; the missing-runtime path was simulated in isolation without uninstalling the machine runtime. It never downloads a runtime automatically. Do not weaken system runtime protections just to open Graph.

**Linux v0.5.3:** extract the separate desktop `.tar.gz`; run `./Start-Desktop-Linux.sh`. Requires Node 22+ on PATH, system Python 3, GTK3/WebKitGTK 4.1 and a compatible graphical desktop with the native collector ABI described above. The integrated candidate passed 196/196 Node tests, 11/11 Linux recovery tests and seven actual browser suites; actual GTK/WebKit graphical rendering, all five navigation views and owned native close passed in Ubuntu 24.04 WSLg after installing the compatible system dependencies. RC3 subsequently passed actual stock XFCE panel icon rendering, consent-gated registration, hide and host-loss shutdown in WSLg. Private D-Bus activation, menu, pause/resume, host-loss and exit passed; physical click-to-restore remains unverified. `./Start-Web-Linux.sh` is the browser fallback. Optional `./Install-Desktop-Shortcut.sh` adds a current-user application-menu entry; `./Remove-Desktop-Shortcut.sh` removes only that entry. No administrator installation or autorun is required. `./Start-Tray-Linux.sh` preserves the independent tray mode for compatible StatusNotifierItem hosts, opening the Web UI. Normal native close stops its own Graph service; `./Start-Desktop-Linux.sh --tray` explicitly keeps that same owned graph hidden only after Welcome consent and compatible host registration. Loss of the host stops the owned service. Use `--check` / `--check-json` for read-only Node, collector/session ABI, GTK/WebKit and tray capability diagnostics.

Use each candidate's exact package README and checksums. Do not assume the system webview or a supported architecture exists; the Web edition stays as fallback.

## 2. First use

- Open the welcome screen and click **Start**. Default observation is paused before this step. The graph starts read-only process observation.
- Open the tool picker to see whether supported CLI launchers were found. A launcher being present does not prove an active process or supported version.
- Launch your existing CLI normally outside Graph. Presence of a process alone does not imply an AI task is currently executing.
- To observe another vendor, explicitly install/enable the matching verified Graph process DLC. It is separate from the vendor's own CLI program.
- If you want to install a missing vendor CLI, inspect the official exact version and compatibility result first. Use the approved isolated installer or visit the official vendor help from the tool picker. Graph does not automatically modify global PATH or user credentials. Some packages need native build scripts and may not be compatible with the isolated no-lifecycle-scripts installer; manual official installation is the fallback, not a silent downgrade.

The consumer welcome runs process observation only. Once started, the workbench monitoring selector offers basic process observation or task/Token metadata. Explicitly select and consent to each supported tool; optional verified session companions are installed separately and remain disabled until consent. Returning to basic stops session observation and removes related in-memory records. Older explicit session launchers remain available. Do not read private sessions simply to verify a process.

## 3. Optional observation modules

Core: Codex process discovery. DLC identifiers: `dsh`, `kimi-code`, `minimax-code`. A process DLC is a verified Graph descriptor; a native session companion is a separately verified executable/assembly package. Neither installs a vendor CLI or runs a model.

Portable Windows offers `Install-All-DLCs.cmd` to install the included optional modules **disabled**; use `Start-Portable-All-Tools.cmd` to select all process modules. For individual local packages, open a shell in the core directory using the scoped runtime supplied with the package, then follow the matching commands in [SOURCE-BUILD.md](../SOURCE-BUILD.md). Linux's equivalent management command is `node scripts/dlc.mjs`; Windows uses `node scripts/windows-dlc.mjs`. Install and session-install require the exact vetted package/directory and trusted manifest, do not execute the module during installation, and fail closed on tampered bytes.

Only when you intentionally want local session metadata, use the in-workbench explicitly scoped mode selection or the earlier session-capable launch with explicit `--sessions` (plus `--dlc <id> --session-dlc <id>` for each selected vendor with a matching installed companion). On Windows portable, `Start-Portable-Sessions.cmd` selects Codex sessions; `Start-Portable-All-Sessions.cmd` additionally selects all three installed companions. These are **not** the process-only welcome mode. Check the app's source health and evidence. Token values may be partial or unknown; they are not an authoritative vendor quota figure.

## 4. Pause, stop, remove

- Pause from the workbench to suspend its own collector. Optional tray builds provide pause/resume and exit; they do not stop your vendor CLI processes.
- Closing a browser tab alone does not stop the service. Exit the Graph tray/controller or stop its own launcher terminal/service. Do not terminate unrelated Node or CLI processes.
- To remove only an optional module, stop the Graph service first (Windows may have DLL locks), then use the matching local package manager's `uninstall <id>` or `uninstall-session <id>`.
- To remove the isolated preview, stop its own service/tray and remove its extracted folder and Graph-specific shortcuts you created. Back up anything you intentionally retained under that Graph version's local data folder. Do not delete a vendor home directory or shared runtime.
- Existing versions may be kept in separate directories for rollback. Avoid overwriting a working release during a preview upgrade.

## 5. Troubleshooting

| Symptom | First check |
|---|---|
| Browser does not open | Start the supported launcher again in a terminal and inspect the local error; check that a local browser is installed. Do not post the printed full local URL: it may contain an access token. |
| CLI found but no node | Is it running and is the corresponding Graph process DLC enabled? A CLI installed on disk is not a running process. |
| Partial or degraded collector | Open its details and read the reason. Other healthy modules may still work. Restart only Graph if needed. |
| Missing Token information | Enable the intended session-capable module only if you consent. Verify compatible versions and source availability; unknown is not zero. |
| Native dependency/Node ABI mismatch | Check the vendor/version's official runtime requirements. Use an isolated compatible runtime or official install; don't globally downgrade other CLIs. |
| Package verification fails | Stop and obtain a clean matching package from the maintainer. Do not bypass the integrity check. |

For feedback, provide OS/architecture, package type, Graph/module and CLI versions, expected/actual behavior and a synthetic reproduction. Review any diagnostic export line by line; never share plaintext prompts, raw session files, account details, access tokens or private paths.

## 中文快速指引

1. 完整解压对应系统的已验证预览包；不要直接在压缩包里启动。
2. Windows 便携版双击 `Start-Portable-Easy.cmd`；Linux x64 核心包执行 `./Start-Easy-Linux.sh`；独立 Windows App 私有候选双击 `CLI-Graph.exe`；Linux 桌面候选先执行 `./Start-Desktop-Linux.sh --check`，启动用 `./Start-Desktop-Linux.sh`（Ubuntu 24.04 WSLg 实际图形渲染和退出已验收，真实 XFCE 托盘图标、注册、隐藏和宿主退出已验收，物理鼠标点击恢复仍待人工验证）。
3. 点击“开始使用”，只启动本地进程观察；默认不开启会话、历史保存或模型调用；在工作台明确选中工具并同意后才启用任务/用量模式，可随时切回基础。
4. 缺哪个工具，可打开“接入工具”，先了解版本和依赖再确认安装。Graph 扩展与厂商 CLI 是不同的东西。
5. 暂停监控可停止 Graph 自己的观察。退出托盘或停止 Graph 启动终端才真正停止服务；不要结束其他进程。
6. 卸载只针对本项目的解压目录、快捷方式和已确认不需要的本地 Graph 数据，不触碰厂商账户、会话或全局运行时。

如果遇到兼容性问题，按错误提示选择兼容运行环境，不降低整台电脑的 Node 版本；没有证据的任务或 Token 信息仍显示未知。

## Connection recovery and failed setup

Collector connections retry with backoff only while Graph is active; the external CLI tasks are never restarted or repeated. If the owned Graph service exits, explicitly request restart to return to a paused Welcome; no automatic model calls. A failed setup shows each available concrete Node/OS/architecture/disk check with manual recheck and official help. Rechecking may prepare metadata but cannot install without a new confirmation. Unknown compatibility does not authorise installation.
