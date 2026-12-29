# Getting started / 快速上手

## Download status

CLI Graph is a source preview. Public prebuilt installers or portable ZIP/tar packages are not available yet; check [Releases](https://github.com/csunichg/CLI-Graph/releases) for future downloads and see the [release status](../RELEASE-CANDIDATE.md). To try the basic read-only process observer today, [build from source](../SOURCE-BUILD.md) on Windows x64 or Linux x64 and use the matching launch command.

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

当前还没有公开安装包，请按[源码构建](../SOURCE-BUILD.md)运行基础版本。点击“开始使用”后，只观察本地进程；默认不读取会话、不保留历史、不调用模型。其他 CLI 可通过对应扩展接入。仅在会话功能可用且你明确同意时开启任务/Token 信息。关闭浏览器并不会停止 Graph 服务；请退出自己的启动终端或控制器。遇到错误时不要删厂商账户或全局运行环境，按可核验的兼容性说明排查。
