# Roadmap

The first public milestone is the MIT-licensed source preview. CLI Graph remains a local-first observer, not a model gateway or scheduler.

## Current priorities

- [ ] Reproducible model-free checks and native builds on Windows x64 and Ubuntu x64.
- [ ] Clean binary build and packaging with dependency/license review, SHA256 verification and exact package acceptance; publish approved Release assets.
- [ ] Simplified download, quick-start and compatibility guidance.
- [ ] Resolve the separate Codex timeout and DSH failure in bounded live-model tests; no automatic model retries.

## Follow-up

- Verify additional Windows and Linux desktop environments, missing system runtime, native notifications/file chooser and tray restoration.
- Refine native parsers and optional module updates; expand supported vendors and architectures only after compatibility checks.
- Improve local diagnostics, resource efficiency and community contribution workflows.

The detailed historical v0.5.3 milestones and remaining gaps are in [validation scope](RELEASE-CANDIDATE.md) and the [archived roadmap](docs/archive/v0.5.3-roadmap.md). Automated tests must not use user sessions or invoke paid models.
