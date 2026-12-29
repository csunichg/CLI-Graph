# Validation scope

CLI Graph's first public binary release is the [**v0.5.4-preview** portable desktop preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview). This page distinguishes exact-package tests, public reproducible checks and earlier engineering tests.

## Published v0.6.0-preview evidence

[Release v0.6.0-preview](https://github.com/csunichg/CLI-Graph/releases/tag/v0.6.0-preview) points to [`e81fdd4`](https://github.com/csunichg/CLI-Graph/commit/e81fdd491143e7285b43d08390bb3d66ce55d82b).

- [Source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52563897303) and [package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52563897324) passed, including 234 model-free JavaScript source and 12 Linux recovery checks.
- Four exact full/slim candidate packages passed native Windows and Ubuntu 24.04 WSLg desktop smoke tests with isolated environments. Physical Linux desktop/tray hosts and other distributions were not independently accepted.
- All 21 explicitly published assets were downloaded without authentication and matched the original byte sizes and SHA256 values, including four packages, twelve DLCs and five checksum lists. The published [SHA256SUMS.txt](https://github.com/csunichg/CLI-Graph/releases/download/v0.6.0-preview/SHA256SUMS.txt) identifies the twenty payloads and component inventories.
- The exact Linux slim core installed all six Linux process/session DLCs from the public release using its pinned download and validation paths. They remained disabled; no vendor executable or model was invoked. Windows' six asset bytes were verified; actual online Windows installation was not part of this check.
- These results verify distribution and model-free behavior, not real model connectivity, arbitrary vendor combinations, vendor subscription quotas or macOS.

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

## Post-release source validation — Windows DSH process visibility

[PR #2](https://github.com/csunichg/CLI-Graph/pull/2) corrects Windows process classification for DSH 0.3.0-rc.5. It was merged at [`c06f0f52`](https://github.com/csunichg/CLI-Graph/commit/c06f0f529e13c23bc4c34eab10ea5073ae63a462); the public v0.5.4-preview tag and archives above remain unchanged and do not include this fix.

- The exact PR source [`48a6697a`](https://github.com/csunichg/CLI-Graph/commit/48a6697ae6bee5862e98257c2b0f9aab7e172863) compiled on native Windows with zero errors and warnings. Native self-test and controlled Windows process smoke passed.
- One actual official DSH 0.3.0-rc.5 executable was invoked with `--profile headless --help`; it exited 0. In three paired complete process snapshots, the old classifier missed the exact owned PID, while the fixed classifier detected it in each snapshot.
- Both PR [source verification](https://github.com/csunichg/CLI-Graph/actions/runs/52486198053) and [package verification](https://github.com/csunichg/CLI-Graph/actions/runs/52486198076) passed. The merged source also passed [source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809240) and [package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809266).

These are model-free process-observation results, not a DSH model invocation, receipt or session-parser claim.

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
| Codex | Unresolved | One authorized low-effort attempt timed out at transport; no verified model result or usage |
| DSH Flash | Unresolved | One authorized attempt failed; no verified model result or usage |

The Kimi → MiniMax result verifies that one controller-mediated chain, not automatic vendor-to-vendor transfer or all combinations. Model connectivity failures are separate from passive process-observation checks.

The [official DSH headless documentation for 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.5/packages/bundle/headless/README.md#credentials) describes configuration and credentials as separate from the GUI account by default. The earlier failed attempt omitted the headless configuration patch (`--patch`); this is a possible cause, not a verified diagnosis or successful model call. Both subsequent Codex and DSH model retries remain paused before invocation. Further model tests need explicit bounded authorization and are not part of CI.

## Outstanding gates

- Actual Windows missing-WebView2 on a device without it, native OS notifications and manual Save As; Linux physical click-to-restore and more distro/device combinations.
- Broader provider compatibility and unresolved live model connectivity.
- No macOS or ARM support claim.

The [current published preview assets](https://github.com/csunichg/CLI-Graph/releases/tag/v0.6.0-preview) are exactly the reviewed archives, not the old private archives. See [Roadmap](ROADMAP.md) for follow-up.
