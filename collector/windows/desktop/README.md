# Windows native desktop workbench (private v0.5.3 preview)

A standalone WinForms shell for the existing local CLI Graph workbench. It starts
the exact bundled Node executable and local server with `--consumer --tray-control`
and hosts the v0.5.3 workbench (including the retained v0.5.1 visual layout) using Microsoft Edge WebView2. Double-click
`CLI-Graph.exe` in the new portable folder; the .NET apphost searches only
`core/tools/dotnet10`. No global runtime installation is done. The system's
Microsoft Edge WebView2 Runtime is required only for the independent window. If missing, an actionable recovery screen opens the same local browser session on explicit click, or opens the Microsoft official Runtime guide (https://developer.microsoft.com/en-us/microsoft-edge/webview2/) on explicit click. Nothing is downloaded or installed automatically. Existing browser launcher `Start-Portable-Easy.cmd` is also preserved.

- Welcome gate still pauses observation until the user explicitly starts.
- No private CLI sessions, history retention, receipt collection or model requests
  are enabled by default. Process observation remains local.
- A dedicated parent pipe closes the owned core process on exit. The app has an
  explicit hide-to-tray action; normal window close exits rather than silently
  keeping the monitor running. Separate web/legacy tray launchers are preserved,
  but should not be used concurrently in this same data directory.
- A per-portable-directory mutex rejects duplicate desktop launches.
- The embedded WebView2 uses an app-specific data folder under
  `core/data/desktop-webview2` and never opens the user's existing Edge profile.
  Top-level navigation and HTTP(S) resource requests are restricted to the
  generated localhost origin; exact official help links can open externally
  only following a user gesture. No remote pages/host object bridge.
  Diagnostic/history JSON exports use a Save As dialog.
- The OS-installed WebView2 runtime is not redistributed. SDK version
  1.0.3650.58 is pinned and its NuGet author and repository signature was verified
  locally. SHA-256: `911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60`.
  SDK licenses and notices are supplied with the binary.
  https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3650.58
  WebView2 environment and user data folder: https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2environment.createasync
  .NET app-relative apphost: https://learn.microsoft.com/en-us/dotnet/core/deploying/
- New project source uses MIT; see the [project LICENSE](../../../LICENSE). This source candidate and its existing private artifacts are not approved for public redistribution by this document.

## Build and package
Download the exact official SDK archive (NuGet URL above), verify its pinned hash,
and run `build-windows-desktop.ps1 -Dotnet <dotnet10-SDK-exe> -SdkPackage <nupkg> -Output <new-publish-dir> -Work <new-build-dir>`.
The lockfile and local-only feed constrain the restore; the script also verifies
NuGet signatures. The shipped ICO derives from the project's existing logo.

Then:
```
python scripts/package-windows-desktop.py <verified-current-portable-dir> <publish-dir> <nupkg> <new-portable-dir> --expected-base-sha256 <verified-current-PORTABLE-SHA256SUMS.txt-sha256>
```
Build and independently verify the current portable base from the reviewed Graph framework archive and pinned runtime inputs (see [source build](../../../SOURCE-BUILD.md)). Supply that trusted base manifest SHA-256; the previous private v0.5.1 package is not required or assumed to be available publicly. Never accept an untrusted archive by copying the hash supplied by the same unverified input.

The packager copies only hash-verified immutable files, validates the WebView2 SDK
DLL bytes against the pinned package, retains notices, and rehashes both manifests.
It does not copy data or old profiles, and does not overwrite an existing folder.
Run the assembled `CLI-Graph.exe --self-test` with stdout/stderr redirected,
using a bounded timeout; exit code zero means the embedded workbench, welcome gate,
explicit start, page navigation and owned server shutdown were exercised without
a model call. The self-test uses a separate profile. For use, open
`CLI-Graph.exe` normally without flags.

Use tests/windows-desktop-smoke.py <portable-dir> for a bounded acceptance run that also verifies native form hide/restore while observation stays active and a canceled external-navigation event. Closing during active installer/preflight presents an exit confirmation. Native OS notification and Save As interaction need manual verification.

## Windows reliability v0.5.3

Missing-runtime handling checks runtime availability and catches the SDK runtime-not-found exception. A deterministic hidden test injects that exception without changing system installation and captures only test-mode browser-launch requests. Core-exit detection shows an explicit recovery button; restart only shuts down the owned child, creates a fresh local capability and starts paused at the welcome page. No automatic restart or model call. The tray also offers an explicit restart with a confirmation for active monitoring/installer jobs. Native download handling accepts only the two canonical JSON exports (and recognized Chromium collision suffixes), defers to Save As, and never writes to the suggested default path automatically. The hidden test exercises actual WebView2 synthetic-blob download events: unapproved filename rejected, cancel accepted, and a synthetic file written only in the isolated test profile. It checks notification permission conditions and a non-gesture request without raising an OS toast; native toast display and manual file chooser interaction remain device/user acceptance tasks.

Run tests/windows-desktop-smoke.py against a distinct packaged portable folder to exercise both the missing-runtime branch and the real embedded-workbench recovery path. The package generator now writes one current portable README rather than concatenating contradictory older notes.
