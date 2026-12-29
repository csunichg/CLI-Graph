# Security and sensitive reports

CLI Graph runs a local dashboard with run-scoped access tokens. Do not expose its port beyond loopback, paste complete dashboard URLs or transfer tokens, or attach raw provider sessions/logs. Reports should use minimal synthetic reproductions and reviewed redacted summaries.

Please use the repository’s GitHub Security → Advisories → Report a vulnerability private reporting flow when enabled. If that button is unavailable, ask the maintainer for an appropriate private reporting channel without disclosing any vulnerability details or sensitive information. Do not post vulnerability details or secrets in public issues.

No support, response-time or security SLA is promised by this preview. Versions outside the accepted preview matrix are unverified.

## Threat boundary

The local loopback capability protects against unintended browser-origin access, not software already running with your user privileges. Do not share dashboard URLs, use shared/untrusted installation folders, run unreviewed extensions, or forward the server port. The optional third-party CLI verification runs code on your machine only after explicit opt-in; an isolated runtime directory is not an operating-system sandbox. Do not use an outdated Node/.NET/WebView2/system library build, and check upstream security advisories before distributing binaries.
