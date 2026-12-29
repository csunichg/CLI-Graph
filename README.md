# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph logo">

**See what your local AI coding tools are doing, in one graph.**

CLI Graph is a local-first, read-only-by-default workbench for observing coding CLI processes, task metadata, observed token usage and diagnostics.

[中文](README.zh-CN.md) · [Build from source](SOURCE-BUILD.md) · [Getting started](docs/INSTALL.md) · [Actions](https://github.com/csunichg/CLI-Graph/actions) · [Roadmap](ROADMAP.md)

## Get started

**Source preview — no public installer is available yet.** Check [Releases](https://github.com/csunichg/CLI-Graph/releases) for future downloads. On Windows x64 and Linux x64, build the process-only workbench using the [short source-build guide](SOURCE-BUILD.md). You do not need an AI account, API key, or paid model call to run this build or its baseline tests.

Packaged desktop editions are planned; earlier private device tests are not publicly downloadable release artifacts.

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

The workbench does not schedule or call models in passive mode. It does not read session data or retain history by default. Missing token data remains unknown; process ancestry does not prove a task transfer. [Privacy and evidence boundaries](docs/PRIVACY.md).

## Development and reproducibility

Run `node scripts/verify-public.mjs` for the isolated model-free baseline. Follow [SOURCE-BUILD.md](SOURCE-BUILD.md) for native build and verification. The public [Actions page](https://github.com/csunichg/CLI-Graph/actions) provides independently inspectable workflow results when runs are available. Historical engineering acceptance is described separately; it is not an assertion that a fresh CI build or public installer passed.

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md)

## License and credits

[MIT License](LICENSE), copyright 2026 M3artyer. Reuses Agent Speed (MIT) and selected dependencies with their [original notices](THIRD_PARTY_NOTICES.md). CLI Graph is not affiliated with or endorsed by the integrated vendors.

Project initiated and maintained by **M3artyer** (csunichg). Development assistance: dot (OpenAI).
