# 08 — Evidence, references and open questions

Part of the [JobMe performance audit](README.md).

## 1. SpeedCurve

**"15 page speed optimizations that sites ignore (at their own risk)"**, Tammy Everts, SpeedCurve, 9 July 2024. <https://www.speedcurve.com/blog/15-neglected-page-speed-optimizations/>

The article was read in full on 2026-12-19 and used as reference material. Method: pass/fail on Lighthouse-style audits for 20 leading home pages, ranked from least to most implemented. The Lighthouse audit mappings below are inferred from the article's links; the article does not name audit IDs.

| # | Optimisation | Article's failure count (of 20) | Primary metric | JobMe result |
|---|---|---|---|---|
| 1 | Efficient cache policy for static assets | 19 fail | Repeat view | [01 §7.1](01-performance-audit.md#71-serve-static-assets-with-an-efficient-cache-policy) |
| 2 | Reduce unused JavaScript | 17 fail | LCP | [01 §7.2](01-performance-audit.md#72-reduce-unused-javascript) |
| 3 | Back/forward cache restoration | 16 fail | Repeat view | [01 §7.3](01-performance-audit.md#73-enable-backforward-cache-restoration) |
| 4 | Explicit image/video dimensions | 14 fail | CLS | [01 §7.4](01-performance-audit.md#74-explicit-image-and-video-dimensions) |
| 5 | Minimise main-thread work | 13 fail | LCP, TBT | [01 §7.5](01-performance-audit.md#75-minimise-main-thread-work) |
| 6 | Reduce JS execution time | ~10 fail | INP, TBT | [01 §7.6](01-performance-audit.md#76-reduce-javascript-execution-time) |
| 7 | Avoid enormous payloads (> 5,000 KB) | 9 fail | LCP | [01 §7.7](01-performance-audit.md#77-avoid-enormous-network-payloads) |
| 8 | Next-gen image formats | 9 fail | Start render, LCP | [01 §7.8](01-performance-audit.md#78-serve-images-in-modern-formats) |
| 9 | Text visible during webfont load | 7 fail | Start render, LCP | [01 §7.9](01-performance-audit.md#79-text-visible-during-webfont-load) |
| 10 | Third-party code impact | 4 fail | TBT, LCP, INP | [01 §7.10](01-performance-audit.md#710-third-party-code) |
| 11 | Unused CSS | 4 fail | Start render, TBT, LCP | [01 §7.11](01-performance-audit.md#711-reduce-unused-css) |
| 12 | Avoid `document.write()` | not counted | Start render | [01 §7.12](01-performance-audit.md#712-avoid-documentwrite) |
| 13 | Render-blocking resources | 3 fail | Start render, LCP | [01 §7.13](01-performance-audit.md#713-render-blocking-resources) |
| 14 | HTTP/2 | "a couple of holdouts" | All | [01 §7.14](01-performance-audit.md#714-modern-http-protocols) |
| 15 | Don't lazy-load the LCP image | 2 fail (LCP up to 20 s) | LCP | [01 §7.15](01-performance-audit.md#715-do-not-lazy-load-the-lcp-image) |

**Prioritisation principles adopted** (article, "How to prioritize page speed optimizations"):
1. Consider how many pages and users are affected.
2. Validate that the fix measurably improves the experience, using the critical rendering path.
3. Grab the easy wins first.

The article lists cache policy, bfcache, image dimensions, image sizes and async third parties as its "easy(ish)" fixes.

**Business findings cited by the article.** These were used only to justify treating performance as a product requirement. They were **not** extrapolated to JobMe.
- Walmart: every 1 s of improvement = +2% conversion.
- Vodafone: LCP −31% → sales +8%, lead-to-visit +15%, cart-to-visit +11%.
- NDTV: LCP −55% → bounce rate −50%.
- ALDO (single-page app): on mobile, fast-rendering users brought +75% revenue vs average and +327% vs slow; on desktop +212% and +572%.
- Harry Shum (Microsoft, 2012): "Two hundred fifty milliseconds, either slower or faster, is close to the magic number now for competitive advantage on the Web."

## 2. Framework and library documentation

**Installed versions** (from `package.json` and `node_modules`):

| Package | Version |
|---|---|
| next | 16.3.5 |
| react / react-dom | 19.2.8 |
| three | 0.186.1 |
| @react-three/fiber | 9.8.1 |
| @react-three/drei | 10.7.9 |
| gsap | 3.15.0 |
| react-pageflip | 2.0.3 |
| @supabase/supabase-js / auth-js | 2.116.0 |
| @supabase/ssr | 0.12.7 |
| @google/genai | 2.24.0 |
| unpdf | 1.8.1 |
| zod | 4.6.5 |

Node 24.14.1 locally. Tests were run with Chrome 158.0.8127.108.

### Next.js 16.3.5 (installed docs, `node_modules/next/dist/docs/01-app/`)

| Topic | File | Used for |
|---|---|---|
| Linking, prefetching of dynamic routes without `loading.tsx` | `01-getting-started/04-linking-and-navigating.md` (lines 83–88, 169–173) | PERF-014 |
| Prefetching only in production; `router.prefetch` | `02-guides/prefetching.md`; `03-api-reference/04-functions/use-router.md` | PERF-014 |
| `public/` caching defaults to `Cache-Control: public, max-age=0` | `03-api-reference/03-file-conventions/public-folder.md` | PERF-003 |
| Custom headers | `03-api-reference/05-config/01-next-config-js/headers.md` | PERF-003 |
| Bundle analyzer: `npx next experimental-analyze` (v16.1+) | `02-guides/package-bundling.md` | PERF-036 |
| `next/font` preload defaults to true | `03-api-reference/02-components/font.md` (lines 184–186) | PERF-031 |
| `proxy.ts` (replaces middleware); matchers; skipping prefetches | `03-api-reference/03-file-conventions/proxy.md` | PERF-004 |
| `loading.tsx` | `03-api-reference/03-file-conventions/loading.md` | PERF-014 |
| `error.tsx` | `03-api-reference/03-file-conventions/error.md` | PERF-038 |
| `preferredRegion` | `03-api-reference/03-file-conventions/02-route-segment-config/preferredRegion.md` | PERF-007 |
| `useReportWebVitals`, `instrumentation-client.ts` | `02-guides/analytics.md`; `03-api-reference/04-functions/use-report-web-vitals.md`; `03-api-reference/03-file-conventions/instrumentation-client.md` | PERF-032 |
| React Compiler (`reactCompiler`) | `03-api-reference/05-config/01-next-config-js/reactCompiler.md` | Postponed (see [05](05-implementation-plan.md#13-postponed-or-rejected)) |
| `cacheComponents` | `03-api-reference/05-config/01-next-config-js/cacheComponents.md` | Not recommended now (every route is per-user) |
| `useSearchParams` inside Suspense on prerendered routes | `03-api-reference/04-functions/use-search-params.md` (lines 82–86) | Constraint on making routes static |
| `after()` | `03-api-reference/04-functions/after.md` | PERF-017, PERF-019 |

### Supabase

- `getClaims()` in installed `@supabase/auth-js` 2.116.0: `node_modules/@supabase/auth-js/dist/main/GoTrueClient.js` (around line 5510; fallback to `getUser()` for symmetric keys around 5537–5550; JWKS cache around lines 49–69).
- Supabase docs: server-side auth with `@supabase/ssr` recommends `getClaims()` for protecting pages: <https://supabase.com/docs/guides/auth/server-side/nextjs>.
- JWT signing keys: <https://supabase.com/docs/guides/auth/signing-keys>.
- RLS performance (`(select auth.uid())` initplan; index policy columns): <https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations>.
- PostgREST resource embedding: <https://docs.postgrest.org/en/stable/references/api/resource_embedding.html>.

### three.js / React Three Fiber

- three r0.186 `WebGLRenderer.debug.checkShaderErrors` defaults to `true` (`node_modules/three/src/renderers/WebGLRenderer.js:182`). With it on, three reads program info logs right after linking, which waits for the driver to finish compiling.
- `WebGLRenderer.compileAsync(scene, camera)` uses `KHR_parallel_shader_compile` where available: <https://threejs.org/docs/#api/en/renderers/WebGLRenderer.compileAsync>.
- `WebGLShadowMap.autoUpdate` / `needsUpdate`: <https://threejs.org/docs/#api/en/renderers/webgl/WebGLShadowMap>.
- R3F scaling performance (on-demand rendering, `invalidate`, `PerformanceMonitor`, adaptive DPR): <https://r3f.docs.pmnd.rs/advanced/scaling-performance>.
- R3F pitfalls (no `setState` in `useFrame`, reuse objects): <https://r3f.docs.pmnd.rs/advanced/pitfalls>.
- drei `PerformanceMonitor`: <https://drei.docs.pmnd.rs/performances/performance-monitor>.

### Web platform

- Core Web Vitals thresholds and the 75th-percentile rule: <https://web.dev/articles/vitals>.
- INP: <https://web.dev/articles/inp>. Optimise long tasks: <https://web.dev/articles/optimize-long-tasks>.
- bfcache: <https://web.dev/articles/bfcache>. Chrome's `notRestoredReasons`: <https://developer.chrome.com/docs/web-platform/bf-cache-notrestoredreasons>.
- `Cache-Control`: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control>.
- Save-Data / Network Information: <https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation/saveData>.
- User Timing: <https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/User_timing>. Server-Timing: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Server-Timing>.
- WebGL best practices (MDN), including `KHR_parallel_shader_compile` and avoiding synchronous status queries: <https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices>.

### Providers

- Google Gemini API, `generationConfig.maxOutputTokens` and usage metadata (`cachedContentTokenCount`, `thoughtsTokenCount`): <https://ai.google.dev/api/generate-content>.
- ElevenLabs text-to-speech streaming and timestamps endpoints: <https://elevenlabs.io/docs/api-reference/text-to-speech>. **Check the exact streaming-with-timestamps endpoint against current docs before PERF-018.**

These external pages were **not** re-fetched during this audit, except the SpeedCurve article. The recommendations that depend on them carry a "verify against current docs" step in their task.

## 3. Repository documents that hold earlier measurements

| Number | Source | Status |
|---|---|---|
| Supabase Auth hop 100–270 ms | `docs/Backend-Implementation-Brief.md:60` | Recorded earlier; not re-measured |
| `submit_turn` ~80–200 ms | `docs/Backend-Implementation-Brief.md:66` | Design estimate |
| Evaluator 1,121–3,367 ms over 22 turns (2026-10-05) | `docs/Migration-Note-2026-10-05.md:122-132` | Recorded earlier |
| Evaluator ~1 s bare probe | `devpost/spec.md:275` | Recorded earlier |
| Evaluator 16–40 s during provider overload (2026-10-26) | comment, `src/lib/interview/turn.ts:50-51` | Incident note |
| Send → question audible target ≤ 2.5 s median | `docs/PRD-JobMe-MVP.md:232,243` | Product target |
| First TTS audio ≤ 0.6 s target | `docs/TechDesign-JobMe-MVP.md:404-414` | Design target |

## 4. Benchmark configuration

All lab numbers in this audit come from the harness described in [07](07-testing-and-validation.md#1-the-local-harness).

- **Build:** `next build` (16.3.5, Turbopack) on 2026-12-19 from commit `31de1d9` with an unmodified working tree (only `.claude/settings.json` differed). `NEXT_PUBLIC_SUPABASE_URL` pointed at a local stand-in and every provider key was blank. Served by `next start` on `localhost:3999`.
- **Machine:** Windows 11 laptop, 8 GB RAM, Intel UHD Graphics (ANGLE / Direct3D 11). Chrome 158 headless (`--headless=new`) with the real GPU (`--use-angle=d3d11 --enable-gpu`).
- **Profiles:**
  - Desktop: 1366×768, DPR 1, no throttling.
  - Mobile emulation: 412×823, DPR 1.75, 4× CPU slowdown, 150 ms RTT, 1.6 Mbps down / 750 Kbps up (Lighthouse-like).
- **Cache:**
  - Cold: a fresh Chrome profile per run, so both the HTTP cache and Chrome's GPU shader cache are empty.
  - Warm: the same profile visits the page, leaves for `about:blank` and returns.
- **Runs:** 5 per primary scenario (3 for `/login`, 2 for diagnostics). Medians with [min–max] are reported.
- **Instrumentation:** an init script wraps four WebGL draw functions to count draws and triangles. Its overhead is small but non-zero. The full GL-call timing wrapper used in the attribution run inflates CPU time and was **only** used to attribute time, never for the headline numbers.
- **Experiments:**
  - JS/CSS coverage (`coverage.mjs`);
  - timed screenshots (`sc-t-*`);
  - GLB request blocking (`sc-9`, `sc-10`);
  - the no-3D sign-in check (`h1.mjs`).

  Each is described where its result is used in [01](01-performance-audit.md).
- **Raw results:** [`benchmarks/2026-12-19/`](benchmarks/2026-12-19/).

## 5. Measurement limitations

1. **Lab, not field.** No real-user data exists (there is no RUM), and CrUX has no data for a site this small. Lab TBT is a proxy for, **not** a measurement of, field INP.
2. **One machine.** The GPU was an integrated Intel UHD under ANGLE/D3D11. That represents a common Windows laptop, but shader-compile cost differs widely by GPU, driver and backend (Metal on macOS, Vulkan/GLES on Android). Real mid-range Android and iOS devices were not tested. CPU throttling emulates a slower CPU but not a slower GPU.
3. **Localhost transport.** `next start` serves HTTP/1.1 with gzip on loopback. Production on Vercel uses HTTP/2 or HTTP/3 with Brotli and a CDN. Transfer sizes are therefore gzip, and the network emulation adds latency and throughput limits only.
4. **Hosted services not exercised.** Supabase, Gemini and ElevenLabs latencies were not measured. Supabase round-trip **counts** were measured against a local stand-in with 0 ms latency.
5. **Fixture data is empty.** The ledger, reports and room were measured with no interviews, so the RSC payload sizes for heavy accounts are unmeasured.
6. **The interview room and report pages were not loaded in the browser.** Both need a valid session row and engine state. The procedure is in [07](07-testing-and-validation.md#14-extending-the-harness-to-the-room-and-report).
7. **No deployment URL is recorded** in the repository. Production HTTP protocol, compression, CDN cache status, TTFB and region could not be verified.
8. **Paint Timing in headless Chrome** recorded no FCP on `/login` within 12 s, and 10.9–11.4 s on the timed runs, although screenshots show the form at 1.9 s. Screenshots are the evidence for what is on screen; field FCP must come from RUM.
9. **Blocking the GLB removes the whole canvas** (the error boundary trips), so it bounds the 3D start-up cost as a whole, not the characters alone (H12 stays open).

## 6. Unverified hypotheses and outstanding investigations

| ID | Hypothesis | How to settle it |
|---|---|---|
| H1 | **CONFIRMED 2026-12-19 (now MEASURED, see PERF-011).** Without WebGL, walks never `ARRIVE` and the UI stays invisible. The same happens after a GLB load failure. | Chrome with `--disable-webgl` (or `webglAvailable` forced false) on `/` → Step inside → login. Does the form become visible? |
| H2 | The joined opening line can exceed 600 characters and fall back to the browser voice | Unit test: longest `greetingReply` + intro with `notTailored` + a 30-word question |
| H3 | Region mismatch between Vercel Functions and Supabase | Owner checks both dashboards |
| H4 | The project uses asymmetric JWT signing keys (decides PERF-006's gain) | Owner checks Supabase Auth → JWT Signing Keys |
| H5 | `@google/genai` top-level import adds measurable cold-start time | Vercel function logs, init duration |
| H6 | The afro curl instance count is in the thousands | Log `clumps.count` in a dev build |
| H7 | Shader compile cost on macOS (Metal) and Android is much lower or higher than on D3D11 | Run the harness on a Mac and on an Android device over remote debugging |
| H8 | `router.push` + `router.refresh()` after login makes two RSC requests | Network panel during login |
| H9 | Paused background audio keeps buffering | Network panel: does the street track keep downloading after the fade-out? |
| H10 | Long ledger volumes produce large RSC payloads | Seed a heavy account in a local Supabase and measure the `/dashboard?open=ledger` response size |
| H11 | Interview send → voice p50 exceeds the PRD's 2.5 s | PERF-001 instrumentation, then 3 real interviews (paid, owner approval) |
| H12 | The receptionist's afro dominates the per-frame triangle count, and the characters are a large share of start-up | Toggle her group invisible and compare `idleTrisPerFrame` in the harness. Blocking the GLB cannot settle it, because the whole canvas fails over to 2D. Re-measure once PERF-028 loads the characters separately. |
