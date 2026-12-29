# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph 标志">

**在一张图上看清本机 AI 编程工具的运行情况。**

CLI Graph 是本地优先、默认只读的可视化工作台，展示 CLI 进程、有证据的任务事件、Token 用量及诊断信息。

[English](README.md) · [源码构建](SOURCE-BUILD.md) · [快速上手](docs/INSTALL.md) · [自动测试](https://github.com/csunichg/CLI-Graph/actions) · [路线图](ROADMAP.md)

## 开始使用

**当前是源码预览版，尚无公开安装包。** 后续下载请查看 [Releases](https://github.com/csunichg/CLI-Graph/releases)。 Windows x64 和 Linux x64 用户可按[简明构建说明](SOURCE-BUILD.md)运行基础进程观察工作台。构建和基础测试不需要 AI 账户、API Key 或付费模型调用。

独立桌面发行包仍待发布；过去私有候选包的实机测试不等于公开发行包验收。Windows 便携候选包不捆绑存在已知依赖风险的 npm/npx/Corepack；工具安装提供官方指引，不影响本地监控和 DLC。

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

默认不读取本地会话、不保留历史、不调度或调用模型。缺失的 Token 信息仍为未知；进程关系并不等于任务传输。[隐私与证据边界](docs/PRIVACY.md)

## 参与开发

在源码目录运行 `node scripts/verify-public.mjs` 可开启隔离环境中的基础验证。[源码构建](SOURCE-BUILD.md)包含固定上游版本及双平台原生验证命令。如有公开 CI 运行记录，可从 [GitHub Actions](https://github.com/csunichg/CLI-Graph/actions) 独立检查。历史验收单独记录，不等同于当前 CI 或公开安装包测试已通过。

[贡献指南](CONTRIBUTING.md) · [漏洞报告](SECURITY.md)

## 开源许可

采用 [MIT 许可证](LICENSE)，版权署名 2026 M3artyer。复用 Agent Speed（MIT）及部分依赖；保留[第三方原始许可与声明](THIRD_PARTY_NOTICES.md)。项目与所列工具厂商没有官方隶属或背书关系。

项目发起与维护：**M3artyer**（csunichg）。开发协助：dot（OpenAI）。
