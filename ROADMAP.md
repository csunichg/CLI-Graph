# Roadmap and release gates

CLI Graph starts with a lightweight read-only observer, then adds independently verified modules and opt-in metadata features. It is not a scheduler or a model gateway.

## Verified v0.5.3 desktop RC2 baseline

- The accepted v0.5.1 compact workbench remains, now integrated with native Windows and Linux desktop shells. Windows packaged WinForms/WebView2 startup, welcome consent, navigation, tray, simulated missing-runtime handling, export guard, explicit paused recovery and owned shutdown passed. Actual Ubuntu 24.04 WSLg GTK/WebKit window rendering, all five views and owned shutdown passed.
- Codex process core and optional DSH/Kimi/MiniMax process and physically separate native session companions on Windows/Linux x64. Per-tool explicit consent enables task/Token mode; return to basic stops session observation and clears its associated in-memory records. Scope/isolation, collector recovery and degraded/partial state verified.
- Controlled public fixtures, structured task events, scoped receipts, observed partial Token statistics, bounded optional local history, filtered diagnostics and scoped notifications. No process-parent heuristic is semantic delegation.
- Consumer welcome, provider detection/help, individual compatibility checks and user-confirmed isolated CLI install workflow. Earlier Linux official isolated install/version checks passed; do not infer equivalent Windows vendor-package installation coverage.
- Merged RC2 engineering verification: 196/196 Node tests, 11/11 Linux recovery tests and seven actual browser suites. See [RELEASE-CANDIDATE.md](RELEASE-CANDIDATE.md) for scope and limits. Subsequent source audit: legacy Windows session readers now require explicit opt-in; 197/197 Node tests and 11/11 Linux recovery tests passed.

## Outstanding gates and follow-up work

- [x] Verify one real, explicitly controller-mediated cross-CLI model chain: a Kimi Flash synthetic task returned a verified result and structured usage; a separately authorized one-attempt MiniMax Flash task consumed that exact forwarded result and returned the expected transformation, with actual PID, five authenticated receipts and duplicate-safe vendor usage records.
- [ ] Broader provider-specific compatibility: Codex timed out and DSH Flash failed without confirmed results/usage. These are distinct unresolved cases; no auto retry or generalized vendor compatibility claim. Further model calls require appropriate bounded authorization.
- [ ] Confirm Windows actual missing-WebView2 on a device lacking the runtime, actual OS notifications and manual Save As interaction. Verify physical click-to-restore on a Linux desktop. RC3 stock XFCE SNI icon rendering, consent-gated registration, hide, and actual host-loss shutdown passed in WSLg; private D-Bus activation and menu/recovery protocol coverage passed. Validate additional device/distribution combinations before claiming support; Linux ABI floors remain explicit.
- [ ] Reproduce source build and exact clean final packaging from a fresh environment. Separate source publication from artifact-specific binary release; verify dependency obligations, final artifact manifests, notices and compatibility gates before distributing any binary.
- [x] Select standard MIT for new project source, copyright 2026 M3artyer, preserving upstream notices.
- [ ] Configure private vulnerability reporting and verify the public source repository and version tag. Newly generated MIT package metadata must be rebuilt with trusted indexes, never patched into installed private packages. Binary releases require separate clean builds and verification.

Future candidates may improve provider protocol adapters, local history, notification scope, resource efficiency and community contributions. macOS/ARM support and new vendors require separate compatibility work. Automated CI must not invoke paid models or use user data.
