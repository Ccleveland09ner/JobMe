# Benchmarks, 2026-12-20 (PERF-028)

Evidence for the PERF-028 result in [05](../../05-implementation-plan.md#perf-028--defer-the-characters-on-the-street-bake-procedural-textures-and-dressing). Same harness and setup as [2026-12-19](../2026-12-19/README.md): a production build served by `next start` on port 3999, the local Supabase stand-in, all provider keys blank.

> **Correction (2026-12-23): every run in this folder used software rendering.** The scenario files leave out `"gpu": true`, so the harness started Chrome with SwiftShader (each result's `webgl` field says so), not the Intel GPU. The A/B is a fair comparison of two arms on SwiftShader, but its times are not the real device's, and its first-frame "shadow pass" wait was SwiftShader compiling on the CPU. The A/B was rerun on the GPU in [2026-12-23](../2026-12-23/README.md); use those numbers.

## Machine state

Windows 11, Intel i5-1334U (10 cores, 12 threads), Intel UHD (ANGLE/D3D11), 8 GB RAM. **0.6–1.1 GB of memory was free during these runs** (Docker Desktop and a user browser open), so the machine was paging. Trivial functions showed 2–6× their usual time. Compare only runs taken side by side, as below; absolute times are not comparable with earlier days.

## What is here

| Path | Contents |
|---|---|
| `sc-028-on.json` | Cold landing, the pixel worker in use |
| `sc-028-off.json` | Cold landing with `window.Worker` hidden (`preScript`), so the page paints its textures itself, as before PERF-028 |
| `ab-worker.sh` | Alternates the two, four runs each |
| `out/028-ab-{off,on}-{1..4}.json` | The A/B runs |
| `out/028-baseline-before-worker.json` | Three cold landings of the commit before PERF-028, for the timeline |

`leaving` in each result is when the loading screen started to open: the building's first frame, or 4.5 s, whichever is later.

DevTools request blocking (`blockUrls`) does **not** stop a dedicated worker's script here: a first A/B that blocked `turbopack-worker-*` ran the worker in both arms (checked in a CPU profile). Hiding `Worker` does work: that profile shows the painting on the main thread.

## Privacy

Localhost URLs and timings only. No user data, credentials or interview content.
