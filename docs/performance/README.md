# JobMe performance audit

**Date:** 2026-12-19 · **Commit audited:** `31de1d9` · **Status:** plan only. No application code has been changed. Implementation starts after this plan is reviewed and approved.

## Executive summary

JobMe feels slow mainly because of **when and how often its 3D building is prepared and drawn**. The building itself is not the problem. Network, payload size and server code are secondary.

All figures are MEASURED on a Windows laptop with integrated Intel graphics, in Chrome, with cold caches, unless stated otherwise:

- **Start-up looks ready, then freezes.** On a first visit, the landing page's headline paints at 0.74 s. The main thread is then blocked by a single **8 s task**, and the page cannot respond to input for **12–16 s** (24–33 s in mobile emulation). About 8.7 s of that is the GPU driver compiling **33–37 shader programs** synchronously. That happens because every scene and both characters are rendered on the very first frame. A repeat visit with a warm shader cache cuts the longest task to 1.9 s.
- **Some pages are blank or frozen.** A direct load of `/dashboard` shows an empty page until **11.4 s**, and still for **~8.3 s** on a warm repeat visit. `/login` paints its form at 1.9 s, then cannot update the screen until **11.0 s**.
- **The building never rests.**
  - At rest, the street re-renders **30 times a second**, drawing ~1,000 draw calls and ~695,000 triangles per frame, including both characters, who are out of view.
  - That costs **21–43% of the main thread** on desktop and ~90% in mobile emulation.
  - The desk redraws at 20 fps.
- **The interview is serial and silent between turns** (VERIFIED from source). After Send:
  1. no acknowledgement plays (the clips were never generated);
  2. the evaluator runs;
  3. only then does the browser ask for speech, which is synthesised as a whole clip before playback.

  Send → next-question latency has never been measured. The PRD target is a 2.5 s median.
- **Late starts.** Report generation (15–35 s) begins only after a ~7 s walk back to the desk. Interview set-up blocks on a plan LLM call while its progress text is hidden.
- **A sign-in dead end.** Without WebGL, **or when the 700 KB character model fails to load**, "Step inside" leads to a blank `/login` (MEASURED). Walks complete only when the 3D camera reports arrival.
- **Smaller items:**
  - three.js (238 KB gzip) and supabase-js (67 KB gzip) are in the eager bundle of every route.
  - Each signed-in page makes 2 serial Auth round trips.
  - Signed-in visits to `/` and `/login` redirect inside the stream instead of with an HTTP 307.
  - `public/` assets are revalidated on every repeat visit.
- **Passed:** JobMe passes most of the SpeedCurve checklist. Text is visible during font load, CLS is 0, there is no third-party code, CSS is small, and the total payload is 1.5 MB. Its failures are concentrated in the two items that matter most for a WebGL app: **main-thread work** and **JS execution time**.

**Every fix in the plan keeps the immersive 3D experience exactly as it looks today**:
- prepare scenes in the background;
- stop redrawing an unchanged scene;
- skip characters the camera cannot see;
- bake deterministic textures at build time;
- overlap the AI and voice stages;
- play acknowledgements immediately.

## Key conclusions

1. **The largest problem is shader compilation (P0).** It is fixable without visual change: compile what the current view needs first and the rest in idle time via `compileAsync`, and switch off three's synchronous shader-error check in production (PERF-010).
2. **Idle rendering is the second-largest cost (P1).** It burns battery and competes with input and audio. It is mostly caused by two timers and by drawing invisible characters (PERF-026, PERF-027).
3. **Interview responsiveness is mostly a perception problem that can be fixed now.** Play acknowledgements (PERF-012); start the report when the interview ends (PERF-017); show the corridor status (PERF-013). Then shorten the real latency: server-started TTS (PERF-019), then streaming TTS (PERF-018). No model is downgraded.
4. **Nothing can be proven in production yet**, because there is no telemetry. PERF-001 (interview stage timings) and PERF-032 (web vitals RUM) are prerequisites for claiming any field improvement.
5. **Backend work is real but secondary** on measured evidence: Auth round trips, serial queries and indexes (PERF-004 to PERF-007, PERF-021 to PERF-025). Region alignment (PERF-007) is unknown and should be checked by the owner first, because a mismatch multiplies every round trip.

## Documents

