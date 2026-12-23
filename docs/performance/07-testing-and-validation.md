# 07 — Testing and validation

Part of the [JobMe performance audit](README.md). This page explains how to reproduce the baseline, how to prove that a change helped, and how to keep regressions out.

**Ground rules.** These come from the project's own practice.
- Browser checks run against a **local stand-in for Supabase** with every provider key blank. Never use the hosted project, which must not get test accounts or data.
- Never run a paid script (`probe`, `probe:eval`, `calibrate`, `compare:plans`, `rehearse --live`, `gen:*`) or `verify:live` (which touches hosted Supabase) without the owner's explicit approval.
- Compare before and after only on the **same machine, same Chrome, same profile and same number of runs**.

---

## 1. The local harness

The harness used for this audit is saved with its raw results in [`benchmarks/2026-12-19/`](benchmarks/2026-12-19/):

| File | Purpose |
|---|---|
| `fake-supabase.mjs` | Answers `GET /auth/v1/user` for any `Bearer ey…` token, and PostgREST calls with empty results (406 `PGRST116` for single-object requests, `content-range: */0` for counts). Logs every request with timestamps: that is how the Auth round-trip counts were measured. Takes an optional per-request delay. |
| `mint.mjs` | Prints an `sb-127-auth-token=base64-…` cookie for a fake signed-in user. The JWT is unsigned, which is enough for the stand-in. |
| `cdp-run.mjs` | Runs headless Chrome over CDP using Node 24's built-in `WebSocket`. Per run it records:<ul><li>TTFB, FCP, LCP and its element, CLS;</li><li>long tasks, and an approximate TBT (sum of each long task's time over 50 ms after FCP);</li><li>requests and transferred bytes by type;</li><li>time of the first WebGL draw;</li><li>idle rendered frames per second, draw calls and triangles per frame;</li><li>idle main-thread and script time per second;</li><li>JS heap;</li><li>bfcache restoration (optional);</li><li>a CPU profile summary (optional).</li></ul> |
| `coverage.mjs` | `node coverage.mjs <url> <settleMs> [cookie]`: Chrome precise JS coverage and CSS rule usage, per file, at settle. |
| `h1.mjs` | `node h1.mjs <nowebgl\|noglb> <shotDir> [startPath]`: the no-3D sign-in check. Clicks "Step inside" with WebGL disabled, or with the GLB blocked, and reports the login form's computed opacity (PERF-011). In Git Bash, prefix with `MSYS_NO_PATHCONV=1` when passing a path such as `/login`. |
| Scenario options | `instr: "full"` (time every WebGL call; attribution only), `cpuProfile`, `bfcache`, `blockUrls` (DevTools request blocking), `shots` (screenshots at the given ms, recording the actual capture time in `shotLog`), `saveProfile` (keep the raw `.cpuprofile`), `preScript` (JS run before the page's own, e.g. `window.Worker=undefined;`), `reducedMotion` (emulates `prefers-reduced-motion: reduce`). Each run also records `leaving`: when the loading screen started to open. `blockUrls` does not stop a dedicated worker's script. **Set `gpu: true` for anything about rendering:** without it the harness uses SwiftShader, software rendering (check each result's `webgl` field). |
| `sc-*.json` | The scenarios used for the baseline. |
| `out/*.json` | The raw results. |
| `summ.js` | Prints medians and ranges for a result file. |

### 1.1 Reproduce the baseline

From the repository root, in Git Bash:

```bash
# 1. Production build pointed at the stand-in (process env wins over .env.local).
#    If the build runs out of memory on an 8 GB machine, keep NODE_OPTIONS as below.
export NODE_OPTIONS=--max-old-space-size=2048 \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 \
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fake_local_key \
  NEXT_PUBLIC_SUPABASE_ANON_KEY= SUPABASE_SERVICE_ROLE_KEY= GEMINI_API_KEY= \
  ELEVENLABS_API_KEY= ELEVENLABS_VOICE_ID= TTS_PROVIDER= NEXT_TELEMETRY_DISABLED=1
npx next build

# 2. Start the stand-in and the production server.
B=docs/performance/benchmarks/2026-12-19
node $B/fake-supabase.mjs 54399 0 /tmp/fake.log &
npx next start -p 3999 &

# 3. Run a scenario (fresh Chrome profile per run = cold HTTP and GPU shader caches).
node $B/cdp-run.mjs $B/sc-1-landing-desktop.json > /tmp/landing.json
node $B/summ.js /tmp/landing.json
```

Signed-in scenarios use `"cookie": "MINT"`. `cdp-run.mjs` then runs `mint.mjs` to mint a fake session cookie for the stand-in. It is unsigned and works only against the stand-in, never against a real Supabase project. No cookie value is committed. If Chrome is not at the Windows default path, set the `CHROME` environment variable.

**Afterwards:**
- Stop both servers.
- **Delete `.next` and rebuild normally.** The measurement build inlines the stand-in URL into the client bundle. The audit moved the previous `.next` aside before building and restored it afterwards.

### 1.2 Scenario matrix

| Scenario | File | Runs | Why |
|---|---|---|---|
| Landing, desktop, cold | `sc-1-landing-desktop.json` | 5 | First impression for new visitors |
| Landing, desktop, warm repeat visit | `sc-2-landing-warm.json` | 5 | Separates first-visit costs (HTTP and shader caches) from steady state |
| Landing, mobile emulation, cold | `sc-3-landing-mobile.json` | 5 | 4× CPU, 150 ms RTT, 1.6 Mbps |
| `/dashboard` desk, signed in, cold | `sc-4-dashboard-desktop.json` | 5 | The receptionist idle loop; post-login steady state |
| `/login`, signed out, + bfcache | `sc-5-login.json` | 3 | Sign-in path and back/forward restoration |
| Landing bfcache | `sc-6-landing-bfcache.json` | 2 | bfcache blockers |
| Landing GL attribution | `sc-7-landing-gl-attrib.json` | 2 | Wraps **every** WebGL call with timers to attribute main-thread time. This inflates CPU, so use it only for attribution, never for headline numbers. |
| `/dashboard` warm | `sc-8-dashboard-warm.json` | 5 | The returning-user desk load (FCP 8.3 s even when warm) |
| Landing / desk with the GLB blocked | `sc-9-landing-noglb.json`, `sc-10-dashboard-noglb.json` | 3 | Experiment: removes the whole canvas (the error boundary trips), which bounds the 3D start-up cost |
| Timed screenshots | `sc-t-login.json`, `sc-t-dashboard.json` | 1 | What is on screen and when the next frame can be produced (`shotLog`) |
| No-3D sign-in | `h1.mjs` (3 modes) | 1 | PERF-011 regression check |

**Still missing; add next:**
- **Interview room and report.** See §1.4.
- **Mid-range Android device.** Use Chrome remote debugging: `adb forward tcp:9222 localabstract:chrome_devtools_remote`, then point `cdp-run.mjs` at port 9222 instead of launching Chrome.
- **macOS / Safari.** Use the Web Inspector timeline manually; CDP is unavailable.

### 1.3 Statistics

- Report the **median and [min–max]** of 5 runs for each primary scenario. Use ≥ 20 runs before quoting a p75 or p95.
- A change counts as an improvement only if its median beats the baseline median **and** its range does not overlap the baseline's on the metric in question. Otherwise, run 10 more runs on each side and compare medians with a Mann-Whitney U test.
- Cold-start shader compilation varies with GPU state. Close other GPU-heavy apps before measuring.

### 1.4 Extending the harness to the room and report

Neither page was loaded in the browser for this audit. Both need a valid session row and an `engine_state`. To add them:
1. Extend `fake-supabase.mjs` to answer `interview_sessions?id=eq.<id>` with a fixture row built by the app's own `startInterview` / `fallbackPlan`. Answer `turns?session_id=eq.<id>` with `[]`.
2. Load `/interview/<id>?input=typed`, which avoids the microphone. With `TTS_PROVIDER` blank the room uses the browser voice, so ElevenLabs is never called.
3. Record:
   - `idleRenderedFps` and `idleTrisPerFrame` in the room. The expected baseline is about 30 fps from the recruiter rig.
   - Long tasks when entering.
   - The heap after 20 minutes (§5).

## 2. Before / after comparison procedure

For every task in [05](05-implementation-plan.md):

1. On `main`, build and run the scenarios named in the task's **Verification** section. Save the output as `out/<task>-before-<scenario>.json`.
2. Apply the change on a branch. Rebuild and run the same scenarios. Save as `out/<task>-after-<scenario>.json`.
3. Compare medians and ranges with `summ.js`. Add the before and after numbers to the task's PR description.
4. Run the **functional** checks (§3) and the **visual** checks (§4).
5. Only then compare against the budgets in [06](06-performance-budgets.md).

## 3. Functional regression checks

Run after every change:

```bash
npm run typecheck
npm run lint
npm test          # vitest: includes architecture.test.ts, buildingMachine, roomMachine, turn, report, ledger, routes
npm run rehearse  # scripted engine run, no network; confirms moves are unchanged
npm run measure   # pure pacing measurement, no network
```

Task-specific tests to add (each task in [05](05-implementation-plan.md) lists its own):

| Test | What it guards |
|---|---|
| `architecture.test.ts` rule: nothing reachable from `src/app/(building)/layout.tsx`, outside `BuildingCanvas`, value-imports `three`, `@react-three/*` or `gsap` | The eager bundle stays free of 3D (PERF-008) |
| `architecture.test.ts` rule: `lib/supabase/client` is only imported dynamically from `ReceptionistProvider` | PERF-009 |
| `buildingMachine.test.ts`: a `WALK` with no 3D rig resolves to the target station | PERF-011 |
| `proxy` unit test: signed-in `/` → 307 `/dashboard`; signed-out `/dashboard` → 307 `/login` | PERF-004 |
| `turns/route.test.ts`: the turn load makes one query that includes résumé facts | PERF-021 |
| `ledger.test.ts`: one embedded query returns identical entries | PERF-022 |
| `roomMachine.test.ts`: the ack plays at submit, not after flush, and is skipped below `MIN_ANSWER_WORDS` | PERF-012 |

## 4. Visual regression checks

The immersive scene must look the same after rendering changes (PERF-010, 026, 027, 028, 033, 037).

1. Use the existing dev fixture routes: `/dev/building/[station]`, `/dev/receptionist`, `/dev/book` (`/dev/recruiter` was removed with the 2D fallback).
2. With `cdp-run.mjs` (or a small variant), take `Page.captureScreenshot` at each station (street day/dusk/evening via `SkyTimeToggle`, desk, notice board, corridor, room) at 1366×768 and 412×823. Use a fixed time of day and disable parallax: no mouse moves.
3. Compare before and after with a pixel diff, for example `npx pixelmatch before.png after.png diff.png 0.1`. Run it from a scratch directory; it is not a project dependency. Investigate any diff > 0.5% of pixels.
4. For baked textures (PERF-028), compare the generated pixels byte-for-byte using the existing `textures.test.ts` approach.
5. Have a human review the receptionist's face and hair up close at the desk for PERF-027 and PERF-037.

## 5. Long-running session tests

**Goal:** no progressive degradation during a 20–30 minute interview, or after repeated navigation.

1. **Repeated navigation.** Script 20 cycles of desk → ledger open/close → setup open/close → notice board → desk. After each cycle, record `Performance.getMetrics` (`JSHeapUsedSize`, `Nodes`, `JSEventListeners`) and, from a dev-only hook, `gl.info.memory.{geometries,textures}` and `gl.info.programs.length`. **Pass:** all values plateau; no monotonic growth across the last 10 cycles.
2. **Interview soak.** With the room fixture (§1.4), stay in the room for 20 minutes. Sample the heap, the idle frame rate and main-thread ms/s every minute. **Pass:** heap growth < 10% after the first 2 minutes, and a stable frame rate.
3. **WebGL contexts.** The audit measured 2 contexts created on the landing page: the capability probe in `webglAvailable` plus the R3F canvas. The harness's own probe adds a third. Verify this number does not grow after navigation or context-loss recovery.
4. **Heap snapshots** (manual, DevTools Memory panel): snapshot at the desk, run 10 cycles, snapshot again. Compare by constructor and look for retained `WebGLTexture`, `BufferGeometry`, `AnimationMixer`, `HTMLAudioElement` and detached DOM.

## 6. Interview latency

**Requires PERF-001 first.** Once the marks and `Server-Timing` headers exist:

1. **Free, local:** run the room fixture with `?input=typed` and the stand-in. Turns fail at the evaluator because there is no key and use the heuristic fallback, so this measures everything **except** Gemini and ElevenLabs.
2. **Paid, owner approval required:** 3 real interviews on the owner's dev keys (not production data). Read `performance.getEntriesByName('send→voice')` from the console after each turn, and the server log lines (`evalMs`, `authMs`, `loadMs`, `resumeMs`, `saveMs`, `totalMs`).
3. `npm run probe` (paid) for evaluator p50/p90 and TTS time to first byte. Extend it to time `with-timestamps` and the streaming variant before PERF-018.

## 7. Database plans

Never against production.

```bash
supabase start   # local stack; applies supabase/migrations
# seed: 2 users × 200 sessions × 10–30 turns (write a seed SQL in a scratch directory)
psql "$LOCAL_DB_URL" <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<seed-user-uuid>","role":"authenticated"}';
explain (analyze, buffers) select id, engine_state, question_plan, role_text from interview_sessions where id = '<id>';
explain (analyze, buffers) delete from interview_sessions where id = '<id>';
select pg_column_size(engine_state), pg_column_size(question_plan), pg_column_size(role_text) from interview_sessions limit 20;
rollback;
SQL
```

Compare plans before and after PERF-021, PERF-022 and PERF-025. The "Trigger for constraint" lines in the DELETE plan show the per-FK cascade cost.

## 8. CI recommendations

Keep the CI cost proportionate to a small project. Add the cheap, deterministic checks now and the noisy ones later.

| Check | When | Cost | Flakiness | Recommendation |
|---|---|---|---|---|
| Vitest architecture rules (PERF-008, PERF-009) | every PR | seconds | none | **Now** |
| Bundle budget: script `scripts/perf/bundle-budget.mjs` builds, fetches nothing, reads the HTML that `next start` serves for `/` and `/login`, sums the gzip sizes of the referenced chunks and fails above the budget in [06](06-performance-budgets.md) | every PR | ~3 min (build) | none | **Now** (PERF-036) |
| Lab smoke: `cdp-run.mjs` on `/` desktop warm, 3 runs; fail only on **gross** regressions (TBT > 2× budget, idle fps > budget + 5) | nightly or on demand | ~3 min | medium: needs a GPU; hosted CI runners use SwiftShader | **Later**: on a self-hosted runner with a GPU, or as a manual pre-release step |
| Lighthouse CI | optional | ~2 min | medium | Optional. It runs SwiftShader in CI, so TBT will be dominated by software GL. Use it for **bytes, requests, CLS and render-blocking only**. |
| RUM dashboards (PERF-032) | continuous | — | — | After the telemetry ships |

**Alerting thresholds** (RUM, once there is data): page if the 7-day p75 of `send→voice` exceeds 4 s or the landing p75 `cta_visible_ms` exceeds 5 s. Warn at the budget's warning threshold ([06](06-performance-budgets.md)).
