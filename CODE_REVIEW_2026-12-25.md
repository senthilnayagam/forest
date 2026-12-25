# Forest code review · 25 December 2026

Baseline commit `f9d8353` on main. This document records the findings before repairs. The review covered tree growth, level of detail (LOD), browser controls, exported geometry and command-line generation. It included source inspection, a production build and automated tests. Browser visuals and native macOS screensaver operation were outside the original verification.

## Findings

| Priority | Location at baseline | Observation and recommended fix |
| --- | --- | --- |
| High | cli/forest.mjs 143 | Capping LOD0 leaves later budgets unchanged. Keep triangle counts non-increasing with distance. |
| High | src/main.js 483–490, 702–703 | A mesh-only control can cancel a queued growth update or invalidate a worker result. Preserve pending growth across edits so the displayed geometry matches the controls. |
| Medium | src/mesher.js 561–569, cli/glb.mjs and src/main.js | Leaf tint multipliers exceed 1. Oak reached 1.075. Bound exported GLB vertex colours to [0, 1] while preserving preview shading. |
| Medium | src/main.js 621–627 | Single-level GLB export always labels the selected mesh LOD0. Preserve the selected index in names and metadata. |
| Medium | cli/forest.mjs 138, 161, 248 | Default hibiscus grows to 6 years and has 6y in the filename, but GLB and JSON report 60 years. Use the resolved age throughout. |
| Medium | cli/forest.mjs 66 | An invalid count such as `--count typo` exits successfully with no files. Reject invalid counts before generating trees or plants. |
| Low | src/mesher.js 577–580 | At age 30 and seed 1, one of 180 teak LOD3 cards has its stem 0.50116 m from the closest bark triangle. Keep the existing 0.5 m threshold and correct placement. |

## Reproduction and evidence

Run from the project root with dependencies installed.

```sh
npm test
FOREST_TEST_ALL=1 npm test
npm run build
out=$(mktemp -d)
node cli/forest.mjs gen oak hibiscus --lods all --tris 4000 --json --tex 64 --out "$out"
node cli/forest.mjs gen oak --count typo --out "$out"
```

The oak at seed 1234 and age 60 produced approximately 4,000, 29,900, 8,900 and 2,500 triangles from LOD0 through LOD3. The first transition increases cost about 7.5 times.

The build and all 11 default tests passed. The full species run passed 10 of 11. Only teak failed the LOD3 attachment test. The standard CI job ran the sample alone. Enable full coverage in CI and keep a fast local regression for teak.

## Strengths and further checks

Deterministic generation and per-architecture geometry hashes make regressions reproducible. Growth, meshing, texturing, wind and rendering are separate modules. Worker fallback and the single visible GLB root provide useful compatibility. Preserve those behaviours during repairs. Follow up with dense forest frame-time and GPU memory measurements and a visual check of the macOS screensaver.

## Local repair and verification

All seven findings were addressed in the working tree. The capped oak now has 3,972 → 3,972 → 3,972 → 2,485 triangles. Adjacent levels reuse the same geometry if it already fits the next budget. The largest sampled teak stem gap fell to 0.377 m. Full-detail geometry hashes remain unchanged.

Both the default and all-species suites passed 21/21 tests. The production build and whitespace checks passed. CI now runs the all-species suite. In a browser, an age change from 12 to 24 followed immediately by leaf toggles grew the oak from 863 to 2,972 nodes and rebuilt all four levels. The single LOD2 export and combined export retained correct level metadata. All 289,710 colour components in these two browser exports were within range. Native screensaver behaviour and dense forest performance remain untested.
