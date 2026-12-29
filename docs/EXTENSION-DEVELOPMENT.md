# Extension authoring (development preview)

CLI Graph uses **curated declarative modules**, not unrestricted executable
plugins or an online registry. Process discovery DLCs are data-only JSON;
native session companions use separate reviewed binaries and pinned file
inventories. Receipt integrations are voluntary local orchestrator
reports and do not confer model permissions.

## Propose a process discovery module

1. Copy [the fictional example](../examples/extensions/example-process.dlc.json)
   and [its synthetic fixtures](../examples/extensions/example-process-fixtures.json).
   Use a new lowercase module ID, a version, SPDX-compatible license and actual
   official package entry path. Do not reuse the reserved built-in Codex ID.
2. Supported candidate platforms for this developer check are Linux x64 and
   Windows x64. `core_compat` refers to the internal module protocol/core
   compatibility version, **not** the public app release number.
3. Use only `process_discovery`, a `bin/discovery-v1.json` declarative
   entrypoint, and bounded, exact package suffix rules under `node_modules`.
   Hosts are restricted to supported JS runtime basenames. No executable
   payload, regular-expression wildcard, install command, arbitrary absolute
   path, credential, remote URL or startup hook.
4. Provide positive fixtures for every rule and platform and at least one
   nonmatching fixture per platform. Use fictional `/fixture/` or
   `C:\fixture\` paths only. The fixtures are literal strings; the check
   never opens or executes anything they name.
5. Run in the source checkout:

   ```sh
   node scripts/check-dlc-candidate.mjs examples/extensions/example-process.dlc.json examples/extensions/example-process-fixtures.json
   ```

The check rejects invalid shape, size, incompatibility, fixture failures,
missing coverage and overlapping known selector suffixes/hosts. It reports
the proposed bytes' SHA-256 for review. It **never** installs, enables,
executes, downloads, changes files or queries a registry. The example is
not an actual catalog module. A successful authoring check does not authenticate
a package or attest its vendor, and its digest is not an installation pin.

## Review gate

A maintainer checks the upstream official entrypoint and license rather than
trusting self-declared metadata; avoids broad/wildcard selectors and tests
false positives and ambiguous host matches against all approved modules.
Native process classification, source and package CI, and actual target
platform fixtures must pass. Any addition needs explicit code review of the
catalog/adapter/UI whitelist and pinned platform-specific release index.
Only then can a release package contain the approved descriptor. Download,
digest verification and explicit enablement are still required. Existing
installers **reject** unlisted IDs and tampered artifacts.

Session companions additionally require protocol evidence tests, scope and
consent isolation, pinned native file manifests and explicit ABI/platform
support. They may not read private sessions in basic monitoring, upload
content, execute arbitrary scripts or infer task relationships. See
[privacy](PRIVACY.md). For independent local orchestration, see
[receipt integration](../scripts/RECEIPT-INTEGRATION.md).

## 中文

扩展开发检查只验证声明式进程发现规则与模拟正反样本，**不代表批准安装**。
先复制示例，使用真实官方入口的精确包路径、版本和许可，填写 Linux/Windows
x64 模拟路径，在源码目录运行上述命令。输出冲突、覆盖情况、待审核 SHA256。
未经维护者复核原始来源、许可、白名单、平台验证和发行索引固定，用户端
不会安装新模块。会话采集原生二进制另走严格验证和用户明确授权；本机编排回执
不代表 Graph 有权执行模型或批准任务。
