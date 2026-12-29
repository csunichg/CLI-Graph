# Next preview release acceptance

The currently published release remains **v0.6.0-preview**. Development source and verified private/CI candidates are not published binaries. No new release version, assets or public announcement is authorized by this checklist.

## Already implemented in source

- Independent observer core can start with no installed vendor CLI, account or API key.
- First-run selection, pause-safe remembered settings, and reference-only official login guidance. No key input/storage, automatic CLI or model execution.
- Pinned, size/hash/platform-checked process descriptors and native session companion download/install/remove paths. Download and optional observation consent are separate. Full offline package remains usable; ordinary source builds pin no remote release tag.
- Full and separately derived slim desktop candidates. Both preserve the exact core and pinned indexes; the slim package excludes optional component payloads. Hosted Windows/Linux build verification exercises the packaged core with an isolated empty home and no vendor CLI, using synthetic or mock download transport only.
- Actor-level matched task receipt relationships. OS ancestry remains independent; one local authenticated orchestrator reporter is not independent remote actor authentication or model success verification.
- Partial Token accounting; unreported/indistinguishable-zero values stay unknown.

## Required before another public prerelease

1. **Release decision and exact version.** Obtain maintainer approval for the target prerelease version, its source tag, each binary/optional asset and publication. Old release downloads must remain unchanged. Tag and pin the precise reviewed release in `modules/remote-process-release-v1.json`; ordinary source builds retain a null tag.
2. **Final release-specific build.** Clean checkout and independently checked dependencies on both platforms. Build full and slim packages from the same exact source; generate process and native companion assets from each verified full package with the existing exporters, not from mutable installation state. Verify the exact per-platform names, file sizes, pinned hashes, canonical envelopes, source commit and archive SHA256. Retain license/NOTICE and third-party provenance. Never bundle user data, real logs, account credentials or unreviewed package-manager bytes.
3. **Package and real-device acceptance.** Run public source and clean packaging CI at the final release-specific commit; repeat deterministic inventory and simulated download validation. Then exercise the actual extracted copies on supported Windows and Linux desktop environments: native welcome, skip/restart, offline observation, safe official links, slim-to-DLC workflow with fixture transport, install and consent separation, tray pause/resume/exit, browser fallback, exported diagnostics, narrow display and removal. Distinguish hosted headless browser/core evidence from physical desktop tests. Report unsupported platforms and unverified missing-runtime cases plainly.
4. **Publish only after approval and artifact review.** Upload the exact reviewed full/slim archives, the pinned platform-specific process/native companion assets and checksum manifest to the approved prerelease. Confirm the published tag/asset inventory and checksums. Verify only the approved public asset URLs and real download of the known pinned bytes after publication; never claim availability before this step. Keep offline full download and manual verified import documented.
5. **Compatibility claims.** Model-free observation, task receipts and mocked downloads do not establish live model connectivity, genuine provider-to-provider task delegation or billing. A separate bounded live test requires explicit consent and a usage warning; preserve unknown Token counts and do not automatically retry. The previously tested special Kimi→MiniMax chain and unresolved Codex/DSH model attempts remain limited historical findings. No account or model request is needed to enter the workbench.

See [source build instructions](../SOURCE-BUILD.md), [roadmap](../ROADMAP.md) and [competitive quality priorities](competitive-quality.md). Existing preview acceptance remains in [historical validation scope](../RELEASE-CANDIDATE.md).

## Stable 1.0 claim is a separate gate

- [ ] Release-specific clean full/slim archives for each supported desktop OS and exact optional modules, with checksum/inventory, reproducible dependencies, license and upstream notice audit. macOS ARM64 remains experimental until actual native build and device test; do not imply Intel or arbitrary ARM64 support.
- [ ] Windows x64, Ubuntu LTS x64, and macOS ARM64 actual desktop first-use, pause/resume, uninstall/shortcut cleanup, crash/reconnect and safe file export, including clean machines with no vendor CLI or account.
- [ ] Actual upgrade from a previously published package into a new separate directory, preserving the previous version; migrated selection only, and startup remains paused. Test destination already configured, unsupported old/new data, interrupted migration, invalid checksum, and recovery. The helper never migrates credentials, installed runtimes, live consent, histories, project identities or logs.
- [ ] At least 24 hours of genuinely continuous measured runtime on disclosed hardware/OS, including graph update, native collection and resource coverage, with monotonic sampling, explicit interruptions, memory/RSS/CPU measurements and drift analysis. A short synthetic benchmark or an elapsed wall-clock gap is insufficient.
- [ ] Provider-specific live model claims are independently verified or explicitly listed as unresolved; rate/context/quotas unavailable from trusted sources remain unknown. No real model call is required for the local observer.
- [ ] Maintainer reviews all limitations, accepts the exact source and exact artifact checksums, and separately authorizes any merge, tag and publication.

A feature existing in a development tree, a passing deterministic test, a successful hosted package build, a physical desktop test and public release are distinct levels of evidence. Report each separately.
