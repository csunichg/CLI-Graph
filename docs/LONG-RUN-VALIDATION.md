# Continuous model-free package validation

This test is an explicit opt-in engineering check for a known, reviewed
**freshly extracted Linux x64** full package. Authenticate its outer checksum
before running the command. The test validates the inner core manifest and
copies the core to a disposable isolated directory; an existing data
directory, unexpected file or symlink is rejected. It never invokes a real
vendor CLI, model, or session reader. Run on a test computer/VM without any
real vendor workloads (the native probe is an observer of the local OS).

```sh
node tests/package-soak-linux.mjs /absolute/extracted/full-package /absolute/new-result.json 60
# for a continuous 24-hour run:
node tests/package-soak-linux.mjs /absolute/extracted/full-package /absolute/unused-24h-result.json 86400
```

The script runs a synthetic Node process whose filename matches the Codex
process classifier, polls the local authenticated packaged HTTP graph once
per second, checks the fixture PID and native start identity and resource
summary, and requires sessions to remain disabled. It samples **the core
Node process's** VmRSS, not the renderer, the collector, total host CPU or
shared physical memory. The JSON result is rewritten atomically every ten
samples and at completion; no capability token, process identity, paths,
raw transcript, or user data are reported. A poll gap over 15s stops the
run as interrupted; a completed run requires elapsed monotonic time and
at least 95% of the expected samples. A suspended machine, repeated
fixture losses, request failures or partial run are not a passing 24-hour
result. Run again on the final exact candidate after any relevant code or
binary change.

Record archive SHA-256, exact commit, system, Node version, measured
duration, steady baseline, peak and final RSS, request latency and any
interruptions. Inspect the curve for memory growth (allocator/cache
warmup versus sustained drift); do not use a single RSS value as a leak
diagnosis. Follow with a representative browser and multi-agent workload
test and actual supported desktop environments. This script alone cannot
certify a 1.0 release.
