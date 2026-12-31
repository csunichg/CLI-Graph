# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph 标志">

**在一张图上看清本机 AI 编程工具的运行情况。**

CLI Graph 是本地优先、默认只读的可视化工作台，展示 CLI 进程、有证据的任务事件、Token 用量及诊断信息。

[English](README.md) · [macOS 预览版 · Apple Silicon](https://github.com/csunichg/CLI-Graph/blob/feat/macos-support/docs/INSTALL.md#macos) · [源码构建](SOURCE-BUILD.md) · [快速上手](docs/INSTALL.md) · [自动测试](https://github.com/csunichg/CLI-Graph/actions) · [路线图](ROADMAP.md) · [扩展开发](docs/EXTENSION-DEVELOPMENT.md)

## 开始使用

**[下载 v0.9.3-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.9.3-preview)**，Windows x64 与 Linux x64 便携桌面预发行版。

| 平台 | 完整版（离线扩展齐全） | 精简版（按需下载扩展） | 解压后启动 |
|---|---|---|---|
| Windows x64 | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Windows-x64-v0.9.3-preview.zip) | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Windows-x64-slim-v0.9.3-preview.zip) | 双击 `CLI-Graph.exe` |
| Linux x64 | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Linux-x64-v0.9.3-preview.tar.gz) | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Linux-x64-slim-v0.9.3-preview.tar.gz) | `./Start-Desktop-Linux.sh` |

对照 [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/SHA256SUMS.txt) 校验压缩包。运行环境与浏览器回退见[快速上手](docs/INSTALL.md)。无需 AI 账户、API Key 或付费调用即可打开工作台；也可自行[源码构建](SOURCE-BUILD.md)。

Windows 便携包不捆绑 npm/npx/Corepack；工具安装提供官方指引，不影响本地监控和 DLC。

**v0.9.3-preview：** 精简工作台、统一页面宽度与数字/日期格式、删除装饰性状态标记。原生采集器与 DLC 不变。仍为预发行版；具体实测范围见 Release。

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

**v0.6.0 更新：** 厂商独立选择、首次引导、安全官方登录指引、双平台完整版/精简版、按需 DLC、经回执确认的任务动画、准确的图谱空白提示及待处理任务优先展示。DSH 模型连接与 Codex 请求超时仍待独立验证。

默认不读取本地会话、不保留历史、不调度或调用模型。缺失的 Token 信息仍为未知；进程关系并不等于任务传输。[隐私与证据边界](docs/PRIVACY.md)

## 参与开发

开发源码已加入欢迎页的离线演示入口。示例进程、任务回执和 Token 均为模拟数据，不启动 CLI、不访问真实图谱 API，也不保存模拟事件；v0.9.3-preview 已包含该演示。 开发版诊断页也提供脱敏问题报告预览，只导出有限的状态与诊断次数，不会自动发送。工具页可手动检查官方 GitHub 发行信息，不会自动下载或安装更新。欢迎页和工作台提供 EN/中文切换；原生系统对话框、结构化导出格式保持不变。图谱稳态刷新改为就地更新，可[复现模拟节点浏览器性能测试](docs/GRAPH-PERFORMANCE.md)。开发版新增独立项目概览，仅依据明确的会话当前工作区归组，歧义会话保留未分组。任务页增加核对过发送及接收的角色关系图和序列核验回执链，未核实的发送不绘制边。[模拟任务关系图截图](docs/images/offline-demo-task-relationships.png) 展示独立视图，已核实的回执链可逐步回看，不影响实时监控。开发版图谱筛选新增按工具概览、已确认子树折叠、专注模式及显式比例/空白拖动，默认仍为自适应和原生横向滚动。开发版增加已核实进程身份的 CPU / RSS 或工作集观测及采样覆盖，未知不计零，不推断生成速率与上下文容量。参见[资源证据与限制](docs/RESOURCE-EVIDENCE.md)。

<details><summary>查看开发版离线演示截图（模拟数据）</summary>

![实际运行的工作台离线演示界面，数据为模拟示例](docs/images/offline-demo-preview.png)

</details>

在源码目录运行 `node scripts/verify-public.mjs` 可开启隔离环境中的基础验证。[源码构建](SOURCE-BUILD.md)包含固定上游版本及双平台原生验证命令。本次发行对应提交的[源码自动验证](https://github.com/csunichg/CLI-Graph/actions/runs/52563897303)与[全新打包自动验证](https://github.com/csunichg/CLI-Graph/actions/runs/52563897324)均通过。实际公开包也分别在 Windows 与 Ubuntu 24.04 WSLg 完成独立桌面测试；具体验收范围与限制见[验证记录](RELEASE-CANDIDATE.md)。

[贡献指南](CONTRIBUTING.md) · [漏洞报告](SECURITY.md)

## 开源许可

采用 [MIT 许可证](LICENSE)，版权署名 2026 M3artyer。复用 Agent Speed（MIT）及部分依赖；保留[第三方原始许可与声明](THIRD_PARTY_NOTICES.md)。项目与所列工具厂商没有官方隶属或背书关系。

项目发起与维护：**M3artyer**（csunichg）。开发协助：dot（OpenAI）。
