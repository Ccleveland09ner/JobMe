# 05 — Implementation plan

Part of the [JobMe performance audit](README.md). Every task below can be executed independently by an engineer or a coding assistant. **Status (2026-12-19):** the plan is approved. PERF-008 is implemented. PERF-010 has two increments: the second removes the 2D fallback and adds a loading screen, per the product owner. Both tasks carry a **Result** section with measurements. PERF-011 is superseded (no 2D mode remains). The site fonts changed outside PERF-031 (see its note). PERF-028 has a first increment (2026-12-20): texture painting in a Web Worker, with no measurable gain on the GPU (corrected 2026-12-23). PERF-026 is implemented (2026-12-23). Nothing else is implemented yet.

Conventions:
- Paths are relative to the repository root.
- Line numbers refer to commit `31de1d9`.
- "Harness" means the lab harness in [07](07-testing-and-validation.md).
- Effort: **S** ≤ 1 day, **M** 2–4 days, **L** ≥ 1 week.
- Before writing code, read the relevant guide in `node_modules/next/dist/docs/` (repository rule, `AGENTS.md`).

---

## 1. Prioritisation model

Following SpeedCurve's three principles (reach, measurable validation, easy wins first), each finding was scored on four axes:

1. **Reach:** how many visits and turns it touches.
2. **Measured or verified impact** on a user-visible moment.
3. **Confidence:** MEASURED > VERIFIED > HYPOTHESIS.
4. **Effort and risk.**

There is deliberately no RICE number. With no RUM, "reach" and "impact" are ordinal judgements, and a false decimal would mislead.

| Priority | Meaning |
|---|---|
| **P0** | Blocks or nearly blocks an essential workflow for many users |
| **P1** | Materially degrades a core journey |
| **P2** | Meaningful, narrower or costlier |
| **P3** | Incremental |

### 1.1 Consolidated findings

| ID | Issue | Evidence | Affected routes | User impact | Priority | Effort | Confidence |
|---|---|---|---|---|---|---|---|
| F1 | 3D start-up blocks the main thread: an ~8 s longest task and 11.6 s TBT cold (desktop), 20 s TBT (mobile emulation). Mostly synchronous shader linking (33–37 programs) plus receptionist dressing on the main thread. | MEASURED | All (canvas mounts on every route) | Page looks ready but ignores input for 12–16 s (desktop) and 24–33 s (mobile) on first visit | **P0** | M | High (one GPU) |
| F2 | `/dashboard` (direct load, cold) shows an **empty cream page** until ~11.4 s (FCP 10.7–13.3 s): the first 3D frame is only presented after the compile tasks. `/login` shows its form at 1.9 s, then **freezes** until 11.0 s. | MEASURED (timed screenshots) | `/dashboard`, other desk routes (inferred) | Blank screen for returning users on a new device or cleared cache | **P0** | (fixed by F1 tasks) | High |
| F3 | Continuous ~30 fps full-scene rendering at idle, with ~1,000 draws and ~695k triangles per frame; 21–43% of the main thread at rest (desktop), ~90% (mobile emulation) | MEASURED (landing); VERIFIED (desk, room) | `/`, `/dashboard`, interview room | Battery, heat, jank; competes with input and audio | **P1** | S–M | High |
| F4 | Silence after every answer: no ack clips exist; the ack would fire after the flush anyway | VERIFIED | Interview | Read as "broken", 6–12 times per interview | **P1** | S | High |
| F5 | three.js + R3F (238 KB gz) and supabase-js (67 KB gz) in the eager bundle of every route | MEASURED | All | Slower hydration; CTA later | **P1** | S | High |
| F6 | 2 sequential Supabase Auth round trips per signed-in page; streamed (not HTTP) redirects for signed-in `/` and `/login` | MEASURED | All signed-in | +0.2–0.5 s per navigation (recorded hop cost); double page load | **P1** | S | High |
| F7 | Report generation starts only after the walk back and lift, then takes 15–35 s serially | VERIFIED | Report | Longest wait at the highest-intent moment | **P1** | S–M | High |
| F8 | Whole-clip, base64, non-streamed TTS; 2.5 s timeout covers headers only; 3 serial TTS calls before question 1 | VERIFIED | Interview | Slower voice; robotic fallback on long lines | **P1** | M–L | High |
| F9 | Corridor hold (plan LLM, up to ~16 s) with all progress UI hidden | VERIFIED | Begin | Abandonment during start | **P1** | S | High |
| F10 | Desk actions give no feedback until the server answers; no `loading.tsx` or prefetch on 3 routes | VERIFIED | Desk routes | Dead clicks | **P2** | S–M | High |
| F11 | `public/` audio, GLB and typeface served `max-age=0`; 13 revalidations per repeat visit | MEASURED (`next start`); production UNVERIFIED | All | Extra round trips on repeat visits | **P2** | S | Medium |
| F12 | No telemetry: no web vitals, no client latency marks | VERIFIED | All | Nothing can be proven in the field | **P1** (enabler) | S–M | High |
| F13 | Fonts: 8 preloads, 183 KB, including an unused weight | MEASURED | `/` | Bandwidth contention | **P3** | S | High |
| F14 | **Sign-in path dead-ends on a blank page** whenever the 3D rig is absent: without WebGL, **or after the character GLB fails to load** (any `CanvasErrorBoundary` failure switches the whole building to its 2D fallback). "Step inside" goes to `/login`, but the form stays at opacity 0. | MEASURED (CDP, `--disable-webgl` and GLB blocked) | `/` → `/login`, and every walk, for non-WebGL users or after a GLB failure | Cannot sign in or sign up from the landing CTA | **P1** | S | High |
| F15 | Sequential DB stages: turn résumé load, ledger, report writes; duplicate indexes; unindexed FKs | VERIFIED | Turn, ledger, report, delete | Small per request; adds up per turn | **P2** | S–M | High |
| F16 | One React context re-renders the canvas tree on hover and walks | VERIFIED; cost HYPOTHESIS | In-building | CPU on hover | **P3** | M | Medium |
| F17 | Background audio downloads (2–6 MB per file) ignore Save-Data; paused tracks may keep buffering | VERIFIED; buffering HYPOTHESIS | All | Mobile data and contention | **P2** | S | Medium |
| F18 | No `(building)/error.tsx`: an error remounts the whole 3D layout | VERIFIED | `/`, `/login`, setup, settings, reports | Full 3D restart, with compile | **P3** | S | High |
| F19 | Plan LLM call blocks session creation | VERIFIED | Begin | Start latency | **P2** | M | High |
| F20 | No region pinning; alignment unknown | UNVERIFIED | All server work | Multiplies every round trip | **P2** (owner check) | S | Low |

### 1.2 Impact vs effort

```text
                 LOW EFFORT (S)                              HIGHER EFFORT (M–L)
HIGH      ┌─────────────────────────────────────────┬──────────────────────────────────────┐
IMPACT    │ PERF-008 eager three out                │ PERF-010 shader compile off path     │
          │ PERF-012 ack at click                   │ PERF-028 bake/defer characters        │
          │ PERF-017 report at done                 │ PERF-027 culling + static shadows    │
          │ PERF-026 idle render rate               │ PERF-018 streaming TTS                │
          │ PERF-004/005 proxy redirect, ∥ auth     │ PERF-019 server-started TTS           │
          │ PERF-013 corridor status                │ PERF-016 opening prefetch             │
          │ PERF-001 latency marks                  │                                       │
          │ PERF-011 walks without a 3D rig         │                                       │
          ├─────────────────────────────────────────┼──────────────────────────────────────┤
LOWER     │ PERF-031 fonts  PERF-030 no-store       │ PERF-034 context split                │
IMPACT    │ PERF-009 lazy supabase/zod              │ PERF-035 measure during lift          │
          │ PERF-003 asset caching                  │ PERF-023 plan precompute              │
          │ PERF-021/022/025 DB                     │ PERF-024 file_report RPC              │
          │ PERF-038 error boundary PERF-039 micro  │ PERF-037 GLB/afro (visual sign-off)   │
          │                                         │ PERF-033 adaptive DPR                 │
          └─────────────────────────────────────────┴──────────────────────────────────────┘
```

### 1.3 Postponed or rejected

| Item | Decision | Why |
|---|---|---|
| React Compiler (`reactCompiler: true`) | **Postpone** | Measured bottlenecks are GPU/start-up and network, not React commits. Needs a full regression pass. Revisit after PERF-034 with Profiler data. |
| `cacheComponents` / PPR / static landing | **Reject for now** | Every route is per-user or checks the session. The layout's `useSearchParams` would client-render content and drop the LCP `<h1>` from the HTML ([02 § 3](02-frontend-and-rendering.md#3-nextjs-rendering-and-navigation)). |
| KTX2/Basis textures | **Postpone** | ~200 KB transcoder; only justified once GPU memory on low-end devices is shown to be a problem (after PERF-037). |
| Draco for the GLB | **Reject** | Already meshopt + quantised + WebP; Draco adds nothing. |
| Geometry merging / instancing of scene props | **Postpone** | ~1,000 draws per frame is dominated by the characters and shadow pass. Re-measure after PERF-027. |
| Lowering `EVAL_TIMEOUT_MS` or switching to a weaker model | **Reject** | Trades interview quality for latency; masking (ack) and overlap (TTS) address the experience instead. |
| Removing characters, sky, shadows, music or walks | **Reject** | Constraint: preserve the immersive identity. All fixes above keep them. |
| Lighthouse score targets | **Reject as a goal** | Lighthouse in CI uses software GL; use it only for bytes, requests, CLS. |
| Service worker / offline caching | **Postpone** | Adds complexity; versioned long-lived caching (PERF-003) gets most of the repeat-visit benefit. |
| HTTP/3 or CDN changes | **N/A** | Vercel already provides HTTP/2+ and a CDN. Verify only (PERF-007). |

---

## 2. Phased roadmap

Phases are ordered by measured impact. Within a phase, tasks marked ∥ can run in parallel.

| Phase | Task ID | Task | Dependencies | Effort | Expected impact |
|---|---|---|---|---|---|
| 0 Baseline | PERF-001 | Interview latency marks + Server-Timing + token logging | — | S | Makes interview latency measurable |
| 0 | PERF-002 | Commit the lab harness and baseline | — | S | Repeatable before/after |
| 0 | PERF-032 | Web vitals + interview latency RUM | PERF-001 | M | Field truth (p75) |
| 1 Quick wins | PERF-008 ∥ | Remove three/R3F from the eager bundle | PERF-002 | S | −238 KB gz eager JS on every route (MEASURED size) |
| 1 | PERF-009 ∥ | Lazy supabase client; zod out of client | PERF-002 | S | −67 KB gz (landing/login), −90 KB gz (4 routes) |
| 1 | PERF-026 ∥ | Idle render rate, reduced motion, parallax coalescing | PERF-002 | S | Idle fps 30 → ≤ 10 on street; main-thread time at rest cut (to measure) |
| 1 | PERF-012 ∥ | Ack clips at the click | — (owner approves the one-off TTS cost) | S | Silence after Send removed |
| 1 | PERF-017 ∥ | Start the report when the interview ends | PERF-001 | S–M | ~7 s of serial animation overlapped |
| 1 | PERF-013 ∥ | Visible and announced corridor status | — | S | Feedback during up to ~16 s |
| 1 | PERF-004 ∥ | Redirects in proxy (307) | — | S | Removes a full page + JS load for returning users |
| 1 | PERF-005 ∥ | Parallel page auth + queries | — | S | −1 serial round trip per page |
| 1 | PERF-015 ∥ | Visible CTA until first 3D frame; Suspense around landing lettering | — | S | CTA visible at hydration |
| 1 | PERF-011 | Walks resolve when there is no 3D rig (H1 confirmed) | — | S | Sign-in reachable without WebGL or after a GLB failure |
| 1 | PERF-030, PERF-031, PERF-038, PERF-039 ∥ | No-store on APIs; fonts; error boundary; per-frame DOM work | — | S each | Small, safe |
| 2 3D start-up & rendering | PERF-010 | Shader compilation off the critical path | PERF-002 | M | Largest measured cost: up to ~8.7 s of TBT is the cold-vs-warm compile gap |
| 2 | PERF-028 | Defer characters on the street; bake textures and dressing | PERF-010 | M | 0.6–2.7 s receptionist JS removed from first load (MEASURED self time) |
| 2 | PERF-027 | Character visibility/culling, shared skeleton, static shadow map | PERF-026 | M | Triangles and draws per frame cut (target ≤ 250k / ≤ 600) |
| 2 | PERF-033 | Adaptive DPR (PerformanceMonitor) | PERF-027 | S–M | Low-end frame stability |
| 2 | PERF-037 | GLB pruning; afro simplification (visual sign-off) | PERF-027 | M | GPU memory and triangles |
| 3 Frontend & navigation | PERF-014 | Optimistic desk actions, `loading.tsx`, prefetch | PERF-005 | S–M | Click → motion ≤ 100 ms |
| 3 | PERF-035 | Measure and paginate during the lift | PERF-014 | M | Click → readable shortened |
| 3 | PERF-034 | Split the building context | — | M | Fewer canvas re-renders |
| 3 | PERF-003 | Long-lived caching for versioned public assets | — | S | 0 revalidations on repeat visits |
| 4 Backend | PERF-006 | `getClaims()` + `React.cache` | Owner confirms asymmetric keys | S | −1–2 Auth RTs per page/API call |
| 4 | PERF-007 | Region alignment | Owner check | S | Every RT shorter if misaligned |
| 4 | PERF-021 ∥ | Résumé facts in the turn load query | — | S | −1 RT per turn |
| 4 | PERF-022 ∥ | Ledger single query; `/reports` without redirect | — | S | −1–2 DB stages; −1 request |
| 4 | PERF-024 | `file_report` RPC | PERF-017 | M | −1 RT; transactional |
| 4 | PERF-025 ∥ | Index migration | — | S | Cheaper writes and deletes |
| 5 AI & voice | PERF-016 | Split and prefetch the opening lines | PERF-001 | S–M | One fewer serial TTS wait before Q1 |
| 5 | PERF-019 | Server-started TTS | PERF-001, PERF-006 | M | Removes response → TTS-request gap |
| 5 | PERF-018 | Streaming TTS | PERF-019 | M–L | First audio no longer waits for whole clip |
| 5 | PERF-020 | Output caps + token telemetry | PERF-001 | S | Evaluator decode bounded (verify quality) |
| 5 | PERF-023 | Plan precompute | PERF-001 | M | Corridor hold shortened |
| 6 Perceived perf & retention | PERF-029 | Background audio data-saving | — | S | Less contention on mobile |
| 6 | PERF-040 | Funnel events + holdback flags | PERF-032 | M | Retention hypotheses testable |
| 7 Continuous | PERF-036 | CI bundle budget + architecture rules + release lab check | PERF-008, PERF-002 | S–M | Regressions caught |

**Sequential constraints:**
- 001 → (017, 016, 019, 020, 023), and 002 → (008, 010, 026, 027).
- 010 → 028.
- 026 → 027 → (033, 037).
- 005 → 014.
- 032 → 040.
- 019 → 018.
- Owner checks → (006, 007).

**Safe to parallelise:** all of Phase 1 except 011, and Phase 4's DB tasks.

---

## 3. Tasks

### PERF-001 — Instrument interview latency stages

**Priority:** P1 (enabler) · **Classification:** Monitoring

**Problem:** No end-to-end interview latency has ever been measured. The PRD target (send → question audible ≤ 2.5 s median) cannot be checked.

**Evidence:** VERIFIED. There are no client marks. The turn route logs only `evalMs`, `saveMs`, `totalMs` (`src/app/api/sessions/[id]/turns/route.ts:69-83`). `thoughtTokens` is computed in `src/lib/ai/llm.ts` but not logged.

