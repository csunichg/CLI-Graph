# Roadmap

The MIT-licensed source preview has advanced to a [public v0.6.0-preview desktop release](https://github.com/csunichg/CLI-Graph/releases/tag/v0.6.0-preview). CLI Graph remains a local-first observer, not a model gateway or scheduler.

## Completed in v0.5.4-preview

- [x] Reproducible model-free checks and native builds on Windows x64 and Ubuntu x64 ([source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809)).
- [x] Clean binary build and packaging ([package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846)), dependency/license review, SHA256 verification and separate exact-package desktop tests.
- [x] Public Release assets and simplified download/quick-start instructions.

## Post-release source fixes

- [x] [PR #2](https://github.com/csunichg/CLI-Graph/pull/2): Windows DSH 0.3.0-rc.5 process discovery, with real model-free native verification and successful [source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809240) / [package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809266). Merged into `main`; the existing v0.5.4-preview archives remain unchanged.

## Completed in v0.6.0-preview

The following work is included in v0.6.0-preview. The older v0.5.4-preview downloads remain unchanged.

- [x] [PR #3](https://github.com/csunichg/CLI-Graph/pull/3) — vendor-independent and empty core selection.
- [x] [PR #4](https://github.com/csunichg/CLI-Graph/pull/4) / [#5](https://github.com/csunichg/CLI-Graph/pull/5) — skippable first-run tool selection and local remembered choices, always paused on relaunch.
- [x] [PR #6](https://github.com/csunichg/CLI-Graph/pull/6) — vendor-owned official sign-in and key guidance, desktop recovery checks.
- [x] [PR #7](https://github.com/csunichg/CLI-Graph/pull/7) / [#8](https://github.com/csunichg/CLI-Graph/pull/8) — pinned process and native companion download/install/removal with separate consent. Remote release tag remains unset in ordinary source builds.
- [x] [PR #9](https://github.com/csunichg/CLI-Graph/pull/9) — independently built slim desktop candidate and full offline counterpart, tested against actual packaged cores with empty homes and simulated downloads.
- [x] [PR #10](https://github.com/csunichg/CLI-Graph/pull/10) — actor-level matched task receipt graph, distinct from system ancestry.
- [x] [PR #11](https://github.com/csunichg/CLI-Graph/pull/11) — observed Token counter coverage and durable folded detail view (source and fixture validation).

- [x] [PR #13](https://github.com/csunichg/CLI-Graph/pull/13) — receipt-confirmed transfer animation, accurate filtered/paused/disconnected empty states, priority for approvals and failures, and separately verified DLC asset inventories. The exact release commit and tests are documented in [validation scope](RELEASE-CANDIDATE.md).

A new preview requires [release-specific acceptance](docs/preview-release-gate.md), not just a green source branch.

## Current priorities

- [ ] Resolve the separate Codex request and DSH headless model failures in bounded, explicitly authorized live-model tests. Do not automatically retry or treat missing usage receipts as zero. These compatibility checks do not gate the vendor-independent core.
- [ ] Expand compatibility testing beyond the verified Windows and Ubuntu 24.04 WSLg preview environments.

## Next milestone: vendor-independent core and first-run experience

CLI Graph must be usable without Codex installed, an OpenAI account, an API key, or even a CLI installed. Codex remains a default bundled adapter, not a runtime/login prerequisite. The source path now supports independent selection and optional package distribution. The v0.6.0-preview packages include this independent core. Broader OS and live-model acceptance remain separate.

- [ ] **Core/adapter boundary.** Keep graph, task timeline, evidence, usage, logs, settings, extension management and onboarding in the core. Normalize each adapter's discovery/session/relationship/usage/health events through a versioned contract. Declare capabilities explicitly; missing capabilities remain unavailable, not zero or fabricated relationships. Vendor-specific install, discovery, parsing and official sign-in help belong behind adapter interfaces.
- [x] **Independent selection and isolation (source and fixture validation).** Remove mandatory Codex selection from the collector and session planning paths; allow zero adapters and individual non-Codex adapters. Keep Codex bundled by default, allow disabling it, preserve existing opt-in settings, and never launch a vendor CLI simply because its adapter is present. Missing, disabled, incompatible or corrupt adapters must not stop the core or other adapters.
- [x] **Optional DLC distribution (v0.6.0-preview published; Linux online install verified).** Offer separate, versioned DLC assets through this project's GitHub Releases. Require explicit user download/install, verified provenance and pinned or authenticated hashes, platform/core compatibility, atomic installation, removal/rollback and offline import. Keep the existing offline bundled distribution path usable. Vendor CLI installers and account services must remain official vendor routes; never redistribute credentials or run arbitrary downloaded plugin code.
- [x] **First-run guidance (source and fixture validation).** Start with a small skippable wizard: detect existing tools without launching model requests, select desired modules and offer missing-tool installation, guide official sign-in or API-key setup, and enter the workbench. Treat CLI installed, adapter enabled, login configured and monitoring active as separate states. Allow relaunching guidance from settings/extensions. Keep advanced details collapsed and monitoring explicitly opt-in.
- [x] **Safe credentials (official reference guidance, no credential entry in CLI Graph).** Prefer official vendor-managed sign-in/configuration. Guide key-based setup via the official provider, using its supported credential mechanism only; do not add keys to CLI Graph's storage, logs, diagnostic exports, arguments or network requests. If secure setup is unsupported, offer official manual instructions instead. Any live model connectivity test requires explicit permission and a clear usage warning.
- [ ] **Acceptance (v0.6.0-preview automated and Windows/WSLg entry-point tests passed; broader platforms and upgrade coverage pending).** Automated Windows and Linux fixture tests with no Codex binary, no OpenAI account and no vendor credentials: empty core/skip onboarding, DSH-only, Kimi-only and MiniMax-only selections, default bundled Codex, mixed adapters, disable/re-enable, adapter failure isolation, unknown usage, and safe offline startup. Verify through the actual desktop entry point, including fresh install and upgrade. Test bad hashes, incompatible packages, interrupted downloads and rollback, and ensure all model-free tests make no model requests. Live model tests are distinct and never required to open the workbench.

## Planned quality milestones (version targets, not shipped promises)

- **v0.6.0-preview (shipped):** consistent receipt animation, evidence-based empty-state guidance, priority navigation, full/slim packages and public DLC checksums. Verified the exact candidates and public downloads; no model-call or macOS acceptance claim.
- **v0.6.x:** an explicitly labelled offline synthetic demo (source implementation and browser isolation tests), real screenshots/GIFs, user-triggered read-only update checks (source implementation; installation remains manual), a one-click sanitized problem-report workflow (source implementation and exact browser preview/save validation), Chinese/English welcome and web workbench controls (source implementation; native host dialogs remain separate), and measured graph update efficiency (incremental SVG updates validated against 1, 20, 100 and 300 synthetic nodes; see [benchmark](docs/GRAPH-PERFORMANCE.md)). Never auto-install or infer missing data.
- **v0.7:** distinct process, task and project views (explicit current-session project overview and verified actor relationship graph implemented in development source), optional explicit scale and background horizontal pan (default stays automatic fit and native horizontal scrolling), stable layout, confirmed-only foldable subtrees, global attention queue with distinct runtime, receipt and connection evidence (approval, failure, connection, quiet; no automatic diagnosis of stuck tasks), traceable task chains (sequence-validated click-through and independent step replay implemented), full-viewport focus and optional tool overview (400-card synthetic fixture), separate replay. No invented assignments or process-to-task identity.
- **v0.8:** provider-reported Token rate and current context metrics (no verified upstream fields currently; shown unknown, not inferred), cache, CPU/memory by verified process identity (native sampler implementation, controlled Linux fixture verified; Windows controlled CI passed; exact physical device still pending), task/project usage, model distribution and observed record spans. Keep subscription quotas separate; unknown stays unknown. Measure performance on disclosed hardware for 1/20/100/300 nodes and long-running memory stability; avoid promising a universal CPU percentage.
- **v0.9–1.0:** prioritize Windows x64, Ubuntu LTS x64 and macOS ARM64. Offline declarative extension authoring check and [developer kit](docs/EXTENSION-DEVELOPMENT.md), preserve installed catalog trust. Review and sync contributed native macOS work without overwriting contributor changes ([integration review](docs/MACOS-INTEGRATION-REVIEW.md)); real device acceptance is required before asserting support. Defer Intel macOS and other ARM64 variants. Stability gates: reproducible packaging, upgrades, uninstall/recovery, long-run testing and extension protocol docs.

Keep the read-only local observer independent from an optional orchestration/scheduling component. Interoperate through the versioned observation and authenticated receipt contracts; no implicit model execution, login, cloud account, proxy, or private transcript collection. Observe, do not approve or execute someone else's tasks.

## Competitive quality roadmap

See [reference implementations and measurable acceptance priorities](docs/competitive-quality.md). Reuse audited, compatible upstream components where they improve the local-first cross-vendor workflow.

## Follow-up

- Verify additional Windows and Linux desktop environments, missing system runtime, native notifications/file chooser and tray restoration.
- Refine native parsers and optional module updates; expand supported vendors and architectures only after compatibility checks.
- Improve local diagnostics, resource efficiency and community contribution workflows.

The detailed historical v0.5.3 milestones and remaining gaps are in [validation scope](RELEASE-CANDIDATE.md) and the [archived roadmap](docs/archive/v0.5.3-roadmap.md). Automated tests must not use user sessions or invoke paid models.
