# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph 标志">

**在一张图上看清本机 AI 编程工具的运行情况。**

CLI Graph 是本地优先的可视化工作台，原生支持 Codex CLI，DSH / DeepSeek、Kimi Code、MiniMax Code 可分别作为可选扩展模块安装。

[English](README.md) · [安装与使用](docs/INSTALL.md) · [隐私说明](docs/PRIVACY.md) · [源码构建](SOURCE-BUILD.md) · [路线图](ROADMAP.md)

> **v0.5.3 源码预览版。** 本仓库提供 MIT 开源代码。Windows / Linux 已有独立桌面预览验收记录，197 项 Node、11 项 Linux 恢复和 14 项打包拒绝检查通过；见 [验收范围与限制](RELEASE-CANDIDATE.md)。暂未提供公开安装包；可按固定依赖的构建说明自行构建。

## 能做什么

- 自动发现正在运行的本地 CLI，在可横向滚动的图谱展示有证据的进程关系。
- 查看已记录的任务事件和编排器回执。进程有连线不等于 AI 正在传递任务，缺少证据时保持未知。
- 按工具、会话、可核验任务和时间窗口查看 Token 信息；不能测得的用量不会记为 0。在工作台选择任务/用量模式并逐个授权工具才进行会话元数据观察，返回基础模式会停止并清除内存中的相关结果。
- 缺失的 CLI 工具提供兼容性检查、官方安装帮助及主动重新检查；扩展模块独立安装、启用和卸载。
- 紧凑工作台：左侧功能栏、中央图谱、底部状态栏；筛选、证据、图例等按需展开。
- 暂停监控、查看和筛选脱敏诊断、按需开启本地历史及通知。

## 开始使用

请先参照 [源码构建](SOURCE-BUILD.md)。下列入口对应已构建的不同平台预览包，源码仓库不提供可执行安装包：

- **Windows x64 便携版**：双击 `Start-Portable-Easy.cmd`，内含该版本所需的 Node/.NET 运行时。浏览器界面保留。
- **Windows x64 框架版**：使用 `Start-Easy-Windows.cmd`，按包内说明准备兼容的 Node 和 .NET。
- **Linux x64**：在解压的核心包目录执行 `./Start-Easy-Linux.sh`，需兼容的 Node、本地库与浏览器。
- **Windows v0.5.3 独立桌面 App 私有候选**：在独立便携目录双击 `CLI-Graph.exe`，使用系统 WebView2 Runtime，无浏览器地址栏，首轮真实打包启动已验证。缺少 WebView2 时保留 Web 入口。
- **Linux v0.5.3 独立桌面 App 私有候选**：`./Start-Desktop-Linux.sh` 启动 GTK/WebKitGTK 窗口；需要兼容的本地图形环境，已通过真实 Ubuntu 24.04 WSLg 桌面渲染与五页切换、退出验收。保留 `./Start-Web-Linux.sh` 回退。

点击“开始使用”才开始默认进程观察。默认不读取本地会话、不会保存历史、不会调用模型。不是所有 CLI 都要安装。

更多说明： [安装与排查](docs/INSTALL.md)、[隐私与证据边界](docs/PRIVACY.md)。

## 当前限制

- 支持 Windows x64 和 Linux x64 的已验证预览路径；没有 macOS/ARM 兼容性承诺。
- Token 只来自实际可核验的记录，不等于厂商计费额度。会话模块的覆盖可能随 CLI 格式版本变化。
- 不从操作系统进程树推断语义任务。编排器有明确参与和回执才能显示真实的发送/返回事件。一项真实 Windows Kimi 小模型测试已返回合成结果，生命周期回执及本次隔离测试的 Token 观测与原始结构化记录相符；随后 Codex 测试超时、DSH Flash 命令失败，均没有确认模型结果或用量。另一次独立、限次的 MiniMax Flash 测试接收本地控制器转发的 Kimi 已验证合成结果，返回精确的预期转换结果，核验了实际 PID、五条任务回执和结构化用量记录。仅确认这条控制器显式参与的 Kimi→MiniMax 模型任务链，不推断厂商自行传递关系或全部 CLI 配对都兼容。
- 这不是自动调度器、模型网关或厂商的官方产品。默认纯本地工作；选择下载安装 CLI 或独立运行厂商模型时才涉及对应外部服务。

## 参与开发

参见 [构建说明](SOURCE-BUILD.md)、[贡献指南](CONTRIBUTING.md)、[第三方声明](THIRD_PARTY_NOTICES.md)。反馈问题请使用可公开的合成示例、版本信息和确认脱敏的诊断摘要，不要上传真实对话或日志。

项目发起与维护：**M3artyer**（csunichg）。开发协助：dot（OpenAI）。

新项目源码采用标准 [MIT 许可证](LICENSE)，版权署名为 2026 M3artyer。保留 Agent Speed（MIT）及其他依赖原始声明；旧测试包不再重新公开；正式二进制发行需独立构建与最终验收。