**Root cause:** Telemetry was added only for the evaluator.

**Affected user journeys:** Begin → first question; every answer; report.

**Affected files:**
- `src/components/room/useTurnSubmission.ts`
- `src/lib/voice/tts.ts`
- `src/components/room/useRoomSpeech.ts`
- `src/components/setup/useBeginInterview.ts`
- `src/app/api/sessions/[id]/turns/route.ts:69-83`
- `src/app/api/sessions/route.ts`
- `src/app/api/tts/route.ts`
- `src/lib/ai/llm.ts:66-84`
- New: `src/lib/perf/marks.ts`, `src/lib/perf/server-timing.ts`

**Proposed solution:** Client User Timing marks at named points, `Server-Timing` headers on three routes, and extended server logs. No content, only durations and token counts.

**Implementation steps:**
- [ ] Create `src/lib/perf/marks.ts` with `mark(name)` and `measure(name, start, end)`. Both are no-ops when `performance` is unavailable.
- [ ] Client turn marks: `turn:click` in the submit handler (`InterviewRoom.tsx:111-114` → `useTurnSubmission`), `turn:flushDone` after `finishVoice()`, `turn:reqStart` / `turn:resp` around `submitTurn`.
- [ ] Client TTS marks in `tts.ts`: `tts:req`, `tts:headers`, `tts:decoded`, and `tts:playing` (on the `playing` event).
- [ ] Measures: `send→voice = turn:click → tts:playing`; `turn:server = reqStart → resp`.
- [ ] Start-path marks: `begin:click`, `session:resp` (`useBeginInterview.ts`), `room:mount`, `greet:playing`, `q1:playing`.
- [ ] Create `src/lib/perf/server-timing.ts`: a tiny accumulator `{ start(name), end(name), header() }`.
- [ ] Use it in `/turns` (auth, load, resume, eval, save), `/sessions` (auth, reads, plan, insert) and `/tts` (auth, upstream_ttfb, upstream_total). Set the `Server-Timing` header on the response.
- [ ] Extend the existing `after()` log line with `authMs`, `loadMs`, `resumeMs`, `promptTokens`, `outputTokens`, `thoughtTokens` and `cachedTokens` (from `usageMetadata`).
- [ ] Unit test: the header format, and that no prompt or transcript text is ever included.

**Alternative approaches:** OpenTelemetry (`02-guides/open-telemetry.md`). It is heavier than needed now; revisit if a tracing backend is adopted.

**Expected performance impact:** None directly. It enables every interview-latency claim.

**Engineering effort:** S (half a day to a day).

**Dependencies:** None.

**Risks:** Header leakage of internals. `Server-Timing` exposes only durations; acceptable, or restrict it to non-production with an env flag.

**Acceptance criteria:**
- [ ] Functional behaviour preserved.
- [ ] `performance.getEntriesByName('send→voice')` is populated after each turn in a local run.
- [ ] DevTools shows `Server-Timing` on all three routes.
- [ ] No content is logged.
- [ ] `npm test`, `npm run typecheck` and `npm run lint` pass.

