# Getting started / 快速上手

## Download status

Download the [v0.5.4-preview release](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview) for your platform, verify the archive against [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/SHA256SUMS.txt) and extract the entire package to a writable folder.

### Windows x64

1. Download [the portable ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Windows-x64-v0.5.4-preview.zip).
2. In PowerShell, run `Get-FileHash ./CLI-Graph-Windows-x64-v0.5.4-preview.zip -Algorithm SHA256` and compare the hash with SHA256SUMS.txt.
3. Extract the ZIP and double-click `CLI-Graph.exe` in the extracted package. Node and .NET runtimes are bundled; the native desktop uses the system Microsoft Edge WebView2 Runtime. If WebView2 is unavailable, use `Start-Portable-Easy.cmd` as the browser fallback or the official runtime instructions. npm/npx/Corepack are not bundled; ordinary local monitoring and included observation extensions do not require them.

### Linux x64

1. Download [the desktop tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz).
2. Run `sha256sum CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz` and compare the hash with SHA256SUMS.txt.
3. Extract the archive, enter `CLI-Graph-Linux-x64-v0.5.4-preview/`, and run `sha256sum -c SHA256SUMS.txt` to check its immutable files.
4. Run `./Start-Desktop-Linux.sh --check` for local preflight, then `./Start-Desktop-Linux.sh`. The native GUI needs Node 22+, Python 3, GTK3/WebKitGTK 4.1 and compatible system runtime libraries; the actual package was tested under Ubuntu 24.04 WSLg. If native display requirements are missing, use `./Start-Web-Linux.sh` as the browser fallback.

The release contains the exact tested candidate bytes, so the included Windows `PORTABLE-README.txt` and Linux `README-FIRST.txt` retain earlier private-candidate wording (including the Windows internal v0.5.3 header). The public release tag and published archive checksums identify this release. Do not modify or repackage the archive solely to change those labels.

These are preview packages, not fully verified on every supported OS/runtime combination. See [validation scope](../RELEASE-CANDIDATE.md) or [build from source](../SOURCE-BUILD.md) if preferred.

An AI account, API key or vendor CLI installation is not required to open the graph.

<a id="macos"></a>
## macOS · Apple Silicon

The macOS build is separate from the Windows and Linux preview release. Use an arm64 terminal on macOS 13 or later. Install Node.js 22+ separately. Source builds also require Xcode Command Line Tools.

**源码启动** 在本仓库根目录执行以下命令。若 `uname -m` 显示 `x86_64`，请在 Apple Silicon 上使用原生终端。

```sh
uname -m
node -v
xcode-select -p
bash Build-macOS.command
open ./CLI-Graph.app
```

**Actions 构建包** 在 [Actions](https://github.com/csunichg/CLI-Graph/actions/workflows/macos.yml) 选择可信分支和提交对应的成功运行，下载 `CLI-Graph-macOS-arm64`。解开外层压缩包，在含 ZIP 和校验文件的目录运行 `shasum -a 256 -c CLI-Graph-macOS-arm64-*.zip.sha256`。确认通过后解开内层 ZIP，保留整个文件夹。构建包仅临时签名，未公证。若系统拦截，建议从已核对的源码本地构建。

**建议位置** 将整个项目放在个人目录下的 `~/Developer/`，保留应用与同级文件。如果从「文稿」目录打开时出现启动超时，请将整个解压目录移到上述位置再试。

**运行与排错** 应用从 `/opt/homebrew/bin` 或 `/usr/local/bin` 查找 Node。若只在 nvm 等终端环境中安装了 Node，可在项目根目录用 `sh Start-Core-macOS.sh` 在浏览器启动，按 Ctrl+C 停止。不要分享包含令牌的本地地址。

The Mac app starts basic process monitoring on launch. Choose **用量 → 启用任务与用量 → Codex** to opt into session metadata. Third-party monitoring modules are unavailable. Use ⌘B for the browser, ⌘O to reopen the window and ⌘Q to stop monitoring. See [scope and verification](../SOURCE-BUILD.md#macos).

## Start observing on Windows and Linux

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

从[v0.5.4-preview 发行页](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview)下载对应平台的压缩包并核对 SHA256，完整解压。Windows 双击 `CLI-Graph.exe`；Linux 进入解压目录，先运行 `./Start-Desktop-Linux.sh --check`，再运行 `./Start-Desktop-Linux.sh`。为保留准确测试过的包字节，包内部分说明仍有旧版候选标签（Windows 内部 v0.5.3）；请以公开发行标签和校验值为准。也可按[源码构建](../SOURCE-BUILD.md)运行基础版本。点击“开始使用”后，只观察本地进程；默认不读取会话、不保留历史、不调用模型。其他 CLI 可通过对应扩展接入。仅在会话功能可用且你明确同意时开启任务/Token 信息。关闭浏览器并不会停止 Graph 服务；请退出自己的启动终端或控制器。遇到错误时不要删厂商账户或全局运行环境，按可核验的兼容性说明排查。
