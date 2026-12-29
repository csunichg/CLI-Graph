# Validation scope

CLI Graph is currently a public **source preview**, not a public binary release. This page distinguishes implemented features, earlier private engineering tests, and independently reproducible current checks.

## Historical engineering results (v0.5.3)

The source-preview audit reported 197 Node tests, 11 Linux recovery tests and 14 packaging rejection checks passing after a privacy-default fix. Earlier Windows and Linux candidates exercised native startup, welcome consent, five views, pause/recovery and scoped synthetic session data; the Linux GUI device was Ubuntu 24.04 WSLg. The Linux XFCE tray also rendered its icon and stopped the owned Graph when the host exited.

These are reports about specific earlier source/device inputs, not CI results for every current commit or assurance that new binaries are identical. See the [archived detailed acceptance record](docs/archive/v0.5.3-acceptance.md).

## Independent reproduction

Use [SOURCE-BUILD.md](SOURCE-BUILD.md) to reproduce the baseline model-free tests on a fresh checkout. Consult [GitHub Actions](https://github.com/csunichg/CLI-Graph/actions) for actual public runs when available, with commit and platform. Report failures and unsupported paths rather than treating fixture checks as live model validation.

## Provider-specific live model evidence

| Vendor / path | Historical result | Scope |
|---|---|---|
| Kimi Flash | Passed | Verified synthetic result; structured usage and receipts |
| MiniMax Flash | Passed | Consumed the exact Kimi result explicitly forwarded by a local controller; verified result, actual PID and lifecycle receipts |
| Codex | Unresolved | One authorized low-effort attempt timed out; no verified model result or usage |
| DSH Flash | Unresolved | One authorized attempt failed; no verified model result or usage |

The Kimi → MiniMax result verifies that one controller-mediated chain, not automatic vendor-to-vendor transfer or all combinations. Model connectivity failures are separate from passive process-observation checks. Further model tests need explicit bounded authorization and are not part of CI.

## Outstanding gates

- Clean source builds and publicly inspectable CI results.
- Fresh reviewed Windows / Linux binary packages, dependency/license checks, archive hashes, tests on the exact artifacts and public release.
- Actual Windows missing-WebView2 on a device without it, native OS notifications and manual Save As; Linux physical click-to-restore and more distro/device combinations.
- Broader provider compatibility and unresolved live model connectivity.
- No macOS or ARM support claim.

No public installation package is available yet. The old private archives are not release assets. See [Roadmap](ROADMAP.md).
