# Validation scope

CLI Graph's first public binary release is the [**v0.5.4-preview** portable desktop preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview). This page distinguishes exact-package tests, public reproducible checks and earlier engineering tests.

## Published v0.5.4-preview evidence

Release tag `v0.5.4-preview` points to [`7292b7bc`](https://github.com/csunichg/CLI-Graph/commit/7292b7bcade02b445df75633e3c07cda4f094d50).

| Asset | SHA256 |
|---|---|
| [Windows x64 ZIP](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Windows-x64-v0.5.4-preview.zip) | `a55d9c325bed8aa69b625c67130c46c437fbe80578107843c04006b3836f9e21` |
| [Linux x64 tar.gz](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/CLI-Graph-Linux-x64-v0.5.4-preview.tar.gz) | `f898a32ccce5f5c2aaff22e07bca98918b2422e9b9e1f73dc06ae06c44e90a15` |
| [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.5.4-preview/SHA256SUMS.txt) | `5f75a565f0d3ceed9828127b025439619f9c9ae6907970a765d70d7b55804cd1` |

- [Public source verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809) and [clean package verification](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846) succeeded on the tagged commit.
- Windows: the exact released portable package passed separate native Windows desktop testing.
- Linux: the exact released package passed GTK/WebKit desktop testing under Ubuntu 24.04 WSLg, including Welcome, Start, graph rendering, all five views and owned-service shutdown.
- CI's Windows packaging runner is build-only; native desktop acceptance is separate. These checks are model-free and do not establish every device, distribution or live model task's compatibility.

## Historical engineering results (v0.5.3)

The source-preview audit reported 197 Node tests, 11 Linux recovery tests and 14 packaging rejection checks passing after a privacy-default fix. Earlier Windows and Linux candidates exercised native startup, welcome consent, five views, pause/recovery and scoped synthetic session data; the Linux GUI device was Ubuntu 24.04 WSLg. The Linux XFCE tray also rendered its icon and stopped the owned Graph when the host exited.

These are reports about specific earlier source/device inputs, not CI results for every current commit or assurance that new binaries are identical. See the [archived detailed acceptance record](docs/archive/v0.5.3-acceptance.md).

## Independent reproduction

Use [SOURCE-BUILD.md](SOURCE-BUILD.md) to reproduce the baseline model-free tests on a fresh checkout. Consult [GitHub Actions](https://github.com/csunichg/CLI-Graph/actions) for actual public runs, with commit and platform. The exact successful release runs are linked above. Report failures and unsupported paths rather than treating fixture checks as live model validation.

## Provider-specific live model evidence

| Vendor / path | Historical result | Scope |
|---|---|---|
| Kimi Flash | Passed | Verified synthetic result; structured usage and receipts |
| MiniMax Flash | Passed | Consumed the exact Kimi result explicitly forwarded by a local controller; verified result, actual PID and lifecycle receipts |
| Codex | Unresolved | One authorized low-effort attempt timed out; no verified model result or usage |
| DSH Flash | Unresolved | One authorized attempt failed; no verified model result or usage |

The Kimi → MiniMax result verifies that one controller-mediated chain, not automatic vendor-to-vendor transfer or all combinations. Model connectivity failures are separate from passive process-observation checks. Further model tests need explicit bounded authorization and are not part of CI.

## Outstanding gates

- Actual Windows missing-WebView2 on a device without it, native OS notifications and manual Save As; Linux physical click-to-restore and more distro/device combinations.
- Broader provider compatibility and unresolved live model connectivity.
- No macOS or ARM support claim.

The [published preview assets](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview) are fresh reviewed archives, not the old private archives. See [Roadmap](ROADMAP.md) for follow-up.
