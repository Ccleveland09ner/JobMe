# 04 — Retention, perceived performance and user experience

Part of the [JobMe performance audit](README.md). Evidence classes are defined in [01](01-performance-audit.md#evidence-classes). Walk durations come from the camera rig's constants ([`CameraRig.tsx:22-24`](../../src/components/building/CameraRig.tsx): 2.6 m/s, each leg clamped to 0.6–2.2 s). They were derived from code, not timed.

## 1. Why performance matters for JobMe specifically

The SpeedCurve article ([08](08-evidence-and-references.md#1-speedcurve)) cites retail and media outcomes:
- Walmart: +2% conversion per second of improvement.
- Vodafone: LCP −31% → sales +8%.
- NDTV: LCP −55% → bounce −50%.
- ALDO: fast-rendering mobile users brought 75% more revenue than average.

**These figures do not transfer to JobMe.** It is a voice interview tool, not a store. The mechanism they show does transfer: users read latency as unreliability, and they leave at the moments where waiting feels pointless.

For JobMe those moments are unusual. A mock interview is a high-intent, high-anxiety session. Silence from the interviewer reads as "it broke", or worse, "I said something wrong". The product's core promise is "a recruiter who actually listens" ([`src/app/layout.tsx`](../../src/app/layout.tsx) metadata). The **perceived intelligence** of the recruiter therefore depends directly on how quickly she responds.

## 2. Journey map: every wait

| Step | What the user sees while waiting | Input acknowledged? | Gated by animation or server? | Class |
|---|---|---|---|---|
| **Landing first paint** | SSR HTML: "JobMe" + tagline over a gradient. The LCP element is the `<h1>` (MEASURED, see [01](01-performance-audit.md#3-baseline)). The 3D street appears later. | — | The page **looks** ready long before it can respond: the main thread is blocked for seconds by 3D start-up (MEASURED, [01](01-performance-audit.md)). | MEASURED |
| **Visible call to action** | With WebGL, "Step inside" is a 3D word. Its DOM twin is `sr-only` until hydration and stays hidden while `show3D` is true ([`LandingControls.tsx:79,87`](../../src/components/building/landing/LandingControls.tsx); `useShow3D` is `null` pre-hydration, [`BuildingProvider.tsx:103-107`](../../src/components/building/BuildingProvider.tsx)). **No visible way in until the scene draws.** | No | 3D first draw | VERIFIED |
| Step inside | Street → entrance walk, capped at 2.2 s. The login clipboard stays hidden (`opacity-0`) until arrival. | Yes (walk) | Animation | VERIFIED |
| Login | "Signing in…" and a disabled button. After success: `router.push` + `router.refresh()` ([`login-form.tsx:85-90`](../../src/app/(building)/login/login-form.tsx)). | Yes | Server; then a 2.2 s walk to the desk | VERIFIED |
| Desk | The receptionist greets 350 ms after arrival. The visitor lookup is capped at 2 s and the clip load at 2.5 s. The speech bubble carries the words if audio fails. | — | Not blocking | VERIFIED |
| **Desk object click** (ledger, setup clipboard, reports folder, notice board) | **Nothing moves until the server answers.** `router.push` only ([`stationEffects.ts:67-84`](../../src/components/building/stationEffects.ts)). Camera and lift follow the URL. `/interview/new`, `/reports` and `/settings` have no `loading.tsx`, so Next waits for the full server render (2 Auth round trips + queries, MEASURED count) and does not prefetch them ([Next docs: linking-and-navigating.md:83-88](../../node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md)). | **No** | Server, then lift 0.55 s + `held-in` 420 ms | VERIFIED |
| Setup: résumé | "Reading your resume… this can take a few seconds" in a polite live region; input disabled. | Yes | Server (parse + embed + distil) | VERIFIED |
| **Begin** | The button says "Starting…", then the walk starts and `<main>` fades out ([`StationLayer.tsx:27,35`](../../src/components/building/StationLayer.tsx)). The "Preparing your interview…" text is **invisible**, and screen readers hear nothing ([`Announcer.tsx:134`](../../src/components/building/Announcer.tsx)). The walk holds in the corridor until the session exists: up to a 4 s job-posting fetch, then a 12 s plan LLM call. | Hidden | Server (plan LLM) | VERIFIED |
| First question | `loading.tsx` "Loading your interview…" → greeting TTS → small talk → reply + intro + question 1 as one TTS line. **Three serial TTS round trips.** Captions show text immediately. | Captions | Server (TTS ×3) | VERIFIED |
| **Each answer** | "Sending your answer…" plus thought dots. **No audio:** the acknowledgement clips were never shipped. Then evaluator (≤ 8 s) + whole-clip TTS. | Visual only | Server (LLM + TTS) | VERIFIED |
| **End → report** | The wrap line is spoken, the camera walks back about 6.1 s, the folder lifts about 1 s, and **only then** does report generation start: up to 15 s for text plus up to 20 s for re-scores. The room says "Preparing your scorecard…" before anything has started. | Misleading | Animation, then server | VERIFIED |
| Reports history | `/reports` costs a server query, then a redirect to the newest report (a second full request). No `loading.tsx`. | No | Server ×2 | MEASURED (redirect query) |
| Settings | Desk → notice board, about 2.6 s. No `loading.tsx`. | No | Server, then walk | VERIFIED |
| **Return visit to `/`** | A signed-in user gets a 200 page that **streams** a redirect. The browser downloads and boots the full landing shell, then navigates to `/dashboard` (MEASURED, [03 § 2.2](03-backend-and-ai-latency.md#22-why-the-redirect-is-streamed-b2)). | — | Double load | MEASURED |
| **Direct load of `/dashboard` or `/login`** (bookmark, sign-in redirect, refresh) | `/dashboard`: an **empty cream page** until ~11.4 s cold and ~8.3 s on a warm repeat visit. `/login`: the form is painted at 1.9 s, then **frozen** until ~11 s, so typed characters do not appear (MEASURED, [01 § 3.3](01-performance-audit.md#33-what-the-user-sees-on-a-direct-load-timed-screenshots)). | No | 3D start-up on the main thread | MEASURED |
| **No WebGL, or the GLB fails to load** | Plain gradient and visible twin buttons. **Stuck UI (MEASURED):** "Step inside" goes to `/login`, but the form stays at opacity 0, because only `CameraRig`, inside the canvas, dispatches `ARRIVE` ([`CameraRig.tsx:120,130,154`](../../src/components/building/CameraRig.tsx)). A failed GLB load trips `CanvasErrorBoundary`, which puts **WebGL-capable** visitors in the same state. | No: a dead end | 3D rig absent | MEASURED (`h1.mjs`; PERF-011) |

## 3. Abandonment risk ranking

| Rank | Moment | Why users leave | Evidence |
|---|---|---|---|
| 1 | **Answer → next question silence** | Happens 6–12 times per interview. Each time there is ≥ 1–4 s of dead air (recorded evaluator times alone), with no ack. Voice users read silence as failure or judgement. | VERIFIED + recorded timings |
| 2 | **First visit to the landing page on a typical laptop or phone** | The title paints fast, but the page cannot respond for seconds while the 3D scene initialises. There is no visible CTA until it draws. Clicks during this window feel ignored. | MEASURED (see [01](01-performance-audit.md)) |
| 3 | **End → report** | About 7 s of animation, then up to 35 s of server work, serially, at the funnel's highest-intent moment. | VERIFIED |
| 4 | **Begin → corridor hold** | Up to about 16 s with every progress indicator hidden. | VERIFIED |
| 5 | **Desk clicks with no response** | The same delay on every in-building action. | VERIFIED |
| 6 | **Battery and heat** | The idle landing page and the interview room redraw the full scene about 30 times a second, indefinitely (MEASURED on the landing page). On phones this drains battery and triggers thermal throttling during a 15–20 minute interview. | MEASURED (landing), VERIFIED (room) |
| 7 | **Mobile data** | Music (4.8–6.4 MB per track) and street audio (1.9–4.3 MB) start on the first gesture, compete with the GLB and the greeting, and ignore Save-Data. | VERIFIED (code); contention is HYPOTHESIS |

## 4. Perceived-performance improvements that preserve the design

None of these removes the 3D experience, the walks or the characters. Each one only changes **when** work happens and **what the user sees or hears** while it happens.

| Improvement | Replaces which wait | Effort | Task |
|---|---|---|---|
| Play an acknowledgement clip at the click | Silence after Send | S | PERF-012 |
| Start report generation when the interview ends | 7 s of animation + 15–35 s serial generation | S–M | PERF-017 |
| Show (and announce) a "Preparing your interview…" slip during the corridor hold | Invisible 4–16 s wait | S | PERF-013 |
| Optimistic desk actions: lift or walk immediately; add `loading.tsx`; prefetch desk routes when the user arrives at the desk | Dead click | S–M | PERF-014 |
| Visible DOM "Step inside" until the canvas's first frame, then hand off to the 3D word | No CTA during 3D start-up | S | PERF-015 |
| Keep the gradient until the first 3D frame, then cross-fade | Flat flash (HYPOTHESIS) | S | PERF-015 |
| Prefetch the intro + question-1 audio while the greeting plays | Third serial TTS wait | S–M | PERF-016 |
| Make walks resolve instantly when there is no 3D rig (and add a test) | **MEASURED:** without WebGL, or after the GLB fails, "Step inside" leads to a blank `/login` | S | PERF-011 |
| Respect Save-Data / slow connections for background audio; clear `src` after fade-out so paused tracks stop buffering | Bandwidth contention | S | PERF-029 |

**Rejected:** artificial loading screens, longer animations to "hide" waits, and skeletons that do not match final layout. These disguise problems instead of fixing them.

## 5. Accessibility

Already strong (VERIFIED):
- `prefers-reduced-motion` collapses walks, lifts and the held animation ([`globals.css:905-912`](../../src/app/globals.css); [`CameraRig.tsx:88,101`](../../src/components/building/CameraRig.tsx); [`Interactive.tsx:190`](../../src/components/building/scene/Interactive.tsx)).
- Every 3D affordance has an `sr-only` DOM twin.
- Captions are always on.
- Each new question is announced.

Gaps that interact with performance:
- **Reduced-motion users still pay the full render cost.** The recruiter still requests about 30 frames a second ([`Recruiter3D.tsx:83-88`](../../src/components/room/Recruiter3D.tsx)), even though the rig pauses the idle clip.
- **No announcement during walks or holds**, so a screen-reader user hears nothing during the corridor hold.
- **Invisible focus:** for sighted keyboard users, the focus indicator on 3D twins is only the 3D highlight. The button itself is invisible. HYPOTHESIS: check that it is discoverable.
- **Touch targets:** "Continue later" and "End" use `size: "sm"`, about 32 px. That passes WCAG 2.5.8 (24 px) but is below 44 px.

## 6. Analytics strategy (privacy-conscious)

**Today there is no client telemetry at all** (VERIFIED): no web-vitals, no Vercel Analytics, no `useReportWebVitals`, no `sendBeacon`. The only timing is a server log line per turn (`evalMs`, `saveMs`, `totalMs`; [`turns/route.ts:69-83`](../../src/app/api/sessions/[id]/turns/route.ts)). **None of the retention hypotheses in this audit can be tested until this exists.**

### 6.1 Collection

- Use Next's built-in `useReportWebVitals` ([docs](../../node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-report-web-vitals.md)) or `instrumentation-client.ts` ([docs](../../node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation-client.md)).
- Send to one first-party `POST /api/events` route with `navigator.sendBeacon`, storing rows in a dedicated `perf_events` table with RLS insert-only. Vercel Analytics custom events are an acceptable alternative. **No new third-party SDK in the critical path.**
- **Identifiers:**
  - a random `anon_id` in `localStorage`, rotated every 90 days;
  - a per-visit `visit_id`;
  - the interview session id only as a salted hash.
- **Never send:** transcripts, résumé or job text, audio, prompts or model output, email, username or display name.

### 6.2 Context on every event

- `device_class`: mobile / tablet / desktop from the viewport, plus `hardwareConcurrency` and `deviceMemory` buckets.
- `effective_type` and `save_data` (Network Information API; absent in Safari, record `unknown`).
- `nav_type`: navigate / reload / back_forward / prerender.
- `webgl`: true / false / lost; `gpu_tier` (coarse bucket only).
- `reduced_motion`, `music_on`, `input_mode` (voice / typed).
- `build_id`, `variant` (for holdbacks).

### 6.3 Funnel events (times in ms, `performance.now()` deltas)

| Event | Fields |
|---|---|
| `landing_view` | `fcp`, `lcp`, `scene_first_frame_ms`, `cta_visible_ms`, `inp_bucket` |
| `step_inside` | `ms_since_landing` |
| `auth_complete` | `kind: signin\|signup`, `form_to_success_ms` |
| `resume_uploaded` | `ms`, `outcome: ok\|review\|error`, `size_bucket` |
| `setup_complete` | `has_resume`, `has_job: link\|text\|none`, `setup_duration_ms` |
| `interview_started` | `create_session_ms`, `corridor_hold_ms`, `time_to_first_question_audio_ms`, `tts_path: neural\|browser` |
| `turn_answered` | `seq`, `submit_to_response_ms`, `response_to_first_audio_ms`, `server_total_ms` (echoed from Server-Timing), `auto_sent`, `degraded` |
| `interview_completed` / `interview_abandoned` | `turns`, `last_phase`, `via: end\|continue_later\|pagehide` |
| `report_generated` | `end_to_request_ms`, `request_ms`, `outcome` |
| `report_viewed` | `ms_since_end` |
| `repeat_interview` | `n` |

Compute 7-day and 30-day return server-side from `anon_id` first-seen and last-seen dates. That needs no extra event.

### 6.4 Comparing outcomes across performance groups

| Performance group (by p75 send → voice, per visit) | Interview start rate | Completion rate | 7-day return rate |
|---|---|---|---|
| Fast (≤ 2.5 s) | To measure | To measure | To measure |
| Moderate (2.5–4 s) | To measure | To measure | To measure |
| Slow (> 4 s) | To measure | To measure | To measure |

Build the same table for landing (`cta_visible_ms` buckets vs `step_inside` rate), and for report (`end_to_report_visible_ms` vs `report_viewed` and `repeat_interview`).

### 6.5 Correlation vs causation

- **Confounding.** Slow experiences cluster on low-end devices and poor networks, which also correlate with user intent, context and skill. A raw "fast users complete more" result proves nothing.
- **Stratify.** Compare within `device_class × effective_type × gpu_tier` strata, never pooled.
- **Experiment.** Ship each user-facing latency fix (ack clips, early report, optimistic desk actions) behind a flag with a **10–20% holdback**, or as a staged rollout. Compare funnel conversion between arms within strata. Pre-register the primary metric and guardrails:
  - guardrails: error rate, `tts_path = browser` share, cost per interview;
  - run until each stratum reaches its minimum sample size.
- **Low traffic.** JobMe is currently a small personal project. With few users, prefer sequential before/after comparisons with the same lab harness ([07](07-testing-and-validation.md)), plus qualitative session review, over underpowered A/B tests. Set up the instrumentation first and decide on experiments once weekly volume is known.

## 7. User journey risk assessment

| User journey | Performance problem | Abandonment risk | Proposed improvement | Success metric |
|---|---|---|---|---|
| Landing first visit | Main thread blocked for seconds by 3D start-up; no visible CTA until the scene draws | High (first impression) | Defer and split 3D start-up (PERF-008/009/010); visible DOM CTA until first frame (PERF-015) | `cta_visible_ms` p75; long tasks after FCP; `step_inside/landing_view` |
| Returning user opens `/` | Streamed redirect: full shell downloaded and booted, then navigated | Medium | Redirect in proxy (PERF-004) | Requests and bytes before `/dashboard` FCP |
| Step inside → login | 2.2 s walk; street audio starts on the same gesture | Medium | Defer street audio; keep the walk | `form_visible_ms` |
| Desk actions | No feedback until server answers; redirect hop on `/reports` | Medium | Optimistic lift, `loading.tsx`, prefetch, direct link (PERF-014) | Click → motion ≤ 100 ms; click → readable p75 |
| Begin → corridor | Up to about 16 s, feedback hidden | High | Visible and announced status (PERF-013); plan precompute (PERF-023) | `corridor_hold_ms`; abandon-during-begin rate |
| First question | 3 serial TTS calls | Med-high | Prefetch and split (PERF-016) | `time_to_first_question_audio_ms` |
| Each answer | Silent wait; whole-clip TTS; 2 Auth hops | **High** | Ack at click (PERF-012); auth/query merge; server-started and streamed TTS | `send→voice` p50 ≤ 2.5 s; mid-interview abandon rate |
| Long interview on a phone | Continuous 30 fps full-scene render; heat and battery | Medium | Character visibility and culling, static shadows, idle frame rate (PERF-026/027) | Idle frames per second at the room; battery drain per 15 min (manual) |
| End → report | Starts only after walk + lift; 15–35 s | High | Start at `done` (PERF-017) | `end_to_report_visible_ms`; `report_viewed/completed` |
| No-WebGL users, or any visit whose GLB request fails | **Blank `/login` after "Step inside"** (MEASURED) | **Total** for the cohort: cannot sign in from the CTA | PERF-011 + test | Funnel parity for `webgl=false` and `canvas_failed` |
| Mobile data | 5–10 MB of background audio near entry | Medium | Save-Data handling, stop buffering when paused (PERF-029) | Bytes per visit by `effective_type` |
| Return visits | Audio, GLB and typeface served with `max-age=0` (revalidate each time) | Low-med | Long-lived caching via versioned paths (PERF-003) | Repeat-visit transferred bytes |
