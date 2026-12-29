# macOS Apple Silicon integration review (development checkpoint)

This is a source review, **not a macOS acceptance or published candidate**.

Contributor branch `feat/macos-support` inspected at
`f00fe63513ab58b35a28fd1a655b6b36ccea26ad`. Its comparison with main
`482030552b81a1656ae9101b4f043c9459391392` shows 2 unique commits and
28 commits behind main; the ongoing development candidate is newer still.
The contributor branch and its README links are preserved, not overwritten.
Its push workflow [52558225112](https://github.com/csunichg/CLI-Graph/actions/runs/52558225112)
reported failure; the sole macOS job was cancelled and returned no executed
steps. There is no evidence of a successful build at that exact head.

## What already exists

- Swift menu-bar host with WKWebView and a local Node server subprocess.
- Current-user libproc process classifier, lifecycle/exit observations,
  and opt-in bounded session parsing with anonymous identifiers.
- ARM64 app assembly, ad-hoc code signing, archive verification and a
  controlled native fixture.

## Required reconciliation in a separate integration branch

- Apply contributed platform code onto the latest candidate without replacing
  newer shared workbench code, protocol validation, process resource projection,
  language catalog, evidence views, diagnostics redaction or receipt consent.
- The reviewed `macWorkbench()` immediately calls `consumerSetup.start()`.
  Replace this with the current welcome-gated `PausableProvider` pattern:
  no process collection before selection, allow skip / Codex disabled,
  never start a session reader without explicit per-run consent. The new
  `ConsumerSetup` scope/restore/reopen callbacks must work. Do not advertise
  unavailable CLI/DLC install actions on macOS.
- Add the macOS source and platform enum deliberately to exact protocol
  validation; ensure incomplete listings, denied process reads, process
  identity reuse and missing two samples remain distinguished. macOS resource
  counters require a verified same-identity implementation, otherwise unknown.
- Match latest WKWebView navigation/download allowlists and loopback token
  isolation, new fixed official release link and offline demo. Re-test report
  file save, reconnect, menu hide/show/quit/cleanup, diagnosis, language,
  graphical scaling and local app bundle paths. Native host localization is
  still separate work.
- Verify session event ordering, duplicate/truncated records, explicit
  missing versus zero usage, path safety/anonymous projection and reader
  teardown with synthetic fixtures only. No actual account or model needed.
- Packaging must be relocatable as documented, retain correct license notices,
  hash exact ARM64 archive, disclose Node prerequisite and ad-hoc signing
  limits. A dev-branch CI test must not publish a new user-facing package
  automatically. Preserve collaborator authorship when integrating.

## Acceptance still required

macOS ARM64 build/unpack/controlled native tests on an available runner, plus
actual macOS device first-run and signed/package/tray behavior. No macOS
device was available during this review. The existing branch is a preview
contribution, not a supported platform in the Windows/Linux development
candidate. Intel macOS and other ARM64 platforms remain deferred.

## Separate integration candidate (development only)

The integration branch preserves the original collaborator history. The shared
UI and protocol remain the latest development tree. The Apple Silicon host
starts with the same paused welcome guide, allows empty scope, never auto-starts
session reading, and provides official installation/sign-in links only. Other
vendor DLCs are not advertised as compatible. The contributed process probe
classifies same-user exact BSD process names as **candidates** only (no argv,
executable-path or CLI-session identity claim); selected process identities
are rechecked before ancestry emission. CPU/RSS, token throughput, and context
capacity on macOS remain unknown unless a future validated source provides them.
Session counters distinguish zero and missing. The prototype requires an
existing native arm64 Node.js 24+; the folder layout must be retained and the
app is ad-hoc signed, not notarized. No GitHub release or CI artifact upload is
enabled by this draft. The experimental workflow builds and unpacks the app,
then runs model-free Mac-specific and platform-independent fixtures. It does
not assert actual desktop interaction, signed distribution, or general
cross-platform acceptance. Native menu/alerts remain Chinese.
