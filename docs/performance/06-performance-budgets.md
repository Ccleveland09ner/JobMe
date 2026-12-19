# 06 — Performance budgets

Part of the [JobMe performance audit](README.md).

## 1. How the budgets were set

- **Core Web Vitals** use Google's "good" thresholds at the **75th percentile of real users** ([web.dev/vitals](https://web.dev/articles/vitals)). Until RUM exists (PERF-032), the lab harness ([07](07-testing-and-validation.md)) is a proxy. Lab TBT is **not** INP.
- **Application budgets** come from the measured baselines below and product needs. Targets are set where the measured cause has a concrete fix in [05](05-implementation-plan.md). They are not guesses at what a fix will achieve. Re-baseline after Phase 1.
- **Thresholds.**
  - **Warning:** a PR comment / manual review.
  - **Failure:** blocks merge, once the check is automated (PERF-036).
  - Failure thresholds sit well above targets to absorb lab noise: 5 runs on one machine varied by up to ±35% on TBT.

## 2. Measured baselines and targets

"Lab desktop" = Intel UHD laptop, Chrome 158, cold profile, median of 5 runs. "Lab mobile" = the same machine with 4× CPU slowdown, 150 ms RTT and 1.6 Mbps. Details in [08 § 4](08-evidence-and-references.md#4-benchmark-configuration).

| Metric | Route / scope | Current baseline | Target | Warning | Failure | Measurement | Owner |
|---|---|---|---|---|---|---|---|
| LCP | `/` | 740 ms desktop; 1,516 ms mobile (lab) | ≤ 2.5 s p75 field; ≤ 1.5 s lab mobile | > 2.0 s lab mobile | > 2.5 s lab mobile | harness; RUM | Landing |
| FCP | `/` | 740 ms desktop; 1,516 ms mobile | ≤ 1.8 s | > 1.8 s lab mobile | > 2.5 s | harness | Landing |
| CLS | all measured routes | 0 | ≤ 0.1 p75 | > 0.05 | > 0.1 | harness; RUM | All |
| TTFB | `/` (local) | 83 ms desktop | ≤ 800 ms p75 field | > 600 ms field | > 800 ms field | RUM (production only) | Infra |
| **TBT (lab)** | `/` cold | **11.6 s desktop; 20.1 s mobile** | ≤ 600 ms desktop; ≤ 2 s mobile after Phase 2–3 (intermediate: ≤ 3 s desktop after Phase 1) | > 2× target | > 3× target | harness | 3D start-up |
| TBT (lab) | `/` warm | 2.9 s desktop | ≤ 300 ms desktop | > 600 ms | > 1 s | harness | 3D start-up |
| **Longest task** | `/` cold | **8.0 s desktop; 8.5 s mobile** | ≤ 200 ms desktop; ≤ 500 ms mobile | > 500 ms desktop | > 1 s desktop | harness | 3D start-up |
| Time until the main thread is free of tasks > 500 ms | `/` cold | 11.6–16.1 s desktop; 24–33 s mobile | ≤ 2 s desktop; ≤ 5 s mobile | > 2× target | > 4× target | harness (`responsiveAt`) | 3D start-up |
| INP | all | not measured (no RUM) | ≤ 200 ms p75 field | > 200 ms | > 500 ms | RUM | All |
| **Eager JS (gzip)** | `/`, `/login` | **515 KB** | ≤ 280 KB (after PERF-008/009) | > 300 KB | > 350 KB | `bundle-budget` script | Frontend |
| Eager JS (gzip) | `/dashboard`, `/interview/new`, `/reports`, `/settings` | 603–633 KB | ≤ 330 KB | > 360 KB | > 420 KB | `bundle-budget` script | Frontend |
| Lazy 3D JS (gzip) | WebGL devices | 96 KB (canvas 55 + loader 34 + dressing 7) | ≤ 110 KB | > 120 KB | > 150 KB | `bundle-budget` script | 3D |
| CSS (gzip) | all | 14–15 KB | ≤ 20 KB | > 20 KB | > 30 KB | `bundle-budget` script | Frontend |
| Fonts | `/` | 8 files, 183 KB | ≤ 4 preloaded files, ≤ 90 KB | > 120 KB | > 180 KB | harness `byType.Font` | Frontend |
| Total transfer before settle | `/` cold | 1,517 KB, 45 requests | ≤ 900 KB before "Step inside"; ≤ 40 requests | > 1,200 KB | > 1,600 KB | harness | Landing |
| 3D assets on the landing page | `/` | GLB 1.13 MB raw (700 KB gzip) + typeface 55 KB | 0 KB of character assets before first street frame + idle; typeface ≤ 55 KB | GLB fetched before first frame | — | harness network list | 3D |
| Audio | per visit | Up to 4.3 MB street + 4.8–6.4 MB per music track after the first gesture | No background audio with Save-Data; ≤ 1 street track per visit; paused tracks stop buffering | — | — | manual network check | Audio |
| **Repeat-visit revalidations** | `/` warm | 13 conditional requests for `public/` assets (`max-age=0`) | 0 | > 3 | > 13 | harness warm | Infra |
| **Idle rendered fps** | `/` at rest | **30.4** | ≤ 10 (clouds only), 0 with reduced motion | > 15 | > 30 | harness | 3D |
| Idle rendered fps | `/dashboard` at rest | **20.1** (521 draws, 562k triangles, 134 ms/s main thread; [01 § 3.2](01-performance-audit.md#32-at-rest-nobody-touching-the-page)) | Keep the rate the animation needs (≤ 20 when silent; 30 only while speaking), but cut its cost: ≤ 350 draws, ≤ 250k triangles, ≤ 60 ms/s main thread | > 90 ms/s | > 134 ms/s | harness | 3D |
| **First visible desk frame** | `/dashboard` cold, direct load | **11.4 s** (blank cream page until then; timed screenshots) | ≤ 2.5 s desktop | > 4 s | > 6 s | harness `sc-t-dashboard` (`shotLog`) | 3D start-up |
| First visible desk frame | `/dashboard` warm repeat visit | **8.3 s** [4.0–8.8] (`sc-8`) | ≤ 1.5 s desktop | > 2.5 s | > 4 s | harness `sc-8` | 3D start-up |
| Frozen interval after first paint | `/login` cold | **8.5 s** (form visible 1.9 s; next frame 11.0 s) | ≤ 200 ms (no screenshot waits longer) | > 500 ms | > 1 s | harness `sc-t-login` | 3D start-up |
| Sign-in reachable without 3D | `/` → "Step inside", WebGL off or GLB blocked | **Fails**: form at opacity 0 | Form at opacity 1 within 1 s | — | Any failure | `h1.mjs` (CI) | Frontend |
| Idle main-thread time | `/` at rest | **428 ms/s cold, 212 ms/s warm** (desktop); 898 ms/s mobile | ≤ 50 ms/s desktop | > 100 ms/s | > 200 ms/s | harness | 3D |
| Triangles per frame | street, idle | **~695k** | ≤ 250k on the street (characters hidden) | > 350k | > 700k | harness | 3D |
| Draw calls per frame | street, idle | ~1,000 | ≤ 600 | > 800 | > 1,100 | harness | 3D |
| Shader programs linked before first interaction | `/` cold | 33–37 | ≤ 15 before first frame; the rest via `compileAsync` | > 20 | > 37 | harness (full GL run) | 3D |
| JS heap after settle | `/` | 31.6 MB cold | ≤ 40 MB | > 50 MB | > 70 MB | harness | All |
| Heap growth over a 20-min interview | room | not measured | < 10% after minute 2 | > 10% | > 25% | soak test | All |
| GPU texture memory | all | ~55 MB (estimated from texture sizes) | ≤ 35 MB | > 55 MB | > 70 MB | `gl.info` dev hook | 3D |
| Auth round trips per signed-in page | all | **2** | ≤ 1 (0 with asymmetric keys + `getClaims`) | > 1 | > 2 | fake-Supabase log | Backend |
| DB stages per page (sequential) | ledger | 3–4 | ≤ 2 | > 2 | > 3 | fake-Supabase log | Backend |
| Redirect hops for a signed-in `/` | `/` | 1 streamed (full page + JS) | 0 page loads (proxy 307) | — | streamed redirect present | curl + harness | Backend |
| API p75 latency (excluding LLM/TTS) | `/turns` | not measured | ≤ 300 ms | > 400 ms | > 600 ms | Server-Timing / logs | Backend |
| DB query p95 | any | not measured | ≤ 50 ms | > 100 ms | > 250 ms | `pg_stat_statements` | Backend |
| **Send → next question audible** | interview | **not measured** (evaluator alone 1.1–3.4 s recorded) | p50 ≤ 2.5 s (PRD), p90 ≤ 4 s | p50 > 2.5 s | p50 > 4 s | PERF-001 marks; RUM | AI |
| Send → first sound (ack) | interview | never (no clips) | ≤ 300 ms | > 500 ms | > 1 s | PERF-001 marks | AI |
| Begin → first question audible | interview | not measured; plan call capped at 12 s | p50 ≤ 8 s including the walk | > 12 s | > 20 s | PERF-001 marks | AI |
| TTS first audio after text is known | interview | not measured (whole-clip) | ≤ 600 ms (design target) | > 1 s | > 2.5 s (fallback threshold) | Server-Timing on `/api/tts` | AI |
| Evaluator latency | per turn | 1.1–3.4 s recorded | p50 ≤ 1.5 s, p90 ≤ 2.5 s, **without quality loss** | p90 > 3 s | p90 > 8 s (timeout) | turn log `evalMs` | AI |
| End → report visible | report | not measured; up to ~7 s of animation + ≤ 35 s server | p50 ≤ 8 s | > 15 s | > 30 s | PERF-001 marks; RUM | AI |
| Click → visible response | desk actions | waits for server render (not measured) | ≤ 100 ms to motion; ≤ 1 s to readable | > 200 ms | > 500 ms to motion | User Timing marks | Frontend |
| Frame time while walking | all walks | not measured | p95 ≤ 33 ms (30 fps floor) on lab mobile | p95 > 50 ms | p95 > 100 ms | Performance panel / rAF deltas | 3D |

## 3. Budgets by route

| Route | Eager JS (gz) | Requests before interactive | Must not load before first interaction | Notes |
|---|---|---|---|---|
| `/` | ≤ 280 KB | ≤ 30 | three.js core in the eager set, supabase-js, GLB, receptionist dressing, room/lobby shaders | The 3D street may load after hydration |
| `/login` | ≤ 280 KB | ≤ 30 | three.js core in the eager set | supabase-js is needed here |
| `/dashboard` | ≤ 330 KB | ≤ 35 | zod | react-pageflip only when the ledger opens |
| `/interview/new` | ≤ 330 KB | ≤ 35 | zod (use `lib/limits.ts`) | — |
| `/interview/[id]` | ≤ 330 KB | ≤ 35 | — | Recruiter and room must be ready; the receptionist need not be drawn |
| `/interview/[id]/report`, `/reports` | ≤ 330 KB | ≤ 35 | zod in the client | — |
| `/settings` | ≤ 300 KB | ≤ 30 | zod | — |

## 4. Monitoring and enforcement

| Budget group | Tool | Where | Phase |
|---|---|---|---|
| Eager JS, CSS, lazy 3D JS | `scripts/perf/bundle-budget.mjs`: build, serve, parse each route's HTML, sum the gzip sizes of the referenced chunks, compare with `docs/performance/budgets.json` | CI, every PR | PERF-036 |
| "No 3D in the eager graph", "supabase client lazy" | `architecture.test.ts` rules | CI, every PR | PERF-008/009 |
| Lab TBT, longest task, idle fps, triangles, transfer | `cdp-run.mjs` scenarios 1–4 | Manually before release; nightly on a GPU runner if one becomes available | PERF-002 |
| Web vitals (LCP, INP, CLS, TTFB) | `useReportWebVitals` → `/api/events` | Production, continuous | PERF-032 |
| Interview stage latency | User Timing + Server-Timing + turn log | Production, continuous | PERF-001, PERF-032 |
| DB latency | `pg_stat_statements` (Supabase dashboard → Query Performance) | Monthly review | — |
| Memory | Soak test ([07 § 5](07-testing-and-validation.md#5-long-running-session-tests)) | Before releases that touch 3D or audio | — |

**Review cadence:** look at RUM p75s and the turn-latency distribution every two weeks once telemetry ships. Re-run the lab baseline after each phase in [05](05-implementation-plan.md), and update this table with the new baseline and date.
