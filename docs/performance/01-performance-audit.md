# 01 — Performance audit

Part of the [JobMe performance audit](README.md). This is the main audit: what was measured, how, and what it shows. Fixes are specified as tasks in [05](05-implementation-plan.md). Paths are relative to the repository root, and line numbers refer to commit `31de1d9`.

**No application code was changed during this audit.**

---

## 1. Method

### Evidence classes

Every finding in this audit is labelled with one class:

| Class | Meaning |
|---|---|
| **MEASURED** | Observed in a run of the lab harness, a production build, a CPU profile or a request log, with the numbers kept in [`benchmarks/2026-12-19/`](benchmarks/2026-12-19/). |
| **VERIFIED** | Established by reading the code, config or installed library source, cited by file and line, but not timed. |
| **HYPOTHESIS** | A specific, testable claim that the evidence suggests but does not prove. Each one has a way to settle it ([08 § 6](08-evidence-and-references.md#6-unverified-hypotheses-and-outstanding-investigations)). |
| **UNVERIFIED** | Depends on something the audit could not see, such as the hosted Supabase project, Vercel settings or real-user data. |
| **NOT APPLICABLE** | The concern does not arise in this codebase. |

### How the audit was run

1. **Six investigations ran in parallel:**
   - Next.js and React;
   - 3D and graphics;
   - backend and database;
   - AI and voice latency;
   - UX and retention;
   - the SpeedCurve article.

   Their raw findings were cross-checked against the code before they were used. Where two investigations disagreed, the code decided.
2. **Production build.** `next build` (16.3.5, Turbopack) from commit `31de1d9`, served by `next start`. `NEXT_PUBLIC_SUPABASE_URL` pointed at a **local stand-in** for Supabase, and every model and TTS key was blank, so no paid API and no hosted project was contacted.
3. **Lab harness.** Headless Chrome 158 was driven over the DevTools protocol on the real GPU: an Intel UHD integrated GPU through ANGLE/Direct3D 11, on Windows 11 with 8 GB RAM. Each run used a fresh browser profile, so cold runs have an empty HTTP cache **and** an empty GPU shader cache. Desktop and mobile-emulation profiles, cold and warm. 5 runs per main scenario; the median is reported with [min–max]. Configuration: [08 § 4](08-evidence-and-references.md#4-benchmark-configuration). Reproduction: [07 § 1](07-testing-and-validation.md#1-the-local-harness).
4. **Controlled experiments** to separate causes, each described where it is used:
   - cold vs warm GPU shader cache;
   - every WebGL call timed;
   - CPU profiles;
   - JS and CSS coverage;
   - timed screenshots;
   - blocking the character model;
   - running with WebGL disabled.
5. **Static analysis:** an import-graph trace of the client bundle, chunk sizes from the build output, response headers, and a request log from the Supabase stand-in.
6. **The SpeedCurve article** was read in full, and each of its 15 recommendations was checked against the running build (§ 7).

**Not done**, and why:
- No hosted services were called.
- The interview room and report pages were not loaded in the browser, because they need a real session row.
- No real phones were tested.

See [§ 11](#11-limitations).

---

## 2. Architecture as it affects performance

JobMe is one persistent 3D building. The `(building)` route group's layout (`src/app/(building)/layout.tsx`) mounts **one** React Three Fiber canvas behind every page in the group:
- the street;
- the lobby with the receptionist;
- the corridor;
- the interview room with the recruiter.

The canvas is configured in `src/components/building/BuildingCanvas.tsx` (`frameloop="demand"`, PCF shadows, `dpr [1, 2]`). The **whole building is mounted and rendered from the first frame**, including both animated characters cloned from one GLB, and navigation between pages is a camera walk.

```mermaid
flowchart TD
  A[HTML + 2 CSS + 8 font preloads] --> B[Eager JS 515–633 KB gz<br/>incl. three + R3F 238 KB gz]
  B --> C[Hydration]
  C --> D[Lazy canvas chunk 55 KB gz]
  D --> E[GLB 700 KB + typeface JSON]
  E --> F["First render of ALL scenes<br/>33–37 shader programs linked synchronously<br/>receptionist dressed on the main thread"]
  F --> G["Main thread blocked ~8 s (cold, desktop)"]
  G --> H["Idle: 30 fps re-render of ~1,000 draws / ~695k triangles"]
```

This design is the product, and the plan keeps it. The costs come from **when** and **how often** the building is prepared and drawn, not from the fact that it exists. More detail: [02 § 1](02-frontend-and-rendering.md#1-architecture-as-it-affects-performance).

---

## 3. Baseline

All values are MEASURED on the audit laptop (Intel UHD, Chrome 158), median [min–max].

**Profiles:**
- **Desktop:** 1366×768, unthrottled.
- **Mobile:** 4× CPU, 150 ms RTT, 1.6 Mbps, 412×823 at DPR 1.75.

**Approximate TBT** is the sum, over every long task after FCP, of the time beyond 50 ms. **Responsive at** is the end of the last task longer than 500 ms.

### 3.1 Load

| Metric | `/` cold, desktop (5) | `/` warm, desktop (5) | `/` cold, mobile (5) | `/dashboard` cold, desktop, signed in (5) | `/login` cold, desktop (3) |
|---|---|---|---|---|---|
| TTFB | 83 ms [28–317] | 103 ms [64–368] | 154 ms [152–155] | 50 ms [28–191] | 44 ms [36–144] |
| FCP | **740 ms** [368–1,248] | 552 ms [324–656] | 1,516 ms [1,364–1,556] | **11,860 ms** [10,676–13,324] (blank until then; § 3.3) | none recorded in 12 s; form on screen at 1.9 s (§ 3.3) |
| LCP (element) | 740 ms (`<h1>` "JobMe") | 552 ms (`<h1>`) | 1,516 ms (`<h1>`) | none (the desk is drawn in the canvas, which LCP ignores) | none |
| CLS | 0 | 0 | 0 | 0 | 0 |
| First WebGL draw | 1,271 ms [766–1,643] | 1,027 ms [923–1,555] | 6,069 ms [5,675–6,720] | 762 ms [647–1,161] | 3,525 ms [2,698–3,801] |
| Long tasks | 7 [6–9] | 8 [6–10] | 71 [30–75] | 5 [3–7] | 9 [8–9] |
| Longest task | **8,031 ms** [6,612–9,682] | 1,922 ms [1,560–2,537] | **8,477 ms** [7,412–11,009] | 6,585 ms [6,004–7,298] | 3,627 ms [2,565–8,288] |
| TBT (approx.) | **11,612 ms** [10,689–14,449] | 2,897 ms [2,458–4,848] | **20,053 ms** [18,187–26,223] | n/a (no long task after FCP: FCP is itself late) | 8,475 ms [7,416–14,599] |
| Responsive at | 11.6–16.1 s | 3.6–6.4 s | 24–33 s | 10.6–13.2 s | 8.6–15.6 s |
| Requests / transfer | 45 / 1,517 KB | 45 / **31 KB** (13 revalidations) | 45 / 1,517 KB | 41 / 1,391 KB | 45 / 1,399 KB |
| JS heap at settle | 31.6 MB | 23.7 MB | 44.2 MB | 26.7 MB | 28.9 MB |
| DOM nodes | 97 | 97 | 97 | 95 | 142 |

**`/dashboard`, warm repeat visit** (5 runs; same profile, HTTP and shader caches warm):
- FCP **8,292 ms** [3,964–8,756];
- longest task 4,626 ms [1,796–4,798];
- 41 requests / 31 KB;
- idle 20.4 fps at 118 ms/s.

Unlike `/`, where a warm visit cuts the longest task to 1.9 s, **a returning user who lands on the desk still waits 4–9 s for a first frame**. A 2-run attribution of the warm desk (`sc-11`, every WebGL call timed, plus a CPU profile; instrumentation inflates totals) found:
- 33 programs were still linked, but `getProgramInfoLog` took only **~0.6 s**: the GPU cache works.
- The remaining long-task time is **JavaScript**:
  - the three.js/R3F chunk (geometry work such as `fromBufferAttribute`, plus first renders);
  - the canvas chunk;
  - the receptionist dressing chunk (~0.4–0.9 s self time).
- The profile spans the whole run, idle included, so the exact start-up split is a HYPOTHESIS.

So for returning users, **PERF-028** (bake and defer the dressing) and showing only the current station first (part of **PERF-010**) matter more than the shader cache.

**Transfer by type, `/` cold:**
- fetch 13 requests / 738 KB (the GLB is 700 KB of that);
- scripts 19 / 584 KB;
- fonts 8 / 183 KB;
- typeface JSON 26 KB;
- 2 stylesheets 16 KB;
- document 5.5 KB.

### 3.2 At rest (nobody touching the page)

Measured over 4–8 s after the page settled.

| Metric | `/` desktop | `/` warm | `/` mobile | `/dashboard` desktop |
|---|---|---|---|---|
| Rendered frames per second | **30.4** [29.3–30.5] | 30.4 | 17.1 [15.4–23.8] | **20.1** [20.0–20.3] |
| Draw calls per frame | ~1,000 [996–1,004] | ~1,000 | 928 | 521 |
| Triangles per frame | ~695,000 | ~695,000 | ~679,000 | ~562,000 |
| Main-thread busy, ms per second | **428** [324–569] | 212 [201–244] | **898** [865–1,104] | 134 [130–185] |
| Texture uploads per second (diagnostic run) | 488 | — | — | 324 |

The texture uploads are three.js re-uploading each skinned mesh's bone texture on every rendered frame: about 16 per frame. They stop only when the characters stop being drawn ([02 § 5](02-frontend-and-rendering.md#5-continuous-rendering)).

### 3.3 What the user sees on a direct load (timed screenshots)

The page cannot show a new frame while its main thread is blocked, so each screenshot request waits for the next frame. That makes screenshots an honest record of what is on screen.

| Route | 0.8–1.9 s | Next frame the browser could produce |
|---|---|---|
| `/` | `<h1>` and lettering at 0.74 s; 3D street shortly after | (main thread blocked ~8 s; animation and input frozen) |
| `/login` | **Form visible at 1.9 s** on a plain background | **11.0 s** (requested at 2.5 s). The form is frozen for ~8.5 s, so typing gets no visible response. |
| `/dashboard` | **Empty cream page** at 0.9 s | **11.4 s** (requested at 1.5 s), already showing the finished desk. On a warm repeat visit, FCP (which here is the desk frame) is still 8.3 s. |

Paint Timing gives `/login` no FCP within 12 s in this headless setup, although the form is on screen at 1.9 s. Field FCP for `/login` must therefore come from RUM (PERF-032), not from this harness.

### 3.4 Server and network facts

- **Auth round trips (MEASURED with the stand-in's request log).** Every signed-in page request makes **2** sequential `GET /auth/v1/user` calls before its first data query: 10 calls in 5 `/dashboard` loads. Details: [03 § 2](03-backend-and-ai-latency.md#2-authentication-overhead).
- **Streamed redirects (MEASURED).** Signed-in `/` and `/login` return **200** with `NEXT_REDIRECT` in the stream plus a 1 s meta refresh, instead of an HTTP 307. `/login` goes on to `/`, then to `/dashboard`.
- **Response headers (MEASURED):**
  - Pages: `private, no-cache, no-store`.
  - `/_next/static/*`: `public, max-age=31536000, immutable`.
  - `public/` files (GLB, audio, typeface JSON): `public, max-age=0`.
  - The landing response carries 8 font preloads in its `Link` header.

---

## 4. Route matrix

Only values supported by evidence are filled in; "—" means not measured.

- **Initial JS** is the gzip size of the chunks referenced by the route's HTML.
- **3D assets** are the same on every route that mounts the canvas.

| Route | Initial JS (gz) | CSS (gz) | Media | 3D assets | Requests | LCP | Blocking work | Main bottleneck |
|---|---|---|---|---|---|---|---|---|
| `/` | 515 KB (three + R3F 238 KB, supabase-js 67 KB) | 14 KB + 5.7 KB raw font CSS | Street ambience MP3 1.9–4.3 MB, after interaction | GLB 700 KB, typeface 26 KB, 55 + 34 + 7 KB lazy chunks | 45 | `<h1>` 740 ms (desktop), 1,516 ms (mobile) | 8.0 s longest task; TBT 11.6 s (desktop), 20 s (mobile) | Shader compile (§ 5.2) |
| `/login` | 514 KB | 14 KB | as `/` | same | 45 | none recorded; form visible 1.9 s | Frozen 2.5 → 11.0 s | Shader compile; for signed-in users, a streamed double redirect |
| `/dashboard` | 633 KB (+ zod 90 KB, react-pageflip 14 KB) | 14 KB | Lobby music 4.8–6.4 MB per track, after interaction | same | 41 | none (canvas); blank until 11.4 s cold, ~8.3 s warm | 6.6 s longest task before the first frame | Shader compile; 2 Auth RTs before data |
| `/interview/new` | 628 KB | 14 KB | lobby | same | — | — | — (not loaded in browser) | As `/dashboard` (same layout and chunks); plan LLM on Begin ([03 § 5.1](03-backend-and-ai-latency.md#51-begin--first-question-verified-from-source)) |
| `/settings` | 603 KB | 14 KB | lobby | same | — | — | — | As `/dashboard` |
| `/reports` | 633 KB | 14 KB | lobby | same | — | — | — | Extra latest-id query, then redirect |
| `/interview/[id]` | — | — | TTS clips per line (whole clip, base64) | same + recruiter rig | — | — | — | Serial turn pipeline ([03 § 4](03-backend-and-ai-latency.md#4-ai-interview-latency)); 30 fps recruiter loop |
| `/interview/[id]/report` | — | — | — | same | — | — | — | Report generation starts only after the walk back (15–35 s) |
| `/dev/*` | — | — | — | — | — | — | — | NOT APPLICABLE: `notFound()` in production (MEASURED 404) |

---

## 5. Core Web Vitals and start-up

### 5.1 LCP: good on the landing page, unrepresentative elsewhere

- On `/` the LCP element is the `<h1>` "JobMe" text, at 740 ms desktop and 1.5 s in mobile emulation. That is well inside 2.5 s. It is text, so SpeedCurve #15 (lazy-loaded LCP image) does not apply.
- On `/dashboard` the visible content is drawn in WebGL, which LCP does not measure. LCP therefore under-reports the problem: the screen is blank until ~11.4 s (§ 3.3).
- **Recommendation:** add a custom mark, "first 3D frame presented", to the RUM in PERF-032.

### 5.2 INP and TBT: the core problem

Lab TBT is a proxy for INP, not INP itself. A single **8 s** long task means a click or key press during that window waits up to 8 s. **What fills the long tasks** was attributed with three experiments.

**1. Cold vs warm GPU shader cache** (same browser profile, second visit):

| | TBT | Longest task |
|---|---|---|
| Cold | 11.6 s | 8.0 s |
| Warm | 2.9 s | 1.9 s |

The only large thing that a warm visit skips is shader compilation (the JS is served from the HTTP cache either way). So **~8.7 s of TBT is shader compile and link.**

**2. Every WebGL call timed** (2 runs):
- 33–37 programs linked;
- 8.1–9.8 s spent inside `getProgramInfoLog`.

three.js calls `getProgramInfoLog` right after linking because `renderer.debug.checkShaderErrors` defaults to `true` (`node_modules/three/src/renderers/WebGLRenderer.js:182`). That forces the driver to finish each program synchronously.

**3. CPU profile:** the receptionist dressing chunk took 0.6–2.7 s of self time:
- afro geometry;
- retexturing;
- surface sampling.

It runs during render (`src/components/room/Recruiter3D.tsx:56-59`).

**Why every page pays.** The canvas renders **all** scenes and **both** characters on the first frame, so every material variant in the building is compiled at once, even on a page that shows one of them.

**What blocking the character model proved** (3 runs, GLB request blocked through DevTools):
- TBT dropped from 11.6 s to **1.1 s**, and the longest task to **1.1 s**.
- That is **not** a "no characters" measurement. The failed load trips `CanvasErrorBoundary` (`src/components/building/BuildingBackdrop.tsx:16-42`), which removes the entire canvas and shows the 2D fallback. So it bounds the cost of **the whole 3D start-up** (~90% of TBT), not the characters alone.
- It also exposed a correctness bug, described next.

### 5.3 A sign-in dead end without 3D (MEASURED)

With WebGL disabled, **or** with WebGL on but the GLB request failing:
- `/` shows its 2D fallback, and "Step inside" navigates to `/login`.
- The login form then **stays at opacity 0** at 2 s and at 6 s. The screenshot is an empty gradient.
- A direct load of `/login` works. Only walks are affected.

The cause is VERIFIED in code: only the 3D `CameraRig` ever dispatches `ARRIVE` (`src/components/building/CameraRig.tsx:120,130,154`), and `StationLayer` hides `<main>` until it does (`StationLayer.tsx:27,35`).

This is a functional failure. It is in this audit because it is triggered by **a single asset failure on a slow or flaky network**. Fix: PERF-011 (P1, S).

### 5.4 CLS

CLS is 0 in every run. There are no `<img>` or `<video>` elements, and the 3D canvas has a fixed size. Fonts use `font-display: swap` with `next/font` size-adjusted fallbacks, and no shift was recorded.

---

## 6. Network waterfall and bundles

### 6.1 Waterfall, `/` cold desktop

1. **0–83 ms:** HTML (5.5 KB). The `Link` header preloads 8 fonts.
2. **Render-blocking:** 2 stylesheets (14 KB gz + 5.7 KB raw font CSS). FCP follows at ~0.4–1.2 s.
3. **Eager JS:** 19 scripts, 584 KB, in parallel; hydration.
4. **After hydration:**
   - the lazy canvas chunk (55 KB gz);
   - the GLB loader (34 KB);
   - receptionist dressing (7 KB);
   - **then** the GLB (700 KB) and the typeface JSON.

   This is a **serial chain**: HTML → eager JS → canvas chunk → loader chunk → GLB.
5. **Synchronous preparation:** shader compile and dressing produce the 8 s task.
6. **Idle:** a 30 fps render loop.

The chain in step 4 is acceptable today, because the 8 s compile task dwarfs it. After PERF-010, it becomes the next thing to shorten: start the GLB fetch early (a `<link rel="preload">` or an early `fetch`) once the canvas is known to mount.

### 6.2 Bundle findings

- **three.js + R3F (238 KB gz, 910 KB raw) are in the eager bundle of every route** (MEASURED).
  - The import-graph trace found one static chain: `src/components/receptionist/BubbleAnchor.tsx` imports `useFrame` and `* as THREE` to export two `Vector3` constants.
  - It is imported by the DOM `ReceptionistBubble` in the layout.
  - Everything else 3D is already lazy. Fix: PERF-008.
- **supabase-js (67 KB gz) is eager on every route**, including the signed-out landing page, where coverage shows **4%** of it executed (MEASURED). Fix: PERF-009.
- **zod (90 KB gz) is eager** on `/dashboard`, `/interview/new`, `/settings` and `/reports`. Fix: PERF-009.
- **Coverage on `/` at settle:** 2.02 MB of JS (eager and lazy) was loaded, and **57% of its bytes were never executed** (MEASURED, Chrome precise coverage). Not all of that is removable: three.js and R3F are needed, just not before hydration.

### 6.3 Dependency assessment

| Dependency | Version | Client size (gz) | Loaded | Needed at first paint? | Assessment | Action |
|---|---|---|---|---|---|---|
| three + @react-three/fiber | 0.186.1 / 9.8.1 | 238 KB | **Eager, all routes** | No (canvas is lazy) | Core to the product; wrong loading phase | PERF-008 |
| @react-three/drei | 10.7.9 | in lazy canvas chunk | Lazy | No | Only `Html`, `RoundedBox`, `useGLTF` used; tree-shaken | Keep |
| gsap | 3.15 | in lazy canvas chunk | Lazy | No | Camera timelines | Keep |
| @supabase/ssr + supabase-js | 0.12.7 / 2.116.0 | 67 KB | **Eager, all routes** | No (sign-in form and sign-out only) | 4% executed on landing | PERF-009 (lazy client) |
| zod | 4.6.5 | 90 KB | Eager on 4 routes | No | Client-side validation of forms | PERF-009 |
| react-pageflip | 2.0.3 | 14 KB | Eager on desk routes | No (ledger, setup and report books) | Small | Load with the book (PERF-035) |
| @google/genai | 2.24 | 0 | Server only | — | VERIFIED absent from client chunks | Cold start check (H5) |
| unpdf | 1.8.1 | 0 | Server only | — | VERIFIED absent from client chunks | — |
| next/font (Comic Neue ×3 weights, Geist Mono; on `/` also Cinzel, EB Garamond, Caveat) | — | 183 KB fonts | 8 preloads on `/` | 1–2 faces | Over-preloading | PERF-031 |

No new dependencies are recommended anywhere in this plan.

---

## 7. The 15 SpeedCurve optimisations

Source: "15 page speed optimizations that sites ignore (at their own risk)", Tammy Everts, SpeedCurve, 9 July 2024 ([08 § 1](08-evidence-and-references.md#1-speedcurve)). Each item was checked against the running build, not assumed from framework defaults.

### 7.1 Serve static assets with an efficient cache policy

- **Status:** **Partially met.**
- **Existing implementation:**
  - Hashed `/_next/static/*` chunks, CSS and fonts get `public, max-age=31536000, immutable` (MEASURED).
  - Files in `public/` get `public, max-age=0` (MEASURED from `next start`, and the documented Next default in `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/public-folder.md`). These are `models/recruiter.glb`, `fonts/comic-neue-bold.typeface.json` and every MP3 under `audio/`.
- **Evidence:** the warm repeat visit made **13 conditional revalidations** and transferred 31 KB instead of 1,517 KB.
- **Root cause:** `public/` files are unversioned, so they cannot safely be marked immutable.
- **Affected routes:** all.
- **Implications:**
  - **Performance:** one round trip per asset on every repeat visit. They run in parallel, so the cost is roughly one to two RTTs: ~0.15–0.3 s at the mobile profile's 150 ms RTT, and less on desktop.
  - **User experience:** small.
- **Production:** UNVERIFIED, because no deployment URL is recorded. Vercel's default for `public/` is also revalidation.
- **Solution:** move the GLB, typeface and audio to versioned paths (for example `/v1/models/recruiter.glb`). Add a `headers()` rule in `next.config.ts` giving immutable caching to `/v1/*` only (PERF-003).
- **Benefit:** zero revalidations on repeat visits.
- **Effort:** S. **Regression risk:** low. A stale asset is impossible once paths are versioned.
- **Validation:** `sc-2-landing-warm` should show 0 revalidations, and `curl -I` should show the new header.

### 7.2 Reduce unused JavaScript

- **Status:** **Not met** (MEASURED).
- **Existing implementation:** the 3D scenes, GLB loader and dressing are already lazy. However:
  - three + R3F (238 KB gz) and supabase-js (67 KB gz) are eager on every route;
  - zod (90 KB gz) is eager on four.
- **Evidence:**
  - Precise coverage on `/` found **57%** of 2.02 MB of JS bytes unexecuted at settle.
  - The supabase chunk was **4%** executed on the signed-out landing page.
  - The three/R3F chunk was 49% executed (needed, but after hydration).
- **Affected files:**
  - `src/components/receptionist/BubbleAnchor.tsx:1-30`, the only static three.js chain;
  - `src/lib/supabase/client.ts`;
  - client form schemas.
- **Affected routes:** all.
- **Root cause:** one small module imports three for two constants, and the Supabase browser client is created at module scope in eagerly loaded components.
- **Implications:**
  - **Performance:** 1.84–2.33 MB of raw JS is parsed and compiled before hydration.
  - **User experience:** the CTA is interactive later. This is worst on mobile, where it is part of the 24–33 s figure.
- **Solution:** PERF-008 (constants without three) and PERF-009 (create the Supabase client on first use; keep zod server-side or lazy).
- **Benefit:** −238 KB gz eager on all routes, then −67 KB gz (landing and login) and −90 KB gz (4 routes). Byte sizes are MEASURED; the time saved must be measured.
- **Effort:** S. **Regression risk:** low, though the sign-in flow and validation messages must be retested.
- **Validation:** the bundle-budget script (PERF-036), coverage re-run, and `sc-1` / `sc-3`.

### 7.3 Enable back/forward cache restoration

- **Status:** **Met on `/`; not met on `/login`** (MEASURED with `Page.backForwardCacheNotUsed`).
- **Evidence:**
  - `/`: restored from bfcache.
  - `/login`: not restored. Reasons: `MainResourceHasCacheControlNoStore` and `JsNetworkRequestReceivedCacheControlNoStoreResource` (both "Circumstantial").
- **Root cause:**
  - All dynamic pages are `no-store`, which is correct for per-user pages. Chrome still restores them unless something else intervenes.
  - The extra blocker on `/login` is a JS fetch with a `no-store` response. That is most likely the RSC prefetch of `/` triggered by the visible "← Back outside" link, since RSC responses are `private, no-cache, no-store` (MEASURED header). This attribution is a HYPOTHESIS.
- **Affected routes:** `/login`, and possibly other pages with visible links.
- **Implications:**
  - **Performance:** a back navigation to `/login` repeats the full load, including shader compilation on a cold GPU cache.
  - **User experience:** rare path. A user who goes back from sign-up to login waits.
- **Solution:** none recommended on its own. Making RSC responses cacheable would weaken per-user correctness, and the restore matters little here. Re-test after PERF-004/PERF-014. Add `notRestoredReasons` to RUM (PERF-032) to learn whether it matters in the field.
- **Effort:** — . **Regression risk:** — .
- **Validation:** the `bfcache` option of the harness (`sc-5`, `sc-6`).

### 7.4 Explicit image and video dimensions

- **Status:** **NOT APPLICABLE.**
- **Evidence:** there are no `<img>` or `<video>` elements in the rendered pages (VERIFIED by search and DOM inspection). Visuals are WebGL or CSS. The canvas is fixed-size. CLS was 0 in every run (MEASURED).
- **Action:** none. The CLS budget in [06](06-performance-budgets.md) keeps it that way.

### 7.5 Minimise main-thread work

- **Status:** **Not met; the largest problem in the application** (MEASURED).
- **Evidence:** § 3 and § 5.2:
  - longest task 8.0 s (desktop) and 8.5 s (mobile);
  - TBT 11.6 s and 20 s;
  - **at rest**, 428 ms/s (desktop) and 898 ms/s (mobile) of main-thread work from continuous rendering.
- **Root causes:**
  1. Every shader program in the building compiles synchronously on the first frame.
  2. The receptionist is dressed on the main thread during render.
  3. The scene re-renders at 30 fps even when nothing moves: the sky drift and receptionist idle timers (`src/components/building/sky/Sky.tsx:76-80`, `BuildingCanvas.tsx:104`).
  4. Each frame draws both characters, their shadows and ~700 objects.
- **Affected files:** see [02 § 4–5](02-frontend-and-rendering.md#4-main-thread-work-at-start-up).
- **Affected routes:** all.
- **Implications:**
  - **Performance:** first-visit interactivity at 12–16 s (desktop) and 24–33 s (mobile).
  - **User experience:** a page that looks ready and ignores input. At rest: battery drain, heat and fan noise.
- **Solutions:**
  - PERF-010 (P0): compile off the critical path.
  - PERF-028: defer and bake the characters.
  - PERF-026: idle render rate.
  - PERF-027: culling, static shadows, shared skeletons.
- **Benefit:** the cold-vs-warm gap (~8.7 s TBT) bounds what PERF-010 can save. Targets are in [06](06-performance-budgets.md).
- **Effort:** M overall. **Regression risk:** medium (pop-in, visual changes). Each task has a visual check.
- **Validation:** `sc-1`, `sc-3`, `sc-4` and `sc-7` before and after, 5 runs each.

### 7.6 Reduce JavaScript execution time

- **Status:** **Not met** (MEASURED).
- **Evidence:**
  - The CPU profile attributes 0.6–2.7 s of self time to the 16 KB receptionist chunk.
  - Parse and compile of 1.84 MB raw eager JS on `/`.
  - 12 procedural detail textures (~9 M pixel evaluations) generated synchronously (`src/components/three/textures.ts:93-265`) (VERIFIED; time not isolated).
- **Root cause:** deterministic work (textures, dressing) is computed at runtime, on the main thread, on every visit.
- **Solution:**
  - PERF-028: bake at build time, or use a worker / `OffscreenCanvas`. The tests already pin the pixels (`textures.test.ts`).
  - PERF-008 / PERF-009: less eager JS.
- **Benefit:** up to the measured 0.6–2.7 s, plus parse savings.
- **Effort:** M. **Regression risk:** low with pixel tests.
- **Validation:** CPU profile (`cpuProfile: true`) before and after.

### 7.7 Avoid enormous network payloads

- **Status:** **Met** by the article's threshold (MEASURED: 1,517 KB on `/`, far below 5,000 KB).
- **Watch items:**
  - The GLB is 700 KB gzip-encoded on the wire (1.13 MB raw). It is already meshopt-compressed and quantised, with WebP textures.
  - Background music is 4.8–6.4 MB per track (`public/audio/music/`). It starts only after interaction and streams, so it was not in the 1,517 KB. It ignores Save-Data (VERIFIED), and paused tracks may keep buffering (H9).
- **Solution:**
  - PERF-029: honour Save-Data; load audio on demand; stop buffering when paused.
  - PERF-037: prune unused GLB content (visual sign-off).
- **Effort:** S. **Regression risk:** low.

### 7.8 Serve images in modern formats

- **Status:** **Met** where images exist (VERIFIED). The GLB's embedded textures are WebP. Other textures are generated procedurally, and there are no raster `<img>` elements.
- **NOT APPLICABLE** to the DOM.
- **Action:** none. KTX2/Basis is postponed ([05 § 1.3](05-implementation-plan.md#13-postponed-or-rejected)).

### 7.9 Text visible during webfont load

- **Status:** **Met** (VERIFIED and MEASURED). All `next/font` faces use `font-display: swap`, with metric-adjusted fallbacks. The `<h1>` is LCP at 740 ms.
- **Side issue:** **8 font files (183 KB) are preloaded** on `/`, more than the first view needs. On `/dashboard`, 4 fonts (63 KB). On a slow link, preloads compete with the eager JS.
- **Solution:** PERF-031 — preload only the faces used above the fold; drop the unused weight.
- **Effort:** S. **Regression risk:** a brief fallback-font flash on secondary text, which needs a visual check.

### 7.10 Third-party code

- **Status:** **Met** (VERIFIED and MEASURED).
- **Evidence:** no analytics, tag managers, ads or chat widgets. Every request in the landing waterfall goes to the app's own origin. Supabase is called from the server during page loads; the browser calls it only for sign-in and sign-out. Gemini and ElevenLabs are server-side, behind `/api/*`.
- **Watch item:** adding RUM (PERF-032) must not break this. Use `navigator.sendBeacon` to the app's own `/api/events`, with no third-party script.

### 7.11 Reduce unused CSS

- **Status:** **Mostly met** (MEASURED).
- **Evidence:** Chrome's rule-usage tracking on `/` found rules matching about **73%** (52.8 KB of 71.9 KB) of the main stylesheet's text by settle. The rest serves other routes. The stylesheet is only 14 KB gzip, because Tailwind 4 generates only the classes the app uses.
- **Action:** none. The saving (about 4 KB gzip) is negligible.

### 7.12 Avoid `document.write()`

- **Status:** **Met** (VERIFIED). There is no `document.write` in `src/` or in any built client chunk (`grep` over `.next/static/chunks`).
- **NOT APPLICABLE** beyond that.

### 7.13 Render-blocking resources

- **Status:** **Met in practice** (MEASURED).
- **Evidence:** 2 render-blocking stylesheets (14 KB gz plus the 5.7 KB landing font sheet), and no render-blocking scripts. Every script tag in the HTML is `async`, apart from one `noModule` polyfill that modern browsers skip (MEASURED). FCP is 740 ms on desktop.
- **Action:** none. Inlining CSS would save one round trip, but at the cost of caching.

### 7.14 Modern HTTP protocols

- **Status:** **UNVERIFIED for production; NOT APPLICABLE to the lab.**
- **Evidence:** `next start` serves HTTP/1.1 on localhost. Vercel serves HTTP/2 and HTTP/3 by default, but no deployment URL is recorded in the repository, so the protocol, compression (Brotli) and CDN cache status could not be checked.
- **Action:** the owner checks with `curl -sI --http2 <production URL>` and the browser's Network panel → Protocol column (PERF-007).

### 7.15 Do not lazy-load the LCP image

- **Status:** **NOT APPLICABLE** (MEASURED). The LCP element on `/` is text (`<h1>`), and there are no images. On canvas routes, LCP does not see the 3D content at all (§ 5.1).
- **Action:** none.

### 7.16 Summary

| # | Optimisation | Status | Evidence | Priority | Task |
|---|---|---|---|---|---|
| 1 | Static asset cache policy | Partial | MEASURED | P2 | PERF-003 |
| 2 | Unused JavaScript | Not met | MEASURED | **P1** | PERF-008, PERF-009 |
| 3 | bfcache | Met on `/`, not `/login` | MEASURED | P3 | Monitor (PERF-032) |
| 4 | Image/video dimensions | N/A | VERIFIED | — | — |
| 5 | Main-thread work | **Not met** | MEASURED | **P0** | PERF-010, PERF-026, PERF-027, PERF-028 |
| 6 | JS execution time | Not met | MEASURED | P1 | PERF-028, PERF-008 |
| 7 | Enormous payloads | Met (watch audio, GLB) | MEASURED | P2 | PERF-029, PERF-037 |
| 8 | Modern image formats | Met | VERIFIED | — | — |
| 9 | Text visible during font load | Met (over-preloading) | MEASURED | P3 | PERF-031 |
| 10 | Third-party code | Met | MEASURED | — | Keep RUM first-party |
| 11 | Unused CSS | Mostly met | MEASURED | — | — |
| 12 | `document.write` | Met | VERIFIED | — | — |
| 13 | Render-blocking resources | Met | MEASURED | — | — |
| 14 | HTTP/2+ | Unverified | UNVERIFIED | P3 | PERF-007 (check) |
| 15 | LCP image not lazy | N/A | MEASURED | — | — |

**Reading the table.** JobMe passes most of the article's checklist, the items that typical content sites fail. Its problems are concentrated in **#5 and #6 (main-thread work)**, the two that matter most for a WebGL application, and they dwarf the rest. A Lighthouse-style score would hide this: Lighthouse runs on software GL in CI and would misjudge both the compile cost and the idle cost.

---

## 8. Interview latency

The interview room was not exercised in the browser, and no hosted service was called. Its latency is therefore VERIFIED from source and supported by figures recorded earlier in the repository. Full table: [03 § 4.2](03-backend-and-ai-latency.md#42-stage-by-stage-latency-budget).

| Stage | Current latency | Target | Critical path |
|---|---|---|---|
| Click → recogniser flushed | ≤ 900 ms (deadline) | ≤ 300 ms | Yes |
| Acknowledgement audible | **Never** (no clips shipped) | ≤ 300 ms | Masks the gap |
| Auth (`/turns`, then `/api/tts`) | 2 × 100–270 ms (recorded) | ≤ 10 ms each | Yes |
| Evaluator (Gemini) | 1.1–3.4 s recorded; 16–40 s in a provider incident | p50 ≤ 1.5 s | **Dominant** |
| `submit_turn` | ~80–200 ms (estimate) | ≤ 150 ms | Yes |
| TTS (whole clip, base64) | Unmeasured; grows with line length | First audio ≤ 600 ms after text | **Yes** |
| **Send → next question audible** | **Never measured** | p50 ≤ 2.5 s (PRD) | — |

The pipeline is fully serial. Nothing is played while the candidate waits, and speech synthesis starts only after the browser has received the turn's response. The first step is to **measure** (PERF-001). Then, in order:
1. PERF-012: ack clips at the click.
2. PERF-019: start TTS server-side.
3. PERF-018: streaming TTS.

None of these reduces the evaluator's quality.

---

## 9. Root causes

Ranked by measured effect on users:

1. **The whole building is prepared at once, synchronously.**
   - Every scene and both characters are mounted, compiled and dressed on the first frame, on the main thread.
   - Cost: the 8 s cold task; blank `/dashboard`; frozen `/login`.
   - MEASURED.
2. **The scene redraws at 30 fps when nothing changes.**
   - Timers invalidate the frame continuously at the street and the desk.
   - Each frame draws ~700k triangles, including characters who are out of view, and a shadow map for static lights.
   - MEASURED.
3. **The interview pipeline is strictly serial and silent.**
   - No ack, whole-clip TTS, and TTS started by the client only after the response.
   - VERIFIED; durations unmeasured.
4. **Slow work starts late.**
   - The report starts after the walk back.
   - The plan LLM blocks session creation behind a walk whose status text is hidden.
   - VERIFIED.
5. **Auth checks repeated in series.**
   - 2 Auth round trips per page; a third per API call.
   - Redirects done in the stream instead of in `proxy.ts`.
   - MEASURED counts.
6. **Library loading phase.** three/R3F and supabase-js are eager on all routes. MEASURED.
7. **No telemetry.** None of the above is visible in production. VERIFIED.
8. **Arrival depends on the 3D rig**, so any 3D failure becomes a navigation failure. MEASURED.

---

## 10. Pareto questions

1. **What are the five largest measurable bottlenecks?**
   1. Synchronous shader compilation: ~8.7 s of TBT cold, desktop.
   2. Continuous idle rendering: 21–43% of the main thread on desktop, ~90% in mobile emulation.
   3. Receptionist dressing on the main thread: 0.6–2.7 s.
   4. Eager three/R3F and supabase-js: 305 KB gz on every route.
   5. Two serial Auth round trips per page, plus streamed redirects.

   Items 1–3 account for most of the measured start-up and idle cost.
2. **Which affects the most users?** Shader compilation and idle rendering. Every visit mounts the canvas; compilation hits every first visit and every cleared GPU cache; idle rendering hits every minute spent on the street or at the desk.
3. **Which most delays first usable content?** Shader compilation. With a warm shader cache the longest task falls from 8.0 s to 1.9 s. `/dashboard` is blank until it finishes.
4. **Which most affects interview responsiveness?** The serial evaluator-then-whole-clip-TTS path with no acknowledgement (VERIFIED). The evaluator is the largest single stage by recorded numbers. The silence is the largest **perceived** problem, and the cheapest to fix (PERF-012).
5. **Which resources load unnecessarily?**
   - three/R3F in the eager bundle (needed later, not before hydration).
   - supabase-js on signed-out pages (4% executed).
   - zod on the client.
   - 8 font preloads.
   - Both characters' geometry and materials on the street, where neither is visible.
6. **Which computations are unnecessary?**
   - Re-rendering an unchanged scene at 30 fps.
   - Drawing and skinning characters outside the camera view.
   - Re-rendering a shadow map for static lights.
   - Regenerating deterministic textures and the dressed receptionist on every visit.
   - Per-frame `matchMedia` and forced layout in labels.
7. **Which requests are duplicated or serialised?**
   - 2 Auth calls per page, then the data queries.
   - Auth again on every `/api/tts` line.
   - Résumé load after the session load on every turn.
   - Ledger in 3–4 stages.
   - Streamed redirect, then a second full page load.
   - Report generation after the walk instead of at `done`.
   - HTML → eager JS → canvas chunk → loader → GLB.
8. **Which architectural decisions cascade?**
   - "Mount and render the whole building from frame one." This drives compile time, idle cost and the 2-character overhead.
   - "Arrival is owned by the 3D rig." This turns a GLB failure into a dead end.

   Both can be fixed **without** changing what the user sees.
9. **Highest return on effort:**
   - PERF-010 (largest measured cost, M).
   - PERF-008 (one module, 238 KB gz, S).
   - PERF-026 (timers, S).
   - PERF-012 (silence, S).
   - PERF-011 (correctness, S).
   - PERF-017 (report overlap, S–M).
10. **Negligible practical benefit here:**
    - Unused CSS (~4 KB gz).
    - Image formats and dimensions (no images).
    - `document.write` (none).
    - HTTP/3 tuning.
    - Geometry merging before culling.
    - Lighthouse-score chasing.

---

## 11. Limitations

Summarised from [08 § 5](08-evidence-and-references.md#5-measurement-limitations):

1. **Lab, one machine.** Intel UHD under ANGLE/D3D11. Shader cost varies widely across GPUs and backends. A Mac and a mid-range Android phone must be measured next (H7).
2. **Lab TBT is not field INP.** No RUM exists, so there are no p75 field values.
3. **Localhost transport.** HTTP/1.1 with gzip; production uses HTTP/2+ and Brotli. Network emulation adds latency and bandwidth limits only.
4. **Hosted services not exercised.** Supabase, Gemini and ElevenLabs durations come from figures recorded in the repository, not from this audit. Supabase round-trip **counts** are measured.
5. **Empty fixture data.** Heavy-account payloads are unmeasured (H10).
6. **The room and report pages were not loaded in the browser.** A procedure for doing so is in [07 § 1.4](07-testing-and-validation.md#14-extending-the-harness-to-the-room-and-report).
7. **Paint Timing in headless Chrome** did not report FCP on `/login`, although the form was visible at 1.9 s. Screenshots were used instead.
8. **The GLB-blocking experiment** removes the whole canvas, not just the characters. The share of start-up cost due to the characters alone remains a HYPOTHESIS (H12), to be settled after PERF-028 separates them.
