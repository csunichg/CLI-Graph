# Privacy and evidence / 隐私与证据边界

CLI Graph is a local-first observer. The default consumer flow does not begin observation before the user presses Start. Both current and legacy developer launchers default to process-only observation; legacy Windows session scanning now requires an explicit session flag. Ordinary process-only observation requires no model requests, no session parsing, no account sign-in and no persistent history opt-in. The dashboard runs on loopback; do not expose it to the public network or share its access token. Local browser/app-runtime behavior is separate from the Graph core.

## What data means

- **Process:** operating-system-observed PID and role, ancestry and lifetime are process evidence, not semantic delegation. Online is not running an AI task; exit is not necessarily task success or failure.
- **Session/task/usage:** selected optional adapters read locally available records, then report bounded anonymized or structured metadata. Missing, stale, ambiguous or partially observed data stays labeled. Current workspace does not prove historical task attribution. Known Token observations do not measure a whole subscription quota or bill.
- **Task transfer:** an explicitly participating controller may send local authenticated task receipts. Only observed dispatch/result events produce directional transfer animations. A command exit code confirms command completion, not model correctness or vendor-native corroboration. Independent third-party semantic proof is not implied. For the separate historical live-model evidence (including failures), see [validation scope](../RELEASE-CANDIDATE.md). No automatic semantic link is inferred from unintegrated vendor processes.
- **History:** memory-only by default; optional local anonymous retention must be deliberately enabled. Local archives may remain on disk after opt-in. Pause is observation control, not deletion. Review and manage the project's own data, without editing vendor records.
- **Module/install:** verified observation DLC packages are separate from CLI installation. Optional official CLI download/installer may contact a public package registry and install only to an isolated folder following confirmation; the vendor CLI itself may contact its own provider and use model quota. This is not part of passive monitoring.

Session adapters are designed to read without mutating vendor data and emit only scoped metadata; protection relies on the actual enabled source, version and filesystem boundary. Sensitive data can still be present in other tools' files or diagnostic context. Never publish raw vendor logs, private session files, command output, prompts, secrets, local paths or dashboard/receipt tokens.

Diagnostic export is deliberately filtered/redacted, but **a user-reviewed export is still required** before sharing it externally. Notifications are optional. The first preview does not automatically upload logs or request models merely to display existing activity.

中文：进程在运行不代表模型在工作。只有明确证据才标记任务状态、用量和发送/返回。会话及历史保存按需开启；导出诊断前先人工确认脱敏。

### In-workbench monitoring scope

The default remains basic process observation. Selecting task/Token monitoring requires an explicit per-tool session scope and confirmation; none are preselected. This can read supported local session metadata for selected tools, potentially including existing sessions. It does not start vendor models or install vendor CLI software. Returning to basic stops those readers and clears their in-memory task/usage observations. Collector reconnection observes only previously consented scope while service is active; explicit owned-service restart returns to a fresh paused Welcome with no remembered consent. Optional anonymous history retention is an independent opt-in.

### Sanitized problem report (development source)

The Diagnostics view can generate a local preview and save exactly that JSON. It uses an allowlist of release/platform, observer and component states, fixed diagnostic codes, bounded aggregate occurrence counts and numeric ABI mismatches. It excludes paths, credentials, prompt/session content, raw logs, host/process/session/task/project identities, exact diagnostic times and Token amounts. It does not contact GitHub, automatically submit an issue, or alter the observer. Demo mode cannot export a problem report. Review the exact preview before saving or sharing. This is not in the v0.6.0-preview binaries.
