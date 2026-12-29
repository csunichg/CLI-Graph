# Roadmap

The MIT-licensed source preview has advanced to a [public v0.5.4-preview desktop release](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview). CLI Graph remains a local-first observer, not a model gateway or scheduler.

## Completed in v0.5.4-preview

- [x] Reproducible model-free checks and native builds on Windows x64 and Ubuntu x64 ([source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809)).
- [x] Clean binary build and packaging ([package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846)), dependency/license review, SHA256 verification and separate exact-package desktop tests.
- [x] Public Release assets and simplified download/quick-start instructions.

## Post-release source fixes

- [x] [PR #2](https://github.com/csunichg/CLI-Graph/pull/2): Windows DSH 0.3.0-rc.5 process discovery, with real model-free native verification and successful [source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809240) / [package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809266). Merged into `main`; the existing v0.5.4-preview archives remain unchanged.

## Current priorities

- [ ] Resolve the separate Codex request and DSH headless model failures in bounded, explicitly authorized live-model tests. Do not automatically retry or treat missing usage receipts as zero. These compatibility checks do not gate the vendor-independent core.
- [ ] Expand compatibility testing beyond the verified Windows and Ubuntu 24.04 WSLg preview environments.

## Next milestone: vendor-independent core and first-run experience

CLI Graph must be usable without Codex installed, an OpenAI account, an API key, or even a CLI installed. Codex remains a default bundled adapter, not a runtime/login prerequisite. This milestone is planned, not a claim about the existing preview binaries.

- [ ] **Core/adapter boundary.** Keep graph, task timeline, evidence, usage, logs, settings, extension management and onboarding in the core. Normalize each adapter's discovery/session/relationship/usage/health events through a versioned contract. Declare capabilities explicitly; missing capabilities remain unavailable, not zero or fabricated relationships. Vendor-specific install, discovery, parsing and official sign-in help belong behind adapter interfaces.
- [ ] **Independent selection and isolation.** Remove mandatory Codex selection from the collector and session planning paths; allow zero adapters and individual non-Codex adapters. Keep Codex bundled by default, allow disabling it, preserve existing opt-in settings, and never launch a vendor CLI simply because its adapter is present. Missing, disabled, incompatible or corrupt adapters must not stop the core or other adapters.
- [ ] **Optional DLC distribution.** Offer separate, versioned DLC assets through this project's GitHub Releases. Require explicit user download/install, verified provenance and pinned or authenticated hashes, platform/core compatibility, atomic installation, removal/rollback and offline import. Keep the existing offline bundled distribution path usable. Vendor CLI installers and account services must remain official vendor routes; never redistribute credentials or run arbitrary downloaded plugin code.
- [ ] **First-run guidance.** Start with a small skippable wizard: detect existing tools without launching model requests, select desired modules and offer missing-tool installation, guide official sign-in or API-key setup, and enter the workbench. Treat CLI installed, adapter enabled, login configured and monitoring active as separate states. Allow relaunching guidance from settings/extensions. Keep advanced details collapsed and monitoring explicitly opt-in.
- [ ] **Safe credentials.** Prefer official vendor-managed sign-in/configuration. Guide key-based setup via the official provider, using its supported credential mechanism only; do not add keys to CLI Graph's storage, logs, diagnostic exports, arguments or network requests. If secure setup is unsupported, offer official manual instructions instead. Any live model connectivity test requires explicit permission and a clear usage warning.
- [ ] **Acceptance.** Automated Windows and Linux fixture tests with no Codex binary, no OpenAI account and no vendor credentials: empty core/skip onboarding, DSH-only, Kimi-only and MiniMax-only selections, default bundled Codex, mixed adapters, disable/re-enable, adapter failure isolation, unknown usage, and safe offline startup. Verify through the actual desktop entry point, including fresh install and upgrade. Test bad hashes, incompatible packages, interrupted downloads and rollback, and ensure all model-free tests make no model requests. Live model tests are distinct and never required to open the workbench.

## Competitive quality roadmap

See [reference implementations and measurable acceptance priorities](docs/competitive-quality.md). Reuse audited, compatible upstream components where they improve the local-first cross-vendor workflow.

## Follow-up

- Verify additional Windows and Linux desktop environments, missing system runtime, native notifications/file chooser and tray restoration.
- Refine native parsers and optional module updates; expand supported vendors and architectures only after compatibility checks.
- Improve local diagnostics, resource efficiency and community contribution workflows.

The detailed historical v0.5.3 milestones and remaining gaps are in [validation scope](RELEASE-CANDIDATE.md) and the [archived roadmap](docs/archive/v0.5.3-roadmap.md). Automated tests must not use user sessions or invoke paid models.
