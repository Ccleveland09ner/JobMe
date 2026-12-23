# Benchmarks, 2026-12-23 (PERF-026, and PERF-028 on the GPU)

Evidence for the PERF-026 result, and the corrected PERF-028 A/B, in [05](../../05-implementation-plan.md). Same harness and setup as [2026-12-19](../2026-12-19/README.md): a production build served by `next start` on port 3999, the local Supabase stand-in, all provider keys blank. **Every scenario here sets `"gpu": true`**, and every result's `webgl` field names the Intel GPU.

## Machine state

Windows 11, Intel i5-1334U (10 cores, 12 threads), Intel UHD (ANGLE/D3D11), 8 GB RAM. About 0.8 GB of memory was free, so the machine was paging. Frame rates are set by timers and hold up under that. Main-thread times and load times are noisier: compare only runs taken the same day.

## What is here

| Path | Contents |
|---|---|
| `sc-028-gpu-{on,off}.json`, `ab-028-gpu.sh` | The PERF-028 A/B again, on the GPU: the pixel worker against the page painting (`Worker` hidden). Four alternated cold landings each. Served by the PERF-028 build (commit `4c87594`). |
| `out/028-gpu-{off,on}-{1..4}.json` | Those runs |
| `sc-026-street.json` | Cold landing, quiet window 15–23 s: the clouds drifting |
| `sc-026-street-rest.json` | Cold landing, quiet window 45–53 s: over 20 s without input since the scene showed |
| `sc-026-street-wake.json` | As `street-rest`, with one pointer move at 40 s (`preScript`): the clouds drift again |
| `sc-026-desk.json` | `/dashboard` (desk), signed in to the stand-in, quiet window 25–33 s: the receptionist idle and silent |
| `sc-026-desk-reduced.json` | The same, with `prefers-reduced-motion: reduce` emulated (`reducedMotion`, new in `cdp-run.mjs`) |
| `run-026.sh` | Runs the four main scenarios, three runs each, into `out/026-{before,after}-*.json` |

"Before" is the PERF-028 build (commit `4c87594`); "after" is the same tree plus PERF-026.

Headless Chrome reports no hover-capable pointer, so the mouse parallax stays off in these runs; the measured frames are the clouds' and the characters' own.

## Privacy

Localhost URLs and timings only. No user data, credentials or interview content.
