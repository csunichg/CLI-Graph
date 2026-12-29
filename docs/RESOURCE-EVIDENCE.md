# Resource evidence (development source)

The modular native process collectors may sample only a target already
classified by an enabled module. Linux reads numeric fields from the target's
`/proc/<pid>/stat` and confirms the same native start time. Windows opens a
limited-query handle, confirms the kernel creation time, then reads CPU time
and, where available, working set on that same handle. An unavailable OS
counter remains unknown. Ancestors, classified look-alikes, raw command lines,
paths, prompts and keys are not included in resource samples.

The UI matches PID **and** native start identity with the validated process
snapshot. CPU is the difference between successive cumulative CPU counters
divided by the same process's native monotonic elapsed time, on a one-logical-
core scale (100% = one core, multithreading may exceed 100%). First sample,
reset/reuse, gaps, clock reversal, implausible intervals and missing counters
are unknown. Memory is Linux resident set / Windows working set; a sum across
processes can count shared memory more than once. Module cards disclose valid
CPU and memory sample coverage separately. Paused/disconnected data is stale.
No new persistent usage history, report export, telemetry submission or model
calls are introduced.

Task spans are measured *record intervals*, not model execution latency or
live clocks. A conflicting or missing-start record cannot yield a complete
span. A receipt span is only between sequence-validated receipt timestamps.
Provider generation rate and current context occupancy remain unknown because
the existing verified metadata adapters do not expose those fields. Do not
substitute cumulative Token counts, observed time-window totals, or receipt
spans for generation speed or subscription allowance.

Controlled Linux fixture compiled the native probe and verified CPU/memory
on a scoped test-owned Node process and HTTP identity binding. Windows source
has equivalent controlled CPU and optional working-set assertions; Windows
CI/packaged device acceptance must be checked before claiming support. The
following image is explicitly synthetic, not measured host usage:

![Synthetic resource view demonstrating observed and unknown values](images/offline-demo-resources.png)
