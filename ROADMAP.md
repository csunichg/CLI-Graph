# Roadmap

The MIT-licensed source preview has advanced to a [public v0.5.4-preview desktop release](https://github.com/csunichg/CLI-Graph/releases/tag/v0.5.4-preview). CLI Graph remains a local-first observer, not a model gateway or scheduler.

## Completed in v0.5.4-preview

- [x] Reproducible model-free checks and native builds on Windows x64 and Ubuntu x64 ([source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216809)).
- [x] Clean binary build and packaging ([package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52480216846)), dependency/license review, SHA256 verification and separate exact-package desktop tests.
- [x] Public Release assets and simplified download/quick-start instructions.

## Post-release source fixes

- [x] [PR #2](https://github.com/csunichg/CLI-Graph/pull/2): Windows DSH 0.3.0-rc.5 process discovery, with real model-free native verification and successful [source CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809240) / [package CI](https://github.com/csunichg/CLI-Graph/actions/runs/52486809266). Merged into `main`; the existing v0.5.4-preview archives remain unchanged.

## Current priorities

- [ ] Resolve the separate Codex transport timeout and DSH headless model failure in bounded live-model tests. Further attempts remain paused before invocation; no automatic model retries.
- [ ] Expand compatibility testing beyond the verified Windows and Ubuntu 24.04 WSLg preview environments.

## Follow-up

- Verify additional Windows and Linux desktop environments, missing system runtime, native notifications/file chooser and tray restoration.
- Refine native parsers and optional module updates; expand supported vendors and architectures only after compatibility checks.
- Improve local diagnostics, resource efficiency and community contribution workflows.

The detailed historical v0.5.3 milestones and remaining gaps are in [validation scope](RELEASE-CANDIDATE.md) and the [archived roadmap](docs/archive/v0.5.3-roadmap.md). Automated tests must not use user sessions or invoke paid models.