| Document | Contents |
|---|---|
| [01 — Performance audit](01-performance-audit.md) | Method, evidence classes, baseline, route matrix, Core Web Vitals, waterfall, bundles and dependencies, **all 15 SpeedCurve items**, root causes, Pareto questions, limitations |
| [02 — Frontend and rendering](02-frontend-and-rendering.md) | Next.js and React architecture, bundles, start-up attribution, continuous rendering, three.js costs, resource lifecycle, fonts |
| [03 — Backend and AI latency](03-backend-and-ai-latency.md) | Auth overhead, DB waterfalls and indexes, infrastructure, the per-turn AI and voice pipeline with a stage latency table, interview start and report |
| [04 — Retention and user experience](04-retention-and-user-experience.md) | Journey map of every wait, abandonment risk, perceived-performance fixes, accessibility, privacy-conscious analytics, journey risk table |
| [05 — Implementation plan](05-implementation-plan.md) | Consolidated findings, impact/effort matrix, phased roadmap, **tasks PERF-001 to PERF-040**, recommended first task |
| [06 — Performance budgets](06-performance-budgets.md) | Baselines, targets, warning and failure thresholds, per-route budgets, monitoring |
| [07 — Testing and validation](07-testing-and-validation.md) | How to reproduce every number, scenario matrix, statistics, before/after procedure, functional, visual and soak checks, CI |
| [08 — Evidence and references](08-evidence-and-references.md) | SpeedCurve article, documentation cited, benchmark configuration, limitations, open hypotheses |
| [`benchmarks/2026-12-19/`](benchmarks/2026-12-19/) | The lab harness, scenarios, raw results and screenshots (no secrets; signed-in runs use a minted fake session for a local stand-in) |

## Recommended execution order

| Step | Tasks | Why first |
|---|---|---|
| 0 | **PERF-002** commit the harness; **PERF-001** interview stage timings; **PERF-032** web vitals RUM | Makes every later claim provable |
| 1 | **PERF-008** three.js out of the eager bundle (≈1 hour); **PERF-011** walks without a 3D rig | Trivial, measurable; fixes a real dead end |
| 2 | **PERF-010** shader compilation off the critical path | Largest measured cost (P0) |
| 3 (∥ with 2) | **PERF-012** ack clips → **PERF-017** report at `done` → **PERF-013** corridor status | Cheapest fixes for the moments users read as "broken" |
| 4 | **PERF-026** idle render rate → **PERF-027** culling, static shadows, shared skeletons → **PERF-028** defer and bake characters | Idle cost, then the remaining start-up cost |
| 5 | **PERF-004/005/006** auth and redirects; **PERF-009** lazy supabase-js and zod; **PERF-003** asset caching; **PERF-014** desk feedback | Navigation latency and bytes |
| 6 | **PERF-019 → PERF-018** server-started, then streaming, TTS; **PERF-016, PERF-020, PERF-023** | Real interview latency, once PERF-001 data shows the split |
| 7 | DB (PERF-021, 022, 024, 025), accessibility and remaining P3 items; **PERF-036** CI budgets | Hardening and regression prevention |

The full roadmap with dependencies is in [05 § 2](05-implementation-plan.md#2-phased-roadmap).

## Performance maturity

| Area | Today | Level |
|---|---|---|
| Measurement | No RUM, no web vitals, no interview stage timings, no lab harness in the repository | **1 / 5** — ad hoc |
| Budgets and regression prevention | No bundle, timing or rendering budgets; no CI checks | **1 / 5** |
| Loading strategy | Good basics: lazy 3D scene chunks, `next/font`, immutable static chunks, no third parties. But the 3D preparation is all-at-once, and two heavy libraries are eager | **2 / 5** |
| Rendering efficiency | `frameloop="demand"` is the right foundation, but timers keep it at 30 fps, with no culling of off-screen characters and a per-frame shadow re-render | **2 / 5** |
| Backend and data | RLS already optimised, `submit_turn` is an RPC, one GenAI client. Auth hops and some serial queries remain | **3 / 5** |
| AI and voice latency design | Captions before voice, stale-work guards, and a heuristic fallback are good. But the pipeline is fully serial and non-streamed, with no ack | **2 / 5** |

**Overall: early-stage.** There is a solid architecture with good instincts in places, and **no feedback loop yet**. The plan's Phase 0 and PERF-036 exist to create that loop.

## Highest-priority actions

1. **PERF-010** (P0): compile shaders off the critical path. Target: longest task ≤ 500 ms, and a desk frame within 2.5 s on a direct `/dashboard` load.
2. **PERF-008** (P1): remove three/R3F from the eager bundle (−238 KB gzip on every route).
3. **PERF-011** (P1): make walks resolve without a 3D rig (sign-in dead end).
4. **PERF-012 + PERF-017** (P1): an acknowledgement at Send; start the report when the interview ends.
5. **PERF-026 + PERF-027** (P1): stop redrawing a still scene; stop drawing invisible characters.
6. **PERF-001 + PERF-032** (P1 enablers): measure interview latency and field web vitals, so the improvements above can be proven and kept.

## How improvements will be proven and protected

- **Proof:**
  - Every task names its harness scenarios.
  - Each change is compared before and after over 5 runs, with medians and ranges ([07 § 2](07-testing-and-validation.md#2-before--after-comparison-procedure)).
  - Interview changes are proven with PERF-001's stage timings.
  - Field results come from PERF-032, at p75, segmented by device class.
- **Protection:**
  - PERF-036 puts bundle-size, request-count and lab-timing budgets from [06](06-performance-budgets.md) into CI.
  - `h1.mjs` guards the no-3D sign-in path.
  - RUM alerts on p75 regressions.
