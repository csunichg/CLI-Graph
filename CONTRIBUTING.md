# Contributing

CLI Graph uses the [MIT License](LICENSE) for its first-party source. The project is maintained by the csunichg community. Contributions and bug reports are welcome within the documented scope.

## Reproduce changes

1. Follow [SOURCE-BUILD.md](SOURCE-BUILD.md) with the pinned Agent Speed revision and appropriate patches. Use a fresh build directory; do not package a user's working directory.
2. Run `node scripts/verify-public.mjs` and, after compiling the matching native process collector, `node scripts/verify-public.mjs --native`. Run additional platform-relevant checks when appropriate. Use controlled process names and public/synthetic fixtures in isolated HOME and throwaway browser profiles.
3. Distinguish verified process ancestry, session and task metadata, participating controller receipts, workspace context and actual measured usage. Do not infer one from another. Unknown data must remain unknown.
4. Document scope, test steps and result, including what you could not verify. Keep optional provider module boundaries and local-only default behavior.

## Reporting problems

Use the bug or compatibility form or propose a use case in the feature form. Include OS/architecture, Graph artifact/module versions, CLI versions, minimal steps, expected/actual behavior and an optional reviewed redacted summary. Never send private prompts, model responses, raw logs, access tokens, absolute private paths, vendor session records, account details or credentials. Use synthetic data for examples and screenshots.

If a report might expose a vulnerability or private data, do **not** file it in a public issue. See [SECURITY.md](SECURITY.md).

## Changes

Keep scope small. Do not vendor external code without checking its license and preserving all required notices. Use pinned dependency versions and explicit compatibility checks. Do not introduce runtime model requests, silent CLI installs, global configuration changes or cloud uploads in default observation. Do not take new screenshots from personal sessions. Do not submit secrets or runtime data in a patch.

Community governance evolves with contributors; existing first-party and third-party copyright attribution remains intact.
