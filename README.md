# CLI Graph

<img src="ui/logo.svg" width="72" alt="CLI Graph logo">

**See what your local AI coding tools are doing, in one graph.**

CLI Graph is a local-first workbench for observing AI CLI processes, task evidence, usage and diagnostics. Codex is built into the core; DSH/DeepSeek, Kimi Code and MiniMax Code are optional, independently verified modules. No model invocation is needed for ordinary observation.

[中文介绍](README.zh-CN.md) · [Install and get started](docs/INSTALL.md) · [Privacy](docs/PRIVACY.md) · [Source build](SOURCE-BUILD.md) · [Roadmap](ROADMAP.md)

> **v0.5.3 source preview.** This repository contains MIT-licensed source. Verified Windows and Linux desktop previews are described in [the acceptance notes](RELEASE-CANDIDATE.md). 197 Node tests, 11 Linux recovery tests and 14 packaging rejection checks passed. Public binary downloads are not yet available; build from source using the pinned dependencies.

## What you can do

- Discover supported local CLI processes and filter them by tool. View confirmed operating-system process relationships on an adaptive, scrollable graph.
- Follow recorded task lifecycle metadata and participating orchestrator receipts, without treating every process edge as a task dispatch.
- Inspect observed Token usage, known/unknown totals, time windows, and local diagnostic summaries. Session-derived information requires explicit opt-in.
- Switch in the workbench between basic process observation and explicitly scoped task/Token metadata. No vendor is preselected; switching back stops session collectors and clears their in-memory observations.
- Add or remove optional observation modules separately. The welcome workflow detects CLI launchers, offers official installation help and asks before any isolated installation.
- Keep the graph central with a compact IDE-style activity rail, optional evidence panels, collapsed advanced controls and a bottom status bar.
- Pause observation, optionally use local history, and opt into scoped notifications.

## Quick start

Start with the [source build guide](SOURCE-BUILD.md). The following entry points describe the platform-specific built packages; the source repository does not include executable installers.

| Platform | Current browser entry | Prerequisites |
|---|---|---|
| Windows x64 portable | Extract the archive; double-click `Start-Portable-Easy.cmd` | Compatible Windows x64, local browser; Node/.NET runtimes are bundled in the portable variant |
| Windows x64 framework package | `Start-Easy-Windows.cmd` | Compatible Node and .NET 10 x64 runtime; desktop tray also needs .NET Desktop Runtime |
| Linux x64 | `./Start-Easy-Linux.sh` in the extracted core directory | Compatible Node and native library ABI; local browser. See package-specific requirements |
| Windows native desktop candidate v0.5.3 | `CLI-Graph.exe` in the independent portable desktop folder | System Microsoft Edge WebView2 Runtime; native launch, missing-runtime simulation, export guard and explicit service recovery tested |
| Linux native desktop candidate v0.5.3 | `./Start-Desktop-Linux.sh` | Compatible GTK3/WebKitGTK 4.1, Python 3, Node 22+, graphical desktop; WSLg native GUI passed; actual XFCE SNI icon/registration/hide/host-loss passed; physical click restore unverified |

Click **Start** when ready. The consumer welcome starts with observation paused; default session/history collection is off. Existing CLIs and credentials are not changed. You do not have to install every tool.

The Windows native wrapper uses WinForms and WebView2 without a separate browser address bar. Linux uses GTK/WebKitGTK; closing its native window normally stops the owned Graph service. Optional explicit `--tray` mode keeps only the same own Graph running after welcome consent and compatible tray-host registration. Both retain their Web fallback. Public binary downloads will follow separately after a fresh build and artifact-specific verification.

The full [installation guide](docs/INSTALL.md) explains process vs session modules, optional launch modes and how to stop or remove an isolated preview.

## Support and evidence

| Tool | Process discovery | Optional local session / Token data |
|---|---|---|
| Codex CLI | Built-in | Separate session-capable core |
| DSH CLI | Optional DLC | Separate native companion |
| Kimi Code | Optional DLC | Separate native companion |
| MiniMax Code | Optional DLC | Separate native companion |

The packaged parsers have passed controlled public-fixture testing on Windows and Linux. Coverage depends on the actual CLI version, available data and explicitly enabled modules. Results may be partial. No unknown usage is turned into zero; no parent PID, workspace, or temporal coincidence proves task delegation. Explicit command receipts demonstrate a participating controller's reported lifecycle, not an independently attested vendor model result. A narrowly authorized real Windows Kimi model task passed, with the participating controller receipts and Token observation matching the newly isolated test record. The following Codex attempt timed out, and one additional DSH Flash attempt exited with failure; neither produced a verified model result or observed usage. A separate one-attempt MiniMax Flash test consumed the previously verified Kimi synthetic result forwarded by the local controller and returned the exact expected transformed output. The actual worker PID, five authenticated lifecycle receipts and result integrity were verified; identical duplicate vendor usage reports were counted once. This confirms one explicitly controller-mediated Kimi→MiniMax chain, not automatic vendor-to-vendor handoff inference or universal provider compatibility.

CLI Graph is **not** a model gateway, task scheduler, vendor quota meter or an official vendor product. It does not intercept prompts or issue model requests in passive mode. Optional CLI download/install and an independently invoked model may use the network; the graph itself is served on local loopback. See [Privacy](docs/PRIVACY.md).

## Development

Source requires a pinned Agent Speed revision and reviewed patches, local Node and native toolchains. Follow [SOURCE-BUILD.md](SOURCE-BUILD.md); automated tests must use isolated HOME/public fixtures, and must not invoke models. Do not copy live session logs into the source tree. The [contribution guide](CONTRIBUTING.md) covers reproducibility and safe bug reports.

## License and credits

Project initiated and maintained by **M3artyer** (csunichg). Development assistance: dot (OpenAI).

CLI Graph's new source is licensed under the [MIT License](LICENSE), copyright 2026 M3artyer. The project reuses Agent Speed (MIT) and selected dependencies; their notices and original rights are retained in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Private pre-license builds remain unchanged; binary distribution requires separate artifact-specific verification.

Tool and vendor names identify independently developed integrations. CLI Graph is not affiliated with, sponsored by, or endorsed by the named vendors.
