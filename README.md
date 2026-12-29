# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph logo">

**See what your local AI coding tools are doing, in one graph.**

CLI Graph is a local-first, read-only-by-default workbench for observing coding CLI processes, task metadata, observed token usage and diagnostics.

[中文](README.zh-CN.md) · [macOS setup · Apple Silicon](docs/INSTALL.md#macos) · [Build from source](SOURCE-BUILD.md) · [Getting started](docs/INSTALL.md) · [Actions](https://github.com/csunichg/CLI-Graph/actions) · [Roadmap](ROADMAP.md)

## Get started

**[Download v0.5.4-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview)** — portable desktop packages for Windows x64 and Linux x64.

| Platform | Download | Launch after extraction |
|---|---|---|
| Windows x64 | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Windows-x64-v0.5.4-preview.zip) | `CLI-Graph.exe` |
| Linux x64 | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz) | `./Start-Desktop-Linux.sh` |
| macOS 13+ · Apple Silicon | [Source and Actions builds](docs/INSTALL.md#macos) | Keep the folder intact and open `CLI-Graph.app` |

Verify the archive against [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/SHA256SUMS.txt). See [Getting started](docs/INSTALL.md) for runtime requirements and browser fallback. No AI account, API key or paid model call is needed for passive observation. You can also [build from source](SOURCE-BUILD.md).

### macOS quick start

From the repository root on Apple Silicon with Node.js 22+ and Xcode Command Line Tools installed, run

```sh
bash Build-macOS.command
open ./CLI-Graph.app
```

The Mac build observes local Codex processes by default. Task and usage metadata require consent. Third-party observation modules are unavailable on macOS. Closing the window keeps monitoring active. Quit with ⌘Q. Builds are ad hoc signed and require a separate Node.js installation. See [installation and troubleshooting](docs/INSTALL.md#macos).

## Features

- A compact, scrollable graph of local CLI processes and verified OS ancestry.
- Task lifecycle evidence from participating controllers; visible unknown states rather than guessed relationships.
- Optional, explicitly scoped session and token metadata, local history and diagnostic summaries.
- Built-in Codex process detection and independently installable DSH/DeepSeek, Kimi Code and MiniMax Code observation modules.
- Local setup help, pause/resume, and native desktop shells with browser fallback. Windows portable candidates use official installation guidance rather than bundling npm with known vulnerable dependencies.

## Compatibility

| Integration | Process detection | Session / token metadata |
|---|---|---|
| Codex CLI | Core | Optional |
| DSH / DeepSeek | Extension | Optional |
| Kimi Code | Extension | Optional |
| MiniMax Code | Extension | Optional |

The table describes implemented observation paths, not a guarantee that every CLI version or live model task works. The scoped real Kimi → MiniMax controller-mediated chain passed in private testing, while the Codex model attempt timed out and DSH failed. [Validation scope and limitations](RELEASE-CANDIDATE.md).

**Post-release source update:** [PR #2](https://github.com/csunichg/CLI-Graph/pull/2) fixes Windows process detection for DSH 0.3.0-rc.5. This model-free fix is verified on `main`, but is not included in the unchanged v0.5.4-preview downloads. It does not resolve the separate DSH model connectivity failure.

The workbench does not schedule or call models in passive mode. It does not read session data or retain history by default. Missing token data remains unknown; process ancestry does not prove a task transfer. [Privacy and evidence boundaries](docs/PRIVACY.md).

## Development and reproducibility

Run `node scripts/verify-public.mjs` for the isolated model-free baseline. Follow [SOURCE-BUILD.md](SOURCE-BUILD.md) for native build and verification. The release commit passed [source verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809) and [clean package verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846) on GitHub Actions. The published packages were separately exercised on native Windows and Ubuntu 24.04 WSLg; see [validation scope](RELEASE-CANDIDATE.md) for the exact evidence and remaining limitations.

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md)

## License and credits

[MIT License](LICENSE), copyright 2026 M3artyer. Reuses Agent Speed (MIT) and selected dependencies with their [original notices](THIRD_PARTY_NOTICES.md). CLI Graph is not affiliated with or endorsed by the integrated vendors.

Project initiated and maintained by **M3artyer** (csunichg). Development assistance: dot (OpenAI).