**Verification:**
1. Run the local room fixture ([07 § 1.4](07-testing-and-validation.md#14-extending-the-harness-to-the-room-and-report)) with `?input=typed` and blank keys.
2. Answer 3 turns and read the measures in the console.
3. `curl -si -X POST …/turns` against the local server and inspect the `server-timing` header.

**Rollback:** Revert the commit. The marks are inert.

---

### PERF-002 — Commit the lab harness and baseline

**Priority:** P1 (enabler) · **Classification:** Monitoring

**Problem:** The measurements in this audit came from scripts in a scratch directory.

**Evidence:** The harness and raw results are saved in `docs/performance/benchmarks/2026-12-19/`.

**Root cause:** The harness was written for this audit in a scratch directory. The repository has no performance tooling (`package.json` scripts include `probe` and `probe:eval` for providers, nothing for the browser).

**Affected user journeys:** All, indirectly.

**Affected files:**
- New: `scripts/perf/fake-supabase.mjs`, `scripts/perf/mint.mjs`, `scripts/perf/cdp-run.mjs`, `scripts/perf/scenarios/*.json`, `scripts/perf/README.md`
- `package.json` (new scripts)

**Proposed solution:** Move the harness from the benchmarks folder into `scripts/perf/`. Add `npm run perf:lab -- <scenario>`, plus a wrapper that builds with stand-in env, starts both servers, runs, stops them, and deletes `.next` afterwards.

**Implementation steps:**
- [ ] Copy the files and parametrise the Chrome path via `CHROME_PATH`, defaulting to the Windows path or `which google-chrome`.
- [ ] Add a scenario for the interview room once the fixture exists ([07 § 1.4](07-testing-and-validation.md#14-extending-the-harness-to-the-room-and-report)).
- [ ] Add `scripts/perf/compare.mjs` that prints before/after medians, ranges and the % change for two result files.
- [ ] Document it in `scripts/perf/README.md`, including the warning to rebuild normally afterwards.

**Alternative approaches:** Lighthouse CI. It uses software GL in CI, which hides the GPU-specific findings; complementary only.

**Expected performance impact:** Enabler.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** Someone runs it with real keys. The wrapper must force-blank every provider key and the Supabase URL in the child env.

**Acceptance criteria:**
- [ ] `npm run perf:lab -- landing-desktop` reproduces the baseline within its recorded ranges on the audit machine.
- [ ] No secrets are read or written.

**Verification:** Run it twice; compare with `benchmarks/2026-12-19/out/`.

**Rollback:** Delete `scripts/perf/`.

---

### PERF-003 — Long-lived caching for public assets

**Priority:** P2 · **Classification:** Quick win / Infrastructure

**Problem:** Audio, the GLB, the typeface and receptionist clips are served `Cache-Control: public, max-age=0`. Every repeat visit revalidates them: 13 conditional requests on the warm landing run.

**Evidence:**
- MEASURED: `curl -I` on `next start` for `/models/recruiter.glb`, `/audio/music/*.mp3` and `/fonts/*.json`.
- VERIFIED: Next docs, `03-api-reference/03-file-conventions/public-folder.md`: "Next.js cannot safely cache assets in the `public` folder because they may change… `Cache-Control: public, max-age=0`".
- Production on Vercel: UNVERIFIED (no URL).

**Root cause:** Unhashed filenames in `public/`.

**Affected user journeys:** All repeat visits.

**Affected files:**
- `next.config.ts`
- `src/components/room/Recruiter3D.tsx` (`RECRUITER_MODEL`)
- `src/components/three/lettering.ts` (`LETTERING_FONT`)
- `src/components/building/music.ts`, `sky/sounds.ts`, `src/components/receptionist/clips.ts` (paths)

**Proposed solution:** Put versioned assets under a content-hashed or versioned path and give that path a long `max-age` with `immutable`.

**Implementation steps:**
- [ ] Move the assets to `public/v1/…` (or add the content hash to each filename).
- [ ] Update the constants that reference them.
- [ ] In `next.config.ts` add `async headers()` returning `{ source: '/v1/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }`. See `03-api-reference/05-config/01-next-config-js/headers.md`.
- [ ] Document "bump the version when an asset changes" in `public/v1/README`.
- [ ] Leave unversioned paths at the default.

**Alternative approaches:** A `max-age=86400, stale-while-revalidate=604800` on the current paths. Less effective, but no renames.

**Expected performance impact:** Repeat visit: 13 → 0 conditional requests (MEASURED count today). Bytes saved are small, because 304s are tiny. The gain is round trips on high-latency links.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** A stale asset if someone edits a file without bumping the version. Mitigate with a test asserting that the `public/v1` filenames match a manifest of hashes.

**Acceptance criteria:**
- [ ] Warm landing run shows 0 requests for `/v1/*`.
- [ ] Headers are verified on a Vercel preview.

**Verification:** Harness `sc-2-landing-warm`; `curl -sI https://<preview>/v1/models/recruiter.glb`.

**Rollback:** Revert the config and paths.

---

### PERF-004 — Decide signed-in/out redirects in `proxy.ts`

**Priority:** P1 · **Classification:** Quick win

**Problem:** A signed-in user opening `/` (or `/login`) receives a 200 page that streams `NEXT_REDIRECT` plus `<meta http-equiv="refresh" content="1;url=/dashboard">`. The browser downloads about 515 KB gz of JS and boots before navigating. `/login` chains `/` → `/dashboard`.

**Evidence:** MEASURED. `curl -H "Cookie: <fake session>" http://localhost:3999/` returns 200 with `NEXT_REDIRECT;replace;/dashboard;307;` in the body, and `/login` with `NEXT_REDIRECT;replace;/;307;`.

**Root cause:** `redirect()` runs inside a page under a layout that has already started streaming (the `<Suspense>` around `StationLayer`, `src/app/(building)/layout.tsx:29-31`), so an HTTP 3xx is no longer possible.

**Affected user journeys:** Returning users opening the home page or a bookmark; signed-in users hitting `/login`.

**Affected files:**
- `src/proxy.ts`
- `src/lib/supabase/middleware.ts:31` (return the user from `updateSession`)
- `src/app/(building)/page.tsx:11`
- `src/app/(building)/login/page.tsx:12-18` (keep these as defence in depth)

**Proposed solution:**
- Have `updateSession` return `{ response, user }`.
- In `proxy`: if `user` and the path is `/` or `/login`, return `NextResponse.redirect(new URL('/dashboard', request.url))`.
- If there is no `user` and the path is protected (`/dashboard`, `/interview`, `/reports`, `/settings`), redirect to `/login`.
- Copy the refreshed cookies onto the redirect response, as the Supabase SSR guide requires.

**Implementation steps:**
- [ ] Read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md`.
- [ ] Change `updateSession` to also return the user.
- [ ] Add the redirect logic with an explicit protected-prefix list.
- [ ] Copy `supabaseResponse.cookies` to the redirect response.
- [ ] Add a unit test for `proxy` covering both directions, and that cookies are carried over.

**Alternative approaches:** Remove the Suspense boundary so page redirects become real 3xx. Rejected: `useSearchParams` in `StationLayer` needs it.

**Expected performance impact:** Returning user on `/` goes from one full landing load (HTML + ~515 KB gz JS + hydration) plus a `/dashboard` load, to a single `/dashboard` load after a 307. The time saved must be measured.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:**
- Cookie loss on redirect leads to sign-out loops. The test above covers it.
- Prefetch requests also run proxy; redirects of RSC prefetches are handled by Next.

**Acceptance criteria:**
- [ ] `curl -sI -H "Cookie: …" localhost:3999/` gives `307 location: /dashboard`.
- [ ] A signed-out `/dashboard` gives `307 /login`.
- [ ] Existing route tests pass.

**Verification:** curl as above; harness run from `/` with the cookie: `finalUrl` is `/dashboard` and there is one document request.

**Rollback:** Revert; the page-level redirects still work.

---

### PERF-005 — Run page auth in parallel with page queries

**Priority:** P1 · **Classification:** Quick win

**Problem:** Each signed-in page awaits `requireUser()` (an Auth round trip) before starting its queries.

**Evidence:**
- MEASURED order in the stand-in log: 2 × `/auth/v1/user`, then queries.
- VERIFIED code: `dashboard/page.tsx:21-43`, `interview/new/page.tsx`, `settings/page.tsx`, `reports/page.tsx`, `interview/[id]/page.tsx:23-28`, `interview/[id]/report/page.tsx`.

**Root cause:** A sequential `await`.

**Affected user journeys:** Every in-building navigation.

**Affected files:** The six pages above.

**Proposed solution:** `const [user, data] = await Promise.all([requireUser(), loader(supabase)])`. RLS makes an anonymous query return nothing; the code still redirects when `user` is null.

**Implementation steps:**
- [ ] For each page, identify loaders that do not need `user.id` as input, and pass `user.id`-free variants (RLS filters by `auth.uid()`).
- [ ] Where a loader needs `user.id` (e.g. `loadProfile`), use the JWT `sub` from `getClaims()` after PERF-006, or keep it sequential.
- [ ] Keep `requireUser()` semantics: the redirect still happens before any data renders.

**Alternative approaches:** Skip the page-level check entirely and rely on proxy. Rejected: defence in depth.

**Expected performance impact:** −1 serial Auth round trip per page: 100–270 ms by the recorded hop cost (not re-measured).

**Engineering effort:** S.

**Dependencies:** None (PERF-006 improves it further).

**Risks:** A loader that throws for an anonymous user must not crash before the redirect. Wrap with `.catch`, or order the checks.

**Acceptance criteria:**
- [ ] With the stand-in at a 150 ms delay (`fake-supabase.mjs 54399 150`), TTFB of `/settings` drops by about 150 ms (median of 5).
- [ ] Tests pass.

**Verification:** Run the stand-in with delay; `curl -w "%{time_starttransfer}"` 5× before and after.

**Rollback:** Revert per page.

---

### PERF-006 — `getClaims()` with `React.cache`, for pages and API routes

**Priority:** P1 · **Classification:** Tactical

**Problem:** Two Auth network round trips per page, and one per API call, including every `/api/tts` line.

**Evidence:**
- MEASURED count: 2 per page.
- VERIFIED: `src/lib/auth.ts:24-33`; `src/lib/supabase/middleware.ts:31`; API routes listed in [03 § 2](03-backend-and-ai-latency.md#2-authentication-overhead).
- `getClaims` exists in the installed `@supabase/auth-js` 2.116.0 (`GoTrueClient.js:5510`).

**Root cause:** `getUser()` always calls the Auth server.

**Affected user journeys:** All signed-in.

**Affected files:**
- `src/lib/auth.ts`
- `src/lib/supabase/middleware.ts`
- `src/app/api/**/route.ts` (they use `getUserOrNull`)

**Proposed solution:**
- `getUserOrNull = cache(async () => { const { data } = await supabase.auth.getClaims(); return data?.claims ? { id: claims.sub, email: claims.email } : null })`.
- In proxy, use `getClaims()`. It refreshes an expiring session through the same cookie mechanics.
- Keep `getUser()` for account-sensitive server actions.

**Implementation steps:**
- [ ] **Owner:** confirm asymmetric JWT signing keys (Supabase → Auth → JWT Signing Keys) and the JWT expiry. If HS256, migrate the keys first (Supabase docs: signing keys), or accept no gain.
- [ ] Read the installed `GoTrueClient.d.ts` for `getClaims` options.
- [ ] Implement and wrap with `React.cache` (from `react`).
- [ ] Add tests: an expired token gives null; a valid token gives the user; no network call when JWKS is cached (mock fetch).
- [ ] Security review note in the PR: revocation latency equals the JWT expiry.

**Alternative approaches:** Pass the user from proxy via a request header. Rejected: a spoofing risk unless the inbound header is stripped.

**Expected performance impact:** With asymmetric keys, 2 → 0 Auth network round trips per page (after the JWKS is cached per instance), and 1 → 0 per API call. With HS256, no change.

**Engineering effort:** S (plus the owner's key check).

**Dependencies:** Owner confirmation.

**Risks:**
- Revoked sessions keep working until expiry. RLS still validates the JWT, and sign-out deletes the cookie.
- The JWKS fetch on cold instances.

**Acceptance criteria:**
- [ ] The stand-in log shows 0 `/auth/v1/user` calls per navigation (with a JWKS endpoint added to the stand-in).
- [ ] Sign-in, sign-out and the expired-session path still work.

**Verification:** Stand-in log counts; manual sign-in and sign-out on a preview.

**Rollback:** Revert `auth.ts` and `middleware.ts`.

---

### PERF-007 — Verify and align function and database regions

**Priority:** P2 · **Classification:** Infrastructure

**Problem:** Unknown. Every serial Supabase round trip pays the inter-region RTT if Vercel Functions and Supabase are far apart.

**Evidence:** UNVERIFIED. There is no `vercel.json` and no `preferredRegion`. `README.md:218` only advises it.

**Root cause:** No region is pinned anywhere (`vercel.json` absent, no `preferredRegion`). Vercel's default Functions region is independent of the Supabase project's region.

**Affected user journeys:** All server work.

**Affected files:** Possibly the route segment config `export const preferredRegion = '<region>'` in API routes, or the Vercel project settings.

**Proposed solution:** The owner checks the Supabase region (Settings → General) and the Vercel Functions region. If they differ, set the Functions region to match. Then measure `authMs`/`loadMs` (PERF-001) before and after.

**Implementation steps:**
- [ ] Check both regions.
- [ ] Change the Vercel project Functions region, or add `preferredRegion` (docs: `02-route-segment-config/preferredRegion.md`).
- [ ] Compare `loadMs` p50 over 20 turns before and after.

**Alternative approaches:** None needed.

**Expected performance impact:** If misaligned (for example US-East ↔ EU), roughly 80–100 ms saved per serial round trip by typical inter-region RTTs. That is an estimate, not measured.

**Engineering effort:** S.

**Dependencies:** PERF-001 to measure.

**Risks:** None.

**Acceptance criteria:**
- [ ] Regions documented in `README.md`.
- [ ] `loadMs` p50 recorded before and after.

**Verification:** Server logs.

**Rollback:** Revert the region setting.

---

### PERF-008 — Remove three.js and R3F from the eager bundle

**Priority:** P1 · **Classification:** Quick win

**Problem:** three core + fiber (910 KB raw, 238 KB gz) load and parse before hydration on every route. That defeats the `dynamic(…, { ssr: false })` split of `BuildingCanvas`.

**Evidence:**
- MEASURED: chunk `1zvch0hhpvmnc.js` (contains `WebGLRenderer`) is referenced in the HTML of `/`, `/login`, `/dashboard`, `/interview/new`, `/settings` and `/reports`.
- VERIFIED: the import-graph trace finds exactly one static chain: `src/app/(building)/layout.tsx:14,27` → `src/components/receptionist/ReceptionistBubble.tsx:16` (imports `BUBBLE_ANCHOR`, `TAIL_TIP`) → `src/components/receptionist/BubbleAnchor.tsx:10-22` (`useFrame`, `* as THREE`, module-scope `new THREE.Vector3`).

**Root cause:** Shared constants live in a 3D module.

**Affected user journeys:** Every first load.

**Affected files:**
- `src/components/receptionist/BubbleAnchor.tsx`
- `src/components/receptionist/ReceptionistBubble.tsx`
- New: `src/components/receptionist/bubble.ts`
- `src/lib/architecture.test.ts`

**Proposed solution:** Move `BUBBLE_ANCHOR` and `TAIL_TIP` into a dependency-free `bubble.ts`, imported by both files. Add an architecture rule.

**Implementation steps:**
- [ ] Create `bubble.ts` exporting `BUBBLE_ANCHOR` and `TAIL_TIP`.
- [ ] `BubbleAnchor.tsx` imports them from `./bubble`, and re-exports for compatibility only if needed.
- [ ] `ReceptionistBubble.tsx` imports from `./bubble`.
- [ ] Add a rule to `architecture.test.ts`: files reachable from `src/app/(building)/layout.tsx` and the `(building)` pages, excluding everything under `BuildingCanvas`'s dynamic import, must not value-import `three`, `@react-three/*` or `gsap`. Reuse the test's existing import walker.
- [ ] `next build`; confirm `WebGLRenderer` no longer appears in any chunk referenced by `/`'s HTML.

**Alternative approaches:** None simpler.

**Expected performance impact:**
- Eager JS on `/`: 515 → about 277 KB gz (MEASURED arithmetic: chunk size removed).
- The chunk still loads lazily on WebGL devices.
- The effect on time-to-hydration and TBT must be measured (mobile scenario).

**Engineering effort:** S (about 1 hour plus the test).

**Dependencies:** PERF-002 for measurement.

**Risks:** Near zero. Turbopack may split chunks differently; verify that the canvas still loads.

**Acceptance criteria:**
- [ ] No eager chunk on any route contains `WebGLRenderer`.
- [ ] 3D renders as before (screenshots at street and desk).
- [ ] The architecture test fails if the import is reintroduced.

**Verification:** The bundle check script (PERF-036, or the one-liner in [07](07-testing-and-validation.md)); harness `sc-1` and `sc-3` before and after.

**Rollback:** Revert.

**Result (implemented 2026-12-19, not yet released):**
- Done as proposed. `bubble.ts` holds the constants. The new rule in `architecture.test.ts` walks the static imports of every route entry (`app/**/page|layout|loading|error|not-found|template.tsx`). It fails if any of them reaches `three`, `@react-three/*` or `gsap`. Checked: it fails on the old import chain.
- MEASURED eager JS (gzip, same method as the audit):

  | Route | Before | After |
  |---|---|---|
  | `/` | 515 KB | 270 KB |
  | `/login` | 514 KB | 269 KB |
  | `/dashboard` | 633 KB | 385 KB |
  | `/interview/new` | 628 KB | 381 KB |
  | `/settings` | 603 KB | 355 KB |
  | `/reports` | 633 KB | 385 KB |

  No eager chunk contains `WebGLRenderer`.
- MEASURED `sc-1` (desktop cold, 5 runs):
  - TBT 11,612 → 9,640 ms; the ranges don't overlap.
  - Longest task 8,031 → 6,634 ms.
  - FCP 740 → 620 ms.
- MEASURED `sc-3` (mobile emulation, 2 × 5 runs): **no improvement.** TBT 20,053 → 24,034 / 24,268 ms (ranges overlap); first 3D draw 6.1 → 6.8–7.2 s. Plausibly three now starts downloading only after hydration on the throttled link. The lab machine was also short of memory during these runs.
- Evidence: `benchmarks/2026-12-19/out/after/perf-008-*`.

---

### PERF-009 — Lazy-load the Supabase browser client; keep zod out of client bundles

**Priority:** P2 · **Classification:** Quick win

**Problem:**
- supabase-js (67 KB gz) is eager on every route, including the anonymous landing.
- zod (90 KB gz) is eager on `/dashboard`, `/interview/new`, `/reports` and `/settings`.

**Evidence:**
- MEASURED: chunk tags in the route HTML.
- VERIFIED supabase chain: `ReceptionistProvider.tsx:37` imports `lib/supabase/client`, which is used only in `visitor()`/`markWelcomed` (`:184,:203`).
- VERIFIED zod chains: `SetupForm.tsx → lib/frontend/setup.ts → lib/schemas.ts` and `Ledger → LedgerPages → lib/frontend/report-document.ts → lib/plan.ts → lib/schemas.ts`.

**Root cause:** Static imports of a client and of a schema module, for a constants object.

**Affected user journeys:** All first loads.

**Affected files:**
- `src/components/receptionist/ReceptionistProvider.tsx:37,184,203`
- `src/lib/schemas.ts`
- New: `src/lib/limits.ts`
- `src/components/setup/SetupForm.tsx:34`, `JobDescriptionField.tsx:11`
- `src/components/settings/AccountNote.tsx:12`
- `src/lib/frontend/setup.ts:9`, `profile.ts:3`
- `src/lib/frontend/report-document.ts`, `src/lib/plan.ts`

**Proposed solution:**
1. `const { createClient } = await import("@/lib/supabase/client")` inside the two callbacks.
2. Move `LIMITS` to `lib/limits.ts` (no imports) and re-export it from `schemas.ts`.
3. Split `report-document.ts` into client-safe helpers (`reportPath`, `folderFlow`, tab mappers) and the server loader that calls `parsePlan`. Send the parsed shape from the server.

**Implementation steps:**
- [ ] Apply (1), (2) and (3).
- [ ] Add architecture rules: `lib/supabase/client` is imported only dynamically from `ReceptionistProvider` (login, ReportsFolder and AccountNote keep their own static imports where needed); no client component imports `lib/schemas`.
- [ ] Build and confirm the chunk tags per route.

**Alternative approaches:** `optimizePackageImports`. It does not help here: zod's schemas are built at module top level.

**Expected performance impact:** `/` and `/login` −67 KB gz; the four routes −90 KB gz (MEASURED chunk sizes; the exact split depends on Turbopack chunking).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** The greeting lookup is delayed by the dynamic import. It already has a 2 s timeout fallback, so the bubble still works.

**Acceptance criteria:**
- [ ] The chunk containing `GoTrueClient` is absent from `/`'s HTML.
- [ ] `ZodError` is absent from all route HTML chunks.
- [ ] Greeting, login and settings work.

**Verification:** Chunk-tag script; manual greeting on the stand-in.

**Rollback:** Revert.

---

### PERF-010 — Take shader compilation off the critical path

**Priority:** P0 · **Classification:** Architectural

**Problem:** On a first visit the main thread is blocked for about 8 s in one task, and about 11.6 s of TBT on desktop (20 s in mobile emulation), largely waiting for the driver to compile and link 33–37 shader programs. `/dashboard` loaded directly shows nothing contentful until this finishes (FCP 10.7–13.3 s).

**Evidence:** MEASURED (Intel UHD, ANGLE/D3D11):
- GL attribution run: 33–37 `linkProgram` calls; 8.3–9.8 s inside `getProgramInfoLog`.
- Cold vs warm GPU shader cache: TBT 11.6 s → 2.9 s, longest task 8.0 s → 1.9 s.
- `/dashboard` cold: FCP coincides with the end of the second long task in all 5 runs.
- `/dashboard` **warm** repeat visit (`sc-8`, 5 runs): FCP still 8,292 ms [3,964–8,756], longest task 4,626 ms. Returning users landing on the desk are affected too, not only first visits.
- Warm attribution (`sc-11`): shader linking falls to ~0.6 s, so the warm desk cost is mostly JavaScript scene preparation and dressing. **Step 2 of this task (render only the current station first) and PERF-028 address it; step 1 (`checkShaderErrors`) does not.**
- Timed screenshots (1 run each, `t-login` / `t-dashboard`):
  - On `/dashboard` the frame at 0.9 s is an empty cream page. The next frame the browser could produce came at 11.4 s, and it already shows the finished desk.
  - On `/login` the clipboard form is on screen at 1.9 s. After that, no new frame can be produced until 11.0 s. The form is visible but frozen, so typing and clicks get no visible response for about 9 s.
- three's `debug.checkShaderErrors` defaults to true (`node_modules/three/src/renderers/WebGLRenderer.js:182`).
- `compile()` walks only visible objects (`WebGLRenderer.js:1408,1426`). `compileAsync` polls `KHR_parallel_shader_compile` (`:1515-1555`).

**Root cause:**
- All five scenes and both characters mount and render in the first frame, so every material variant is compiled synchronously at once.
- three then waits for each program on first use.

**Affected user journeys:** First visit to any route; returning users on a new browser or after cache eviction; any canvas remount (error boundary, PERF-038).

**Affected files:**
- `src/components/building/BuildingCanvas.tsx:70-113`
- New: `src/components/building/ScenePreparer.tsx`
- Scene groups in `scene/Lobby.tsx`, `scene/Corridor.tsx`, `scene/InterviewRoom.tsx`
- `stations.ts` (adjacency)

**Proposed solution:**
1. **Production-only** `gl.debug.checkShaderErrors = false` in `onCreated`, so three does not force synchronous status reads. Keep it on in development.
2. On the **first** render, show only what the current station sees (street: `Street`, `LandingScene`, `Sky`; desk: `Lobby` + receptionist; and so on), using `visible={false}` on the other scene groups. They stay **mounted**, so nothing remounts later.
3. A `ScenePreparer` component, after the first frame and in `requestIdleCallback`: for each hidden group, in order of walking distance, set `visible = true`, call `const p = gl.compileAsync(group, camera, scene)`, set `visible = false`, then `await p`. This yields between groups.
4. Visibility per station follows an adjacency table (current station + stations on the active walk path). A walk makes its destination visible **before** the camera moves. If its compile is not finished, the walk awaits `compileAsync` (it should already be done, given idle-time preparation).

**Implementation steps:**
- [ ] Verify `KHR_parallel_shader_compile` is exposed on target browsers (`gl.getExtension`) and log it in the dev overlay. Without it, `compileAsync` still compiles synchronously but in idle chunks, which is still better.
- [ ] Add an `adjacentScenes(station, target)` helper with unit tests.
- [ ] Wrap each scene in a group whose `visible` comes from the helper.
- [ ] Implement `ScenePreparer` (as above) and a `prepared` set in the building store.
- [ ] `CameraRig`: before starting a walk, ensure the target group is visible and prepared (await, with a 1 s cap, then proceed anyway).
- [ ] Set `checkShaderErrors` off only when `process.env.NODE_ENV === "production"`.
- [ ] Measure: `sc-1`, `sc-2`, `sc-3`, `sc-4` (and `sc-7` for the program count before the first frame).

**Alternative approaches:**
- (a) Reduce material variants (e.g. unify `MeshPhysicalMaterial` uses). Worth doing later; it changes looks.
- (b) Precompile everything up front with `compileAsync` before the first frame. Delays the first frame.
- (c) `WebGPURenderer` / TSL. A large migration; rejected.

**Expected performance impact:** The longest task should drop from about 8 s toward the per-program cost of the street's own programs. Measurement is required; the target is ≤ 200 ms longest task desktop and ≤ 500 ms mobile. The cold-vs-warm gap (~8.7 s TBT) bounds what shader work costs today.

**Engineering effort:** M (2–4 days). Uncertainty: per-backend behaviour; possible frame hitches when a destination's programs are not ready.

**Dependencies:** PERF-002.

**Risks:**
- A visible pop-in if a scene is shown before it is compiled. Mitigate by awaiting preparation before walks.
- Shader errors are hidden in production; they still surface in development and in tests.

**Acceptance criteria:**
- [ ] Cold landing: longest task ≤ 500 ms on the audit laptop; TBT ≤ 3 s (intermediate) on desktop.
- [ ] Cold `/dashboard`: FCP ≤ 2 s.
- [ ] Warm `/dashboard` (`sc-8`): FCP ≤ 1.5 s.
- [ ] Cold `/login`: a screenshot can be captured within 200 ms of being requested at any time after 1 s. Today one request waits 8.5 s.
- [ ] No visible pop-in on walks (screen recording at 4× throttling).
- [ ] Walks still smooth.
- [ ] Visual screenshots unchanged.

**Verification:** Harness scenarios 1–4 and 7, 5 runs each, before and after; the visual check in [07 § 4](07-testing-and-validation.md#4-visual-regression-checks).

**Rollback:** Feature flag `NEXT_PUBLIC_PREPARE_SCENES=0` restores "everything visible".

**Result (first increment implemented 2026-12-19, not yet released):**

What was built differs from the proposal above. It is a smaller first step: step 1 plus a version of alternative (b). Step 2 (current-station-first visibility), step 4 (walk gating) and the rollback flag are **not** done.

The pieces:
- `checkShaderErrors` is off in production only. It is set through the canvas's `gl` prop, because `onCreated` runs after the scene's first render-phase work.
- `three/prepare.ts` and `three/ScenePreparer.tsx` take over rendering (`useFrame` priority 1). They start `compileAsync` for the whole scene and draw only once it resolves. A new character rig asks for another round before it is drawn. `Recruiter3D` reports ready only once prepared.
- `three/environment.ts` builds the studio environment (PMREM) behind a Suspense gate. It first warms the programs the PMREM pass uses with `compileAsync`, under the pass's own state (render target, no tone mapping, the pass's own plane geometry). Before this it was built during React render with synchronous compiles.
- `three/shadows.ts` warms the shadow-map depth programs, which `compileAsync` never covers. It compiles one stand-in per caster variant under the shadow pass's state: a render target, and **no fog**, because the shadow pass draws without a scene and fog is part of the program key.

MEASURED on the lab machine (desktop, 5 runs each):

| Scenario | Longest task | TBT | Notes |
|---|---|---|---|
| `sc-1` landing cold | 8,031 → **1,536 ms** [1,014–1,602] | 11,612 → **2,608 ms** [2,323–3,751] | FCP 740 → 668 ms; first 3D draw 1.3 → 1.9 s |
| `sc-2` landing warm | 1,922 → **594 ms** | 2,897 → **1,203 ms** | FCP 552 → 196 ms |
| `sc-4` dashboard cold | 6,084 → **1,375 ms** (HEAD rerun today) | not comparable (see below) | desk on screen at ≈4.3–7.3 s vs 11.4 s |
| `sc-8` dashboard warm | 1,454 → **593 ms** (HEAD rerun today) | not comparable | |
| `sc-3` mobile emulation | 8,477 → 13,455 ms | 20,053 → 22,124 ms | **no improvement**; first draw 6.1 → 8.3 s |

Cold `/login` screenshot waits after 1 s: worst 8,519 ms → 850 ms. The criterion is ≤ 200 ms; 2 of 6 requests are still over it.

Acceptance against the criteria above:
- **Not met:** longest task ≤ 500 ms; dashboard FCP ≤ 2 s; mobile.
- **Met:** desktop TBT ≤ 3 s (intermediate).
- **Visual:** street, login and desk screenshots match.

Remaining long tasks, in order:
1. First-draw texture uploads for the characters (`texSubImage2D`/`3D`, ≈1–1.7 s in one instrumented run).
2. The ≈0.8 s dressing task (PERF-028).
3. One `COMPLETION_STATUS` poll that blocked ≈0.4 s.

No `getProgramParameter`/`getProgramInfoLog` stalls remain in the attribution run.

Caveats:
- **`/dashboard` no longer records an FCP.** HEAD today: 9.6 s cold, 3.4 s warm; now no `first-contentful-paint` entry in 15 s, though the desk is visibly drawn earlier. The page's only visible content is the WebGL canvas, and Chrome no longer counts its frames as contentful after this change. Why is not established. `/login` already recorded no FCP before this work (content revealed by opacity). Field FCP for these routes will be missing rather than worse. Consider giving the desk a real DOM element on first paint.
- The `tbtApprox` metric counts only tasks after FCP. With FCP missing, dashboard TBT is not comparable; compare the longest task instead.
- Idle main-thread cost is unchanged. It is higher than in the audit baseline (e.g. 212 → 352 ms/s on `sc-2`), but a same-day rerun of plain HEAD gives the same 351 ms/s, so that is machine drift.
- The no-WebGL / blocked-GLB walk (H1) behaves as before: PERF-011 is still open.

Evidence: `benchmarks/2026-12-19/out/after/perf-010-*`, `head-rerun-*`, `shots/after/`.

**Second increment (2026-12-19, after a cold-start report from the product owner; not yet released):**

The product owner ran a cold start to `/login` under `next dev` and saw poor INP and a blank page before the scene, then text. They decided:
- the site is **3D only**: the 2D fallback is removed;
- a visitor without WebGL, or whose scene fails, gets nothing else;
- a **loading screen** comes first.

What changed:
- **Removed** the 2D paths and the components only they used:
  - the "plain" pages and the gradient backdrop;
  - `show3D`/`useShow3D` and the render-mode and context-loss events in `buildingMachine`;
  - `TableMic`, `Avatar`, `RoomScenery`;
  - the standalone `Recruiter3D` canvas, `OutlineRenderer` and `OutlineEffect.js`;
  - `/dev/recruiter`.
- **The pages wait for the building's first frame.** `BuildingProvider.sceneShown` is set by `ScenePreparer`'s first draw. Until then the station's `<main>` is transparent and `inert`.
- **The loading screen** (`building/LoadingScreen.tsx`):
  - It is in the server HTML: "Welcome to JobMe" is typed and deleted, then "Ready to Ace your next interview?" is typed and stays, in white on black (`ui/typewriter.tsx`).
  - It opens from the centre once the first frame is drawn and the second line has been on screen for 0.6 s. It is then removed.
  - The typing is pure CSS: one step animation per character and per cursor position, generated from the timing. It starts with the first paint, before any script, and runs on the compositor.
    - A first version used React state and timers. It was choppy and slow between sentences, because the scene's 1–2 s main-thread tasks stalled it. It also often left before the second sentence.
    - The compositor can still pause while the GPU process is busy with the scene: 0.9–1.8 s once per run here. The typing then catches up, because it is time-based.
  - Every word is laid out in full from the start and characters are revealed in place. The cursor is a bar. So it never shifts layout.
  - A/B on the same machine state (3 runs each): the screen left at 15.4–20.4 s with static text and 14.9–16.7 s with the typing. The typing costs nothing measurable.
- **Characters are prepared alongside the scene, and the first frame waits for them.**
  - Each `RecruiterModel` asks for a frame as it mounts. Its rig is built in `useFrame`, and before this change nothing asked for a frame while the scene round compiled. Its own preparation therefore started only after that round.
  - A character is never culled (`recruiterRig.ts:154`), so its first draw uploads its textures (≈1–1.7 s here). That now happens in the first frame, under the loading screen, not on the first click.
  - Scene rounds leave out objects that are waiting on their own preparation (`withoutWaiting` in `prepare.ts`).
- **`backgroundAudio`** starts its `AudioContext` a frame after the gesture, not inside the gesture handler. The handler had cost ≈330 ms of INP on the STEP INSIDE click.

MEASURED, cold flow: load `/`, click STEP INSIDE once the loading screen has gone, then type on `/login` (`flow.mjs`, desktop, 3 runs):

| Build | CLS | INP | Notes |
|---|---|---|---|
| Before (2D fallback present) | 0 | 2,576 / 424 ms | Click at a fixed 10 s; the STEP INSIDE click was the worst interaction (audio start ≈330 ms). Cream page with the title until the scene appeared (7.3–16.7 s). |
| After | **0 / 0 / 0** | **72 / 136 / 128 ms** | Loading screen first; the scene appeared 7.1 / 9.9 / 12.0 s. |

Caveats:
- During the last runs the lab machine was under memory pressure: ≈0.6–1 GB free, with Docker Desktop and a user browser open. Headless Chrome failed to start twice. **Time-to-scene numbers from this session are not comparable with earlier runs.** CLS and INP do not depend on that.
- An intermediate build that queued characters after the first frame put their texture upload on the click (INP 1.2–3.5 s). Uploading every texture up front instead made the first frame far later (≈18–22 s). Neither was kept.
- Not done: step 2 (current station first). With the loading screen covering the wait it is no longer the most visible cost, but it is still the way to shorten that wait.
- With no WebGL, the loading screen stays up. That is the product owner's decision, and it supersedes PERF-011.

---

### PERF-011 — Resolve walks immediately when there is no 3D rig

**Priority:** P1 · **Classification:** Quick win (correctness)

**Problem:** Without WebGL, or after a scene error unmounts the rig, a walk never `ARRIVE`s. That leaves `<main>` at `opacity-0 pointer-events-none`.

**Evidence:**
- **MEASURED (H1 confirmed),** headless Chrome over CDP against the local build (`benchmarks/2026-12-19/h1.mjs`, `out/h1-*.json`):
  - With `--disable-webgl --disable-3d-apis`, `/` renders the 2D fallback ("Step inside", "About us", "Guide"). Clicking "Step inside" navigates to `/login`. The email input then has a computed opacity of **0** at 2 s and at 6 s, and the screenshot is an empty gradient.
  - The same happens **with WebGL on** when `/models/recruiter.glb` is blocked. The failed load trips `CanvasErrorBoundary` (`src/components/building/BuildingBackdrop.tsx:16-42`), which dispatches `CONTEXT_LOST` and drops the whole building to the 2D fallback.
  - A **direct** load of `/login` without WebGL shows the form (opacity 1). Only walks are affected.
- Only `CameraRig` (inside the canvas) dispatches `ARRIVE` (`src/components/building/CameraRig.tsx:120,130,154`).
- `walkTo` dispatches `WALK` (`BuildingProvider.tsx:164-166`).
- `StationLayer.tsx:27,35` hides `<main>` while `target !== null`.

**Root cause:** Arrival is owned by the 3D rig.

**Affected user journeys:** Non-WebGL browsers, blocked GPUs, and anyone whose GLB request fails (flaky mobile network, content blocker, CDN error), every time they use a walk. One 700 KB asset failure currently disables both the 3D experience and the sign-in path.

**Affected files:**
- `src/components/building/BuildingProvider.tsx`
- `src/components/building/buildingMachine.ts`
- `buildingMachine.test.ts`

**Proposed solution:** When `webgl === false` or the canvas has failed, `walkTo` dispatches `WALK` followed by `ARRIVE` (as lifts already do in that mode, `BuildingProvider.tsx:232-237`).

**Implementation steps:**
- [ ] Re-run `h1.mjs nowebgl` and `h1.mjs noglb` to confirm the failure on the current commit.
- [ ] Implement the immediate arrival.
- [ ] Add a reducer test.
- [ ] Also handle `CanvasErrorBoundary` failure: set a `rigAvailable=false` flag.

**Alternative approaches:** A timeout-based fallback arrival. A worse experience.

**Expected performance impact:** The affected cohort can use the app.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** Low.

**Acceptance criteria:**
- [ ] With WebGL disabled, and with the GLB blocked, "Step inside" shows the login form at opacity 1 within 1 s (`h1.mjs`).
- [ ] Every other walk (desk → setup, settings, reports, ledger) also resolves in both modes.
- [ ] Tests pass.

**Verification:** `h1.mjs` in both modes; the reducer test.

**Related (not in scope here):** a GLB failure should eventually drop only the characters, not the whole building. That falls naturally out of PERF-028, which loads the characters separately from the street.

**Rollback:** Revert.

---

### PERF-012 — Play an acknowledgement at the moment of Send

**Priority:** P1 · **Classification:** Quick win

**Problem:** After every answer the candidate hears silence until the next line is synthesised and played. That is the evaluator (1.1–3.4 s recorded) plus whole-clip TTS plus round trips.

**Evidence:** VERIFIED.
- `ACK_CLIP_COUNT = 0`, `FILLER_CLIP_COUNT = 0` (`src/lib/voice/config.ts:17,22`).
- `public/audio/ack/` contains only `.gitkeep`.
- `scripts/gen-ack-clips.ts:20-22` throws `TODO(slice 3)`.
- `playAck()` runs after `await finishVoice()` (`src/components/room/useTurnSubmission.ts:86,105`), which can take up to 900 ms (`sttMachine.ts:70`).

**Root cause:** The planned slice was never completed.

**Affected user journeys:** Every turn.

**Affected files:**
- `scripts/gen-ack-clips.ts`
- `public/audio/ack/*`
- `src/lib/voice/config.ts`
- `src/components/room/useTurnSubmission.ts`
- `src/components/room/InterviewRoom.tsx:111-114`
- `roomMachine.test.ts`

**Proposed solution:** Generate 8–10 short, neutral acknowledgements ("Okay.", "Mm-hm, got it.", "Thanks.") and 3–4 fillers in the recruiter's ElevenLabs voice at a small bitrate (e.g. `mp3_22050_32`). Commit them and set the counts. Call `playAck()` synchronously in the submit handler, before `finishVoice()`. Schedule a filler if no response has arrived after about 1.5 s. Stop the clip when TTS starts.

**Implementation steps:**
- [ ] **Owner approves** the one-off generation cost (about 150 characters).
- [ ] Implement `gen-ack-clips.ts` following `gen-receptionist-clips.ts`.
- [ ] Generate the clips; listen to them; commit.
- [ ] Set `ACK_CLIP_COUNT` and `FILLER_CLIP_COUNT`.
- [ ] Move `playAck()` before `finishVoice()`. Skip it when the answer has fewer than `MIN_ANSWER_WORDS` words (`turn.ts:155`), because a nudge follows. Skip it for the greeting reply.
- [ ] Filler timer; cancel on response or TTS start.
- [ ] Tests in `roomMachine.test.ts` / `useTurnSubmission`.

**Alternative approaches:** The browser `speechSynthesis` for the ack. A mismatched voice; rejected.

**Expected performance impact:** Time to first sound after Send drops from "the next question" to ≤ 300 ms (target; measure with PERF-001). It does not shorten the real wait. It removes the silence that reads as failure.

**Engineering effort:** S.

**Dependencies:** Owner approval. PERF-001 is recommended, to measure.

**Risks:** Ack before a nudge sounds odd (mitigated above); ack overlapping the next line (stop on TTS start).

**Acceptance criteria:**
- [ ] `turn:click → ackPlay` ≤ 300 ms in a local run.
- [ ] No ack on short answers.
- [ ] Tests pass.
- [ ] Manual listening check.

**Verification:** Local room fixture with typed answers; read the marks.

**Rollback:** Set the counts back to 0.

---

### PERF-013 — Visible and announced status during the corridor hold

**Priority:** P1 · **Classification:** Quick win (perceived)

**Problem:** After Begin, the camera walks to the corridor and holds there while the session (plan LLM, ≤ 12 s; job fetch, ≤ 4 s) is created. During that hold, `<main>` is faded out and the Announcer is silent, so "Preparing your interview…" is invisible.

**Evidence:** VERIFIED.
- `useBeginInterview.ts:37` (`hold: true`).
- `StationLayer.tsx:27,35`.
- `SetupForm.tsx:194-196`.
- `Announcer.tsx:134`.
- `question-plan.ts:46`; `job-posting.ts:25`.

**Root cause:** The fade rule applies to every walk.

**Affected user journeys:** Begin.

**Affected files:**
- `src/components/building/StationLayer.tsx`
- `src/components/building/Announcer.tsx`
- `src/components/setup/useBeginInterview.ts`
- Possibly a small new `HoldSlip.tsx` rendered outside `<main>`

**Proposed solution:** While `state.holding` is true, render a small status slip ("Preparing your interview…") outside the faded `<main>`, styled like the paper sheets, with `role="status"`. The Announcer announces the same text.

**Implementation steps:**
- [ ] Add a `HoldSlip`, visible when `holding && target === "room"`, with a delay of 400 ms to avoid flashing on fast responses.
- [ ] Add the Announcer text.
- [ ] Respect reduced motion (no fade).
- [ ] Add a test in `buildingMachine.test` / a component test.

**Alternative approaches:** Stop the walk at the desk until the session exists. Loses the overlap that hides the wait.

**Expected performance impact:** No time saved; the wait becomes understood.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** Visual design; keep it consistent with the paper style.

**Acceptance criteria:**
- [ ] The slip is visible during the hold and announced once.
- [ ] Gone on arrival.
- [ ] No layout shift.

**Verification:** Local run with an artificial plan delay (stand-in or a mocked `generatePlan`).

**Rollback:** Revert.

---

### PERF-014 — Optimistic desk actions, `loading.tsx` and prefetch

**Priority:** P2 · **Classification:** Tactical

**Problem:** Clicking the ledger, setup clipboard, reports folder or notice board changes nothing on screen until the server has rendered the next route: 2 Auth round trips plus queries.

**Evidence:**
- VERIFIED: `stationEffects.ts:67-84` (`router.push` only); the camera and lift follow the URL (`BuildingProvider.tsx:160-162`, `stationEffects.ts:44-51`).
- No `loading.tsx` in `interview/new`, `settings`, `reports`.
- Next docs: dynamic routes without `loading.tsx` are not prefetched, and navigation waits for the server (`01-getting-started/04-linking-and-navigating.md:83-88`).

**Root cause:** URL-driven animation plus blocking navigation.

**Affected user journeys:** Desk.

**Affected files:**
- `src/components/building/stationEffects.ts`
- New: `src/app/(building)/interview/new/loading.tsx`, `src/app/(building)/settings/loading.tsx`, `src/app/(building)/reports/loading.tsx`

**Proposed solution:**
1. Before `router.push`, dispatch the held `REQUEST` (ledger, reports, clipboard) or `walkTo("noteboard")` (settings). The reducers already ignore the duplicate that follows (`buildingMachine.ts:164`).
2. Add `loading.tsx` files. Their fallback renders nothing visible, because the held layout hides children while lifting.
3. When `cameraAt === "desk"`, call `router.prefetch` for the four desk routes once.

**Implementation steps:**
- [ ] Implement (1) with failure handling: on navigation error, dispatch `RELEASE`/`FAIL`.
- [ ] Add the 3 `loading.tsx` files.
- [ ] Add the prefetch effect (production only; docs `02-guides/prefetching.md`).
- [ ] Tests for the reducer duplicate handling.

**Alternative approaches:** `<Link>` instead of `router.push`. Does not fit 3D click targets.

**Expected performance impact:** Click → visible motion ≤ 100 ms (target; mark `desk:click` → `held:lifting`). Click → readable document shortened by the server time that now overlaps the lift (measure).

**Engineering effort:** S–M.

**Dependencies:** PERF-005 is recommended.

**Risks:** A lift that starts and then has to return on error. The existing `FAIL` path covers it.

**Acceptance criteria:**
- [ ] The lift starts on the same frame as the click.
- [ ] Ledger, setup and reports open correctly.
- [ ] The prefetch is visible in the Network panel (production build).

**Verification:** Harness with the stand-in at a 150 ms delay; `performance.measure` marks.

**Rollback:** Revert.

---

### PERF-015 — Visible way in before the first 3D frame

> **Superseded (2026-12-19):** the product owner chose a loading screen over a 2D way in, and `show3D` no longer exists (PERF-010, second increment). The pages now stay hidden until the first frame, with the loading screen over them.

**Priority:** P1 · **Classification:** Quick win (perceived)

**Problem:**
- With WebGL, "Step inside" exists only as a 3D word. Its DOM twin is `sr-only`, so there is no visible CTA until the scene draws: first draw 1.3 s desktop and 6.1 s mobile, **MEASURED**, and under a blocked main thread.
- After hydration the gradient backdrop is removed before the canvas has drawn.
- The street's lettering suspends the **whole** canvas until the 55 KB typeface loads.

**Evidence:**
- VERIFIED: `LandingControls.tsx:79,87`; `BuildingProvider.tsx:103-107`; `BuildingBackdrop.tsx:42-46`.
- R3F root Suspense (`react-three-fiber.esm.js:122-130`). `LandingScene` is not in an inner Suspense (`BuildingCanvas.tsx:94`), while `Lobby.tsx` is.

**Root cause:** The CTA's visibility is tied to `show3D` instead of "the 3D has actually drawn".

**Affected user journeys:** Landing.

**Affected files:**
- `src/components/building/landing/LandingControls.tsx`
- `src/components/building/BuildingBackdrop.tsx`
- `src/components/building/BuildingCanvas.tsx`
- `BuildingProvider.tsx` (a `firstFrame` flag)

**Proposed solution:** Add a `firstFrame` flag set by a one-shot `useFrame` inside the canvas. Until it is set, render the plain DOM "Step inside" button (the existing no-3D style) and keep the gradient. Then cross-fade to the 3D word (respecting reduced motion). Wrap `<LandingScene/>` in `<Suspense fallback={null}>`.

**Implementation steps:**
- [ ] `firstFrame` in the building store.
- [ ] `plain = show3D === false || !firstFrame`.
- [ ] Gradient: `!show3D || !firstFrame`, with a 300 ms opacity transition.
- [ ] Inner Suspense around `LandingScene`.
- [ ] Screenshot test of the landing before and after the first frame.

**Alternative approaches:** None simpler.

**Expected performance impact:** CTA visible at hydration instead of at the first presented 3D frame (target `cta_visible_ms` ≤ 1.5 s on lab mobile; measure).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** A brief double CTA during the cross-fade; tune it.

**Acceptance criteria:**
- [ ] A DOM button is visible at FCP + hydration.
- [ ] No CLS (`cls` stays 0).
- [ ] The 3D word takes over.

**Verification:** Harness `sc-3` with screenshots at 1, 2 and 4 s.

**Rollback:** Revert.

---

### PERF-016 — Split and prefetch the opening lines

**Priority:** P1 · **Classification:** Tactical

**Problem:** Three serial TTS round trips happen before question 1. The third joins reply + intro + question 1 into one line, which is synthesised whole and may exceed the 600-character limit (H2).

**Evidence:** VERIFIED: `roomMachine.ts:134-140`; `useRoomSpeech.ts:21,50-58`; `schemas.ts:17`; `opening.ts:73-134`.

**Root cause:** The lines are built and requested only when needed.

**Affected user journeys:** Interview start.

**Affected files:**
- `src/components/room/useRoomSpeech.ts`
- `src/components/room/roomMachine.ts`
- `src/lib/voice/tts.ts` (add `prefetch(text)` returning a cached Blob URL)
- `src/lib/engine/opening.ts`
- `scripts/gen-ack-clips.ts` (greeting-reply clips)

**Proposed solution:**
- At room mount, start fetching the intro and question-1 audio in parallel with the greeting.
- Play the greeting-reply sentence from static clips: a fixed set exists at `opening.ts:115-134`.
- Speak the reply, intro and question as separate segments, queued back to back.

**Implementation steps:**
- [ ] Add a TTS prefetch cache keyed by text (max 3 entries, revoked on unmount).
- [ ] Prefetch the intro and Q1 text on mount.
- [ ] Generate the reply clips (owner approval; included in the PERF-012 run).
- [ ] Segment queueing in `useRoomSpeech`.
- [ ] Unit test: the joined text no longer exceeds the limit; segments are played in order.

**Alternative approaches:** Return the greeting audio from `POST /api/sessions`. More coupling.

**Expected performance impact:** One serial TTS wait removed before Q1 (measure `begin:click → q1:playing`).

**Engineering effort:** S–M.

**Dependencies:** PERF-001.

**Risks:** About 300–500 characters synthesised even if the user leaves; acceptable.

**Acceptance criteria:**
- [ ] Q1 audio starts within 300 ms of the reply clip ending (local).
- [ ] No 413 responses.

**Verification:** Marks; unit tests.

**Rollback:** Revert.

---

### PERF-017 — Start report generation when the interview ends

**Priority:** P1 · **Classification:** Quick win

**Problem:** The report POST is sent only after the wrap line is spoken, the camera walks back (~6.1 s) and the folder lifts (~1 s). The generation itself then takes up to 15 s of text plus up to 20 s of re-scoring.

**Evidence:** VERIFIED:
- `useRoomSpeech.ts:67-73`
- `stations.ts:104`
- `CameraRig.tsx:160-166`
- `Interactive.tsx:206`
- `StationLayer.tsx:40-41`
- `ReportSheets.tsx:102-107`
- `ReportGenerator.tsx:40-46`
- `src/lib/interview/report.ts:121-123`
- `src/lib/ai/report.ts:40`

**Root cause:** Generation is triggered by the view, not by the event.

**Affected user journeys:** End → report.

**Affected files:**
- `src/app/api/sessions/[id]/turns/route.ts` (`after()`)
- `src/lib/interview/report.ts`
- `src/components/report/ReportGenerator.tsx`
- `src/components/room/InterviewRoom.tsx:223-226`

**Proposed solution:**
- When a turn returns `done: true`, schedule `runReport(sessionId)` in `after()` (`03-api-reference/04-functions/after.md`). It is idempotent: `reports.session_id` is the PK, and `23505 → loadReport` already exists (`report.ts:253-257`).
- Also fire `generateReport` from the client at `done` as a fallback.
- `ReportGenerator` finds it filed, or joins the in-flight generation.
- Add a `report_status` marker (column or advisory lock) so a refresh waits instead of regenerating.
- Pass `resumeFacts` to re-scores (fairness fix A9).

**Implementation steps:**
- [ ] `after(() => runReport(...).catch(log))` on `done`. Check `maxDuration` (turns: 60 s) against the worst case (≤ 35 s).
- [ ] An in-progress marker, plus polling in `ReportGenerator` (every 1.5 s, max 45 s).
- [ ] Pass `resumeFacts` in `rescoreUnscored`.
- [ ] Change the room copy to "Filing your scorecard…" only once generation has actually started.
- [ ] Tests: a duplicate generation is avoided; a refresh mid-generation waits.

**Alternative approaches:** Client-only early trigger. It works if the tab stays open; the server `after()` is more robust.

**Expected performance impact:** `end_to_report_visible` shortened by about the walk + lift + wrap-line time (≈ 7 s+) whenever generation finishes before the user arrives. Measure with PERF-001 marks.

**Engineering effort:** S–M.

**Dependencies:** PERF-001 is recommended.

**Risks:**
- Paid generation for users who quit right after the last answer. They would have generated on next visit anyway.
- The 15 RPM free tier during re-scores.

**Acceptance criteria:**
- [ ] In a local run, the report row exists before the folder opens.
- [ ] No duplicate LLM calls on refresh.
- [ ] Tests pass.

**Verification:** Local fixture with a mocked LLM that delays 5 s; marks.

**Rollback:** Remove the `after()` call.

---

### PERF-018 — Stream TTS audio

**Priority:** P1 · **Classification:** Architectural

**Problem:** The room always requests `with-timestamps` whole-clip audio as base64 JSON, so first audio waits for the whole synthesis. The 2.5 s abort covers only headers, so long lines fall back to the browser voice.

**Evidence:** VERIFIED: `src/lib/voice/tts.ts:138-166,204-206`; `src/app/api/tts/route.ts:34-73`; the design target was ≤ 0.6 s first audio (`docs/TechDesign-JobMe-MVP.md:404-414`).

**Root cause:** Lip-sync needed alignment; the streaming alignment variant was not used.

**Affected user journeys:** Every recruiter line.

**Affected files:** `src/app/api/tts/route.ts`, `src/lib/voice/tts.ts`, `src/lib/voice/lipsync.ts`.

**Proposed solution:**
- **Step 1 (interim):** use the existing `/stream` branch with `estimatedTimeline` lip-sync (`tts.ts:229`) behind a flag. Measure first audio and judge lip-sync.
- **Step 2:** ElevenLabs streaming-with-timestamps. Verify the endpoint in current docs. The route pipes the chunks as NDJSON; the client decodes the audio chunks progressively (MediaSource `audio/mpeg` where supported, AudioContext otherwise) and feeds alignment into an incremental timeline.
- Make the timeout cover first audio, not headers. Use `TTS_FIRST_BYTE_TIMEOUT_MS`, which exists but is unused.

**Implementation steps:**
- [ ] Add a flag `NEXT_PUBLIC_TTS_STREAM` (off | plain | aligned).
- [ ] Step 1: the client path plus the timeout fix.
- [ ] Extend `scripts/latency-probe.ts` to time `with-timestamps` total and stream first-chunk (paid; owner approval).
- [ ] Step 2: the route and the client player. Check Safari support (iOS MSE availability and MP3 in MSE) and keep a Blob fallback.
- [ ] Lip-sync tests with chunked alignment.

**Alternative approaches:** A shorter output format or bitrate. Small gains only.

**Expected performance impact:** First audio no longer scales with line length. The target is ≤ 600 ms after text is known (the design target). Measure with Server-Timing `upstream_ttfb`.

**Engineering effort:** M (step 1: S).

**Dependencies:** PERF-019 (shares the plumbing); PERF-001.

**Risks:**
- Browser support.
- Chunk-boundary glitches.
- Lip-sync drift.
- More complex error handling. Keep the current path as the fallback.

**Acceptance criteria:**
- [ ] p50 `tts:req → tts:playing` ≤ 800 ms over 20 lines (dev keys, owner-approved run).
- [ ] No regression in fallback rate.
- [ ] Lip-sync judged acceptable.

**Verification:** Marks; a paid probe run with approval.

**Rollback:** Flag off.

---

### PERF-019 — Start TTS on the server as soon as the next line is known

**Priority:** P1 · **Classification:** Architectural

**Problem:**
- After the turn response, the client dispatches, renders, then requests `/api/tts`.
- That request pays another Auth round trip and only then starts synthesis.

**Evidence:**
- VERIFIED: `useRoomSpeech.ts`; `tts/route.ts:14`.
- The `TODO(integration): TTS prewarm` comment at `turns/route.ts:66`.

**Root cause:** Synthesis is client-initiated.

**Affected user journeys:** Every turn.

**Affected files:**
- `src/app/api/sessions/[id]/turns/route.ts`
- `src/lib/interview/turn.ts:185-193`
- `src/app/api/tts/route.ts`
- `src/lib/voice/tts.ts`

**Proposed solution:**
- When `wordNext` returns the next text, start the ElevenLabs request in the turn route.
- Return the turn JSON immediately, then stream the audio in the same response as NDJSON parts: `{type: "turn"}`, then `{type: "audio"}` chunks.
- This avoids cross-instance storage on serverless.
- The client parses the stream: it renders the question on the first part and plays the audio parts.

**Implementation steps:**
- [ ] Design the NDJSON protocol with a version field.
- [ ] Server: start TTS right after `wordNext`, in parallel with `submit_turn`. Abort it if `submit_turn` fails.
- [ ] Client: a stream reader in `submitTurn`, with a fallback to `/api/tts` if no audio part arrives within 1.2 s.
- [ ] Tests for the protocol and the abort path.

**Alternative approaches:** A shared short-TTL cache (Supabase Storage or KV) keyed by a hash of the text. It adds a store and a round trip.

**Expected performance impact:** Removes response → TTS request → Auth → synthesis start. The time saved must be measured: one Auth hop (100–270 ms recorded) plus the client dispatch.

**Engineering effort:** M.

**Dependencies:** PERF-001; PERF-006 is helpful.

**Risks:**
- Wasted characters if the client disconnects. Abort upstream on `request.signal`.
- `maxDuration`.

**Acceptance criteria:**
- [ ] `turn:click → tts:playing` p50 improves versus baseline (owner-approved run).
- [ ] The fallback works when ElevenLabs is blank (local).

**Verification:** Marks; a local run with `TTS_PROVIDER` blank to exercise the fallback.

**Rollback:** Flag.

---

### PERF-020 — Evaluator output caps and token telemetry

**Priority:** P2 · **Classification:** Tactical

**Problem:**
- No `maxOutputTokens` is set on any Gemini call.
- Thinking and output tokens are not logged, so a model-side regression would be invisible.

**Evidence:** VERIFIED: `src/lib/ai/llm.ts:71-77`; `turns/route.ts:69-79`; `src/lib/plan.ts:30-31` (8,000-character posting fallback).

**Root cause:** Gemini calls were written without `maxOutputTokens`, and the token usage returned by the SDK is computed but never logged. So output length, which drives decode time, is neither bounded nor visible.

**Affected user journeys:** Every turn; interview start.

**Affected files:** `src/lib/ai/llm.ts`, `evaluate.ts`, `question-plan.ts`, `src/lib/plan.ts`.

**Proposed solution:**
- Log the token counts first (part of PERF-001).
- After a week of data, set `maxOutputTokens` to about 1.5× the observed p99 output per call type.
- Cap the posting fallback to the distilled role or about 2,000 characters.

**Implementation steps:**
- [ ] Analyse the token logs.
- [ ] Set the caps.
- [ ] Run `npm run probe:eval` and calibration (paid; owner approval) to confirm the scores do not drift.

**Alternative approaches:** Stream and abort after the chosen draft. Brittle.

**Expected performance impact:** Bounds the worst-case decode time; the typical effect may be small. Measure.

**Engineering effort:** S.

**Dependencies:** PERF-001.

**Risks:** Truncated JSON → validation failure → retry. The caps must sit above the observed p99.

**Acceptance criteria:**
- [ ] No increase in validation failures.
- [ ] Band stability unchanged (`probe:eval`).

**Verification:** Logs; a paid probe with approval.

**Rollback:** Remove the caps.

---

### PERF-021 — Load résumé facts in the turn's first query

**Priority:** P2 · **Classification:** Quick win

**Problem:** One extra sequential DB round trip per turn when the session has a résumé.

**Evidence:** VERIFIED: `src/lib/interview/turn.ts:617`; `turns/route.ts:95-117`.

**Root cause:** A separate `loadResume`.

**Affected user journeys:** Every turn.

**Affected files:** `src/app/api/sessions/[id]/turns/route.ts`, `src/lib/interview/turn.ts`, `turn.test.ts`, the route tests.

**Proposed solution:** Embed `resumes(resume_facts, role_profile)` via the existing FK in the session select. Keep the "unreadable → null" behaviour.

**Implementation steps:**
- [ ] Change the select.
- [ ] Map the embedded row into the store contract.
- [ ] Update the tests.
- [ ] `EXPLAIN` on a local Supabase ([07 § 7](07-testing-and-validation.md#7-database-plans)).

**Alternative approaches:** Snapshot the facts into the session at start (M).

**Expected performance impact:** −1 RT per turn (measure `loadMs + resumeMs` before and after).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** RLS on the embedded resource. Verified to apply, but test it with a foreign résumé id.

**Acceptance criteria:**
- [ ] One DB call before the evaluator (stand-in log).
- [ ] Tests pass.

**Verification:** Stand-in log; unit tests.

**Rollback:** Revert.

---

### PERF-022 — Ledger in one query; `/reports` without a redirect

**Priority:** P2 · **Classification:** Quick win

**Problem:**
- The ledger runs 3–4 sequential DB stages.
- `/reports` runs a query, then redirects to a second full request.

**Evidence:**
- VERIFIED: `src/lib/frontend/ledger.ts:300-310,328-343,349-358`; `src/app/(building)/reports/page.tsx:11-13`.
- MEASURED: the stand-in log for `/reports`.

**Root cause:** Separate session and turn queries; redirect-based routing.

**Affected user journeys:** Ledger; reports.

**Affected files:** `ledger.ts`, `dashboard/page.tsx`, `reports/page.tsx`, the desk action for reports (`stationEffects.ts`), `ledger.test.ts`.

**Proposed solution:**
- `interview_sessions.select("<VOLUME_COLUMNS>, turns(<TURN_COLUMNS>)")` with `.order("seq", { referencedTable: "turns" })`.
- Start volume 1 in parallel with the shelf when there is no `?page=`.
- `/reports` renders the newest report with the report page's loaders, or the desk action links to the newest report's href directly.

**Implementation steps:**
- [ ] Implement the embedded select and keep the output identical (ledger tests).
- [ ] Parallelise volume 1.
- [ ] `/reports`: render directly.
- [ ] Tests.

**Alternative approaches:** An SQL function returning the shelf. M.

**Expected performance impact:** −1–2 DB stages on the ledger; −1 full request on `/reports`.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** Ordering of the embedded rows; tested.

**Acceptance criteria:**
- [ ] Stand-in log shows ≤ 2 DB stages.
- [ ] `/reports` responds without a redirect.

**Verification:** Stand-in log; tests.

**Rollback:** Revert.

---

### PERF-023 — Prepare the question plan before Begin

**Priority:** P2 · **Classification:** Architectural

**Problem:** `POST /api/sessions` awaits the plan LLM call (≤ 12 s) before inserting the session, and the corridor walk holds for it.

**Evidence:** VERIFIED: `src/lib/interview/start.ts:142,156`; `src/lib/ai/question-plan.ts:46,77-180`.

**Root cause:** The plan depends only on job + résumé + mode, but is computed at Begin.

**Affected user journeys:** Begin → first question.

**Affected files:** `src/lib/interview/start.ts`, `question-plan.ts`, `src/components/setup/*`, a new `POST /api/plans/prepare` route, and possibly a `prepared_plans` table or a short-TTL cache.

**Proposed solution:**
- When the job and résumé sheets are complete, call `prepare` with an input hash.
- The server generates the plan and stores it keyed by `(user_id, hash)` with a 30-minute TTL.
- Begin reuses it if the hash matches, and otherwise generates as today.

**Implementation steps:**
- [ ] Add a table plus RLS (insert/select own rows) via a migration.
- [ ] Add the prepare route with auth.
- [ ] Hash the job text, résumé id and mode.
- [ ] Reuse in `start.ts`.
- [ ] Tests for reuse and expiry.

**Alternative approaches:** Insert on the fallback plan and generate in `after()`. Question 1 may then be bank-worded; a quality trade-off.

**Expected performance impact:** The corridor hold drops by the plan latency when prepared (measure `create_session_ms`).

**Engineering effort:** M.

**Dependencies:** PERF-001.

**Risks:** Wasted plan calls for abandoned setups (15 RPM free tier); privacy, since plans are user data and must stay under RLS.

**Acceptance criteria:**
- [ ] `create_session_ms` p50 is under 1 s when a prepared plan exists.
- [ ] No quality change (same plan content).

**Verification:** Marks; tests.

**Rollback:** Remove the reuse branch.

---

### PERF-024 — One transactional `file_report` RPC

**Priority:** P3 · **Classification:** Tactical

**Problem:**
- `completeSession` UPDATE then `insertReport` INSERT are sequential round trips, with a crash window between them.
- Each re-score awaits its own RPC.

**Evidence:** VERIFIED: `src/lib/interview/report.ts:172,249-253`.

**Root cause:** Report filing was written as separate PostgREST calls from the server, each with its own round trip and no shared transaction.

**Affected user journeys:** Report.

**Affected files:** New migration `supabase/migrations/<ts>_file_report.sql`; `src/lib/interview/report.ts`; `report.test.ts`.

**Proposed solution:** A `security invoker` function performing both writes in one transaction, with grants mirroring `20261022120000`. Collect the re-score writes and pass them in, or run them in `after()`.

**Implementation steps:**
- [ ] Write the migration.
- [ ] Test it locally with `supabase start`.
- [ ] Switch the code.
- [ ] Update the tests.
- [ ] **Owner applies the migration** (migrations are not auto-applied).

**Alternative approaches:** Keep as is. It is small.

**Expected performance impact:** −1 RT on report filing.

**Engineering effort:** M.

**Dependencies:** PERF-017.

**Risks:** RLS and grant mistakes. Mirror the existing policies and test with two users.

**Acceptance criteria:**
- [ ] One RPC.
- [ ] Atomic.
- [ ] Tests pass.

**Verification:** Local Supabase; tests.

**Rollback:** A down migration; revert the code.

---

### PERF-025 — Index migration

**Priority:** P3 · **Classification:** Quick win

**Problem:**
- Duplicate indexes add write cost on every turn and résumé insert.
- Unindexed FKs make deletes scan.

**Evidence:** VERIFIED: migration `20260926120000:125,128-129,156`; `20260926190000:266,269-270,325`.

**Root cause:** Two migrations created overlapping indexes on the same columns, and the foreign keys used by delete cascades were never indexed.

**Affected user journeys:** Turns, résumé upload, delete session.

**Affected files:** New migration.

**Proposed solution:**

```sql
drop index if exists public.turns_session_seq_idx;
drop index if exists public.resume_chunks_resume_idx;
create index if not exists reports_weakest_turn_id_idx on public.reports (weakest_turn_id) where weakest_turn_id is not null;
create index if not exists interview_sessions_resume_id_idx on public.interview_sessions (resume_id) where resume_id is not null;
```

**Implementation steps:**
- [ ] Check `\d public.turns` and `\d public.resume_chunks` on a local stack to confirm the unique constraints carry their own indexes.
- [ ] Run `EXPLAIN (ANALYZE, BUFFERS) DELETE` before and after on seeded data.
- [ ] Owner applies the migration.

**Alternative approaches:** Leave as is. The tables are small today, so the cost is small. Revisit when `pg_stat_statements` shows the deletes or writes.

**Expected performance impact:** Small per write; delete cascades no longer scan `reports` per turn (measure).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** None for correctness.

**Acceptance criteria:**
- [ ] Plans show index use for the FK triggers.

**Verification:** Local `EXPLAIN`.

**Rollback:** Recreate the dropped indexes.

---

### PERF-026 — Idle render rate, reduced motion and parallax coalescing

**Priority:** P1 · **Classification:** Quick win

**Problem:** At rest the landing renders 30 fps (MEASURED). The desk renders about 20 fps (MEASURED) while the receptionist idles. The room renders 30 fps for the whole interview (VERIFIED). Under reduced motion the frames are still requested. Each pointer move triggers display-rate renders for about 3 s.

**Evidence:**
- MEASURED: idle 30.4 fps, 428 ms/s main thread (landing cold, desktop); 898 ms/s (mobile emulation); `/dashboard` 20.1 fps, 134 ms/s.
- VERIFIED:
  - `src/components/building/sky/Sky.tsx:39,76-80`
  - `src/components/room/Recruiter3D.tsx:83-88`
  - `BuildingCanvas.tsx:104,110`
  - `src/components/building/sky/MouseParallax.tsx:46,73-76`

**Root cause:** Frames are requested while an effect is "on", not when something visible changes at a perceptible rate.

**Affected user journeys:** Landing, desk, interview (the longest sessions).

**Affected files:**
- `sky/Sky.tsx`
- `room/Recruiter3D.tsx`
- `sky/MouseParallax.tsx`
- `src/lib/frontend/motion.ts` (cache the `MediaQueryList`)

**Proposed solution:**
- Cloud drift: `setInterval` at 12 fps, and stop after 20 s without input (resume on pointer or scroll).
- Characters: request at 15 fps when not speaking, 30 fps when speaking. Under reduced motion, request only while speaking.
- Parallax: coalesce to one `invalidate` per rAF; stop easing at 1e-3.
- Pause all timers on `document.visibilitychange`.

**Implementation steps:**
- [ ] Add `useFrameBudget(rateHz, active)`, a helper that schedules `invalidate` at a rate.
- [ ] Apply it to Sky and Recruiter3D.
- [ ] Parallax changes.
- [ ] Cache `matchMedia`.
- [ ] Screen-record street idle before and after to check the cloud motion.

**Alternative approaches:** Animate clouds in a shader with a time uniform. The frames still need rendering.

**Expected performance impact:** Idle fps 30 → about 12 on the street (then 0 after 20 s idle), about 15 at the desk and room when silent. Idle main-thread time should fall roughly in proportion; measure with `sc-1` and `sc-4`.

**Engineering effort:** S.

**Dependencies:** PERF-002.

**Risks:** Visible judder in cloud motion at 12 fps. Tune it, since the clouds are slow and distant.

**Acceptance criteria:**
- [ ] Street idle fps ≤ 12 (0 after 20 s).
- [ ] Desk silent ≤ 16.
- [ ] Speaking 30.
- [ ] Reduced motion: 0 while silent.
- [ ] Idle main-thread ms/s reduced ≥ 50% on `sc-1`.
- [ ] No visible judder (human review).

**Verification:** Harness `sc-1`, `sc-4`, and a room scenario once available.

**Rollback:** Revert the rates.

**Result (implemented 2026-12-23, not yet released):**

What changed:
- **Clouds** (`sky/Sky.tsx`): 12 frames a second instead of 30. After 20 s without input (pointer, key, wheel, touch), or while the page is hidden, they rest: no frames at all. The next input starts them again. The countdown restarts when the scene first shows and on each return to the street (`lib/frontend/activity.ts`, one timer for the whole countdown).
- **Characters** (`room/Recruiter3D.tsx`, `room/recruiterRig.ts`):
  - 30 frames a second while she is speaking or in a quick movement: a blink, a nod, a glance, turning toward something hovered, or easing for 1 s after a change of state (`RecruiterRig.lively()`).
  - 15 in between, when only the slow idle clip moves.
  - **Reduced motion: none in between**, since nothing moves then. She checks every 100 ms, without drawing, whether she has started speaking.
  - This departs from the plan's flat "15 when not speaking": a 0.14 s blink would get two frames at 15 fps, and a head turn would step.
- **Parallax** (`sky/MouseParallax.tsx`): stops easing within about 1 mm of its goal instead of 0.1 mm, which saves about 0.8 s of display-rate frames after each mouse move. R3F already merges every `invalidate()` into one frame per display refresh, so no other coalescing was needed.
- **Reduced motion** (`lib/frontend/motion.ts`): one cached `MediaQueryList`. `HoverLabel` was building a new one every frame, and `SwingDoor` every frame of a swing. `sky/look.ts`'s own copy is gone.
- Pausing on `visibilitychange`: the clouds stop while the page is hidden. The browser already stops drawing in a hidden tab, so the characters' timers ask for nothing that is drawn.

MEASURED, desktop, Intel GPU, cold, 3 runs each, same machine state ([evidence](benchmarks/2026-12-23/README.md)):

| Quiet window | Before: fps, main thread | After: fps, main thread |
|---|---|---|
| Street, clouds drifting (15–23 s) | 30.4, 538 ms/s [485–564] | **12.0, 170 ms/s** [168–176] |
| Street, over 20 s without input (45–53 s) | 30.4, 354 ms/s | **0, 26 ms/s** |
| Same, one pointer move at 40 s | — | 12.1, 163 ms/s (clouds drifting again) |
| Desk, receptionist silent (25–33 s) | 20.2, 186 ms/s | **15.8, 154 ms/s** |
| Desk, reduced motion | 20.1, 190 ms/s | **0, 37 ms/s** |

- Before, the street never stopped drawing, and reduced motion changed nothing at the desk.
- The desk saving is small (−17% main thread): she still moves often, and each frame costs about the same.
- **Not yet measured:** the interview room while the recruiter speaks (no room scenario exists yet; she asks for 30 fps then, as before) and mobile emulation.

Acceptance criteria:
- [x] Street idle fps ≤ 12 (0 after 20 s).
- [x] Desk silent ≤ 16.
- [x] Speaking 30. Unchanged code path; a unit test covers it, no harness run.
- [x] Reduced motion: 0 while silent.
- [x] Idle main-thread ms/s reduced ≥ 50% on `sc-1`: −68% drifting, −93% at rest.
- [ ] No visible judder: **needs a human look** at the clouds on the street, and at the receptionist's idle sway, blinks and glances at the desk.

Tests: `lib/frontend/activity.test.ts` (countdown, input, hidden page, stop) and `room/recruiterRig.test.ts` (when she is lively, with and without reduced motion). 980/980 pass.

---

### PERF-027 — Draw only what the camera can see; static shadows; one skeleton per character

**Priority:** P1 · **Classification:** Tactical

**Problem:** About 1,000 draw calls and about 695k triangles per frame on the street (MEASURED). Both characters are drawn and animated at every station with culling off, the shadow map re-renders every frame, and there are 18 skeleton updates per frame.

**Evidence:**
- MEASURED: per-frame draws and triangles (`sc-1`).
- VERIFIED:
  - `src/components/room/recruiterRig.ts:154,157`
  - `Recruiter3D.tsx:80-82`
  - `src/components/building/scene/Lighting.tsx:25,44,84` (no `autoUpdate=false`)
  - GLB: 9 skins with identical joints.
- HYPOTHESIS H12: the afro dominates the triangle count.

**Root cause:** Culling disabled for skinned meshes (to avoid bounding issues); no station-aware visibility; shadows on autoUpdate.

**Affected user journeys:** All 3D, especially mobile.

**Affected files:**
- `recruiterRig.ts`
- `Recruiter3D.tsx`
- `BuildingCanvas.tsx`
- `scene/Lighting.tsx`
- `CameraRig.tsx`, `scene/SwingDoor.tsx`, `scene/Interactive.tsx`, `sky/MouseParallax.tsx` (shadow `needsUpdate` triggers)

**Proposed solution:**
1. Each character's `<group visible>` follows station adjacency (receptionist: desk, noteboard, corridor, and the street only if seen through the doors, so verify; recruiter: corridor, room). Skip `rig.update` while hidden.
2. Replace `frustumCulled=false` with a fixed, generous bounding sphere per skinned mesh, and re-enable culling.
3. After cloning, bind all of a character's skinned meshes to one shared `Skeleton`.
4. `gl.shadowMap.autoUpdate = false`. Set `needsUpdate = true` from the camera rig timeline and drag, parallax, doors, lifts and leans, from the character rig while `animate` is on (or at its frame rate), on resize and on time-of-day change.

**Implementation steps:**
- [ ] Test H12 first: hide the receptionist and record the triangle counts.
- [ ] Implement (1)–(4) one at a time, each with harness numbers.
- [ ] Visual screenshots at every station and mid-walk.

**Alternative approaches:** Lower shadow resolution. Visual cost; keep it for PERF-033's decline path.

**Expected performance impact:** Triangles per frame on the street toward ≤ 250k (target) and draws ≤ 600. The exact numbers need measurement.

**Engineering effort:** M.

**Dependencies:** PERF-026.

**Risks:**
- Stale shadows if a trigger is missed.
- A character popping into view mid-walk if adjacency is wrong.

**Acceptance criteria:**
- [ ] Budgets in [06](06-performance-budgets.md) for triangles and draws met.
- [ ] No visual differences at rest (pixel diff ≤ 0.5%).
- [ ] No stale shadows during walks (recording review).

**Verification:** Harness; screenshots; human review.

**Rollback:** Per-item revert.

---

### PERF-028 — Defer the characters on the street; bake procedural textures and dressing

**Priority:** P1 · **Classification:** Architectural

**Problem:** On every route, including the landing where no character is visible, the GLB (1.13 MB) loads at module evaluation and the receptionist is dressed on the main thread: afro geometry, 1024² retexturing, surface sampling. Twelve detail textures (~9 M pixel evaluations) are generated synchronously.

**Evidence:**
- MEASURED: the receptionist chunk took 0.6–2.7 s self time across desktop CPU profiles (0.4–0.9 s on a warm desk visit); the GLB is 700 KB on the wire in every landing run.
- VERIFIED:
  - `BuildingCanvas.tsx:122-123`
  - `Recruiter3D.tsx:56-59,127`
  - `receptionist/character/dress.ts:171-277`, `afro.ts`, `retexture.ts:156-180`
  - `three/textures.ts:93-265,310-321`

**Root cause:** Deterministic procedural work is done at runtime, during render.

**Affected user journeys:** First load of every route.

**Affected files:**
- The files above
- New: `scripts/bake-textures.ts`, `scripts/bake-receptionist.ts`, `public/v1/textures/*`

**Proposed solution:**
1. **Defer:** on the street, mount the characters and preload the GLB only after the first frame + `requestIdleCallback`, or on "Step inside", whichever comes first. Direct desk or room loads keep current behaviour.
2. **Bake:** generate the detail textures at build time as greyscale PNG/WebP. The existing `textures.test.ts` pins `detailPixels`, so add a test that the baked file equals the generator output. Load them with `TextureLoader`.
3. **Bake the receptionist's** retextured skin and outfit maps (WebP), and the afro geometry (a small binary buffer or GLB), with the same generator code offline. Keep the runtime generator as a fallback in development.
4. If baking is deferred, at minimum move the dressing into a Web Worker (`OffscreenCanvas` for the retexture; transferable buffers for geometry).

**Implementation steps:**
- [ ] (1) behind a flag; measure `sc-1`.
- [ ] (2) with the equality test.
- [ ] (3) with a visual sign-off at the desk.
- [ ] Measure each step.

**Alternative approaches:** Web Worker only (step 4). Less code churn; still downloads and computes on every visit.

**Expected performance impact:** Removes the 0.6–2.7 s receptionist work and the texture generation from the landing's critical path, and the GLB from the landing's first-second bandwidth. Measure TBT and `responsiveAt`.

**Engineering effort:** M.

**Dependencies:** PERF-010 (the visibility plumbing); PERF-003 (versioned assets).

**Risks:**
- The receptionist appears late if the user walks in very fast. Mitigate with the "Step inside" trigger plus the walk duration (2.2 s).
- Baked assets drift from the generator code. The equality tests guard against it.

**Acceptance criteria:**
- [ ] `sc-1`: no GLB request before first frame + idle.
- [ ] Receptionist chunk self time ≤ 100 ms during landing load.
- [ ] Pixel-identical textures.
- [ ] Receptionist visually identical (human review).

**Verification:** Harness; tests; screenshots.

**Rollback:** Flags per step.

**Result (first increment implemented 2026-12-20, not yet released):**

What was built is alternative step 4 (a Web Worker), for the pixel work only. Steps 1–3 are **not** done: the characters still load with the building, nothing is baked, and the afro is still built on the main thread.

- **Why a worker, not baking:** the twelve detail textures take ≈0.43 s to generate but ≈630 KB to download as lossless images. In a worker they cost no download, and the pixels can't drift from the code.
- **What moved off the main thread:**
  - the detail textures (`three/detailPixels.ts`);
  - the receptionist's skin re-tone, outfit and print (`receptionist/character/clothPixels.ts`).
  - The worker (`three/pixels.worker.ts`) is ≈7 KB gzipped, with no three.js.
- **What stays on the main thread:** reading her model's textures back through a canvas, and making the three.js textures.
- **Readiness:**
  - Each texture is created at once at its final size and filled when its pixels arrive.
  - Every preparation round (`ScenePreparer`'s `compileAll`) also waits for `pixelsPainted()`, so nothing is shown or uploaded before its pixels are in. The first frame still waits for the characters.
- **Fallbacks (`three/pixelJobs.ts`):** the page paints a job itself, with the same code, if:
  - there is no `Worker`;
  - the worker fails to load or answers with an error;
  - it is silent for 15 s.
- **Turbopack:** it bundles `new Worker(new URL("./x.ts", import.meta.url))` only **without** `{ type: "module" }`. With that option it copied the raw `.ts` file as an asset.

Verification:
- **Pixels:** the output is byte-identical to before.
  - The detail textures were fingerprinted before and after.
  - The old canvas code was run against the new functions on random and gradient images (256–1024 px), and for the print.
- **Desk screenshot:** the receptionist matches the PERF-010 screenshot.
- **Tests:** 969/969 pass. The worker paths are tested with a stand-in worker.

MEASURED on the Intel GPU (rerun 2026-12-23), cold landing, desktop, worker vs the page painting (`Worker` hidden), alternated, 4 runs each ([evidence](benchmarks/2026-12-23/README.md)):

| | Loading screen opens (median) | Longest task before it | Main-thread busy before it |
|---|---|---|---|
| Page paints (as before) | 9.48 s [8.65–10.63] | 2.05 s | 5.26 s |
| Worker paints | 9.75 s [7.63–11.52] | 2.17 s | 4.92 s |

- **No measurable difference on the real GPU.** At four runs a side, on a paging machine (0.8 GB free), every column is within the noise. The worker does not make the landing appear sooner or the page more responsive here.
- **Correction.** The first A/B (2026-12-20) ran on SwiftShader, software rendering, because its scenario files left out `"gpu": true`. There the worker showed ≈1 s less main-thread work and a ≈1.1 s shorter longest task. That doesn't reproduce on the GPU. The first-frame wait in the shadow pass found in those profiles (1.0–1.5 s in `getProgramParameter`) was SwiftShader compiling on the CPU, not a GPU stall.
- **Kept anyway, for now:** the pixels are identical, it costs ≈7 KB, and on a phone, where the CPU is slower than the GPU, it may matter more. That is a hypothesis: not measured. Reverting it is one commit if it is not worth its code.

Other costs found on the way (SwiftShader profiles, not addressed):
- The afro: 0.33 s in a quiet profile, 1–1.9 s under paging. Script, so it holds on the GPU too.
- Rounded box geometry for the finishes: ≈0.43 s. Script, so it holds too.
- `webglAvailable()` (`lib/frontend/webgl.ts`) creates a throwaway WebGL context: 0.4–1.0 s on SwiftShader. Not measured on the GPU.

Next, if this task continues: profile the cold landing on the GPU to find what the first frame waits for there. Then decide on step 1 (defer the characters on the street). It takes their GLB, dressing, compile and texture upload off the path to the first frame. It risks putting their first draw, and so the texture upload, on the first click (INP 1.2–3.5 s when tried in PERF-010).

---

### PERF-029 — Background audio that respects data and stops buffering

**Priority:** P2 · **Classification:** Quick win

**Problem:**
- Street (1.9–4.3 MB) and music (4.8–6.4 MB per track) downloads start on the first gesture, which is usually the "Step inside" click.
- They ignore Save-Data.
- A paused track may keep buffering (H9).

**Evidence:** VERIFIED: `src/components/building/backgroundAudio.ts:130-159`; `preferences.ts` (music on by default); file sizes on disk.

**Root cause:** Background audio is plain `<audio>` elements pointing at multi-MB MP3s, created eagerly with music on by default. They do not consult `navigator.connection.saveData`, and pausing does not release the media resource.

**Affected user journeys:** Entry, especially on mobile.

**Affected files:** `backgroundAudio.ts`, `LobbyMusic.tsx`, `StreetSounds.tsx`, `src/lib/frontend/preferences.ts`.

**Proposed solution:**
- When `navigator.connection?.saveData` is set or `effectiveType` is in `['slow-2g','2g','3g']`, default music and street sound to off, with the toggle still available.
- After a fade-out completes, `audio.removeAttribute('src'); audio.load()` so buffering stops.
- Start the street track only after the user has lingered on the street for about 3 s.
- Optionally re-encode the music at a lower bitrate (it plays at volume 0.16); check the licence permits re-encoding.

**Implementation steps:**
- [ ] Add the connection check.
- [ ] Stop buffering after fade-out.
- [ ] Add the linger delay.
- [ ] Verify H9 in the Network panel before and after.

**Alternative approaches:** Lower-bitrate encodes of the same tracks (needs a listening check), or shorter loops. Both shrink bytes but still ignore Save-Data.

**Expected performance impact:** Several MB less contention around entry on mobile (measure bytes per visit).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** Users who want music on a slow link must enable it.

**Acceptance criteria:**
- [ ] With Save-Data emulated, no audio requests.
- [ ] After a fade-out, the track's download stops.

**Verification:** DevTools with Save-Data emulation; harness byte counts.

**Rollback:** Revert.

---

### PERF-030 — `Cache-Control: private, no-store` on JSON APIs

**Priority:** P3 · **Classification:** Quick win (safety)

**Problem:** The JSON API responses carry no explicit cache directive. They are POST/DELETE today, so shared caches will not store them, but nothing prevents a future GET from being cached.

**Evidence:** VERIFIED: the route handlers under `src/app/api/**`. `/api/tts` already sets `no-store`.

**Root cause:** The shared JSON response helper sets no `Cache-Control`; only `/api/tts` sets one.

**Affected user journeys:** None today (defensive). Any future GET API, such as a report or ledger fetch, made cacheable by mistake.

**Affected files:** `src/lib/http.ts` (the JSON helper), or each route.

**Proposed solution:** Set the header in the shared JSON response helper.

**Implementation steps:**
- [ ] Add the header.
- [ ] Add a route test asserting it.

**Alternative approaches:** A `headers()` rule for `/api/:path*` in `next.config.ts`. Equivalent, but further from the code that produces the response.

**Expected performance impact:** None (safety).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** None.

**Acceptance criteria:**
- [ ] The header is present on every API JSON response.

**Verification:** Tests.

**Rollback:** Revert.

---

### PERF-031 — Fonts: fewer, smaller and only where used

> **Note (2026-12-19):** the product owner replaced Comic Sans and Comic Neue with **Rubik** for body text (variable, one file) and **Poppins** 500/600/700 for headings, the landing title and the loading screen. The 3D lettering is now Poppins Bold (`public/fonts/poppins-bold.typeface.json`). The Comic Neue findings below no longer apply. The preload and accent-font points (Cinzel, EB Garamond, Caveat, Geist Mono) still do.

**Priority:** P3 · **Classification:** Quick win

**Problem:** The landing page preloads 8 woff2 (183 KB), including:
- Comic Neue 300, which is never used;
- Comic Neue as a whole, which never renders on Windows or macOS because "Comic Sans MS" is first in the stack;
- poster-only fonts (Cinzel, EB Garamond ×2), needed only when a poster opens.

**Evidence:**
- MEASURED: the landing `Link` header, the harness `byType.Font`.
- VERIFIED: `src/app/layout.tsx:6-15`; `globals.css:80`; `LandingControls.tsx:26-27,40-41`; `Tagline.tsx:14`.
- Next docs: `preload` defaults to true (`03-api-reference/02-components/font.md:184-186`).

**Root cause:** `next/font` preloads every declared face by default (`preload: true`), and the landing declares faces that only appear below the fold or after interaction.

**Affected user journeys:** Landing.

**Affected files:** `src/app/layout.tsx`, `landing/LandingControls.tsx`, `landing/Tagline.tsx`.

**Proposed solution:**
- Drop weight 300.
- `preload: false` for Comic Neue, Geist Mono, Cinzel and EB Garamond.
- Keep Caveat preloaded only if the tagline is above the fold on mobile; it is the LCP-adjacent text.

**Implementation steps:**
- [ ] Apply the changes.
- [ ] Check that pagination measurement (`usePaginatedPages` waits for `document.fonts.ready`) still breaks pages identically on the dev book fixture.

**Alternative approaches:** Self-subset the fonts. More work.

**Expected performance impact:** −90 KB or more of preloaded fonts on the landing (MEASURED file sizes).

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** A brief fallback-font swap on posters (`font-display: swap` is already set).

**Acceptance criteria:**
- [ ] ≤ 4 font preloads on `/`.
- [ ] CLS stays 0.
- [ ] Book page breaks unchanged.

**Verification:** Harness `byType.Font`; `/dev/book` screenshots.

**Rollback:** Revert.

---

### PERF-032 — Web vitals and interview latency RUM

**Priority:** P1 (enabler) · **Classification:** Monitoring

**Problem:** No field data exists at all.

**Evidence:** VERIFIED: no web-vitals or analytics dependency; no `useReportWebVitals`.

**Root cause:** Telemetry was never part of the MVP scope. Every performance decision so far has relied on lab or anecdotal evidence.

**Affected user journeys:** All.

**Affected files:**
- New: `src/app/web-vitals.tsx` (or `instrumentation-client.ts`), `src/app/api/events/route.ts`, `supabase/migrations/<ts>_perf_events.sql`
- `src/app/layout.tsx`

**Proposed solution:**
- Use `useReportWebVitals` (docs `02-guides/analytics.md`) to report LCP, INP, CLS, TTFB and FCP with `navigator.sendBeacon` to `/api/events`.
- Also beacon the PERF-001 measures (`send→voice`, `begin→q1`, `end→report`) as durations only, with the context fields in [04 § 6.2](04-retention-and-user-experience.md#62-context-on-every-event).
- Store them in `perf_events` with RLS: insert only, no select for users.
- Sample at 100% while traffic is low.

**Implementation steps:**
- [ ] Add the migration (owner applies it).
- [ ] Add the route: validate with zod server-side, rate-limit per `anon_id`, store no IP.
- [ ] Add the client reporter.
- [ ] Add a minimal SQL view for p75 per route and week.
- [ ] Document a privacy note in `README.md`.

**Alternative approaches:** Vercel Speed Insights / Analytics. A managed service with less work; acceptable if the owner prefers it. It adds a third-party script, so evaluate its size.

**Expected performance impact:** Enabler. Keep the reporter < 2 KB gz and off the critical path (beacon on `visibilitychange`).

**Engineering effort:** M.

**Dependencies:** PERF-001.

**Risks:** Privacy. The schema forbids content fields; a review checklist is in [04](04-retention-and-user-experience.md#6-analytics-strategy-privacy-conscious).

**Acceptance criteria:**
- [ ] Events arrive from a preview deployment.
- [ ] No PII or content in any column.
- [ ] Eager JS increases by < 2 KB gz.

**Verification:** Preview deployment; SQL check of the columns.

**Rollback:** Remove the reporter; keep the table.

---

### PERF-033 — Adaptive device pixel ratio

**Priority:** P2 · **Classification:** Tactical

**Problem:** `dpr={[1,2]}` plus antialiasing and PCF shadows on every device. A DPR-2 phone renders about 4× the pixels of DPR 1.

**Evidence:** VERIFIED: `BuildingCanvas.tsx:39,78`. Grep finds no `PerformanceMonitor`, `AdaptiveDpr` or `powerPreference`.

**Root cause:** The canvas uses one fixed configuration for every device. No device-capability signal or frame-time feedback adjusts resolution or shadow quality.

**Affected user journeys:** Mobile and low-end.

**Affected files:** `BuildingCanvas.tsx`.

**Proposed solution:**
- drei `<PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(Math.min(2, devicePixelRatio))}>`.
- Initial DPR 1.5 when `(pointer: coarse)`, `hardwareConcurrency <= 4` or `deviceMemory <= 4`.
- On decline also set the shadow map to 512².

**Implementation steps:**
- [ ] Read the drei PerformanceMonitor docs for the installed version.
- [ ] Wrap the scene in `PerformanceMonitor`, with `onDecline` → DPR 1 and shadow map 512², and `onIncline` → back to the starting values.
- [ ] Choose the starting DPR from `(pointer: coarse)`, `hardwareConcurrency` and `deviceMemory`, in a pure helper with unit tests.
- [ ] Compare frame times on mobile emulation and on one real phone.

**Alternative approaches:** A static cap of 1.5. Simpler, less adaptive.

**Expected performance impact:** Fill-rate reduction on weak devices. Measure walk frame-time p95.

**Engineering effort:** S–M.

**Dependencies:** PERF-027.

**Risks:** Slightly softer characters on weak devices (noted in a code comment).

**Acceptance criteria:**
- [ ] Walk frame-time p95 ≤ 33 ms on lab mobile.
- [ ] No change on desktop at DPR 1.

**Verification:** Performance panel recording.

**Rollback:** Revert.

---

### PERF-034 — Split the building context

**Priority:** P3 · **Classification:** Tactical

**Problem:** Hover, focus, `cameraAt` and held changes re-render every `useBuilding()` consumer (~35), including the canvas tree.

**Evidence:**
- VERIFIED: `BuildingProvider.tsx:239-296`; `Interactive.tsx:42-48`; `CameraRig.tsx:89,92`.
- Cost: HYPOTHESIS.

**Root cause:** One memoized value for everything.

**Affected user journeys:** In-building interaction.

**Affected files:** `BuildingProvider.tsx` and its consumers.

**Proposed solution:**
- An actions context (stable).
- A state context.
- A hover/focus external store read via `useSyncExternalStore` with selectors.
- `memo` on `LandingScene`, `RecruiterModel`, `Sky` and `Lighting`; hoist the position tuples.

**Implementation steps:**
- [ ] Profile first (React Profiler, 4× CPU, pointer sweep across desk objects). Proceed only if commits exceed about 4 ms per hover.
- [ ] Refactor incrementally with tests.

**Alternative approaches:** The React Compiler (postponed).

**Expected performance impact:** To measure.

**Engineering effort:** M.

**Dependencies:** None.

**Risks:** A wide refactor. Do it after Phase 2.

**Acceptance criteria:**
- [ ] Hover commits ≤ 1 component subtree.
- [ ] Tests pass.

**Verification:** Profiler.

**Rollback:** Revert.

---

### PERF-035 — Measure and paginate held documents during the lift

**Priority:** P3 · **Classification:** Tactical

**Problem:** Ledger, setup and report documents mount only after the 0.55 s lift. Font wait, measurement, pageflip init and a 380 ms cover delay follow serially.

**Evidence:** VERIFIED: `StationLayer.tsx:44-58`; `usePaginatedPages.tsx:44-89`; `book-engine.tsx:166`; `Ledger.tsx:56`.

**Root cause:** The document is mounted only after the `LIFTED` event, so its font wait, measurement, pagination and pageflip initialisation run serially after the animation, instead of overlapping it.

**Affected user journeys:** Desk documents.

**Affected files:** `StationLayer.tsx`, `usePaginatedPages.tsx`.

**Proposed solution:** During `lifting`, render children inside an `inert`, invisible measurer so measurement overlaps the lift. Show it on `LIFTED`. Skip the server render of the hidden measurer (it duplicates the ledger HTML).

**Implementation steps:**
- [ ] In `StationLayer`, render the held document during `lifting` inside an `inert`, `visibility: hidden` measurer.
- [ ] Let `usePaginatedPages` measure there, and keep the result on `LIFTED`.
- [ ] Load `react-pageflip` with a dynamic `import()` when a book is first requested, not in the route's eager bundle (−14 KB gz on desk routes).
- [ ] Skip server-rendering the hidden measurer.
- [ ] Make focus handling ignore inert content.
- [ ] Add tests.

**Alternative approaches:** Pre-measure on the server (impossible: measurement needs real fonts and layout), or shorten the lift animation (changes the look; rejected).

**Expected performance impact:** Click → readable shortened (measure).

**Engineering effort:** M.

**Dependencies:** PERF-014.

**Risks:** Focus management.

**Acceptance criteria:**
- [ ] The document is readable within 100 ms of `LIFTED`.

**Verification:** User Timing marks `desk:click` → `doc:readable` in a harness scenario that opens the ledger, 5 runs before and after, plus a keyboard-focus walkthrough.

**Rollback:** Revert.

---

### PERF-036 — CI: bundle budget and architecture rules

**Priority:** P2 · **Classification:** Monitoring

**Problem:** Nothing stops the eager bundle from growing back.

**Evidence:** VERIFIED: no `.github/workflows/`; `package.json` scripts contain no bundle or size check. MEASURED: today's eager sizes (515–633 KB gz) are the baseline to hold.

**Root cause:** No CI exists for performance: there is no `.github/workflows/` directory, and no size or timing check in `package.json` scripts.

**Affected user journeys:** All.

**Affected files:**
- New: `scripts/perf/bundle-budget.mjs`, `docs/performance/budgets.json`, a CI workflow file (none exists yet)
- `package.json`

**Proposed solution:**
- After `next build`, start `next start`, fetch each route's HTML (signed-out routes directly; signed-in routes with the stand-in and a minted cookie), sum the gzip sizes of the referenced chunks and compare with `budgets.json`. Fail above the failure threshold; warn above the warning threshold.
- Run `npx next experimental-analyze` (docs `02-guides/package-bundling.md`) manually when a budget fails.

**Implementation steps:**
- [ ] Write the script.
- [ ] Add `npm run perf:budget`.
- [ ] Add a GitHub Actions workflow running `typecheck`, `lint`, `test` and `perf:budget`.

**Alternative approaches:** `size-limit`. It needs per-route config and a new dependency.

**Expected performance impact:** Prevents regressions.

**Engineering effort:** S–M.

**Dependencies:** PERF-008, PERF-009 (so the budgets reflect the target state).

**Risks:** Build memory in CI. Use `NODE_OPTIONS=--max-old-space-size=4096`.

**Acceptance criteria:**
- [ ] CI fails when a `three` import is added to the layout graph or when eager JS exceeds the budget.

**Verification:** A deliberate failing PR.

**Rollback:** Disable the workflow.

---

### PERF-037 — GLB pruning and afro simplification

**Priority:** P2 · **Classification:** Research → tactical

**Problem:**
- The GLB carries 72 morph targets on the head, teeth and eyes (about 25 used) and 1024² normal, AO and metal-roughness maps.
- The afro shell is 48,020 triangles, plus thousands of instanced curls.

**Evidence:** VERIFIED: GLB header parse; `recruiterRig.ts:25-34`; `afro.ts:246,293-321`.

**Root cause:** The GLB carries content the scenes never show, and the afro shell's subdivision level (`IcosahedronGeometry(1, 48)`, 48k triangles) was chosen for close-up quality, with no lower level of detail for distance.

**Affected user journeys:** All 3D.

**Affected files:** `public/models/recruiter.glb` (regenerated by `design/tools`); `afro.ts`.

**Proposed solution:**
- gltf-transform: prune the unused morph targets and resize the three maps to 512².
- Lower the afro shell detail from 48 to about 24, and the curl density, **with side-by-side screenshots and the owner's sign-off**.

**Implementation steps:**
- [ ] Use `npx @gltf-transform/cli` in a scratch directory, not as a project dependency.
- [ ] Compare the GLB size, `gl.info.memory` and screenshots.
- [ ] Do the afro changes behind a flag.

**Alternative approaches:** KTX2 (postponed).

**Expected performance impact:** Smaller GLB and JSON chunk, less GPU memory, fewer triangles. Measure.

**Engineering effort:** M.

**Dependencies:** PERF-027 (measure H12 first).

**Risks:** Visual. Requires human sign-off.

**Acceptance criteria:**
- [ ] Visually approved.
- [ ] GLB smaller.
- [ ] Triangle budget met.

**Verification:** Screenshots; harness.

**Rollback:** Restore the asset; flag off.

---

### PERF-038 — An error boundary inside the building layout

**Priority:** P3 · **Classification:** Quick win

**Problem:** Errors in `/`, `/login`, `/interview/new`, `/settings` and `/reports` reach `app/error.tsx`, above the building layout. The canvas, WebGL context and audio remount, which repeats the full 3D start-up including shader compilation.

**Evidence:** VERIFIED: `error.tsx` exists only for `dashboard`, `interview/[id]` and `interview/[id]/report`.

**Root cause:** Error boundaries were added per route where errors were expected (`dashboard`, room, report), but not at the `(building)` level, so other routes fall through to the root boundary above the persistent layout.

**Affected user journeys:** Error recovery.

**Affected files:** New: `src/app/(building)/error.tsx`.

**Proposed solution:** Add a `(building)/error.tsx` that renders the existing `ErrorState` inside the layout (docs `03-file-conventions/error.md`).

**Implementation steps:**
- [ ] Add the file.
- [ ] Test it with a thrown error on a dev fixture.

**Alternative approaches:** Per-route `error.tsx` files for each remaining route. More files, same effect.

**Expected performance impact:** Recovery without a 3D restart.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** None.

**Acceptance criteria:**
- [ ] A thrown error keeps the canvas mounted (WebGL context count unchanged).

**Verification:** Manual run on a fixture.

**Rollback:** Delete the file.

---

### PERF-039 — Per-frame DOM and state work

**Priority:** P3 · **Classification:** Quick win

**Problem:**
- `ScreenAnchor` writes five style properties every frame.
- `BubbleAnchor` reads `offsetWidth`/`offsetHeight` every frame, forcing layout.
- `prefersReducedMotion()` calls `matchMedia` per frame per label.
- `MicCheck` sets state on every frame.
- The fallback canvas renders with `frameloop="always"` plus an empty outline pass.

**Evidence:** VERIFIED:
- `src/components/building/scene/ScreenAnchor.tsx:64-69`
- `receptionist/BubbleAnchor.tsx:43-44`
- `src/lib/frontend/motion.ts:2-5`; `HoverLabel.tsx:121`
- `setup/MicCheck.tsx:66-75`
- ~~`room/Recruiter3D.tsx:111-123`; `three/OutlineRenderer.tsx:23-25`~~ (removed with the 2D fallback, PERF-010 second increment)

**Root cause:** DOM overlays are positioned from `useFrame` by writing styles and reading layout every frame, and `prefersReducedMotion()` re-queries `matchMedia` on each call instead of subscribing once.

**Affected user journeys:** Room (anchor at 30 fps), desk, setup.

**Affected files:** As listed.

**Proposed solution:**
- Cache the last written values and use a single `transform`.
- Measure the bubble with a `ResizeObserver`.
- Cache the `MediaQueryList`.
- Quantise or ref-write the mic level.
- Give the fallback canvas `frameloop="demand"` and drop the outline pass when the style is not toon.

**Implementation steps:**
- [ ] Make each change.
- [ ] Record a Performance panel trace in the room to confirm no forced layout.

**Alternative approaches:** Move the overlays into the canvas as drei `Html`. More draw work and a larger change; rejected.

**Expected performance impact:** Small per-frame savings. Measure the "Recalculate style / Layout" time per frame in the room.

**Engineering effort:** S.

**Dependencies:** None.

**Risks:** None.

**Acceptance criteria:**
- [ ] No forced reflow warnings in the trace.
- [ ] Behaviour unchanged.

**Verification:** Performance panel.

**Rollback:** Revert.

---

### PERF-040 — Funnel events and holdback flags

**Priority:** P2 · **Classification:** Monitoring / Research

**Problem:** The retention hypotheses ([04](04-retention-and-user-experience.md)) cannot be tested without funnel events and controlled rollouts.

**Evidence:** VERIFIED: none exist.

**Root cause:** No event pipeline or feature-flag mechanism exists (see PERF-032).

**Affected user journeys:** All.

**Affected files:** The PERF-032 reporter; new `src/lib/flags.ts`.

**Proposed solution:**
- Add the events in [04 § 6.3](04-retention-and-user-experience.md#63-funnel-events-times-in-ms-performancenow-deltas).
- Add a deterministic `variant` from a hash of `anon_id` for the user-facing latency fixes (PERF-012, PERF-017, PERF-014) with a 10–20% holdback, if traffic allows.

**Implementation steps:**
- [ ] Add the events.
- [ ] Add the flag helper.
- [ ] Add analysis SQL (funnel by variant within the `device_class` × `effective_type` strata).

**Alternative approaches:** Before/after with lab data only, if traffic is low.

**Expected performance impact:** Enabler.

**Engineering effort:** M.

**Dependencies:** PERF-032.

**Risks:** Privacy (same rules as PERF-032).

**Acceptance criteria:**
- [ ] Events land.
- [ ] The analysis query runs.

**Verification:** Preview deployment.

**Rollback:** Remove the events.

---

## 4. Recommended first task

**Start with PERF-010 (shader compilation off the critical path), preceded by the 1-hour PERF-008.**

**Why PERF-010.** It addresses the largest measured cost in the application:
- On a first visit, the main thread is blocked by an ~8 s task, with 11.6 s TBT on desktop and 20 s in mobile emulation.
- Directly loaded `/dashboard` shows nothing contentful for 10.7–13.3 s.
- The cold-vs-warm comparison isolates about 8.7 s of TBT as shader work that a warm GPU cache removes.
- It affects **every new visitor and every returning visitor on a new browser**, on every route, before they can do anything.

The harness already measures it, so the before and after can be proven immediately, and it changes nothing visible.

**Why PERF-008 first.** It is a one-hour, near-zero-risk change that removes 238 KB gz from every route's eager JS. It also makes the PERF-010 measurements cleaner.

**In parallel,** someone working on the interview should do **PERF-001 → PERF-012 → PERF-017**. These are the cheapest fixes for the moments users are most likely to read as "broken": the silence after an answer, and the wait for the report.

**Also immediately: PERF-011.** It is a small, MEASURED correctness bug, not a speed fix. When WebGL is unavailable, or the 700 KB GLB fails to load, "Step inside" leads to a blank `/login`. It needs no performance baseline, only the `h1.mjs` check before and after.
