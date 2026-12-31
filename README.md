# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph logo">

**See what your local AI coding tools are doing, in one graph.**

CLI Graph is a local-first, read-only-by-default workbench for observing coding CLI processes, task metadata, observed token usage and diagnostics.

[中文](README.zh-CN.md) · [macOS preview · Apple Silicon](https://github.com/csunichg/CLI-Graph/blob/feat/macos-support/docs/INSTALL.md#macos) · [Build from source](SOURCE-BUILD.md) · [Getting started](docs/INSTALL.md) · [Actions](https://github.com/csunichg/CLI-Graph/actions) · [Roadmap](ROADMAP.md) · [Extension development](docs/EXTENSION-DEVELOPMENT.md)

## Get started

**[Download v0.9.3-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.9.3-preview)** — portable desktop pre-release for Windows x64 and Linux x64.

| Platform | Full (offline modules) | Slim (modules on demand) | Launch after extraction |
|---|---|---|---|
| Windows x64 | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Windows-x64-v0.9.3-preview.zip) | [ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Windows-x64-slim-v0.9.3-preview.zip) | `CLI-Graph.exe` |
| Linux x64 | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Linux-x64-v0.9.3-preview.tar.gz) | [tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/CLI-Graph-Linux-x64-slim-v0.9.3-preview.tar.gz) | `./Start-Desktop-Linux.sh` |

Verify the archive against [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.9.3-preview/SHA256SUMS.txt). See [Getting started](docs/INSTALL.md) for runtime requirements and browser fallback. No AI account, API key or paid model call is needed to open the workbench. You can also [build from source](SOURCE-BUILD.md).

**v0.9.3-preview:** compact workbench, consistent page widths and number/date formats, and removal of decorative status indicators. Native collectors and DLCs are unchanged. This is a preview; see the Release for verification limits.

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

**v0.6.0 changes:** independent vendor selection, guided first use, official login help, full/slim packages, on-demand DLCs, receipt-confirmed task animation, accurate graph empty states and actionable task priority. DSH model connectivity and Codex request timeout remain unresolved.

The workbench does not schedule or call models in passive mode. It does not read session data or retain history by default. Missing token data remains unknown; process ancestry does not prove a task transfer. [Privacy and evidence boundaries](docs/PRIVACY.md).

## Development and reproducibility

Development source includes a clearly labelled offline demonstration from the welcome screen. Sample graph, task receipts and Token figures are synthetic; the demo does not start CLI tools, use real graph APIs or store sample events. The v0.9.3-preview packages include this demonstration. The development Diagnostics page also offers a local problem-report preview with a bounded allowlisted summary; no report is sent automatically. The Tools page also offers an explicit, read-only GitHub release check; it never downloads or installs an update. A compact EN/中文 control switches the welcome flow and web workbench interface; native operating-system dialogs and machine-readable export schemas are unchanged. Steady graph refreshes retain node/edge elements; [reproduce the synthetic browser benchmark](docs/GRAPH-PERFORMANCE.md). Development source also includes a separate Projects overview from explicit current-session workspace bindings; ambiguous sessions remain ungrouped. The development Tasks view also draws verified actor receipt relationships and opens the sequence-validated task trace; unconfirmed dispatches never create edges. A [synthetic task relationship screenshot](docs/images/offline-demo-task-relationships.png) illustrates the separate view. Selected verified traces can be replayed step by step without affecting live monitoring. Development graph filters include optional tool aggregation, confirmed-only subtree folding, focus mode and explicit scale/background pan; ordinary scrolling and default card size are unchanged. Development resource observation is scoped to verified target process identities; CPU is one-core normalized, memory is RSS / working set, with explicit coverage and unknowns. No provider-reported generation speed or context capacity is inferred. See [resource evidence](docs/RESOURCE-EVIDENCE.md).

<details><summary>Screenshot: offline demo (development source, synthetic data)</summary>

![Actual workbench running in offline demonstration mode with synthetic sample data](docs/images/offline-demo-en-preview.png)

</details>

Run `node scripts/verify-public.mjs` for the isolated model-free baseline. Follow [SOURCE-BUILD.md](SOURCE-BUILD.md) for native build and verification. The release commit passed [source verification](https://github.com/csunichg/CLI-Graph/actions/runs/52563897303) and [clean package verification](https://github.com/csunichg/CLI-Graph/actions/runs/52563897324) on GitHub Actions. The published packages were separately exercised on native Windows and Ubuntu 24.04 WSLg; see [validation scope](RELEASE-CANDIDATE.md) for the exact evidence and remaining limitations.

[Contributing](CONTRIBUTING.md) · [Security reports](SECURITY.md)

## License and credits

[MIT License](LICENSE), copyright 2026 M3artyer. Reuses Agent Speed (MIT) and selected dependencies with their [original notices](THIRD_PARTY_NOTICES.md). CLI Graph is not affiliated with or endorsed by the integrated vendors.

Project initiated and maintained by **M3artyer** (csunichg). Development assistance: dot (OpenAI).
