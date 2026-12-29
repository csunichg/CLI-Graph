# Incremental graph rendering: initial measurement

The workbench now retains keyed SVG elements between refreshes. Process ancestry
and task receipts remain separate; the same verified nodes and edges are shown.
A layout is recalculated only when inputs relevant to layout change. Routes are
recalculated when geometry or confirmed edge endpoints change. During ordinary
updates, text, status and fresh-edge decorations are updated in place.

## Repeatable fixture

Run from the repository root, with Node 24 and Chromium/Edge installed:

```sh
CLI_GRAPH_TEST_BROWSER=/path/to/chromium node tests/graph-performance-browser.mjs
```

Windows: set `CLI_GRAPH_TEST_BROWSER` to the path of msedge.exe and run the same
Node script. The fixture starts only a loopback Graph server and an isolated
headless browser profile. It never opens real CLI sessions or invokes a model.
Copy the same test script to a pre-incremental source checkout and add
`--baseline` to record its churn; do not use baseline mode as the regression gate.

The fixture exercises the normal polling/render path at 1440×900 with one
synthetic node, then 20, 100 and 300. Sparse verified-ancestry fixtures have 0,
5, 32 and 98 edges respectively. After two warm-up polls, four consecutive
steady updates are sampled. The test checks stable element identity, zero added
or removed SVG elements during steady state, keyboard focus and scroll position.
It makes no claim that initial layout, relation changes or large-scale
aggregation are instantaneous.

## Initial observed baseline vs incremental

Isolated cloud computer, headless Chromium 158.0.1, Node 24.24.0, same fixture,
runs sequentially. Baseline source: PR #18 head
`d36b1c7d6607a111245bc68a479a6a3099a4185d`. Incremental development source:
current implementation. Values are illustrative measurements, not strict
latency guarantees.

| Nodes | Edges | Median post-render browser task (ms), old → new | SVG elements added / removed, old → new | Renderer task time / elapsed, old → new |
|---:|---:|---:|---:|---:|
| 1 | 0 | 9.55 → 5.35 | 24 / 24 → 0 / 0 | 1.52% → 1.08% |
| 20 | 5 | 12.30 → 8.00 | 140 / 140 → 0 / 0 | 2.31% → 1.22% |
| 100 | 32 | 47.25 → 17.80 | 676 / 676 → 0 / 0 | 6.75% → 2.44% |
| 300 | 98 | 61.90 → 51.20 | 2004 / 2004 → 0 / 0 | 9.98% → 6.02% |

The latency metric is from decoded graph response to the next browser task after
render, not GPU/presentation latency. Renderer TaskDuration divided by elapsed
time is a browser-specific proxy, **not total system CPU utilization**. Element
adds/removals count element nodes (text updates can still occur). At 300 nodes
initial route/layout cost and other workbench rendering still merit improvement.
The later optional tool overview test counts all 400 matching synthetic node cards (including those beyond the exact graph display cap) and verifies mobile containment. It is an explicit display grouping, not a synthetic edge graph. No 24-hour run, physical-device idle CPU target, memory-growth guarantee or performance certification is claimed.
