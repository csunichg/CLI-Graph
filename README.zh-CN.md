# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph 标志">

**在一张图上看清本机 AI 编程工具的运行情况。**

CLI Graph 是本地优先、默认只读的可视化工作台，展示 CLI 进程、有证据的任务事件、Token 用量及诊断信息。

[English](README.md) · [macOS 版安装与启动 · Apple Silicon](docs/INSTALL.md#macos) · [源码构建](SOURCE-BUILD.md) · [快速上手](docs/INSTALL.md) · [自动测试](https://github.com/csunichg/CLI-Graph/actions) · [路线图](ROADMAP.md)

## 开始使用

**[下载 v0.5.4-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview)**，现已提供 Windows x64 与 Linux x64 便携桌面预览包。

| 平台 | 下载 | 解压后启动 |
|---|---|---|
| Windows x64 | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Windows-x64-v0.5.4-preview.zip) | 双击 `CLI-Graph.exe` |
| Linux x64 | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz) | `./Start-Desktop-Linux.sh` |
| macOS 13+ · Apple Silicon | [源码与 Actions 构建包](docs/INSTALL.md#macos) | 保留完整目录，双击 `CLI-Graph.app` |

请先对照 [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/SHA256SUMS.txt) 校验压缩包。运行环境与浏览器回退见[快速上手](docs/INSTALL.md)。默认观察不需要 AI 账户、API Key 或付费模型调用，也可自行[源码构建](SOURCE-BUILD.md)。

Windows 便携包不捆绑存在已知依赖风险的 npm/npx/Corepack；工具安装提供官方指引，不影响本地监控和 DLC。

### macOS 快速启动

在项目根目录执行以下命令。需要 Apple Silicon、Node.js 22+ 和 Xcode 命令行工具。

```sh
bash Build-macOS.command
open ./CLI-Graph.app
```

Mac 版默认观察本机 Codex 进程。任务与用量需单独授权，暂不支持第三方监控模块。关闭窗口后监控继续运行，按 ⌘Q 完全退出。构建包未公证，不含 Node.js。详见[安装与排错](docs/INSTALL.md#macos)。

## 主要功能

- 紧凑、可横向滚动的本机 CLI 进程关系图。
- 只展示有证据的任务事件与传递关系；没有证据就保留未知状态。
- 按需授权会话及 Token 元数据、可选本地历史、脱敏诊断。
- 原生支持 Codex 进程观察，DSH / DeepSeek、Kimi Code、MiniMax Code 作为独立扩展。
- 本地安装帮助、暂停和恢复、独立桌面窗口及浏览器回退。

## 兼容性范围

| 工具 | 进程观察 | 会话及 Token 元数据 |
|---|---|---|
| Codex CLI | 核心内置 | 可选 |
| DSH / DeepSeek | 扩展 | 可选 |
| Kimi Code | 扩展 | 可选 |
| MiniMax Code | 扩展 | 可选 |

表格表示已实现的观察方式，不代表所有 CLI 版本与真实模型任务都兼容。历史私有测试中，控制器显式参与的 Kimi → MiniMax 真实任务链通过；Codex 模型调用超时、DSH 调用失败，仍待解决。详见[验收范围与限制](RELEASE-CANDIDATE.md)。

**发行后的源码更新：** [PR #2](https://github.com/csunichg/CLI-Graph/pull/2) 已修复 Windows 下 DSH 0.3.0-rc.5 的进程识别问题，且在 `main` 完成不调用模型的验证。当前 v0.5.4-preview 下载包未替换，不包含此修复；DSH 模型连接失败仍是独立待解决问题。

默认不读取本地会话、不保留历史、不调度或调用模型。缺失的 Token 信息仍为未知；进程关系并不等于任务传输。[隐私与证据边界](docs/PRIVACY.md)

## 参与开发

在源码目录运行 `node scripts/verify-public.mjs` 可开启隔离环境中的基础验证。[源码构建](SOURCE-BUILD.md)包含固定上游版本及双平台原生验证命令。本次发行对应提交的[源码自动验证](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809)与[全新打包自动验证](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846)均通过。实际公开包也分别在 Windows 与 Ubuntu 24.04 WSLg 完成独立桌面测试；具体验收范围与限制见[验证记录](RELEASE-CANDIDATE.md)。

[贡献指南](CONTRIBUTING.md) · [漏洞报告](SECURITY.md)

## 开源许可

采用 [MIT 许可证](LICENSE)，版权署名 2026 M3artyer。复用 Agent Speed（MIT）及部分依赖；保留[第三方原始许可与声明](THIRD_PARTY_NOTICES.md)。项目与所列工具厂商没有官方隶属或背书关系。

项目发起与维护：**M3artyer**（csunichg）。开发协助：dot（OpenAI）。
