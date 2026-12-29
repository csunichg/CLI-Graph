# Getting started / 快速上手

## Download status

Download the [v0.6.0-preview release](https://github.com/csunichg/CLI-Graph/releases/tag/v0.6.0-preview) for your platform, verify the archive against [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.6.0-preview/SHA256SUMS.txt) and extract the entire package to a writable folder.

The full package includes optional modules for offline installation. The slim package includes the same core and lets you download individual pinned modules from the release using the in-app extension controls; downloaded modules remain disabled until separately enabled.

### Windows x64

1. Download [the portable ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.6.0-preview/CLI-Graph-Windows-x64-v0.6.0-preview.zip).
2. In PowerShell, run `Get-FileHash ./CLI-Graph-Windows-x64-v0.6.0-preview.zip -Algorithm SHA256` and compare the hash with SHA256SUMS.txt.
3. Extract the ZIP and double-click `CLI-Graph.exe` in the extracted package. Node and .NET runtimes are bundled; the native desktop uses the system Microsoft Edge WebView2 Runtime. If WebView2 is unavailable, use `Start-Portable-Easy.cmd` as the browser fallback or the official runtime instructions. npm/npx/Corepack are not bundled; ordinary local monitoring and included observation extensions do not require them.

### Linux x64

1. Download [the desktop tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.6.0-preview/CLI-Graph-Linux-x64-v0.6.0-preview.tar.gz).
2. Run `sha256sum CLI-Graph-Linux-x64-v0.6.0-preview.tar.gz` and compare the hash with SHA256SUMS.txt.
3. Extract the archive, enter `CLI-Graph-Linux-x64-v0.6.0-preview/`, and run `sha256sum -c SHA256SUMS.txt` to check its immutable files.
4. Run `./Start-Desktop-Linux.sh --check` for local preflight, then `./Start-Desktop-Linux.sh`. The native GUI needs Node 22+, Python 3, GTK3/WebKitGTK 4.1 and compatible system runtime libraries; the actual package was tested under Ubuntu 24.04 WSLg. If native display requirements are missing, use `./Start-Web-Linux.sh` as the browser fallback.

The release contains the exact tested candidate bytes, so some internal readmes retain earlier candidate wording (including the Windows full package’s internal v0.5.3 header). The public release tag and published archive checksums identify this release. Do not modify or repackage the archive solely to change those labels.

These are preview packages, not fully verified on every supported OS/runtime combination. See [validation scope](../RELEASE-CANDIDATE.md) or [build from source](../SOURCE-BUILD.md) if preferred.

An AI account, API key or vendor CLI installation is not required to open the graph.

## Start observing

1. On the welcome screen select **Start**. Before this, observation is paused.
2. Run a supported vendor CLI outside Graph; its active process can then appear in the graph.
3. Codex detection is built in. To add DSH / DeepSeek, Kimi Code or MiniMax Code, enable a separately verified observation module when available. A Graph module and the vendor's CLI installation are different things.
4. In a session-capable build, select the desired tool and consent before enabling task/Token observation. Switching back to basic stops session observation and removes related in-memory records.
5. Use Pause to suspend the Graph collector; this does not stop the vendor CLI.

The basic source build monitors processes only. It does not require model calls or read existing sessions. Optional install assistance checks the tool and version before requesting confirmation; unknown compatibility does not authorize installation.

## Troubleshooting / 停止与排查

- **CLI found but no node:** is it running, and is the correct Graph module enabled? An installed CLI is not necessarily active.
- **No token information:** the basic build cannot read sessions. In a session-capable build, check your intended module and consent. Missing data is unknown, not zero.
- **Runtime mismatch:** use the documented compatible runtime rather than globally downgrading unrelated programs.
- **Browser closed but monitor still running:** exit the Graph launcher terminal with Ctrl+C or its own controller. The browser tab does not own the service.
- **Remove or update:** stop Graph, preserve any intentionally retained Graph data, and remove only its own extracted directory/shortcuts. Never delete a vendor home or shared runtime.
- **Reporting:** share OS, architecture, exact commit/module/CLI versions, and a synthetic reproducer. Never share raw sessions, prompts, tokens, full local dashboard URLs or credentials. See [privacy](PRIVACY.md) and [security reporting](../SECURITY.md).

For historical private native desktop/package paths, dependency tests and manual checks, see [archived installation notes](archive/v0.5.3-private-installation.md). Those paths are not current public downloads.

## 中文

从[v0.6.0-preview 发行页](https://github.com/csunichg/CLI-Graph/releases/tag/v0.6.0-preview)下载对应平台的压缩包并核对 SHA256，完整解压。完整版附带离线扩展；精简版可在应用内按需下载并校验扩展，安装后默认禁用。Windows 双击 `CLI-Graph.exe`；Linux 进入解压目录，先运行 `./Start-Desktop-Linux.sh --check`，再运行 `./Start-Desktop-Linux.sh`。为保留准确测试过的包字节，包内部分说明仍有旧版候选标签（Windows 内部 v0.5.3）；请以公开发行标签和校验值为准。也可按[源码构建](../SOURCE-BUILD.md)运行基础版本。点击“开始使用”后，只观察本地进程；默认不读取会话、不保留历史、不调用模型。其他 CLI 可通过对应扩展接入。仅在会话功能可用且你明确同意时开启任务/Token 信息。关闭浏览器并不会停止 Graph 服务；请退出自己的启动终端或控制器。遇到错误时不要删厂商账户或全局运行环境，按可核验的兼容性说明排查。

## Optional portable upgrade / recovery (development candidate)

Close CLI Graph before upgrading. Verify the new package's public SHA-256
checksum, extract it to a **different** folder, and open it normally. Keep the
old package untouched as a rollback. The simplest upgrade is to choose your
tools again on first use. Do not copy executable modules or the entire data
folder into a newer package.

If you want to retain only your old tool-selection preferences, the new
package supplies a bounded offline helper. Run the helper from the **new**
package, with absolute paths to the old and new core folders (for macOS
source-based packaging, use the folder that contains the graph and UI).
First preview:

```sh
node scripts/migrate-selection.mjs --from "/absolute/old/core" --to "/absolute/new/core"
```

When the preview is `ready_to_import`, repeat with `--apply`. On Windows,
use the new package's bundled `core/tools/node/node.exe` if no system Node
is available. The operation imports only the allowlisted adapter IDs, never
live monitoring or session consent, any installed CLI/DLC binaries,
credentials, logs, history, project hashes or aliases. It never overwrites
a destination selection (even an empty selection). The new workbench starts
paused and reports missing adapters; install separately if desired.
If the helper reports invalid preferences or unsupported filesystems, open
the new package and select tools again. No deletion or repair is performed.
The old folder is a rollback; quit the new app before opening the old one.
Remove the app's own desktop shortcut using its documented uninstaller, and
manually delete only the old portable directory after reviewing its local
data. None of these steps uninstalls a vendor CLI.

旧版升级：退出软件，把核对 SHA256 的新版解压到另一个文件夹。
旧版保留用于回退。直接在新版重新选择工具最简单；上述可选迁移
命令只保留上次选择的工具，不包含账号、密钥、历史、日志或任何
会话读取授权。新版打开仍暂停，已有设置绝不覆盖。
