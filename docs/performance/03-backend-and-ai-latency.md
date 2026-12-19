# 03 — Backend, database and AI interview latency

Part of the [JobMe performance audit](README.md). Evidence classes: **MEASURED**, **VERIFIED**, **HYPOTHESIS**, **UNVERIFIED** and **NOT APPLICABLE** (defined in [01](01-performance-audit.md#evidence-classes)). Source links are relative to this folder.

The audit did not contact the hosted Supabase project, Gemini or ElevenLabs. Round-trip **counts** below were measured against a local stand-in for Supabase that logs every request (see [07](07-testing-and-validation.md#1-the-local-harness)). Latency **durations** for the hosted services were not re-measured. Where a number is quoted, its source in the repository is cited.

---

## 1. Summary

| # | Finding | Class | Where it hurts |
|---|---|---|---|
| B1 | Every signed-in page request makes **2 sequential Supabase Auth round trips** (`/auth/v1/user`) before any data query. | MEASURED (count) | Every in-building navigation |
| B2 | Signed-in visits to `/` and `/login` get a **streamed redirect inside a 200 response**, not an HTTP 307. The browser downloads and boots the full ~530 KB-gzip shell, then navigates again. `/login` chains `/` → `/dashboard`. | MEASURED | Every returning visitor who opens the home page or a bookmark |
| B3 | Every API call, including **each `/api/tts` line**, starts with a blocking Auth round trip. | VERIFIED | Every recruiter line and turn |
| B4 | The turn handler is **fully sequential**: auth → load → résumé load → evaluator (≤8 s) → `submit_turn` → response. Only then does the browser request TTS, with a second auth hop and a whole-clip synthesis. | VERIFIED | Every answer |
| B5 | Report generation starts only after the wrap line is spoken, the camera walks back about 6 s and the folder lifts. It then takes up to 15 s for the text, plus up to 20 s for re-scoring. | VERIFIED | Report funnel |
| B6 | Interview start blocks on one large plan LLM call (12 s cap) **before** the session row exists. | VERIFIED | Time to first question |
| B7 | Dashboard ledger loads in 3–4 sequential DB stages. | VERIFIED | Ledger open |
| B8 | Duplicate indexes on `turns` and `resume_chunks`; unindexed FKs used by delete cascades. | VERIFIED | Writes, deletes (small) |
| B9 | No function region pinning; region alignment with Supabase is unknown. | UNVERIFIED | Multiplies every round trip above |
| B10 | RLS policies are already initplan-optimised (`(select auth.uid())`). | VERIFIED: no action | — |

---

## 2. Authentication overhead

### 2.1 What happens today

- [`src/proxy.ts`](../../src/proxy.ts) runs `updateSession` on every non-API page request ([`src/lib/supabase/middleware.ts:31`](../../src/lib/supabase/middleware.ts)). `updateSession` awaits `supabase.auth.getUser()`, which is a network `GET /auth/v1/user`.
- Each protected page then calls `requireUser()` → `getUserOrNull()` ([`src/lib/auth.ts:24-33`](../../src/lib/auth.ts)), which calls `getUser()` again.
- Nothing dedupes these calls. There is no `React.cache`, `"use cache"` or `unstable_cache` anywhere in `src`.
- Anonymous visitors pay nothing. With no access token, `getUser()` returns `AuthSessionMissingError` without a network call (`@supabase/auth-js` `GoTrueClient.js:2706`).

**MEASURED** with the local stand-in (signed-in cookie, production build, 2026-12-19). Each request below was logged as two `GET /auth/v1/user` calls followed by the listed queries:

| Request | Auth round trips | DB requests after auth | Response |
|---|---|---|---|
| `/` | 2 | 0 | 200, streamed `NEXT_REDIRECT;replace;/dashboard` + `<meta http-equiv="refresh" content="1;url=/dashboard">` |
| `/login` | 2 | 0 | 200, streamed redirect to `/`, which then redirects again to `/dashboard` |
| `/dashboard` (desk) | 2 | 0 | Page returns `null` ([`page.tsx:23`](../../src/app/(building)/dashboard/page.tsx)) |
| `/dashboard?open=ledger` | 2 | 3 (count ∥ trend ∥ profile), then the volume queries when rows exist | 200 |
| `/interview/new` | 2 | 2 (profile ∥ latest résumé) | 200 |
| `/settings` | 2 | 1 (profile) | 200 |
| `/reports` | 2 | 1 (latest filed report id), then a redirect when one exists | 200 |

The previously recorded cost of one Auth hop is **100–270 ms** ([`docs/Backend-Implementation-Brief.md:60`](../Backend-Implementation-Brief.md)). It was not re-measured here. At that cost, the two serial hops alone add roughly 0.2–0.5 s to the server time of every in-building navigation. Treat this as an inference from the recorded hop cost, not a measurement.

### 2.2 Why the redirect is streamed (B2)

The `(building)` layout wraps `StationLayer` in `<Suspense>` ([`layout.tsx:29-31`](../../src/app/(building)/layout.tsx)). The layout shell therefore starts streaming before the page's `redirect()` runs, and Next can no longer send an HTTP 3xx. It emits an in-stream redirect instead. The browser parses the HTML, downloads the eager JS (including the 238 KB-gzip three.js chunk, see [02](02-frontend-and-rendering.md#21-what-every-route-downloads)) and hydrates, then the client router replaces the URL. The `<meta refresh>` fallback adds 1 s if JS is slow.

**Fix:** decide these redirects in [`src/proxy.ts`](../../src/proxy.ts), where the user is already known, and return `NextResponse.redirect`. That covers signed-in `/` and `/login` → `/dashboard`, and signed-out protected routes → `/login`. Keep the page-level checks as a second line of defence. Task **PERF-004** in [05](05-implementation-plan.md).

### 2.3 Recommended auth changes

1. **Run the page-side check in parallel with the page's queries.** Every loader reads through RLS, so an anonymous call returns no rows, and the page still redirects on a null user. Pattern: `const [user, data] = await Promise.all([requireUser(), load(supabase)])`. Saves one serial round trip per page with no change to the security model. (PERF-005)
2. **Switch to `getClaims()` and wrap it in `React.cache()`.** Installed `@supabase/auth-js` 2.116.0 provides `getClaims()` (`GoTrueClient.js:5510`). It verifies the JWT locally against a JWKS cached for 10 minutes per warm instance (`GLOBAL_JWKS`, `GoTrueClient.js:49-69`). With legacy HS256 keys it falls back to `getUser()` (`GoTrueClient.js:5537-5550`), so the switch cannot regress.
   - **Owner prerequisite:** confirm in the Supabase dashboard (Auth → JWT Signing Keys) that the project uses asymmetric keys. Also note the JWT expiry. The local config is `jwt_expiry = 3600` ([`supabase/config.toml:165`](../../supabase/config.toml)); the hosted value is unverified.
   - **Trade-off:** a locally verified token is not checked for server-side revocation until it expires. RLS still validates the JWT on every PostgREST call, and sign-out deletes the cookie. Keep `getUser()` for account-sensitive actions (email or username changes). (PERF-006)
3. **API routes:** the same `getClaims()` change removes the Auth hop from `/api/tts` and `/api/sessions/[id]/turns`, which sit on the interview critical path (§4).
4. **Do not** forward the user id from proxy to pages in a custom request header unless the inbound header is stripped first. Spoofing risk.

---

## 3. Database access

### 3.1 Workflow waterfalls (VERIFIED from source; ∥ = parallel)

**Each turn: `POST /api/sessions/[id]/turns`**

| # | Step | Kind | Source |
|---|---|---|---|
| 1 | `getUserOrNull()` | Auth RT | [`turns/route.ts:34`](../../src/app/api/sessions/[id]/turns/route.ts) |
| 2 | session (`engine_state`, `question_plan`, `role_text`) ∥ last 2 turns | DB RT | `route.ts:95-107` |
| 3 | résumé facts (only when the session has a résumé) | DB RT, **sequential** | [`turn.ts:617`](../../src/lib/interview/turn.ts) |
| 4 | evaluator LLM, live wait ≤ `EVAL_TIMEOUT_MS = 8000` | LLM | `turn.ts:53,326` |
| 5 | policy + wording (pure code) | CPU | `turn.ts:185-193` |
| 6 | `submit_turn` RPC (UPDATE + INSERT, correct to keep synchronous) | DB RT | `turn.ts:631`; migration `20260927110000:62-115` |
| → | response; `after()` logs timing and saves a late score | — | `route.ts:69-85` |

Fix for step 3 (PERF-021): embed the résumé through the existing FK (`interview_sessions.resume_id → resumes`, migration `20260926190000:325-326`):

```ts
.select("id, engine_state, resume_id, status, role_text, question_plan, resumes(resume_facts, role_profile)")
```

RLS applies to the embedded rows too. Keep the "unreadable résumé → null" behaviour that [`turn.test.ts`](../../src/lib/interview/turn.test.ts) pins.

**Dashboard ledger: `/dashboard?open=ledger`**

`requireUser` → [`loadLedgerShelf`](../../src/lib/frontend/ledger.ts) (count ∥ trend ∥ profile, `ledger.ts:300-310`) ∥ `loadEntryVolume` (2 sequential queries, `:349-358`) → `loadLedgerVolume`: sessions (`:328-332`) → turns (`:338-343`). That is **2 Auth + 3 DB stages**, or 4 with `?entry=`.

Fixes (PERF-022):
- One embedded select: `interview_sessions.select("…, turns(…)")` with `.order("seq", { referencedTable: "turns" })`.
- Start volume 1 in parallel with the shelf when `?page=` is absent.

**Report filing: `POST /api/sessions/[id]/report` → `runReport`** ([`src/lib/interview/report.ts:187-260`](../../src/lib/interview/report.ts))

1. Session ∥ report ∥ turns.
2. Re-score unscored answers: up to `MAX_RESCORES = 8` in parallel, 20 s each, each awaiting its own `rescore_turn` RPC (`report.ts:121-123,142,172`).
3. Report text LLM (15 s abort, [`src/lib/ai/report.ts:40,186`](../../src/lib/ai/report.ts)).
4. `completeSession` UPDATE, **then** `insertReport` INSERT (`report.ts:252-253`).

Fixes:
- Start the report when the interview ends (§5.4, PERF-017).
- Merge the two writes into one `file_report` RPC in one transaction (PERF-024). That also closes the crash window the comments at `report.ts:249-251` describe.

**Résumé upload: `POST /api/resume` → `ingestResume`** ([`src/lib/resume/ingest.ts`](../../src/lib/resume/ingest.ts))

1. Parse with unpdf. Its pdfjs code is a separate ~1.6 MB server chunk, loaded on the first parse of a cold instance.
2. Embed ∥ distil résumé ∥ distil job description (`:261-268`).
3. `rankItemsAgainstRole` re-embeds every chunk (`items.ts:181-184`).
4. Résumé INSERT, then chunks INSERT (`store.ts:78-107`).

`embedMany` runs batches of 16 **sequentially** (`embeddings.ts:10,30-32`). The chunk embeddings are written but never read at runtime: `match_resume_chunks` and `resume/retrieve.ts` have no caller. This all happens while the user is on the setup sheets, so it is off the interview critical path. It is a **P3** candidate: bounded `Promise.all` on the batches, mindful of the 15 RPM free tier.

### 3.2 Schema and index findings

| Finding | Evidence | Class | Proposal |
|---|---|---|---|
| Duplicate index on `turns(session_id, seq)` | `unique (session_id, seq)` at `20260926120000:125` **and** `turns_session_seq_idx` at `:128-129` | VERIFIED | `drop index if exists public.turns_session_seq_idx;` (PERF-025) |
| Duplicate index on `resume_chunks(resume_id, seq)` | unique at `20260926190000:266`, index at `:269-270` | VERIFIED | `drop index if exists public.resume_chunks_resume_idx;` |
| `reports.weakest_turn_id` FK has no index; `ON DELETE SET NULL` scans `reports` for each deleted turn | `20260926120000:156` | VERIFIED (absence); impact HYPOTHESIS | `create index reports_weakest_turn_id_idx on public.reports (weakest_turn_id) where weakest_turn_id is not null;` |
| `interview_sessions.resume_id` FK unindexed | `20260926190000:325` | VERIFIED | `create index interview_sessions_resume_id_idx on public.interview_sessions (resume_id) where resume_id is not null;` |
| Report index and ledger extract one field from whole jsonb columns per row (`engine_state->>mode`, `question_plan->role->>title`), and the index selects unused `overall_scores` | [`adapters.ts:136`](../../src/lib/frontend/adapters.ts), [`report-document.ts:163-170`](../../src/lib/frontend/report-document.ts) | VERIFIED; cost HYPOTHESIS | Drop `overall_scores` from the index select (S). Measure `pg_column_size` before considering generated columns (M). |
| RLS policies use `(select auth.uid())` | all policies in `20260926120000`, `20260926190000`, `20261022120000` | VERIFIED | No action |
| `submit_turn` is `security invoker` and synchronous | `20260927110000:62-115` | VERIFIED | Keep it on the critical path: it provides idempotency and refresh-resume |

All SQL above is a **proposal**. Validate it first on a local `supabase start` with seeded data (procedure in [07](07-testing-and-validation.md#7-database-plans)). Ship it as a new migration. Never run it ad hoc against production.

### 3.3 Infrastructure

- **Region alignment (UNVERIFIED, owner action).** There is no `vercel.json` and no `preferredRegion` export (grep). [`README.md:218`](../../README.md) only *advises* choosing the Functions region nearest Supabase. A turn makes 3–4 serial Supabase round trips, and a page 2 Auth hops plus 1–3 DB stages. Each one pays the inter-region RTT. Confirm both regions. If they differ, pin with the route segment config `preferredRegion` ([`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/preferredRegion.md`](../../node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/preferredRegion.md)) or in the Vercel project settings. (PERF-007)
- **`maxDuration`:** resume 30, sessions 30, turns 60, report 60. [`README.md:211`](../../README.md) says 30 for the slow routes, which is documentation drift.
- **Cold starts (HYPOTHESIS):** `@google/genai` (12 MB on disk) is imported at module top level in the turn, session and report routes. Measure the Vercel init duration before acting.
- **Cache headers:** `/api/tts` sets `no-store`. The JSON routes are POST/DELETE, so shared caches will not store them. Add `Cache-Control: private, no-store` defensively (PERF-030). Pages already send `private, no-cache, no-store` (MEASURED from `next start`).

---

## 4. AI interview latency

### 4.1 The per-turn pipeline today

```mermaid
flowchart LR
  A[Click Send] --> B["stt.stop() flush (≤900 ms deadline)"]
  B --> C["playAck() — no clips exist, silent"]
  C --> D[POST /turns] --> E[Auth RT] --> F[session ∥ turns] --> G[résumé RT]
  G --> H["Gemini evaluator (live wait ≤ 8 s)"] --> I[policy + wording, CPU] --> J[submit_turn RPC]
  J --> K[JSON response] --> L[React dispatch TURN_OK]
  L --> M[GET /api/tts?align=1] --> N[Auth RT] --> O["ElevenLabs with-timestamps: whole clip"]
  O --> P[base64 JSON → atob → Blob] --> Q["audio.play()"] --> R[voice + lip-sync]
  H -. "late score via after(), ≤ 50 s" .-> S[rescore_turn]
```

Every stage is serial. Nothing overlaps except the late-score write.

### 4.2 Stage-by-stage latency budget

"Recorded" numbers come from documents in the repository and were not re-measured. No end-to-end send → voice latency has ever been recorded.

| Pipeline stage | Current latency | Source | Target | Critical path? | Optimisation |
|---|---|---|---|---|---|
| Click → recogniser flushed | ≤ 900 ms (deadline) | `STOP_DEADLINE_MS`, [`sttMachine.ts:70`](../../src/lib/voice/sttMachine.ts) | p50 ≤ 300 ms | Yes | Start the ack at the click, not after the flush |
| Acknowledgement audible | **never**: 0 clips shipped | [`config.ts:17,22`](../../src/lib/voice/config.ts); `public/audio/ack/` holds only `.gitkeep` | ≤ 300 ms after click | Masks the gap | PERF-012 |
| Auth on `/turns` | 100–270 ms (recorded) | Backend brief:60 | ≤ 10 ms | Yes | `getClaims()` (PERF-006) |
| Session + turns load | unmeasured | — | one RT | Yes | — |
| Résumé load | unmeasured, one extra serial RT | `turn.ts:617` | 0 extra | Yes, when a résumé exists | PERF-021 |
| Evaluator | 1,121–3,367 ms over a 22-turn live interview; ~1 s bare probe; 16–40 s during a provider overload on 2026-10-26 | [`Migration-Note-2026-10-05.md:122-132`](../Migration-Note-2026-10-05.md); `devpost/spec.md:275`; `turn.ts:50-51` | p50 ≤ 1.5 s, p90 ≤ 2.5 s | **Yes, dominant** | Output caps and prompt trim after measurement (PERF-020); keep the heuristic fallback |
| Policy + wording | sub-ms (pure code) | `turn.ts:185-193` | — | Yes | none |
| `submit_turn` | ~80–200 ms design estimate | Backend brief:66 | ≤ 150 ms | Yes, correctly | none |
| Response → TTS request starts | unmeasured (React dispatch + effect) | `useRoomSpeech.ts` | 0 | Yes | Start synthesis server-side (PERF-019) |
| Auth on `/api/tts` | 100–270 ms (recorded) | — | ≤ 10 ms | Yes | PERF-006 |
| ElevenLabs `with-timestamps`, whole clip | **unmeasured**; grows with line length | [`tts/route.ts:34-35,61-73`](../../src/app/api/tts/route.ts) | first audio ≤ 600 ms after text is known (design target, [`TechDesign-JobMe-MVP.md:404-414`](../TechDesign-JobMe-MVP.md)) | **Yes** | Streaming (PERF-018) |
| base64 transfer + `atob` | unmeasured; base64 adds ~33% to bytes | [`tts.ts:157-166`](../../src/lib/voice/tts.ts) | — | Yes | Binary streaming |
| `play()` → `playing` | unmeasured; 2.5 s watchdog | `tts.ts:204-206` | ≤ 100 ms | Yes | — |
| **Send → next question audible** | **unmeasured end to end** | — | **p50 ≤ 2.5 s** (PRD, [`PRD-JobMe-MVP.md:232,243`](../PRD-JobMe-MVP.md)), p90 ≤ 4 s | — | All of the above |

A lower bound from the recorded figures: 2 Auth hops (0.2–0.5 s) + evaluator (1.1–3.4 s) + `submit_turn` (~0.1–0.2 s) + full-clip synthesis (unmeasured), plus at least 2 DB round trips. **With today's design the PRD's 2.5 s median is very likely missed whenever the evaluator takes more than about 1.5 s.** This is HYPOTHESIS until PERF-001 instruments the stages.

### 4.3 Findings

| ID | Finding | Class | Evidence |
|---|---|---|---|
| A1 | Ack and filler clips were never generated, so the candidate hears silence from Send until the next line. `playAck()` also runs only *after* `await finishVoice()`, so even shipped clips would sound up to 900 ms late. | VERIFIED | [`config.ts:17,22`](../../src/lib/voice/config.ts); [`gen-ack-clips.ts:20-22`](../../scripts/gen-ack-clips.ts) throws `TODO(slice 3)`; [`useTurnSubmission.ts:86,105`](../../src/components/room/useTurnSubmission.ts); `devpost/spec.md:280` |
| A2 | TTS is never streamed. The client always asks for `?align=1`; the route calls ElevenLabs `with-timestamps`, waits for the whole clip and returns base64 JSON. The streaming branch (`route.ts:39-51`) is unused by the room. | VERIFIED | `tts.ts:144-166`; `tts/route.ts:34-73` |
| A3 | The 2.5 s TTS abort covers only the response **headers**. The route buffers upstream, so headers arrive after full synthesis. Long lines then fall back to the robotic browser voice. `TTS_FIRST_BYTE_TIMEOUT_MS = 1200` is declared but unused. | VERIFIED | `tts.ts:138-149`; `config.ts:9` |
| A4 | Interview start awaits one large plan call (4–6 topics × 3 levels, role summary, résumé openings; 12 s cap) **before** inserting the session. | VERIFIED | [`question-plan.ts:46,77-180`](../../src/lib/ai/question-plan.ts); [`start.ts:142,156`](../../src/lib/interview/start.ts) |
| A5 | Three serial TTS round trips before question 1: greeting, the candidate's small-talk reply (handled locally), then reply + intro + question 1 as **one** joined line. | VERIFIED | [`roomMachine.ts:134-140`](../../src/components/room/roomMachine.ts); [`useRoomSpeech.ts:21,50-58`](../../src/components/room/useRoomSpeech.ts) |
| A6 | The joined opening line can exceed the 600-character TTS limit. That returns 413 and falls back to the browser voice. | HYPOTHESIS (arithmetic: ~140 + ~360 + ~180 characters) | [`schemas.ts:17`](../../src/lib/schemas.ts); `opening.ts:73-134` |
| A7 | No `maxOutputTokens` on any Gemini call. `thoughtTokens` is computed but not logged, so a thinking-token regression would be invisible. | VERIFIED | [`llm.ts:71-77`](../../src/lib/ai/llm.ts); `turns/route.ts:69-79` |
| A8 | When the plan failed, every turn prompt includes the raw job posting, up to 8,000 characters. | VERIFIED path; impact unmeasured | [`plan.ts:30-31`](../../src/lib/plan.ts) |
| A9 | Report re-scores omit `resumeFacts`, so a re-scored answer is judged with less context than a live one. | VERIFIED (fairness, not speed) | `report.ts:150-161` vs `turn.ts:315` |
| A10 | Refreshing during report generation starts a second full, paid generation. Duplicate inserts are resolved by `23505`, but the LLM calls are wasted. | VERIFIED | `report.ts:253-257` |
| A11 | `submitTurn` has no client timeout. `stopSpeaking()` mutes but does not abort the in-flight TTS fetch. | VERIFIED | [`frontend/api.ts:21`](../../src/lib/frontend/api.ts); `tts.ts:284-296` |
| A12 | Evaluator retries once on any non-429 error with no backoff, inside the same 50 s signal. | VERIFIED | [`evaluate.ts:314-332`](../../src/lib/ai/evaluate.ts) |

**Already good (VERIFIED):**
- One shared GenAI client ([`llm.ts:8-22`](../../src/lib/ai/llm.ts)).
- No embeddings or second LLM call per turn.
- The evaluator sees only the current thread (≤ 2 prior turns), not the full history.
- Captions show the full question before the voice starts, which is strong masking.
- `playbackEpoch`, `submittedSeq` and `clientTurnSeq` guard against stale and duplicate work.
- Object URLs are revoked, and there is one shared `<audio>` and one AudioContext.
- `SpeechRecognition` restarts are capped.

### 4.4 Proposed pipeline

```mermaid
flowchart LR
  A[Click Send] --> A1[ack clip plays at the click]
  A --> B[stt flush]
  B --> D[POST /turns] --> E["getClaims() — local"] --> F["one query: session + turns + résumé facts"]
  F --> H["Gemini evaluator (capped output)"] --> I[policy + wording]
  I --> T["start ElevenLabs stream for the next line (keyed by text hash)"]
  I --> J[submit_turn] --> K["response (+ tts id)"]
  K --> M["GET /api/tts?id=… drains the in-flight stream"] --> R[progressive playback + alignment]
  X["static clips: leads, nudge, wrap, greeting replies"] -.-> R
```

What changes, in order of value per effort:
1. **Ack at the click (PERF-012).** Generate 8–10 neutral acknowledgement clips once, in the recruiter's voice. Play one at Send, before `finishVoice()`. Skip it when the answer is under `MIN_ANSWER_WORDS`, because a nudge follows. This does not shorten the wait; it removes the silence, which is what reads as "broken".
2. **Stage instrumentation (PERF-001).** Add User Timing marks in the client and a `Server-Timing` header on `/turns`, `/sessions` and `/tts`. Nothing else in this section can be proven without it.
3. **Auth and query merge (PERF-006, PERF-021).** Removes 1–3 serial round trips per turn.
4. **Split and prefetch the opening (PERF-016).** Fetch intro + question-1 audio while the greeting plays and the candidate answers. Speak the greeting reply as a static clip (the replies come from a fixed set, [`opening.ts:115-134`](../../src/lib/engine/opening.ts)). This also removes the 600-character risk (A6).
5. **Server-started TTS (PERF-019).** As soon as `wordNext` returns the text, the turn route starts the ElevenLabs request and returns an id. On serverless the follow-up GET may land on another instance, so either return audio inline as an NDJSON stream from the turn route, or use a shared short-TTL store. The route already carries `TODO(integration): TTS prewarm` (`turns/route.ts:66`).
6. **Streaming TTS (PERF-018).**
   - Interim step: switch the room to the existing `/stream` branch with `estimatedTimeline` lip-sync (`tts.ts:229`). Lower lip-sync precision, no new endpoint.
   - Full step: ElevenLabs' streaming-with-timestamps endpoint, progressive playback (MediaSource `audio/mpeg` or AudioContext chunk decoding) and an incremental alignment timeline. Verify the endpoint against current ElevenLabs docs, and verify Safari MSE + MP3 support, before committing. Keep the current path as the fallback.
7. **Plan precompute (PERF-023).** Start the plan as soon as the job and résumé sheets are complete, keyed by an input hash so Begin can reuse it. Alternative: insert on the fallback plan and generate in `after()`. Trade-off: question 1 may then be bank-worded.

### 4.5 Quality safeguards

| Optimisation | Follow-up quality | Fairness | Voice quality | Cost |
|---|---|---|---|---|
| Ack clips at the click | None if neutral; must not play before a nudge | None | Same voice | One-off characters |
| TTS streaming | None | None | Chunk-boundary glitches possible; lip-sync precision | Same characters |
| Server-started TTS / cache | None | None | None | Wasted characters on abandoned turns; a cache cuts repeats |
| `getClaims` + query merge | None | None | None | Fewer Supabase calls |
| Plan precompute | Stale plan if inputs change (key by hash) | None | None | Extra plan calls for abandoned setups (15 RPM free tier) |
| Output caps / prompt trims | Drafts could truncate; trimmed posting may make follow-ups less specific | Score drift: re-run `probe:eval` and calibration (paid) | — | Fewer tokens |
| Lowering `EVAL_TIMEOUT_MS` | **Rejected**: more heuristic turns and seed follow-ups | More late or unscored turns | — | — |
| Early report start | — | Pass `resumeFacts` to re-scores (A9) for consistency | — | Avoids duplicate calls |

**Do not lower AI quality to cut latency.** The evaluator model, its 8 s live window and its rubric stay as they are. Only these change: when work starts, what overlaps, and what the user hears while waiting.

---

## 5. Interview start and report

### 5.1 Begin → first question (VERIFIED from source)

| # | Step | Critical path |
|---|---|---|
| 1 | Begin click: `unlockAudio()`, camera walk starts with `hold: true` | The walk overlaps steps 2–5 |
| 2 | `POST /api/sessions` → Auth RT | Yes |
| 3 | profile UPDATE ∥ résumé (with chunks) ∥ job-posting fetch (4 s cap) | Yes, the slowest of the three |
| 4 | **Plan LLM** (12 s cap) | **Yes, dominant** |
| 5 | `insert interview_sessions` | Yes |
| 6 | Walk releases (last leg ~1.66 s), `router.push('/interview/[id]')` | Yes |
| 7 | Room RSC: 2 Auth RTs, then session ∥ turns | Yes |
| 8 | Greeting TTS (Auth RT + whole-clip synthesis) | Yes |
| 9 | Candidate answers the small talk (local, no server call) | User time |
| 10 | Reply + intro + question 1 as one TTS request | Yes |

During steps 2–5 the setup form's "Preparing your interview…" text is **invisible**, because `StationLayer` fades `<main>` out during every walk (`StationLayer.tsx:27,35`). The Announcer is also silent (`Announcer.tsx:134`). See [04](04-retention-and-user-experience.md).

### 5.2 Report (VERIFIED)

The room reaches `done`, then:
1. The wrap line is spoken (≤ 30 s cap).
2. `router.push(report)`.
3. The camera walks room → desk, about 6.1 s at the rig's pace.
4. The folder lift waits for the camera to settle (0.55 s), then `held-in` (420 ms).
5. **Only then** does `ReportGenerator` mount and POST `/report`, which takes up to 15 s for the text plus up to 20 s for re-scoring.

Meanwhile the room shows "Preparing your scorecard…" although nothing has started ([`InterviewRoom.tsx:223-226`](../../src/components/room/InterviewRoom.tsx)).

**Fix (PERF-017):** on the final turn (`done: true`), start `runReport` in `after()` on the turn route. The report row's primary key is `session_id` (`20260926120000:153`), so a duplicate is resolved by the existing `23505 → loadReport` path. Let `ReportGenerator` find the report already filed. Add an in-progress marker so a refresh waits instead of paying for a second generation (A10). Pass `resumeFacts` to re-scores (A9).

---

## 6. How to measure (no hosted access needed)

See [07 § Interview latency](07-testing-and-validation.md#6-interview-latency) for exact procedures. In short:

- **Server-Timing** on `/turns`: `auth;dur=…, load;dur=…, resume;dur=…, eval;dur=…, save;dur=…`. Extend the existing `after()` log line (`turns/route.ts:69-83`) with `authMs`, `loadMs`, `resumeMs`, `promptTokens`, `outputTokens`, `thoughtTokens` and `cachedTokens`.
- **Client marks:** `turn:click`, `turn:flushDone`, `turn:ackPlay`, `turn:reqStart`, `turn:resp`, `tts:req`, `tts:headers`, `tts:playing`, and `performance.measure('send→voice', 'turn:click', 'tts:playing')`. For the start path: `begin:click`, `session:resp`, `room:mount`, `greet:playing`, `q1:playing`.
- **Free, offline:** `npm run rehearse` (scripted evaluator) and `npm run measure` (pure pacing) check that pipeline changes do not alter moves. They do not measure latency.
- **Paid, owner approval required:**
  - `npm run probe` measures Gemini evaluator p50/p90 and ElevenLabs `/stream` TTFB. It does **not** time `with-timestamps`; extend it first.
  - `npm run probe:eval` checks score stability after any prompt or output-cap change.
  - `npm run verify:live` touches the **hosted** Supabase and needs the service key. Do not run it without the owner's explicit go-ahead.
